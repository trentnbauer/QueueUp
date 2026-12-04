import net from 'node:net';
import { prisma } from '../db/client.js';
import { isBlockedAddress } from './ai/aiNetworkGuard.js';
import { decryptSetting, encryptSetting } from './settingsCrypto.js';

/**
 * CrowdSec: refuse visitors that an existing CrowdSec Security Engine has banned, and tell it about addresses that keep
 * failing (guessing invite, friend or lobby codes, bad API keys, failed captchas, running into the rate limit). Ported from
 * Frames. Two credentials, both from `cscli` on the CrowdSec side and both write-only here:
 *  - a bouncer key (cscli bouncers add queueup) to ask whether an address is banned and to list the bans;
 *  - optionally a machine (cscli machines add queueup) to add and remove bans from the admin page, and to report failures.
 * Checks fail open unless a Super administrator chose otherwise, and CROWDSEC_DISABLE=true switches it all off (the way
 * back in after a mistake). Nothing here throws to its caller: the ban check runs on every request.
 */
export type CrowdsecFailure = 'pass' | 'ban';
export interface CrowdsecCfg {
  enabled: boolean;
  lapiUrl: string;
  machineId: string;
  failure: CrowdsecFailure;
  report: boolean;
}
const DEFAULTS: CrowdsecCfg = { enabled: false, lapiUrl: '', machineId: '', failure: 'pass', report: true };
/** Failures from one address within the window that get it banned, and for how long. */
export const REPORT_AFTER = 5;
export const REPORT_WINDOW_MS = 10 * 60_000;
export const REPORT_BAN = '4h';
export const REPORT_SCENARIO = 'queueup/repeated-failures';
/** Bans CrowdSec pulls in from community blocklists: thousands of them, not something to list or manage here. */
const COMMUNITY = new Set(['CAPI', 'lists']);

// Stored in app_settings: the settings as JSON, the two secrets encrypted like the integration keys.
const KEY_CFG = 'crowdsec';
const KEY_BOUNCER = 'crowdsec.bouncerKey';
const KEY_MACHINE = 'crowdsec.machinePassword';

async function sessionSecret(): Promise<string> {
  return (await import('../config/env.js')).env.SESSION_SECRET;
}

export const disabledByEnv = (): boolean => process.env.CROWDSEC_DISABLE?.trim().toLowerCase() === 'true';

interface Loaded {
  cfg: CrowdsecCfg;
  bouncerKey: string | null;
  machinePassword: string | null;
  until: number;
}
/** What is stored, read at most every 30 seconds: the ban check runs on every request, so it must not read the database each time. */
let loaded: Loaded | null = null;
let loading: Promise<Loaded> | null = null;
const CONFIG_TTL_MS = 30_000;

async function readSecret(key: string): Promise<string | null> {
  const row = await prisma.appSetting.findUnique({ where: { key } });
  return row?.value ? decryptSetting(row.value, await sessionSecret()) || null : null;
}

async function load(): Promise<Loaded> {
  if (loaded && loaded.until > Date.now()) return loaded;
  loading ??= (async () => {
    try {
      const row = await prisma.appSetting.findUnique({ where: { key: KEY_CFG } });
      let stored: Partial<CrowdsecCfg> = {};
      try {
        stored = row?.value ? (JSON.parse(row.value) as Partial<CrowdsecCfg>) : {};
      } catch {
        stored = {};
      }
      loaded = { cfg: { ...DEFAULTS, ...stored }, bouncerKey: await readSecret(KEY_BOUNCER), machinePassword: await readSecret(KEY_MACHINE), until: Date.now() + CONFIG_TTL_MS };
      return loaded;
    } finally {
      loading = null;
    }
  })();
  return loading;
}

/** Forgets everything remembered: the settings, the answers and the machine's token. After a save. */
function forget(): void {
  loaded = null;
  state.cache.clear();
  state.token = null;
}

export async function loadCrowdsec(): Promise<CrowdsecCfg & { hasKey: boolean; hasMachinePassword: boolean }> {
  const l = await load();
  return { ...l.cfg, hasKey: !!l.bouncerKey, hasMachinePassword: !!l.machinePassword };
}

export async function saveCrowdsec(cfg: CrowdsecCfg, updatedBy: string): Promise<void> {
  const value = JSON.stringify(cfg);
  await prisma.appSetting.upsert({ where: { key: KEY_CFG }, create: { key: KEY_CFG, value, updatedBy }, update: { value, updatedBy } });
  forget();
}

/** Saves either secret when given (a blank one leaves what is stored alone). */
export async function setKeys(updatedBy: string, bouncerKey?: string, machinePassword?: string): Promise<void> {
  const secret = await sessionSecret();
  for (const [key, v] of [
    [KEY_BOUNCER, bouncerKey],
    [KEY_MACHINE, machinePassword],
  ] as const) {
    if (!v?.trim()) continue;
    const value = encryptSetting(v.trim().slice(0, 500), secret);
    await prisma.appSetting.upsert({ where: { key }, create: { key, value, updatedBy }, update: { value, updatedBy } });
  }
  forget();
}

const active = (l: Loaded): CrowdsecCfg | null => (!disabledByEnv() && l.cfg.enabled && !!l.cfg.lapiUrl && !!l.bouncerKey ? l.cfg : null);
const hasMachine = (l: Loaded): boolean => !!l.cfg.machineId && !!l.machinePassword;

/** An address as CrowdSec writes it: IPv4 seen through an IPv6 socket loses its ::ffff: prefix. */
export const plainIp = (ip: string): string => (/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip) ? ip.slice(7) : ip);
/** This machine or the network behind it: never reported, and let in while CrowdSec is down so someone can fix it. */
const isLocal = (ip: string): boolean => isBlockedAddress(ip);

/** An address or a range (1.2.3.4, 2001:db8::1, 1.2.3.0/24), as CrowdSec's scope and value, or null. */
export function target(v: unknown): { scope: 'Ip' | 'Range'; value: string } | null {
  if (typeof v !== 'string') return null;
  const [addr, bits, extra] = v.trim().split('/');
  const fam = net.isIP(addr ?? '');
  if (!fam || extra !== undefined) return null;
  if (bits === undefined) return { scope: 'Ip', value: plainIp(addr) };
  if (!/^\d{1,3}$/.test(bits) || Number(bits) > (fam === 4 ? 32 : 128)) return null;
  return { scope: 'Range', value: `${addr}/${Number(bits)}` };
}

/** Does this address or range cover `ip`? (So an administrator cannot ban themselves.) */
export function covers(t: { scope: string; value: string }, ip: string): boolean {
  ip = plainIp(ip);
  if (!net.isIP(ip)) return false;
  if (t.scope === 'Ip') return t.value === ip;
  const [addr, bits] = t.value.split('/');
  const fam = net.isIP(addr) === 6 ? 'ipv6' : 'ipv4';
  if ((net.isIP(ip) === 6 ? 'ipv6' : 'ipv4') !== fam) return false;
  const bl = new net.BlockList();
  bl.addSubnet(addr, Number(bits), fam);
  return bl.check(ip, fam);
}

const state = {
  cache: new Map<string, { ban: boolean; until: number }>(),
  token: null as { jwt: string; until: number } | null,
  fails: new Map<string, { n: number; until: number; lastKind: string; lastAt: number }>(),
};

async function lapi(c: CrowdsecCfg, path: string, init: RequestInit & { timeout?: number }, as: 'bouncer' | 'machine' = 'bouncer'): Promise<unknown> {
  let r: Response;
  try {
    r = await fetch(new URL(path, c.lapiUrl), { ...init, redirect: 'error', signal: AbortSignal.timeout(init.timeout ?? 5000) });
  } catch (e) {
    throw new Error((e as Error).name === 'TimeoutError' ? 'CrowdSec did not answer in time.' : `Could not reach CrowdSec at ${c.lapiUrl}.`);
  }
  if (r.status === 401 || r.status === 403) {
    throw new Error(as === 'machine' ? 'CrowdSec did not accept the machine ID and password. Check them with cscli machines list.' : 'CrowdSec did not accept the bouncer key. Check it with cscli bouncers list.');
  }
  if (!r.ok) throw new Error(`CrowdSec answered ${r.status}.`);
  const text = await r.text();
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    throw new Error('CrowdSec sent something that is not JSON. Is the address its Local API?');
  }
}

async function machineToken(l: Loaded): Promise<string> {
  if (state.token && state.token.until > Date.now()) return state.token.jwt;
  if (!hasMachine(l)) throw new Error('Add the machine ID and password first: adding and removing bans needs them.');
  const r = (await lapi(
    l.cfg,
    '/v1/watchers/login',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine_id: l.cfg.machineId, password: l.machinePassword }) },
    'machine',
  )) as { token?: unknown; expire?: unknown } | null;
  if (typeof r?.token !== 'string') throw new Error('CrowdSec did not give a sign-in token.');
  const exp = Date.parse(String(r.expire ?? ''));
  state.token = { jwt: r.token, until: Number.isFinite(exp) ? Math.min(exp - 60_000, Date.now() + 3_600_000) : Date.now() + 600_000 };
  return r.token;
}
const asMachine = async (l: Loaded) => ({ Authorization: `Bearer ${await machineToken(l)}`, 'content-type': 'application/json' });

/** Is this visitor banned? Answers from a five-second cache; when CrowdSec cannot be asked, follows the "when unreachable" choice (never for the local network). */
export async function banned(ip: string): Promise<boolean> {
  try {
    if (disabledByEnv()) return false;
    const l = await load();
    const c = active(l);
    ip = plainIp(ip ?? '');
    if (!c || !net.isIP(ip)) return false;
    const hit = state.cache.get(ip);
    if (hit && hit.until > Date.now()) return hit.ban;
    let ban: boolean;
    try {
      const d = await lapi(c, `/v1/decisions?ip=${encodeURIComponent(ip)}`, { headers: { 'X-Api-Key': l.bouncerKey! }, timeout: 1000 });
      ban = Array.isArray(d) && d.some((x) => x?.type === 'ban');
    } catch {
      // Not cached: the next request asks again. The local network is spared so it can fix things.
      return c.failure === 'ban' && !isLocal(ip);
    }
    if (state.cache.size >= 10_000) state.cache.delete(state.cache.keys().next().value!);
    state.cache.set(ip, { ban, until: Date.now() + 5000 });
    return ban;
  } catch {
    return false;
  }
}

export interface CrowdsecDecision {
  id: number;
  value: string;
  scope: string;
  type: string;
  origin: string;
  scenario: string;
  duration: string;
}

/** The bans now in force, apart from community blocklists (counted, not listed). */
export async function listDecisions(): Promise<{ items: CrowdsecDecision[]; community: number }> {
  const l = await load();
  if (!l.cfg.lapiUrl || !l.bouncerKey) throw new Error('Add the Local API address and the bouncer key first.');
  const d = await lapi(l.cfg, '/v1/decisions', { headers: { 'X-Api-Key': l.bouncerKey } });
  const all = (Array.isArray(d) ? d : []).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object');
  const mine = all.filter((x) => !COMMUNITY.has(String(x.origin)));
  const items = mine.slice(0, 1000).map(
    (x): CrowdsecDecision => ({
      id: Number(x.id),
      value: String(x.value ?? ''),
      scope: String(x.scope ?? ''),
      type: String(x.type ?? ''),
      origin: String(x.origin ?? ''),
      scenario: String(x.scenario ?? ''),
      duration: String(x.duration ?? ''),
    }),
  );
  return { items, community: all.length - mine.length };
}

/** Ban an address or range, as `cscli decisions add` does: one alert carrying one decision. */
export async function addBan(t: { scope: 'Ip' | 'Range'; value: string }, duration: string, reason: string, origin = 'cscli'): Promise<void> {
  const l = await load();
  if (!l.cfg.lapiUrl) throw new Error('Add the Local API address first.');
  const now = new Date().toISOString();
  const alert = {
    scenario: reason,
    scenario_hash: '',
    scenario_version: '',
    message: reason,
    events_count: 1,
    start_at: now,
    stop_at: now,
    capacity: 0,
    leakspeed: '0',
    simulated: false,
    events: [],
    source: { scope: t.scope, value: t.value, ...(t.scope === 'Ip' ? { ip: t.value } : { range: t.value }) },
    decisions: [{ duration, type: 'ban', scope: t.scope, value: t.value, origin, scenario: reason }],
  };
  await lapi(l.cfg, '/v1/alerts', { method: 'POST', headers: await asMachine(l), body: JSON.stringify([alert]) }, 'machine');
  state.cache.clear();
}

export async function removeBan(id: number): Promise<void> {
  const l = await load();
  if (!l.cfg.lapiUrl) throw new Error('Add the Local API address first.');
  await lapi(l.cfg, `/v1/decisions/${id}`, { method: 'DELETE', headers: await asMachine(l) }, 'machine');
  state.cache.clear();
}

/** For the admin page's Test: '' when each credential works, else the reason. The machine is only tried when one is saved. */
export async function test(): Promise<{ bouncer: string; machine: string | null }> {
  forget();
  const l = await load();
  if (!l.cfg.lapiUrl || !l.bouncerKey) return { bouncer: 'Add the Local API address and the bouncer key first.', machine: null };
  const why = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      return '';
    } catch (e) {
      return (e as Error).message;
    }
  };
  return {
    bouncer: await why(() => lapi(l.cfg, '/v1/decisions?ip=127.0.0.1', { headers: { 'X-Api-Key': l.bouncerKey! }, timeout: 3000 })),
    machine: l.cfg.machineId || l.machinePassword ? await why(() => machineToken(l)) : null,
  };
}

/** What went wrong, for the log. A rate-limit hit counts at most once a minute, so one burst of requests is not five failures. */
export type FailureKind = 'invite_code' | 'friend_code' | 'lobby_code' | 'api_key' | 'captcha' | 'rate_limited';

/**
 * Something that a guesser or a flood would do went wrong from this address. After REPORT_AFTER of them within
 * REPORT_WINDOW_MS the address is banned in CrowdSec for REPORT_BAN (as a machine, so it needs one). Addresses on this
 * network are never reported: behind a proxy QueueUp cannot see past, every visitor would seem to come from it, and
 * banning it would lock everyone out. Never throws and never waits: it must not slow or break the request that failed.
 */
export function reportFailure(ip: string, kind: FailureKind): void {
  void (async () => {
    if (disabledByEnv()) return;
    const l = await load();
    const c = active(l);
    ip = plainIp(ip ?? '');
    if (!c || !c.report || !hasMachine(l) || !net.isIP(ip) || isLocal(ip)) return;
    const now = Date.now();
    for (const [k, v] of state.fails) if (v.until < now) state.fails.delete(k);
    if (state.fails.size >= 10_000) return;
    const f = state.fails.get(ip) ?? { n: 0, until: now + REPORT_WINDOW_MS, lastKind: '', lastAt: 0 };
    if (kind === 'rate_limited' && f.lastKind === kind && now - f.lastAt < 60_000) return;
    f.n++;
    f.lastKind = kind;
    f.lastAt = now;
    state.fails.set(ip, f);
    if (f.n < REPORT_AFTER) return;
    state.fails.delete(ip);
    await addBan({ scope: 'Ip', value: ip }, REPORT_BAN, REPORT_SCENARIO, 'crowdsec');
    console.log(`CrowdSec: banned ${ip} for ${REPORT_BAN} after ${REPORT_AFTER} failures (last: ${kind}).`);
  })().catch((e) => console.warn(`CrowdSec: could not report ${ip}: ${(e as Error).message}`));
}

/** For tests: start from nothing. */
export function resetCrowdsecForTests(): void {
  forget();
  state.fails.clear();
}
