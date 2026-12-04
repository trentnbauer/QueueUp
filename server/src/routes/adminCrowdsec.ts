import type { FastifyInstance, FastifyRequest } from 'fastify';
import { CROWDSEC_BAN_DURATIONS, type AdminCrowdsecSettings, type CrowdsecDecisionsResponse, type CrowdsecTestResult } from '@queueup/shared';
import { HttpError } from '../util/httpError.js';
import { requireSuperAdmin } from '../services/adminAccess.js';
import { logAdminAction } from '../services/adminAuditLog.js';
import { addBan, covers, disabledByEnv, listDecisions, loadCrowdsec, plainIp, removeBan, saveCrowdsec, setKeys, target, test } from '../services/crowdsec.js';

/** Administrator page, CrowdSec: block the addresses it has banned, and manage those bans. Super administrators only, like
 * the integration keys: it decides who can reach the server at all. The bouncer key and machine password are write-only. */

const limit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

/** Linear, not a regex: a regex here is slow on a long run of slashes. */
function noTrailingSlash(u: string): string {
  let e = u.length;
  while (e && u[e - 1] === '/') e--;
  return u.slice(0, e);
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'CrowdSec could not be reached.');

async function settings(request: FastifyRequest): Promise<AdminCrowdsecSettings> {
  const { enabled, lapiUrl, machineId, failure, report, hasKey, hasMachinePassword } = await loadCrowdsec();
  return { enabled, lapiUrl, machineId, failure, report, hasKey, hasMachinePassword, disabledByEnv: disabledByEnv(), yourIp: plainIp(request.ip) };
}

export default async function adminCrowdsecRoutes(app: FastifyInstance) {
  app.get('/api/admin/crowdsec', limit, async (request): Promise<AdminCrowdsecSettings> => {
    await requireSuperAdmin(await request.requireAuth());
    return settings(request);
  });

  app.put<{ Body: Record<string, unknown> }>('/api/admin/crowdsec', limit, async (request): Promise<AdminCrowdsecSettings> => {
    const actorId = await request.requireAuth();
    const actor = await requireSuperAdmin(actorId);
    const b = request.body ?? {};
    for (const k of ['lapiUrl', 'machineId', 'key', 'machinePassword']) {
      if (b[k] !== undefined && typeof b[k] !== 'string') throw new HttpError(400, 'Those settings must be text.');
    }
    for (const k of ['enabled', 'report']) {
      if (b[k] !== undefined && typeof b[k] !== 'boolean') throw new HttpError(400, `${k} is true or false.`);
    }
    if (b.failure !== undefined && b.failure !== 'pass' && b.failure !== 'ban') throw new HttpError(400, 'Choose pass or ban.');
    const cur = await loadCrowdsec();
    const next = {
      enabled: typeof b.enabled === 'boolean' ? b.enabled : cur.enabled,
      report: typeof b.report === 'boolean' ? b.report : cur.report,
      lapiUrl: typeof b.lapiUrl === 'string' ? noTrailingSlash(b.lapiUrl.trim()) : cur.lapiUrl,
      machineId: typeof b.machineId === 'string' ? b.machineId.trim().slice(0, 200) : cur.machineId,
      failure: b.failure === 'pass' || b.failure === 'ban' ? b.failure : cur.failure,
    };
    if (next.lapiUrl && (next.lapiUrl.length > 500 || !/^https?:\/\/[^\s/?#]+$/i.test(next.lapiUrl))) {
      throw new HttpError(400, 'The Local API address is a full address with no path, like http://crowdsec:8080.');
    }
    const key = typeof b.key === 'string' ? b.key : undefined;
    if (next.enabled && (!next.lapiUrl || !(cur.hasKey || key?.trim()))) throw new HttpError(400, 'Enter the Local API address and the bouncer key first.');
    await setKeys(actorId, key, typeof b.machinePassword === 'string' ? b.machinePassword : undefined);
    await saveCrowdsec(next, actorId);
    app.log.warn({ adminAction: 'crowdsec.update', actorId }, `Admin ${actorId} changed the CrowdSec settings`);
    await logAdminAction({ actorId, actorLabel: actor.email, action: 'crowdsec.update', targetLabel: next.enabled ? 'CrowdSec on' : 'CrowdSec off' });
    return settings(request);
  });

  app.post('/api/admin/crowdsec/test', limit, async (request): Promise<CrowdsecTestResult> => {
    await requireSuperAdmin(await request.requireAuth());
    return test();
  });

  app.get('/api/admin/crowdsec/decisions', limit, async (request): Promise<CrowdsecDecisionsResponse> => {
    await requireSuperAdmin(await request.requireAuth());
    try {
      return await listDecisions();
    } catch (e) {
      throw new HttpError(400, message(e));
    }
  });

  app.post<{ Body: Record<string, unknown> }>('/api/admin/crowdsec/decisions', limit, async (request) => {
    const actorId = await request.requireAuth();
    const actor = await requireSuperAdmin(actorId);
    const b = request.body ?? {};
    const t = target(b.value);
    if (!t) throw new HttpError(400, 'Enter an IP address, or a range such as 203.0.113.0/24.');
    if (!(CROWDSEC_BAN_DURATIONS as readonly unknown[]).includes(b.duration)) throw new HttpError(400, 'Choose how long the ban lasts.');
    if (covers(t, request.ip)) throw new HttpError(400, 'That would block you: it covers the address you are using now.');
    const reason = typeof b.reason === 'string' && b.reason.trim() ? b.reason.trim().slice(0, 200) : `Blocked in QueueUp by ${actor.displayName || 'an administrator'}`;
    try {
      await addBan(t, String(b.duration), reason);
    } catch (e) {
      throw new HttpError(400, message(e));
    }
    await logAdminAction({ actorId, actorLabel: actor.email, action: 'crowdsec.ban', targetLabel: `${t.value} for ${String(b.duration)}` });
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/admin/crowdsec/decisions/:id', limit, async (request) => {
    const actorId = await request.requireAuth();
    const actor = await requireSuperAdmin(actorId);
    const id = Number(request.params.id);
    if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'No such ban.');
    try {
      await removeBan(id);
    } catch (e) {
      throw new HttpError(400, message(e));
    }
    await logAdminAction({ actorId, actorLabel: actor.email, action: 'crowdsec.unban', targetLabel: `decision ${id}` });
    return { ok: true };
  });
}
