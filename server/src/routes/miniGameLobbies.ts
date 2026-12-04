import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  MINIGAME_LOBBY_MAX_PLAYERS,
  MINIGAME_LOBBY_VISIBILITIES,
  formatLobbyCode,
  parseLobbyCode,
  type CreateMiniGameLobbyRequest,
  type JoinMiniGameLobbyRequest,
  type MiniGameLobbiesResponse,
  GUEST_NAME_MAX,
  GUEST_NAME_MIN,
  type GuestJoinRequest,
  type GuestJoinResponse,
  type MiniGameLobbyDto,
  type PublicMiniGameLobbiesResponse,
} from '@queueup/shared';
import { env } from '../config/env.js';
import { prisma } from '../db/client.js';
import { HttpError } from '../util/httpError.js';
import { assertTextAllowed } from '../services/displayNames.js';
import { guestColor, guestNames, guestPlayAllowed, isGuestId, newGuestToken, verifyGuestToken } from '../services/guestLobby.js';
import { getTurnstileConfig, verifyTurnstileToken } from '../services/turnstile.js';
import { isBlockedEitherWay } from '../services/blocks.js';
import { areFriends } from '../services/friendships.js';
import { isLobbyGameId } from '../services/miniGameScores.js';
import { lobbyKey, mayOpenLobby, openLobbies, type OpenLobby } from '../services/openLobbies.js';
import { spinLobbyHub } from '../services/spinLobbyInstance.js';
import { reportFailure } from '../services/crowdsec.js';

/** Lobbies anyone can open from the Mini games page (no room needed): public, friends only or by invite
 * code. They run in the same hub as a room's lobby (services/spinLobbyHub.ts) under `lobby:<id>`, stay open
 * until the last person leaves, and every run counts toward high scores. */
const appOrigin = new URL(env.APP_BASE_URL).origin;
const userByRequest = new WeakMap<FastifyRequest, string>();

async function relation(lobby: OpenLobby, userId: string) {
  if (userId === lobby.hostId) return { friend: true, blocked: false };
  const [friend, blocked] = await Promise.all([areFriends(userId, lobby.hostId), isBlockedEitherWay(userId, lobby.hostId)]);
  return { friend, blocked };
}

async function toDto(lobby: OpenLobby, viewerId: string): Promise<MiniGameLobbyDto> {
  const ids = spinLobbyHub.presentIds(lobbyKey(lobby.id));
  const userIds = ids.filter((id) => !isGuestId(id));
  const users = userIds.length ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, displayName: true, avatarColor: true, avatarUrl: true } }) : [];
  const mine = lobby.hostId === viewerId;
  return {
    id: lobby.id,
    visibility: lobby.visibility,
    game: lobby.game,
    timeLimit: lobby.timeLimit,
    solo: lobby.solo,
    hostId: lobby.hostId,
    mine,
    code: mine && lobby.code ? formatLobbyCode(lobby.code) : null,
    // In the order they arrived.
    players: ids.flatMap((id) => {
      if (!isGuestId(id)) return users.filter((u) => u.id === id);
      const name = guestNames.get(id) ?? 'Guest';
      return [{ id, displayName: name, avatarColor: guestColor(name), avatarUrl: null, guest: true }];
    }),
  };
}

/** The lobby, if this person may open it. 404 for anything they may not see, so a code lobby's id leaks nothing. */
async function openableLobby(id: string, userId: string): Promise<OpenLobby> {
  const lobby = openLobbies.get(id);
  if (!lobby || !mayOpenLobby(lobby, userId, await relation(lobby, userId))) throw new HttpError(404, 'That lobby is closed');
  return lobby;
}

export default async function miniGameLobbyRoutes(app: FastifyInstance) {
  app.get('/api/minigames/lobbies', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (request): Promise<MiniGameLobbiesResponse> => {
    const userId = await request.requireAuth();
    openLobbies.purge((id) => spinLobbyHub.hasMembers(lobbyKey(id)));
    const lobbies: MiniGameLobbyDto[] = [];
    for (const lobby of openLobbies.all()) {
      if (lobby.solo) continue; // a practice lobby is nobody's business but its player's
      const mine = lobby.hostId === userId;
      // A lobby with nobody in it yet is not worth showing others, and an invite-code one is only shown to its host.
      if (!mine && (lobby.visibility === 'code' || !spinLobbyHub.hasMembers(lobbyKey(lobby.id)))) continue;
      if (!mayOpenLobby(lobby, userId, await relation(lobby, userId))) continue;
      lobbies.push(await toDto(lobby, userId));
    }
    return { lobbies };
  });

  app.get<{ Params: { id: string } }>('/api/minigames/lobbies/:id', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (request) => {
    const userId = await request.requireAuth();
    return toDto(await openableLobby(request.params.id, userId), userId);
  });

  app.post<{ Body: CreateMiniGameLobbyRequest }>('/api/minigames/lobbies', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request) => {
    const userId = await request.requireAuth();
    const { visibility, game, timeLimit, solo } = request.body ?? ({} as Partial<CreateMiniGameLobbyRequest>);
    if (!MINIGAME_LOBBY_VISIBILITIES.includes(visibility as never)) throw new HttpError(400, 'Unknown visibility');
    if (game !== null && !isLobbyGameId(game)) throw new HttpError(400, 'Unknown game');
    if (solo === true && !game) throw new HttpError(400, 'A practice lobby needs a game');
    openLobbies.purge((id) => spinLobbyHub.hasMembers(lobbyKey(id)));
    const made = openLobbies.create(userId, visibility, game ?? null, timeLimit === true, solo === true);
    if (!made) throw new HttpError(503, 'Too many lobbies are open. Try again in a moment.');
    // Starting a new lobby closes the one they were hosting (a practice lobby replaces only their last practice lobby).
    if (made.replaced) spinLobbyHub.closeRoom(lobbyKey(made.replaced.id));
    return toDto(made.lobby, userId);
  });

  app.post<{ Body: JoinMiniGameLobbyRequest }>(
    '/api/minigames/lobbies/join',
    // Codes are 6 characters, so guessing one has to be slow.
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request) => {
      const userId = await request.requireAuth();
      const code = parseLobbyCode(typeof request.body?.code === 'string' ? request.body.code : '');
      const lobby = code ? openLobbies.byCode(code) : undefined;
      if (!lobby) reportFailure(request.ip, 'lobby_code');
      if (!lobby || (await relation(lobby, userId)).blocked || !spinLobbyHub.hasMembers(lobbyKey(lobby.id))) throw new HttpError(404, 'That code is not an open lobby');
      lobby.allowed.add(userId);
      return toDto(lobby, userId);
    },
  );

  app.delete<{ Params: { id: string } }>('/api/minigames/lobbies/:id', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const userId = await request.requireAuth();
    const lobby = openLobbies.get(request.params.id);
    if (!lobby || lobby.hostId !== userId) throw new HttpError(404, 'That lobby is closed');
    openLobbies.close(lobby.id);
    spinLobbyHub.closeRoom(lobbyKey(lobby.id));
    return reply.code(204).send();
  });

  // Guests: people without an account who join a public (or invite-code) lobby by name. Nothing about them is stored.
  app.get('/api/minigames/public-lobbies', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (): Promise<PublicMiniGameLobbiesResponse> => {
    if (!guestPlayAllowed()) throw new HttpError(403, 'Guest play is off on this server');
    openLobbies.purge((id) => spinLobbyHub.hasMembers(lobbyKey(id)));
    const lobbies: PublicMiniGameLobbiesResponse['lobbies'] = [];
    for (const lobby of openLobbies.all()) {
      const key = lobbyKey(lobby.id);
      if (lobby.solo || lobby.visibility !== 'public' || !spinLobbyHub.hasMembers(key)) continue;
      const dto = await toDto(lobby, '');
      if (dto.players.length >= MINIGAME_LOBBY_MAX_PLAYERS) continue;
      const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;
      const host = dto.players.find((p) => p.id === lobby.hostId);
      lobbies.push({
        id: lobby.id,
        game: lobby.game,
        hostName: first(host?.displayName ?? dto.players[0]?.displayName ?? ''),
        players: dto.players.slice(0, 5).map((p) => ({ name: first(p.displayName), avatarColor: p.avatarColor })),
        count: dto.players.length,
      });
    }
    return { lobbies };
  });

  // `ref` is a public lobby's id or an invite code.
  app.post<{ Params: { ref: string }; Body: GuestJoinRequest }>(
    '/api/minigames/lobbies/:ref/guest-join',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request): Promise<GuestJoinResponse> => {
      if (!guestPlayAllowed()) throw new HttpError(403, 'Guest play is off on this server');
      const body = request.body ?? ({} as Partial<GuestJoinRequest>);
      const displayName = typeof body.displayName === 'string' ? body.displayName.trim().replace(/\s+/g, ' ') : '';
      if (displayName.length < GUEST_NAME_MIN || displayName.length > GUEST_NAME_MAX || /\p{C}/u.test(displayName)) throw new HttpError(400, `A name is ${GUEST_NAME_MIN} to ${GUEST_NAME_MAX} characters`);
      await assertTextAllowed(displayName, 'That name');
      const turnstile = await getTurnstileConfig();
      if (turnstile && !(await verifyTurnstileToken(turnstile.secretKey, typeof body.captcha === 'string' ? body.captcha : undefined, request.ip))) {
        reportFailure(request.ip, 'captcha');
        throw new HttpError(403, 'Captcha failed');
      }
      const code = parseLobbyCode(request.params.ref);
      const lobby = openLobbies.get(request.params.ref) ?? (code ? openLobbies.byCode(code) : undefined);
      const open = !!lobby && !lobby.solo && (lobby.visibility === 'public' || lobby.code === code) && spinLobbyHub.hasMembers(lobbyKey(lobby.id));
      if (!lobby || !open) throw new HttpError(404, 'That lobby is closed');
      if (spinLobbyHub.presentIds(lobbyKey(lobby.id)).length >= MINIGAME_LOBBY_MAX_PLAYERS) throw new HttpError(409, 'That lobby is full');
      return { ...newGuestToken(lobby.id, displayName), lobbyId: lobby.id, displayName };
    },
  );

  // Who is in the lobby, for a guest (the token is the proof they are in it).
  app.get<{ Params: { id: string }; Querystring: { guest?: string } }>('/api/minigames/lobbies/:id/guest-info', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (request) => {
    const lobby = openLobbies.get(request.params.id);
    if (!lobby || !guestPlayAllowed() || !verifyGuestToken(request.query.guest, lobby.id)) throw new HttpError(404, 'That lobby is closed');
    return toDto(lobby, '');
  });

  // The live connection: the same messages as a room's lobby (see routes/spinLobby.ts).
  app.get<{ Params: { id: string }; Querystring: { guest?: string } }>(
    '/api/minigames/lobbies/:id/lobby',
    {
      websocket: true,
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      onRequest: async (request) => {
        // Browsers do not apply the same-origin policy to WebSockets: the page must be ours.
        if (request.headers.origin !== appOrigin) throw new HttpError(403, 'Cross-origin request refused');
        const key = lobbyKey(request.params.id);
        const guest = request.query.guest ? verifyGuestToken(request.query.guest, request.params.id) : null;
        if (request.query.guest && (!guest || !guestPlayAllowed() || !openLobbies.get(request.params.id))) throw new HttpError(404, 'That lobby is closed');
        const userId = guest?.guestId ?? (await request.requireAuth());
        if (!guest) await openableLobby(request.params.id, userId);
        if (!spinLobbyHub.isPresent(key, userId) && spinLobbyHub.presentIds(key).length >= MINIGAME_LOBBY_MAX_PLAYERS) throw new HttpError(409, 'That lobby is full');
        userByRequest.set(request, userId);
      },
    },
    (socket, request) => {
      const userId = userByRequest.get(request);
      const lobby = openLobbies.get(request.params.id);
      if (!userId || !lobby) {
        socket.close(1008, 'Not available');
        return;
      }
      const key = lobbyKey(lobby.id);
      // The guest's name is kept only once they are really connected (and dropped when they leave): saved earlier, a connection refused after it (a full lobby) would leave it behind.
      const guest = isGuestId(userId) ? verifyGuestToken(request.query.guest, lobby.id) : null;
      if (guest) guestNames.set(userId, guest.name);
      spinLobbyHub.connect(key, userId, socket, { game: lobby.game, timeLimit: lobby.timeLimit, solo: lobby.solo });
      socket.on('message', (data: Buffer | string) => spinLobbyHub.message(key, socket, data.toString()));
      const left = () => {
        spinLobbyHub.disconnect(key, socket);
        if (isGuestId(userId) && !spinLobbyHub.isPresent(key, userId)) guestNames.delete(userId);
      };
      socket.on('close', left);
      socket.on('error', left);
    },
  );
}
