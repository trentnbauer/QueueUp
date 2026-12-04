import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// app_settings in memory, and an env with just the secret the stored keys are encrypted with.
const settings = new Map<string, string>();
vi.mock('../db/client.js', () => ({
  prisma: {
    appSetting: {
      findUnique: vi.fn(async ({ where }: { where: { key: string } }) => (settings.has(where.key) ? { key: where.key, value: settings.get(where.key) } : null)),
      upsert: vi.fn(async ({ where, create }: { where: { key: string }; create: { value: string } }) => {
        settings.set(where.key, create.value);
      }),
    },
  },
}));
vi.mock('../config/env.js', () => ({ env: { SESSION_SECRET: ['test', 'session', 'secret', 'long', 'enough'].join('-') } }));

import { addBan, banned, covers, listDecisions, removeBan, REPORT_AFTER, reportFailure, resetCrowdsecForTests, saveCrowdsec, setKeys, target, test as testCrowdsec, type CrowdsecCfg } from './crowdsec.js';

/** CrowdSec, against a stand-in for its Local API that keeps decisions the way the real one answers them. */
const KEY = ['bouncer', 'key'].join('-');
const PASS = ['machine', 'pw'].join('-');
const JWT = ['signed', 'token'].join('.');
type D = { id: number; origin: string; type: string; scope: string; value: string; duration: string; scenario: string };
let srv: http.Server;
let url = '';
let decisions: D[] = [];
let down = false;
let nextId = 1;
const PUBLIC = '203.0.113.9';

beforeAll(async () => {
  srv = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      const u = new URL(req.url!, 'http://x');
      const send = (code: number, v: unknown) => {
        res.statusCode = code;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(v));
      };
      if (down) return send(503, { message: 'down' });
      const bouncer = req.headers['x-api-key'] === KEY;
      const machine = req.headers.authorization === `Bearer ${JWT}`;
      if (req.method === 'GET' && u.pathname === '/v1/decisions') {
        if (!bouncer) return send(403, { message: 'access forbidden' });
        const ip = u.searchParams.get('ip');
        const hit = ip ? decisions.filter((d) => d.value === ip) : decisions;
        return send(200, hit.length ? hit : null); // the real Local API answers null, not [], when there is nothing
      }
      if (req.method === 'POST' && u.pathname === '/v1/watchers/login') {
        const j = JSON.parse(b) as { machine_id: string; password: string };
        return j.machine_id === 'queueup' && j.password === PASS
          ? send(200, { code: 200, expire: new Date(Date.now() + 3600_000).toISOString(), token: JWT })
          : send(401, { code: 401, message: 'incorrect Username or Password' });
      }
      if (!machine) return send(401, { message: 'token required' });
      if (req.method === 'POST' && u.pathname === '/v1/alerts') {
        for (const a of JSON.parse(b) as { decisions: Omit<D, 'id'>[] }[]) for (const d of a.decisions) decisions.push({ id: nextId++, ...d });
        return send(201, ['1']);
      }
      const del = /^\/v1\/decisions\/(\d+)$/.exec(u.pathname);
      if (req.method === 'DELETE' && del) {
        decisions = decisions.filter((d) => d.id !== Number(del[1]));
        return send(200, { nbDeleted: '1' });
      }
      send(404, { message: 'not found' });
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
});
afterAll(() => srv.close());

async function configure(cfg: Partial<CrowdsecCfg> = {}, keys: { key?: string; machine?: string } = { key: KEY, machine: PASS }) {
  await setKeys('admin', keys.key, keys.machine);
  await saveCrowdsec({ enabled: true, lapiUrl: url, machineId: 'queueup', failure: 'pass', report: true, ...cfg }, 'admin');
}
const waitFor = async (ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
};

beforeEach(() => {
  settings.clear();
  decisions = [];
  down = false;
  resetCrowdsecForTests();
});
afterEach(() => {
  delete process.env.CROWDSEC_DISABLE;
});

describe('addresses', () => {
  it('reads addresses and ranges, and knows which cover an address', () => {
    expect(target(' 203.0.113.9 ')).toEqual({ scope: 'Ip', value: '203.0.113.9' });
    expect(target('203.0.113.0/24')).toEqual({ scope: 'Range', value: '203.0.113.0/24' });
    expect(target('2001:db8::/32')).toEqual({ scope: 'Range', value: '2001:db8::/32' });
    for (const bad of ['', 'example.com', '1.2.3.4/33', '1.2.3.4/x', '1.2.3.4/8/8', 7, null]) expect(target(bad)).toBeNull();
    expect(covers(target('203.0.113.0/24')!, '::ffff:203.0.113.7')).toBe(true);
    expect(covers(target('203.0.113.0/24')!, '203.0.114.7')).toBe(false);
    expect(covers(target('2001:db8::/32')!, '203.0.113.7')).toBe(false);
    expect(covers(target('203.0.113.9')!, '203.0.113.9')).toBe(true);
  });
});

describe('blocking', () => {
  it('lets everyone in until it is switched on', async () => {
    decisions.push({ id: nextId++, origin: 'cscli', type: 'ban', scope: 'Ip', value: PUBLIC, duration: '1h', scenario: 'x' });
    expect(await banned(PUBLIC)).toBe(false);
    await configure({ enabled: false });
    expect(await banned(PUBLIC)).toBe(false);
  });

  it('blocks a banned address, and only that one', async () => {
    await configure();
    decisions.push({ id: nextId++, origin: 'cscli', type: 'ban', scope: 'Ip', value: PUBLIC, duration: '1h', scenario: 'x' });
    expect(await banned(`::ffff:${PUBLIC}`)).toBe(true);
    expect(await banned('198.51.100.1')).toBe(false);
    expect(await banned('not an address')).toBe(false);
  });

  it('keeps the encrypted keys out of the stored settings', async () => {
    await configure();
    expect([...settings.values()].join(' ')).not.toContain(KEY);
    expect([...settings.values()].join(' ')).not.toContain(PASS);
  });

  it('lets people in while CrowdSec is down, unless told to block everyone (but never the local network)', async () => {
    await configure();
    down = true;
    expect(await banned(PUBLIC)).toBe(false);
    await configure({ failure: 'ban' });
    down = true;
    expect(await banned(PUBLIC)).toBe(true);
    expect(await banned('192.168.1.20')).toBe(false);
  });

  it('CROWDSEC_DISABLE=true switches it off whatever is saved', async () => {
    await configure({ failure: 'ban' });
    down = true;
    process.env.CROWDSEC_DISABLE = 'true';
    expect(await banned(PUBLIC)).toBe(false);
  });
});

describe('reporting', () => {
  it(`bans an address after ${REPORT_AFTER} failures, and never one on the local network`, async () => {
    await configure();
    for (let i = 0; i < REPORT_AFTER - 1; i++) reportFailure(PUBLIC, 'invite_code');
    await new Promise((r) => setTimeout(r, 50));
    expect(decisions).toHaveLength(0);
    reportFailure(PUBLIC, 'api_key');
    await waitFor(() => decisions.length > 0);
    expect(decisions).toMatchObject([{ value: PUBLIC, type: 'ban', origin: 'crowdsec', duration: '4h' }]);
    for (let i = 0; i < REPORT_AFTER + 2; i++) reportFailure('10.0.0.5', 'friend_code');
    await new Promise((r) => setTimeout(r, 50));
    expect(decisions).toHaveLength(1);
  });

  it('counts a run of rate-limited requests once a minute, not once each', async () => {
    await configure();
    for (let i = 0; i < REPORT_AFTER * 3; i++) reportFailure(PUBLIC, 'rate_limited');
    await new Promise((r) => setTimeout(r, 50));
    expect(decisions).toHaveLength(0);
  });

  it('reports nothing without a machine, or with reporting off', async () => {
    await configure({ report: false });
    for (let i = 0; i < REPORT_AFTER; i++) reportFailure(PUBLIC, 'lobby_code');
    resetCrowdsecForTests();
    settings.clear();
    await configure({}, { key: KEY });
    for (let i = 0; i < REPORT_AFTER; i++) reportFailure(PUBLIC, 'lobby_code');
    await new Promise((r) => setTimeout(r, 50));
    expect(decisions).toHaveLength(0);
  });
});

describe('managing bans', () => {
  it('adds, lists and removes, counting community bans without listing them', async () => {
    await configure();
    decisions.push({ id: nextId++, origin: 'CAPI', type: 'ban', scope: 'Ip', value: '198.51.100.7', duration: '24h', scenario: 'community' });
    await addBan({ scope: 'Range', value: '203.0.113.0/24' }, '1h', 'testing');
    const listed = await listDecisions();
    expect(listed.community).toBe(1);
    expect(listed.items).toMatchObject([{ value: '203.0.113.0/24', scope: 'Range', origin: 'cscli', scenario: 'testing' }]);
    await removeBan(listed.items[0].id);
    expect((await listDecisions()).items).toEqual([]);
  });

  it('says which credential is wrong', async () => {
    expect((await testCrowdsec()).bouncer).toMatch(/first/);
    await configure({}, { key: 'wrong', machine: 'wrong' });
    const r = await testCrowdsec();
    expect(r.bouncer).toMatch(/bouncer key/);
    expect(r.machine).toMatch(/machine ID and password/);
    await configure();
    expect(await testCrowdsec()).toEqual({ bouncer: '', machine: '' });
  });

  it('cannot add a ban without a machine', async () => {
    await configure({}, { key: KEY });
    await expect(addBan({ scope: 'Ip', value: PUBLIC }, '1h', 'x')).rejects.toThrow(/machine/);
  });
});
