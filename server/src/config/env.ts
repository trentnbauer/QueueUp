import { z } from 'zod';
import { type PriceRegion } from '@queueup/shared';

const PRICE_REGIONS: PriceRegion[] = ['us', 'gb', 'eu', 'au', 'ca', 'br'];

// docker-compose.prod.yml passes every optional credential through as `${VAR}` (no `:-` default),
// which Compose substitutes to an empty string - not "unset" - when a self-hoster leaves it blank
// in .env. `.optional()` alone only tolerates `undefined`, so an empty string still hits
// `.min(1)` and fails validation, crashing the container on every boot instead of behaving as
// documented ("leave it blank" = disabled feature / DB-fallback). Normalize '' to undefined first.
const optionalEnvVar = (schema: z.ZodString = z.string()) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

export const envSchema = z.object({
  PORT: z.coerce.number().default(3000),
  APP_BASE_URL: z.string().url(),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  // @fastify/session refuses a secret shorter than 32 characters - checked here so a short one is
  // reported as a config error at startup instead of crashing the session plugin.
  SESSION_SECRET: z
    .string()
    .min(32, 'SESSION_SECRET must be at least 32 characters')
    // The placeholder in .env.example is public, so a copy that was never edited would sign sessions (and key the stored credentials) with a known value.
    .refine((v) => !/change[-_ ]?(this|me)|replace[-_ ]?me|example|placeholder/i.test(v), 'SESSION_SECRET is still a placeholder - set it to a long random string (openssl rand -hex 32)'),

  // Serves the entire app under this path prefix instead of domain root (issue #438) - e.g.
  // mydomain.com/queueup, for a self-hoster running several apps behind one domain. Optional,
  // defaults to '' (root hosting) - a complete no-op, since Fastify's register(fn, { prefix: '' })
  // is inert (see app.ts) and an unconditionally-injected <base href="/"> (see plugins/static.ts)
  // is harmless at root. Accepts "queueup", "/queueup", or "/queueup/" - all normalize to the same
  // canonical stored form (leading slash, no trailing slash: "/queueup"), so every downstream
  // consumer (app.ts, plugins/static.ts, and the client via window.__QUEUEUP_BASE_PATH__) can
  // plain-concatenate without re-trimming. "/" alone (or "") normalizes to "" (root).
  BASE_PATH: z
    .string()
    .optional()
    .default('')
    .transform((v) => {
      const trimmed = v.trim();
      if (trimmed === '' || trimmed === '/') return '';
      const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
      return withLeadingSlash.replace(/\/+$/, '');
    }),

  // Controls Fastify's `trustProxy` option, which governs how `request.ip`/`request.protocol`
  // are derived from X-Forwarded-For/X-Forwarded-Proto. Most deployments run behind a reverse
  // proxy (Cloudflare Tunnel, NGINX Proxy Manager, ...) that terminates TLS and forwards plain
  // HTTP to this container, so this defaults to "true" - trust a proxy on a private, loopback or
  // link-local address (see the transform below). Set to "false" if the app is reachable directly
  // with no proxy in front of it (those headers would otherwise be spoofable by any client). Also
  // accepts a hop count (number) or a specific proxy IP/CIDR (or comma-separated list), passed
  // straight through to Fastify, for a proxy on a public address or tighter setups.
  TRUST_PROXY: z
    .string()
    .optional()
    .default('true')
    .transform((v): boolean | number | string | string[] => {
      // "true" trusts X-Forwarded-For only from a proxy on a private, loopback or link-local address
      // - the built-in Cloudflare Tunnel, a proxy on the same machine, in the same Docker network or
      // on the LAN - and takes the client IP as the first address in the chain that isn't one of
      // those. Not Fastify's own `true` (trusts every hop, so the leftmost entry - written by the
      // client - becomes the IP), and not a plain hop count either: with the port reachable from
      // outside, a direct client's peer address is public and so never trusted, which means it can't
      // pick its own IP by sending a fake header and slip the per-IP rate limits (invite-code and
      // friend-code guessing, sign-in). A proxy on a public address (a remote VPS, say) needs an
      // explicit hop count or its IP/CIDR instead; behind two private proxies it still works.
      if (v === 'true') return ['loopback', 'linklocal', 'uniquelocal'];
      if (v === 'false') return false;
      const n = Number(v);
      return Number.isNaN(n) || v.trim() === '' ? v : n;
    }),

  // Private instance: a server for one group of people who all know each other. Everyone counts as
  // everyone's friend (no friend codes or requests needed) - see services/friendships.ts.
  PRIVATE_INSTANCE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  // Logging. LOG_LEVEL is pino's level (default info). Every HTTP request used to log two lines
  // ("incoming request" / "request completed") and the app polls several endpoints every few
  // seconds, so the container log was mostly that. Requests are no longer logged one by one -
  // only rate-limited (429) and slow ones are, and server errors already log through the error
  // handler. LOG_REQUESTS=true logs every request again, for debugging.
  // The way back in after a CrowdSec mistake: true switches its blocking and reporting off whatever the
  // Administrator page says (read in services/crowdsec.ts).
  CROWDSEC_DISABLE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LOG_REQUESTS: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  DEV_FAKE_AUTH: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  // Gates the whole playtime-tracking feature (issue #548) off by default so it can land across
  // several PRs - snapshot job, "mark as Playing" nudge, "mark as Beaten" nudge - without going
  // live mid-build. Flip to "true" once every piece has landed.
  PLAYTIME_TRACKING_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  // Where the admin Backups feature writes its files (default ./backups next to the server; the
  // prod compose file mounts a named volume at /backups). Settings (schedule, retention) live in the
  // admin UI, not here.
  BACKUP_DIR: optionalEnvVar(),

  // Generic OIDC provider (Authelia, Keycloak, Authentik, ...) - bring your own issuer.
  OIDC_ISSUER_URL: optionalEnvVar(),
  OIDC_CLIENT_ID: optionalEnvVar(),
  OIDC_CLIENT_SECRET: optionalEnvVar(),
  // Defaults to `${APP_BASE_URL}/auth/oidc/callback` (see deriveRedirectUris below) - only set
  // this explicitly if the backend isn't reachable at APP_BASE_URL's origin (e.g. local dev's
  // split frontend/backend ports, or a reverse-proxy setup that routes the API to a different
  // host than the frontend).
  OIDC_REDIRECT_URI: optionalEnvVar(),
  OIDC_SCOPES: z.string().default('openid profile email'),

  // Google - also plain OIDC (fixed issuer), just its own named login button.
  GOOGLE_CLIENT_ID: optionalEnvVar(),
  GOOGLE_CLIENT_SECRET: optionalEnvVar(),
  // Defaults to `${APP_BASE_URL}/auth/google/callback` - see OIDC_REDIRECT_URI above.
  GOOGLE_REDIRECT_URI: optionalEnvVar(),

  // Discord - OAuth2 only, no OIDC discovery/id_token, so it's handled separately from the above.
  DISCORD_CLIENT_ID: optionalEnvVar(),
  DISCORD_CLIENT_SECRET: optionalEnvVar(),
  // Defaults to `${APP_BASE_URL}/auth/discord/callback` - see OIDC_REDIRECT_URI above.
  DISCORD_REDIRECT_URI: optionalEnvVar(),

  // Steam - legacy OpenID 2.0 (not OAuth2/OIDC at all). The API key is only used afterward, to
  // fetch a username/avatar for the verified SteamID via the Steam Web API.
  STEAM_API_KEY: optionalEnvVar(),
  // Defaults to `${APP_BASE_URL}/auth/steam/callback` - see OIDC_REDIRECT_URI above.
  STEAM_REDIRECT_URI: optionalEnvVar(),

  // Optional at the env layer: these three can also be supplied via the admin Settings panel as a
  // DB-stored fallback (see server/src/services/configResolver.ts) when .env doesn't set them. An
  // env var, when present, always wins over the DB value.
  GGDEALS_API_KEY: optionalEnvVar(z.string().min(1)),
  // gg.deals wants specific codes, not full ISO 3166-1 alpha-3 or every alpha-2 code (e.g. "uk"
  // 404s; it's "gb") - validated against the same closed list as PriceRegion (the per-request
  // region a user can pick) rather than left as a free-form string. Getting this wrong used to
  // fail silently: every price request would 400 against gg.deals, degrade to "unavailable", and
  // cache that failure for 6 hours - with nothing in the logs to explain why every single game on
  // the whole instance had no price.
  GGDEALS_DEFAULT_REGION: z.enum(PRICE_REGIONS as [PriceRegion, ...PriceRegion[]]).default('us'),

  IGDB_CLIENT_ID: optionalEnvVar(z.string().min(1)),
  IGDB_CLIENT_SECRET: optionalEnvVar(z.string().min(1)),

  // ScanDex (issue #402) - barcode-to-IGDB lookup for scanning a physical game's box on Add Game.
  // Same env-or-admin-Settings-fallback pattern as the three above; unset just disables the
  // camera-scan option (search still works) rather than blocking the app from starting.
  SCANDEX_API_KEY: optionalEnvVar(z.string().min(1)),

  // Cloudflare Turnstile (issue #665) - a captcha on the sign-in page. Both keys are needed to turn
  // it on; unset means no captcha. Same env-or-admin-Settings-fallback pattern as the keys above.
  TURNSTILE_SITE_KEY: optionalEnvVar(z.string().min(1)),
  // Google Analytics 4 measurement id (G-XXXXXXXXXX). Unset means no analytics at all - nothing
  // from Google is loaded. Can also be set from Administrator settings.
  GA_MEASUREMENT_ID: optionalEnvVar(z.string().min(1)),
  TURNSTILE_SECRET_KEY: optionalEnvVar(z.string().min(1)),

  // SMTP email alerts - the server that sends notification emails. Host, port and from-address are
  // needed to turn it on; user/password are optional (an open relay). Same
  // env-or-admin-Settings-fallback pattern as the keys above; unset just means no email is sent.
  SMTP_HOST: optionalEnvVar(z.string().min(1)),
  SMTP_PORT: optionalEnvVar(z.string().min(1)),
  SMTP_USER: optionalEnvVar(z.string().min(1)),
  SMTP_PASSWORD: optionalEnvVar(z.string().min(1)),
  SMTP_FROM: optionalEnvVar(z.string().min(1)),

  // AI backend: the call layer other features will use to talk to a language model. Nothing in the
  // app calls it yet. Server-wide settings, used for everyone who hasn't set their own (see
  // services/ai/aiConfig.ts). Provider is one of anthropic, openai, gemini, ollama or
  // openai_compatible (any server speaking the OpenAI chat API: LM Studio, vLLM, llama.cpp,
  // OpenRouter, ...). Same env-or-admin-Settings-fallback pattern as the keys above; the key is
  // stored encrypted when set from Administrator settings. Unset just means AI is off.
  // Native Xbox library sync: the client id of a Microsoft (Azure) app registration, used for the
  // device-code login that links a person's Xbox account. Register it as a public client for
  // personal Microsoft accounts (steps in README). Same env-or-admin-Settings-fallback pattern as
  // the keys above; unset just hides Xbox sync.
  XBOX_CLIENT_ID: optionalEnvVar(z.string().min(1)),
  // Sign in with Xbox (issue #845). Off unless "true": it uses the same Microsoft app as the sync, but
  // as a normal redirect login, so that app needs the redirect URI below added first (see README /
  // .env.example). Read from the environment only, since the sign-in buttons are built at startup.
  XBOX_SIGN_IN: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  // Only for an app registered as a "Web" platform, which Microsoft gives a client secret. Leave
  // unset for a public client (PKCE alone is enough).
  XBOX_CLIENT_SECRET: optionalEnvVar(),
  // Defaults to `${APP_BASE_URL}/auth/xbox/callback` - see OIDC_REDIRECT_URI above.
  XBOX_REDIRECT_URI: optionalEnvVar(),

  AI_PROVIDER: optionalEnvVar(z.string().min(1)),
  AI_API_KEY: optionalEnvVar(z.string().min(1)),
  // Only needed for ollama / openai_compatible, or to point a hosted provider at a proxy.
  AI_BASE_URL: optionalEnvVar(z.string().min(1)),
  AI_MODEL: optionalEnvVar(z.string().min(1)),
  // Whether people can bring their own provider and key from their account settings. Defaults on.
  AI_ALLOW_USER_SETTINGS: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  // Most requests one person (not an administrator) can make a day on the server's own AI key, so one
  // account can't run up the bill; people with their own provider in Settings aren't limited. 0 = no
  // limit. Blank or invalid falls back to 50 (not 0): a typo must not silently remove the cap.
  AI_SERVER_DAILY_LIMIT: z
    .string()
    .optional()
    .transform((v) => {
      const n = v?.trim() ? Number(v) : 50;
      return Number.isInteger(n) && n >= 0 ? n : 50;
    }),
  // Who may use the server's own AI key. "everyone" (default) lets any signed-in person, within
  // AI_SERVER_DAILY_LIMIT. "entitled" limits it to administrators and people an administrator has
  // switched on in Administrator settings > Users. Anything other than "everyone" counts as
  // "entitled": a typo must not silently open up a paid-for key. People using their own provider
  // (or a room sponsor's) are never affected.
  AI_SERVER_ACCESS: z
    .string()
    .optional()
    .transform((v) => (!v?.trim() || v.trim().toLowerCase() === 'everyone' ? ('everyone' as const) : ('entitled' as const))),
  // Most AI requests the server runs at once; more wait their turn (and show as queued in the
  // notifications). 0 = no limit. Set 1 for a single local model (Ollama on one GPU), which handles
  // requests one after another anyway - waiting here keeps a queued request from using up its 60 s
  // timeout in Ollama's own line.
  AI_MAX_CONCURRENT_REQUESTS: z
    .string()
    .optional()
    .transform((v) => {
      const n = v?.trim() ? Number(v) : 0;
      return Number.isInteger(n) && n >= 0 ? n : 0;
    }),
  // Whether a person's own settings may name a custom base URL (including ollama and
  // openai_compatible, which need one). Off by default: the server makes that request, so a custom
  // address lets a user point it at anything the server can reach. Turn on for a trusted instance.
  AI_ALLOW_USER_BASE_URL: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  // With custom addresses allowed above, may a person's address point at a private, loopback or
  // link-local address - this machine, the LAN, the Docker host, cloud metadata? Off by default: a
  // custom address then has to resolve to a public address (checked before every request), which
  // stops it being used to reach internal services. Turn on only if people legitimately run Ollama on
  // the LAN or the Docker host; the provider's error text is then withheld from them as well.
  // Escape hatch for the session cookie's Secure flag. In production with an https APP_BASE_URL
  // the cookie is always Secure (a proxy that fails to report https then blocks sign-in rather than
  // quietly issuing a cookie that could travel over plain HTTP). Set true only for a deliberate
  // plain-HTTP setup behind a proxy whose APP_BASE_URL is https.
  ALLOW_INSECURE_SESSION_COOKIE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  AI_ALLOW_PRIVATE_BASE_URL: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  // Cloudflare Tunnel (issue #664) - with a token set, the server runs cloudflared itself so the app
  // is reachable through Cloudflare without opening a port. Settable in Administrator settings too.
  // CLOUDFLARED_PATH only matters outside the Docker image, which ships the binary on PATH.
  CLOUDFLARE_TUNNEL_TOKEN: optionalEnvVar(z.string().min(1)),
  CLOUDFLARED_PATH: z.string().optional().default('cloudflared'),

  // Terms of use and privacy pages (#1097). The pages ship with a default template; these let the
  // operator add a contact address and replace either text with their own Markdown file (for example
  // one mounted into the container).
  LEGAL_CONTACT: optionalEnvVar(),
  TERMS_FILE: optionalEnvVar(),
  PRIVACY_FILE: optionalEnvVar(),

  // Comma-separated emails granted administrator access on login.
  ADMIN_EMAILS: z.string().optional().default(''),

  // Who may create a new account (#1096). "open" (default): anyone who can sign in. "invite": only
  // someone with a room invite code or an administrator-made site invite; existing accounts and
  // ADMIN_EMAILS sign in as normal.
  SIGNUP_MODE: z.enum(['open', 'invite']).optional().default('open'),

  // Make everyone accept the terms (/terms) on first sign-in, and again whenever they change (#1097).
  // Off by default. The accepted version is TERMS_VERSION when set, otherwise a hash of the terms text
  // in effect (TERMS_FILE, or the built-in default).
  REQUIRE_TERMS_ACCEPTANCE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  TERMS_VERSION: optionalEnvVar(),
});

export type Env = z.infer<typeof envSchema>;

// Every deployment this project documents (see docker-compose.prod.yml) runs one server process
// that serves both the API and the built frontend, so a provider's callback is reachable at
// APP_BASE_URL's own origin by construction - only the path differs, and that's fixed per
// provider. Filling that in here means .env only needs APP_BASE_URL plus each provider's
// credentials, not four more near-duplicate URLs the user would otherwise have to hand-write (and
// keep in sync if APP_BASE_URL ever changes). An explicit *_REDIRECT_URI still wins when set, for
// deployments where that assumption doesn't hold (e.g. local dev's split frontend/backend ports).
export function deriveRedirectUris(data: Env): Env {
  const base = data.APP_BASE_URL.replace(/\/+$/, '');
  return {
    ...data,
    OIDC_REDIRECT_URI: data.OIDC_REDIRECT_URI ?? `${base}/auth/oidc/callback`,
    GOOGLE_REDIRECT_URI: data.GOOGLE_REDIRECT_URI ?? `${base}/auth/google/callback`,
    DISCORD_REDIRECT_URI: data.DISCORD_REDIRECT_URI ?? `${base}/auth/discord/callback`,
    STEAM_REDIRECT_URI: data.STEAM_REDIRECT_URI ?? `${base}/auth/steam/callback`,
    XBOX_REDIRECT_URI: data.XBOX_REDIRECT_URI ?? `${base}/auth/xbox/callback`,
  };
}

// BASE_PATH (route/asset mounting, see app.ts/plugins/static.ts) and APP_BASE_URL's own path
// (already used for OIDC/Google/Discord/Steam redirect derivation above) describe the same
// logical mount point and should agree - deliberately independent settings rather than deriving
// one from the other (see BASE_PATH's own comment), so this is a common self-hoster mistake
// (setting one and forgetting the other), not a fatal one: the app still starts, but sign-in
// redirects would land on a different path than the app is actually served from. Warn, don't crash.
export function warnIfBasePathMismatchesAppBaseUrl(data: Env): void {
  const urlPath = new URL(data.APP_BASE_URL).pathname.replace(/\/+$/, '');
  if (urlPath !== data.BASE_PATH) {
    console.warn(
      `APP_BASE_URL's path ("${urlPath || '/'}") does not match BASE_PATH ` +
        `("${data.BASE_PATH || '/'}") - these should describe the same sub-path ` +
        `(e.g. APP_BASE_URL=https://mydomain.com/queueup and BASE_PATH=/queueup).`,
    );
  }
}

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('Invalid environment configuration:');
    console.error(parsed.error.flatten().fieldErrors);
    process.exit(1);
  }
  parsed.data = deriveRedirectUris(parsed.data);
  warnIfBasePathMismatchesAppBaseUrl(parsed.data);

  if (parsed.data.DEV_FAKE_AUTH && process.env.NODE_ENV === 'production') {
    console.error(
      'DEV_FAKE_AUTH=true is set with NODE_ENV=production. This authenticates every request as a ' +
        'hardcoded dev user with no real access control - refusing to start. Unset DEV_FAKE_AUTH ' +
        'or configure a real sign-in provider.',
    );
    process.exit(1);
  }

  if (!parsed.data.DEV_FAKE_AUTH) {
    const data = parsed.data;
    const oidcReady = !!(data.OIDC_ISSUER_URL && data.OIDC_CLIENT_ID && data.OIDC_CLIENT_SECRET && data.OIDC_REDIRECT_URI);
    const googleReady = !!(data.GOOGLE_CLIENT_ID && data.GOOGLE_CLIENT_SECRET && data.GOOGLE_REDIRECT_URI);
    const discordReady = !!(data.DISCORD_CLIENT_ID && data.DISCORD_CLIENT_SECRET && data.DISCORD_REDIRECT_URI);
    const steamReady = !!(data.STEAM_API_KEY && data.STEAM_REDIRECT_URI);
    const xboxReady = !!(data.XBOX_SIGN_IN && data.XBOX_CLIENT_ID && data.XBOX_REDIRECT_URI);

    if (!oidcReady && !googleReady && !discordReady && !steamReady && !xboxReady) {
      console.error(
        'No sign-in method is fully configured (generic OIDC, Google, Discord, Steam, and Xbox are all incomplete). ' +
          'Set DEV_FAKE_AUTH=true for local dev without one, or finish configuring at least one provider.',
      );
      process.exit(1);
    }
  }

  return parsed.data;
}

export const env = loadEnv();
