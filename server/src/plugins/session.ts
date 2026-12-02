import cookie from '@fastify/cookie';
import fastifySession from '@fastify/session';
import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { redis } from '../services/redisClient.js';
import { env } from '../config/env.js';

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const SESSION_KEY_PREFIX = 'sess:';
// KEYS[1] session key; ARGV: expected generation, new JSON, store id, TTL seconds. Returns 1 if written.
const COMPARE_AND_SET_LUA = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local meta = cjson.decode(raw)['__fastifySessionMetadata']
local generation = ARGV[3]
if type(meta) == 'table' and type(meta['generation']) == 'string' then generation = meta['generation'] end
if generation ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[4])
return 1
`;

class RedisSessionStore {
  get(sessionId: string, callback: (err: unknown, session?: any) => void): void {
    redis
      .get(SESSION_KEY_PREFIX + sessionId)
      .then((raw) => callback(null, raw ? JSON.parse(raw) : null))
      .catch((err) => callback(err));
  }

  set(sessionId: string, session: unknown, callback: (err?: unknown) => void): void {
    redis
      .set(SESSION_KEY_PREFIX + sessionId, JSON.stringify(session), 'EX', SESSION_TTL_SECONDS)
      .then(() => callback())
      .catch((err) => callback(err));
  }

  // Required since @fastify/session 11.2: saving an already-persisted session must only overwrite it
  // if nobody regenerated/replaced it meanwhile. Same rule as the library's MemoryStore, done in Lua
  // so the read-compare-write is atomic. Sessions saved before the upgrade carry no metadata, so
  // their generation falls back to the store id (as in the library's getSessionGeneration).
  compareAndSet(sessionId: string, expectedGeneration: string, session: unknown, callback: (err?: unknown) => void): void {
    redis
      .eval(COMPARE_AND_SET_LUA, 1, SESSION_KEY_PREFIX + sessionId, expectedGeneration, JSON.stringify(session), sessionId, SESSION_TTL_SECONDS)
      .then((ok) => {
        if (ok === 1) return callback();
        callback(Object.assign(new Error('The session does not exist or has changed'), { code: 'ENOENT' }));
      })
      .catch((err) => callback(err));
  }

  destroy(sessionId: string, callback: (err?: unknown) => void): void {
    redis
      .del(SESSION_KEY_PREFIX + sessionId)
      .then(() => callback())
      .catch((err) => callback(err));
  }
}

declare module 'fastify' {
  interface Session {
    userId?: string;
    // In-flight login attempt state, shared by whichever provider the user is currently
    // signing in with (only one flow can be in progress per browser session at a time).
    authState?: string;
    authCodeVerifier?: string;
    // Set only while linking a Steam account to an already-signed-in user (see /auth/steam/link
    // in auth.ts) - marks the callback as "attach to this existing user" instead of a normal
    // sign-in/account-creation.
    linkTargetUserId?: string;
    // An invite code the person entered or arrived with, carried through the provider round trip
    // for SIGNUP_MODE=invite (#1096); validated when the account is created, never trusted here.
    signupInvite?: string;
    // Set once, right after account creation (issue #359) - GET /api/me reads and immediately
    // clears this so the frontend's "auto-open Import Library for a new account" only ever fires
    // on that account's very first /api/me call, not every subsequent one in the same session.
    isNewAccount?: boolean;
    // "View as user" (#1102): while set and unexpired, an administrator's requests act as this
    // person, read-only (see plugins/auth.ts). Kept server-side with the rest of the session.
    viewAs?: { userId: string; until: number };
  }
}

/** `secure: true` whenever production is configured for https, so a proxy that doesn't forward
 * X-Forwarded-Proto (or a TRUST_PROXY mistake) can't make the session cookie fail open (issue
 * #923). Otherwise 'auto', i.e. follow the request's protocol (plain-HTTP local/dev setups). */
export function sessionCookieSecure(opts: { nodeEnv?: string; appBaseUrl: string; allowInsecure: boolean }): boolean | 'auto' {
  if (opts.allowInsecure || opts.nodeEnv !== 'production') return 'auto';
  return opts.appBaseUrl.toLowerCase().startsWith('https:') ? true : 'auto';
}

export default fp(async function sessionPlugin(app: FastifyInstance) {
  await app.register(cookie);
  await app.register(fastifySession, {
    secret: env.SESSION_SECRET,
    store: new RedisSessionStore(),
    cookieName: 'sq_session',
    // Only persist sessions that were actually written to (login, OAuth state, link target). The
    // default (true) wrote a 30-day Redis key for every cookie-less request - including the
    // 15s /healthz probe - which an anonymous client could use to fill the shared Redis.
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      // true in production with an https APP_BASE_URL; otherwise 'auto', which checks
      // request.protocol when each cookie is set. Behind a TLS-terminating proxy this container
      // only sees plain HTTP - Fastify's trustProxy option (see TRUST_PROXY) makes
      // request.protocol reflect X-Forwarded-Proto, so Secure is only sent once TLS is confirmed.
      secure: sessionCookieSecure({ nodeEnv: process.env.NODE_ENV, appBaseUrl: env.APP_BASE_URL, allowInsecure: !!env.ALLOW_INSECURE_SESSION_COOKIE }),
      maxAge: SESSION_TTL_SECONDS * 1000,
    },
  });
});
