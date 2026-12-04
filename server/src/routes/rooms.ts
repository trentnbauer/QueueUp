import { assertTextAllowed } from '../services/displayNames.js';
import { env } from '../config/env.js';
import { encryptWebhookUrl, readWebhookUrl } from '../services/roomWebhook.js';
import type { FastifyInstance } from 'fastify';
import { Prisma } from '@prisma/client';
import { prisma } from '../db/client.js';
import { toUserDto, userDtoSelect } from '../util/dto.js';
import { HttpError } from '../util/httpError.js';
import { requireElevated, requireCanInvite, requireMembership, generateUniqueInviteCode, getRoom, adminManagedRoomIds, adminManageKey } from '../services/roomAccess.js';
import { redis } from '../services/redisClient.js';
import { spinLobbyHub } from '../services/spinLobbyInstance.js';
import { logAdminAction } from '../services/adminAuditLog.js';
import { requireSuperAdmin } from '../services/adminAccess.js';
import { notifyRoom, notifyRoomMembersDirect } from '../services/notifications.js';
import { unlockBadges, unlockFeatureBadges } from '../services/badges.js';
import { DISCORD_WEBHOOK_URL, logRoomActivity, getRoomActivityPage, encodeActivityCursor, decodeActivityCursor } from '../services/roomActivity.js';
import type {
  CreateRoomRequest,
  DeletedRoomSummary,
  JoinRoomRequest,
  PublicRoomSummary,
  Room,
  RoomActivityPage,
  RoomMember,
  RoomPlatform,
  RoomDiscordEvents,
  RoomRole,
  SpinWheelTheme,
  RoomInvitePermission,
  UpdateRoomRequest,
} from '@queueup/shared';
import { areFriends, friendIdsOf } from '../services/friendships.js';
import { blockedIdsOf, isBlockedEitherWay } from '../services/blocks.js';
import { DISCORD_EVENT_KEYS, normalizeSpinTheme, resolveDiscordEvents, ROOM_PLATFORM_LABELS, SPIN_WHEEL_THEMES, type SpinDefaults } from '@queueup/shared';
import { parseSpinFilters } from '../services/spinFilters.js';
import { recentlyDeletedRooms, restoreRoom, ROOM_RETENTION_DAYS, softDeleteRoom, toDeletedRoomSummary, wasRoomMaster } from '../services/roomDeletion.js';
import { reportFailure } from '../services/crowdsec.js';

/** #rrggbb - the only colour format a room accent may take (it ends up in inline styles). */
const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;
/** The name is copied into every member's notifications and activity, and into Discord posts. */
const MAX_ROOM_NAME_LENGTH = 100;
const MAX_ROOM_SHORT_NAME_LENGTH = 4;
const ROOM_PLATFORMS = Object.keys(ROOM_PLATFORM_LABELS) as RoomPlatform[];
const ROOM_ROLES: RoomRole[] = ['room_master', 'moderator', 'member'];

/** The stored spin defaults, keeping only valid values. */
function toSpinDefaults(raw: unknown): SpinDefaults {
  const f = parseSpinFilters(raw);
  return {
    ...(f.maxTtb && { maxTtb: f.maxTtb }),
    ...(f.minScore && { minScore: f.minScore }),
    ...(f.everyoneOwns && { everyoneOwns: true }),
  };
}

const DISCORD_INVITE_URL = /^https:\/\/(discord\.gg|(www\.)?discord(app)?\.com\/invite)\/[\w-]+\/?$/;

function toRoomDto(
  room: {
    id: string;
    name: string;
    platform: RoomPlatform | null;
    accentColor: string;
    shortName: string | null;
    createdBy: string;
    createdAt: Date;
    discordWebhookUrl: string | null;
    discordInviteUrl: string | null;
    spinOwnershipMaxPrice: number;
    spinWheelTheme: string;
    spinDefaults: unknown;
    isPublic: boolean;
    requireGameApproval: boolean;
    typicalSessionHours: number | null;
    invitePermission: RoomInvitePermission;
    discordEvents: unknown;
  },
  role: Room['myRole'],
  inviteCode: string,
): Room {
  return {
    id: room.id,
    name: room.name,
    platform: room.platform,
    accentColor: room.accentColor,
    shortName: room.shortName,
    createdBy: room.createdBy,
    createdAt: room.createdAt.toISOString(),
    myRole: role,
    // The invite code is the room's access secret, so only people allowed to invite get it.
    inviteCode: role !== 'member' || room.invitePermission === 'members' ? inviteCode : '',
    // The webhook URL embeds Discord's own auth token (discord.com/api/webhooks/<id>/<token>) -
    // whoever has it can post to that channel as the webhook, so only the Room Master (who can
    // also change it) gets the real value; other members just don't see it at all. Stored
    // encrypted (see roomWebhook.ts).
    discordWebhookUrl: role === 'room_master' ? readWebhookUrl(room.discordWebhookUrl, env.SESSION_SECRET) : undefined,
    // An invite link is meant to be shared, so every member gets it (for the Join Discord button).
    discordInviteUrl: room.discordInviteUrl,
    spinOwnershipMaxPrice: room.spinOwnershipMaxPrice,
    spinWheelTheme: normalizeSpinTheme(room.spinWheelTheme),
    spinDefaults: toSpinDefaults(room.spinDefaults),
    isPublic: room.isPublic,
    requireGameApproval: room.requireGameApproval,
    typicalSessionHours: room.typicalSessionHours,
    invitePermission: room.invitePermission,
    discordEvents: role === 'room_master' ? resolveDiscordEvents(room.discordEvents) : undefined,
  };
}

/** Keeps only known event keys with boolean values from a client-supplied partial map. */
function pickDiscordEvents(input: unknown): Partial<RoomDiscordEvents> {
  const out: Partial<RoomDiscordEvents> = {};
  if (input && typeof input === 'object') {
    for (const key of DISCORD_EVENT_KEYS) {
      const v = (input as Record<string, unknown>)[key];
      if (typeof v === 'boolean') out[key] = v;
    }
  }
  return out;
}

export default async function roomRoutes(app: FastifyInstance) {
  app.get('/api/rooms', async (request) => {
    const userId = await request.requireAuth();
    const memberships = await prisma.roomMember.findMany({
      where: { userId },
      include: { room: true },
      orderBy: [{ sortOrder: { sort: 'asc', nulls: 'last' } }, { joinedAt: 'asc' }],
    });
    // Sidebar subtitle ("4 members · 9 queued") - two cheap grouped counts across every room the
    // caller is in, rather than a per-room query from the client.
    const roomIds = memberships.map((m) => m.roomId);
    const [memberCounts, queuedCounts] = roomIds.length
      ? await Promise.all([
          prisma.roomMember.groupBy({ by: ['roomId'], where: { roomId: { in: roomIds } }, _count: { _all: true } }),
          prisma.game.groupBy({
            by: ['roomId'],
            where: { roomId: { in: roomIds }, status: 'backlog', archivedAt: null },
            _count: { _all: true },
          }),
        ])
      : [[], []];
    const memberCountByRoom = new Map(memberCounts.map((r) => [r.roomId, r._count._all]));
    const queuedByRoom = new Map(queuedCounts.map((r) => [r.roomId as string, r._count._all]));
    const rooms: Room[] = memberships.map((m) => ({
      ...toRoomDto(m.room, m.role, m.room.inviteCode),
      memberCount: memberCountByRoom.get(m.roomId) ?? 0,
      queuedCount: queuedByRoom.get(m.roomId) ?? 0,
    }));
    // #792: rooms an administrator is managing without being a member, listed after their own.
    const managedIds = (await adminManagedRoomIds(userId)).filter((id) => !roomIds.includes(id));
    if (managedIds.length) {
      const managed = await prisma.room.findMany({ where: { id: { in: managedIds }, deletedAt: null }, include: { _count: { select: { members: true } } } });
      const [managedQueued, ttls] = await Promise.all([
        prisma.game.groupBy({
          by: ['roomId'],
          where: { roomId: { in: managed.map((r) => r.id) }, status: 'backlog', archivedAt: null },
          _count: { _all: true },
        }),
        Promise.all(managed.map((room) => redis.ttl(adminManageKey(userId, room.id)))),
      ]);
      const managedQueuedByRoom = new Map(managedQueued.map((r) => [r.roomId as string, r._count._all]));
      managed.forEach((room, i) => {
        rooms.push({
          ...toRoomDto(room, 'room_master', room.inviteCode),
          memberCount: room._count.members,
          queuedCount: managedQueuedByRoom.get(room.id) ?? 0,
          adminManagedUntil: new Date(Date.now() + Math.max(0, ttls[i]) * 1000).toISOString(),
        });
      });
    }
    return { rooms };
  });

  // Saves the caller's own sidebar order (it never affects what other members see): every room id
  // they're a member of, first to last. Ids they aren't a member of are ignored.
  app.put<{ Body: { roomIds?: unknown } }>('/api/rooms/order', async (request, reply) => {
    const userId = await request.requireAuth();
    const { roomIds } = request.body ?? {};
    if (!Array.isArray(roomIds) || roomIds.length > 500 || roomIds.some((id) => typeof id !== 'string')) {
      throw new HttpError(400, 'roomIds must be a list of room ids');
    }
    const ids = [...new Set(roomIds as string[])];
    await prisma.$transaction(
      ids.map((roomId, i) => prisma.roomMember.updateMany({ where: { userId, roomId }, data: { sortOrder: i } })),
    );
    reply.status(204);
  });

  app.post<{ Body: CreateRoomRequest }>('/api/rooms', async (request, reply) => {
    const userId = await request.requireAuth();
    const { name, platform, accentColor, isPublic } = request.body ?? {};
    if (typeof name !== 'string' || (accentColor != null && typeof accentColor !== 'string')) {
      throw new HttpError(400, 'Room name is required');
    }
    if (accentColor && !HEX_COLOUR.test(accentColor)) throw new HttpError(400, 'Room colour must be a hex colour like #8b5cf6');
    if (!name?.trim()) throw new HttpError(400, 'Room name is required');
    if (name.trim().length > MAX_ROOM_NAME_LENGTH) throw new HttpError(400, `Room name can be at most ${MAX_ROOM_NAME_LENGTH} characters`);
    await assertTextAllowed(name, 'That room name');
    // Issue #473: platform is optional - omitting it (or passing null) leaves the room unrestricted
    // ("any platform"), rather than forcing every room to lock to one console/PC up front.
    if (platform != null && !ROOM_PLATFORMS.includes(platform)) throw new HttpError(400, 'A valid platform is required');

    const inviteCode = await generateUniqueInviteCode();

    const room = await prisma.room.create({
      data: {
        name: name.trim(),
        platform: platform ?? null,
        accentColor: accentColor || '#8b5cf6',
        createdBy: userId,
        inviteCode,
        isPublic: Boolean(isPublic),
        members: { create: { userId, role: 'room_master' } },
      },
    });

    reply.status(201);
    const unlockedBadges = await unlockBadges(userId, ['first_room_created']);
    return { room: toRoomDto(room, 'room_master', room.inviteCode), unlockedBadges };
  });

  // Which room an invite link is for, so opening one asks "Join <room>?" instead of joining
  // straight away.
  app.get<{ Params: { code: string } }>('/api/rooms/invite/:code', { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } }, async (request) => {
    await request.requireAuth();
    const room = await prisma.room.findUnique({
      where: { inviteCode: String(request.params.code ?? '').trim() },
      select: { name: true, accentColor: true, deletedAt: true, _count: { select: { members: true } } },
    });
    if (!room || room.deletedAt) {
      reportFailure(request.ip, 'invite_code');
      throw new HttpError(404, 'This invite link is invalid or has expired');
    }
    return { room: { name: room.name, accentColor: room.accentColor, memberCount: room._count.members } };
  });

  app.post<{ Body: JoinRoomRequest }>(
    '/api/rooms/join',
    // Invite codes are the sole access-control secret for private rooms - a tight limit here
    // makes brute-forcing one impractical regardless of the global rate limit.
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request) => {
      const userId = await request.requireAuth();
      const { inviteCode } = request.body ?? {};
      if (typeof inviteCode !== 'string' || !inviteCode.trim()) throw new HttpError(400, 'Invite code is required');

      const room = await prisma.room.findUnique({ where: { inviteCode: inviteCode.trim() } });
      if (!room || room.deletedAt) {
        reportFailure(request.ip, 'invite_code');
        throw new HttpError(404, 'Invalid invite code');
      }
      // Same answer as a bad code, so a blocked person cannot tell why. Covers the owner blocking them or them blocking the owner.
      if (await isBlockedEitherWay(userId, room.createdBy)) throw new HttpError(404, 'Invalid invite code');

      // A plain create (rather than a check-then-upsert) makes "did this request actually create
      // the membership" atomic: the unique constraint on (roomId, userId) is the single source of
      // truth, so two concurrent join requests for the same user can't both believe they were first
      // and both fire a "joined the room" notification.
      let membership;
      let isNewJoin = false;
      try {
        membership = await prisma.roomMember.create({ data: { roomId: room.id, userId, role: 'member' } });
        isNewJoin = true;
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          membership = await prisma.roomMember.findUniqueOrThrow({ where: { roomId_userId: { roomId: room.id, userId } } });
        } else {
          throw err;
        }
      }

      if (isNewJoin) {
        await notifyRoom({
          roomId: room.id,
          roomName: room.name,
          actorId: userId,
          type: 'member_joined',
          message: (actorName) => `${actorName} joined the room`,
        });
      }

      const unlockedBadges = isNewJoin ? await unlockBadges(userId, ['first_private_join']) : [];
      return { room: toRoomDto(room, membership.role, room.inviteCode), unlockedBadges };
    },
  );

  // Room directory for the "Browse public rooms" flow in AddRoomModal - only rooms the caller
  // isn't already a member of (their own public rooms already show up in the sidebar via
  // GET /api/rooms), and deliberately excludes invite codes / webhook URLs / other member-only
  // data since the caller isn't a member yet.
  app.get('/api/rooms/public', async (request) => {
    const userId = await request.requireAuth();
    // A blocked person's rooms (either direction) stay out of the directory.
    const blockedIds = await blockedIdsOf(userId);
    const rooms = await prisma.room.findMany({
      where: {
        isPublic: true,
        deletedAt: null,
        members: { none: { userId } },
        ...(blockedIds.length > 0 && { NOT: { members: { some: { userId: { in: blockedIds }, role: 'room_master' as const } } } }),
      },
      include: { _count: { select: { members: true } } },
      orderBy: { createdAt: 'desc' },
    });

    const summaries: PublicRoomSummary[] = rooms.map((room) => ({
      id: room.id,
      name: room.name,
      platform: room.platform,
      accentColor: room.accentColor,
      memberCount: room._count.members,
    }));
    return { rooms: summaries };
  });

  app.post<{ Params: { roomId: string } }>(
    '/api/rooms/:roomId/join-public',
    // Instant, no-approval self-join is membership-granting on demand - same tier of limit as
    // the invite-code join endpoint above, so this can't be hammered to spam-join/leave rooms.
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request) => {
      const userId = await request.requireAuth();
      const { roomId } = request.params;

      const room = await prisma.room.findUnique({ where: { id: roomId } });
      if (!room || room.deletedAt) throw new HttpError(404, 'Room not found');
      if (!room.isPublic) throw new HttpError(403, 'This room is invite-only');
      if (await isBlockedEitherWay(userId, room.createdBy)) throw new HttpError(404, 'Room not found');

      // Same idempotent create-with-P2002-fallback pattern as POST /api/rooms/join - the unique
      // constraint on (roomId, userId) is the single source of truth for "did this request
      // actually create the membership", so concurrent join requests can't double-fire the
      // "joined the room" notification.
      let membership;
      let isNewJoin = false;
      try {
        membership = await prisma.roomMember.create({ data: { roomId: room.id, userId, role: 'member' } });
        isNewJoin = true;
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          membership = await prisma.roomMember.findUniqueOrThrow({ where: { roomId_userId: { roomId: room.id, userId } } });
        } else {
          throw err;
        }
      }

      if (isNewJoin) {
        await notifyRoom({
          roomId: room.id,
          roomName: room.name,
          actorId: userId,
          type: 'member_joined',
          message: (actorName) => `${actorName} joined the room`,
        });
      }

      const unlockedBadges = isNewJoin ? await unlockBadges(userId, ['first_public_join']) : [];
      return { room: toRoomDto(room, membership.role, room.inviteCode), unlockedBadges };
    },
  );

  app.get<{ Params: { roomId: string } }>('/api/rooms/:roomId', async (request) => {
    const userId = await request.requireAuth();
    const { roomId } = request.params;
    const membership = await requireMembership(roomId, userId);

    const room = await prisma.room.findUniqueOrThrow({ where: { id: roomId } });
    const ttl = membership.adminManaged ? await redis.ttl(adminManageKey(userId, roomId)) : 0;
    return {
      room: {
        ...toRoomDto(room, membership.role, room.inviteCode),
        ...(membership.adminManaged && { adminManagedUntil: new Date(Date.now() + Math.max(0, ttl) * 1000).toISOString() }),
      },
    };
  });

  app.patch<{ Params: { roomId: string }; Body: UpdateRoomRequest }>('/api/rooms/:roomId', async (request) => {
    const userId = await request.requireAuth();
    const { roomId } = request.params;
    const membership = await requireMembership(roomId, userId);
    if (membership.role !== 'room_master') {
      throw new HttpError(403, 'Only the Room Master can change room settings');
    }

    const { name, shortName, platform, accentColor, discordWebhookUrl, discordInviteUrl, spinOwnershipMaxPrice, spinWheelTheme, spinDefaults, isPublic, requireGameApproval, typicalSessionHours, invitePermission, discordEvents } =
      request.body ?? {};
    if (invitePermission !== undefined && invitePermission !== 'members' && invitePermission !== 'moderators') {
      throw new HttpError(400, 'Invite permission must be members or moderators');
    }
    if (name !== undefined && (typeof name !== 'string' || !name.trim())) throw new HttpError(400, 'Room name cannot be empty');
    if (accentColor !== undefined && typeof accentColor !== 'string') throw new HttpError(400, 'Room colour must be a hex colour like #8b5cf6');
    if (name !== undefined && !name.trim()) throw new HttpError(400, 'Room name cannot be empty');
    if (name !== undefined && name.trim().length > MAX_ROOM_NAME_LENGTH) throw new HttpError(400, `Room name can be at most ${MAX_ROOM_NAME_LENGTH} characters`);
    if (name !== undefined) await assertTextAllowed(name, 'That room name');
    if (shortName !== undefined && shortName !== null && typeof shortName !== 'string') throw new HttpError(400, 'Short name must be text');
    const shortNameValue = typeof shortName === 'string' ? shortName.trim() : shortName;
    if (shortNameValue && Array.from(shortNameValue).length > MAX_ROOM_SHORT_NAME_LENGTH) throw new HttpError(400, `Short name can be at most ${MAX_ROOM_SHORT_NAME_LENGTH} characters`);
    if (shortNameValue) await assertTextAllowed(shortNameValue, 'That short name');
    if (accentColor !== undefined && !HEX_COLOUR.test(accentColor)) throw new HttpError(400, 'Room colour must be a hex colour like #8b5cf6');
    // Issue #473: platform may be explicitly set to null to clear the room's restriction ("any
    // platform") - only a non-null, provided value needs to be a real RoomPlatform.
    if (platform !== undefined && platform !== null && !ROOM_PLATFORMS.includes(platform)) {
      throw new HttpError(400, 'A valid platform is required');
    }
    if (isPublic !== undefined && typeof isPublic !== 'boolean') throw new HttpError(400, 'isPublic must be true or false');
    if (typicalSessionHours !== undefined && typicalSessionHours !== null && !(Number.isInteger(typicalSessionHours) && typicalSessionHours >= 1 && typicalSessionHours <= 5)) {
      throw new HttpError(400, 'Typical session must be 1 to 5 hours, or null');
    }
    if (requireGameApproval !== undefined && typeof requireGameApproval !== 'boolean') {
      throw new HttpError(400, 'requireGameApproval must be true or false');
    }
    if (spinWheelTheme !== undefined && !SPIN_WHEEL_THEMES.includes(spinWheelTheme)) {
      throw new HttpError(400, 'A valid Spin the Wheel theme is required');
    }
    if (spinOwnershipMaxPrice !== undefined && (!Number.isInteger(spinOwnershipMaxPrice) || spinOwnershipMaxPrice < -1)) {
      throw new HttpError(400, 'Spin ownership price threshold must be a whole dollar amount, 0 or more, or -1 for no limit');
    }
    // Restricted to Discord's own webhook host (not an arbitrary URL) - this app POSTs to
    // whatever's stored here, so accepting any URL would make this an open SSRF vector for
    // whoever can set it (the Room Master, but still - internal network probing shouldn't be
    // reachable through a "paste your webhook URL" field).
    // typeof first: RegExp.test() coerces its argument to a string, so a one-element array holding
    // a valid URL would pass the pattern and then fail in the encryption step with a 500.
    if (
      discordWebhookUrl !== undefined &&
      discordWebhookUrl !== null &&
      (typeof discordWebhookUrl !== 'string' || !DISCORD_WEBHOOK_URL.test(discordWebhookUrl))
    ) {
      throw new HttpError(400, 'That doesn\'t look like a Discord webhook URL');
    }

    // Only a real invite link - the web app renders this as a link out, so it must be https on one
    // of Discord's own invite hosts (not an arbitrary or javascript: URL).
    if (discordInviteUrl !== undefined && discordInviteUrl !== null && (typeof discordInviteUrl !== 'string' || !DISCORD_INVITE_URL.test(discordInviteUrl))) {
      throw new HttpError(400, 'That doesn\'t look like a Discord invite link');
    }

    const before = await prisma.room.findUniqueOrThrow({ where: { id: roomId } });
    const room = await prisma.room.update({
      where: { id: roomId },
      data: {
        ...(name !== undefined && { name: name.trim() }),
        ...(shortName !== undefined && { shortName: shortNameValue || null }),
        ...(platform !== undefined && { platform }),
        ...(accentColor !== undefined && { accentColor }),
        ...(discordWebhookUrl !== undefined && { discordWebhookUrl: discordWebhookUrl && encryptWebhookUrl(discordWebhookUrl, env.SESSION_SECRET) }),
        ...(discordInviteUrl !== undefined && { discordInviteUrl }),
        ...(spinOwnershipMaxPrice !== undefined && { spinOwnershipMaxPrice }),
        // Merged over what's stored, so saving one default (0 / false clears it) can't drop another
        // that was saved a moment earlier from a stale copy.
        ...(spinDefaults !== undefined && {
          spinDefaults: toSpinDefaults({ ...toSpinDefaults(before.spinDefaults), ...(spinDefaults as object) }) as Prisma.InputJsonValue,
        }),
        ...(spinWheelTheme !== undefined && { spinWheelTheme }),
        ...(isPublic !== undefined && { isPublic }),
        ...(requireGameApproval !== undefined && { requireGameApproval }),
        ...(typicalSessionHours !== undefined && { typicalSessionHours }),
        ...(invitePermission !== undefined && { invitePermission }),
        ...(discordEvents !== undefined && {
          discordEvents: { ...resolveDiscordEvents(before.discordEvents), ...pickDiscordEvents(discordEvents) },
        }),
      },
    });

    if (discordWebhookUrl) void unlockFeatureBadges(userId);

    if (name !== undefined && room.name !== before.name) {
      await notifyRoom({
        roomId,
        roomName: room.name,
        actorId: userId,
        type: 'room_renamed',
        message: (actorName) => `${actorName} renamed the room from "${before.name}" to "${room.name}"`,
      });
    }
    if (platform !== undefined && room.platform !== before.platform) {
      await notifyRoom({
        roomId,
        roomName: room.name,
        actorId: userId,
        type: 'room_platform_changed',
        message: (actorName) =>
          `${actorName} changed the room's platform to ${room.platform ? ROOM_PLATFORM_LABELS[room.platform] : 'Any platform'}`,
      });
    }
    return { room: toRoomDto(room, membership.role, room.inviteCode) };
  });

  app.delete<{ Params: { roomId: string } }>(
    '/api/rooms/:roomId',
    // Rare and wide-reaching - same tier of limit as /api/rooms/join above, for the same reason:
    // this should never legitimately happen at volume.
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const actorId = await request.requireAuth();
      const { roomId } = request.params;
      const membership = await requireMembership(roomId, actorId);
      if (membership.role !== 'room_master') {
        throw new HttpError(403, 'Only the Room Master can delete this room');
      }
      // Managing a room as an Administrator doesn't stretch to deleting it (#1102).
      if (membership.adminManaged) await requireSuperAdmin(actorId);

      const actor = await prisma.user.findUniqueOrThrow({ where: { id: actorId } });
      // #1103: kept for ROOM_RETENTION_DAYS and restorable, rather than gone at once.
      const deleted = await softDeleteRoom(roomId, actorId);
      if (!deleted) throw new HttpError(404, 'Room not found');

      await notifyRoomMembersDirect({
        roomName: deleted.name,
        actorId,
        recipientIds: deleted.memberIds,
        type: 'room_deleted',
        message: (actorName) => `${actorName} deleted the room "${deleted.name}". It can be restored for ${ROOM_RETENTION_DAYS} days.`,
      });

      app.log.warn(
        { action: 'room.delete', actorId, targetId: roomId, targetName: deleted.name, memberCount: deleted.memberCount, gameCount: deleted.gameCount },
        `Room Master ${actorId} deleted room ${roomId} (${deleted.name}); restorable for ${ROOM_RETENTION_DAYS} days`,
      );
      await logAdminAction({
        actorId,
        actorLabel: actor.email,
        action: 'room.delete',
        targetLabel: deleted.name,
        metadata: { targetId: roomId, memberCount: deleted.memberCount, gameCount: deleted.gameCount },
      });

      reply.status(204);
      return null;
    },
  );

  // #1103: rooms this person deleted, or was Room Master of when they were deleted, that can still be restored.
  app.get('/api/rooms/deleted', async (request): Promise<{ rooms: DeletedRoomSummary[] }> => {
    const userId = await request.requireAuth();
    const rooms = (await recentlyDeletedRooms()).filter((r) => r.deletedById === userId || wasRoomMaster(r.deletedMembers, userId));
    return { rooms: rooms.map(toDeletedRoomSummary) };
  });

  app.post<{ Params: { roomId: string } }>(
    '/api/rooms/:roomId/restore',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request) => {
      const actorId = await request.requireAuth();
      const { roomId } = request.params;
      const target = await prisma.room.findUnique({ where: { id: roomId }, select: { deletedAt: true, deletedById: true, deletedMembers: true } });
      if (!target?.deletedAt || !(target.deletedById === actorId || wasRoomMaster(target.deletedMembers, actorId))) {
        throw new HttpError(404, 'There is no deleted room of yours to restore');
      }
      const actor = await prisma.user.findUniqueOrThrow({ where: { id: actorId } });
      const { room, memberIds } = await restoreRoom(roomId);
      await notifyRoomMembersDirect({
        roomName: room.name,
        actorId,
        recipientIds: memberIds,
        type: 'room_restored',
        message: (actorName) => `${actorName} restored the room "${room.name}"`,
      });
      await logAdminAction({ actorId, actorLabel: actor.email, action: 'room.restore', targetLabel: room.name, metadata: { targetId: roomId } });
      const membership = await prisma.roomMember.findUnique({ where: { roomId_userId: { roomId, userId: actorId } } });
      return { room: toRoomDto(room, membership?.role ?? 'member', room.inviteCode) };
    },
  );

  app.get<{ Params: { roomId: string } }>('/api/rooms/:roomId/members', async (request) => {
    const userId = await request.requireAuth();
    const { roomId } = request.params;
    await requireMembership(roomId, userId);

    const members = await prisma.roomMember.findMany({
      where: { roomId },
      include: { user: { select: userDtoSelect } },
      orderBy: { joinedAt: 'asc' },
    });

    const dtos: RoomMember[] = members.map((m) => ({
      roomId: m.roomId,
      user: toUserDto(m.user),
      role: m.role,
      joinedAt: m.joinedAt.toISOString(),
    }));
    return { members: dtos };
  });

  // Powers the member list's "completed / 100%'d" counts (click a member to see it). "Completed"
  // counts games this member added to *this* room that are Beaten or queued for Replay - status
  // lives on the Game row, not per-member, so a member's own additions are the only sound way to
  // scope it to them. "100%'d" is a genuinely personal fact (their own Steam achievement progress -
  // see AchievementCompletion), so it's scoped to this room's games regardless of who added them.
  app.get<{ Params: { roomId: string; userId: string } }>(
    '/api/rooms/:roomId/members/:userId/stats',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request) => {
      const requesterId = await request.requireAuth();
      const { roomId, userId: targetUserId } = request.params;
      await requireMembership(roomId, requesterId);
      await requireMembership(roomId, targetUserId);

      const [completedCount, roomGames] = await Promise.all([
        prisma.game.count({
          where: { roomId, addedBy: targetUserId, status: { in: ['done', 'replay'] }, archivedAt: null },
        }),
        prisma.game.findMany({
          where: { roomId, archivedAt: null },
          select: { igdbId: true },
          distinct: ['igdbId'],
        }),
      ]);

      const fullyCompletedCount = await prisma.achievementCompletion.count({
        where: { userId: targetUserId, igdbId: { in: roomGames.map((g) => g.igdbId) } },
      });

      return { completedCount, fullyCompletedCount };
    },
  );

  app.get<{ Params: { roomId: string } }>(
    '/api/rooms/:roomId/invite-candidates',
    // Invite-permitted only, but the response is effectively a dump of every user on the server (minus
    // current members) - a tighter limit than the global default costs a legitimate moderator
    // nothing while blunting use of this as a user-enumeration endpoint.
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request) => {
      const userId = await request.requireAuth();
      const { roomId } = request.params;
      await requireCanInvite(roomId, userId);

      const existingMemberIds = (
        await prisma.roomMember.findMany({ where: { roomId }, select: { userId: true } })
      ).map((m) => m.userId);

      // Only the caller's friends who aren't in the room yet (the v2 UI: "only your friends and
      // this room's members are listed - anyone else joins with the invite link"). This also stops
      // the endpoint doubling as a dump of every user on the server.
      const friendIds = await friendIdsOf(userId);
      const blockedIds = await blockedIdsOf(userId);
      const candidates = await prisma.user.findMany({
        where: { id: { in: friendIds, notIn: [...existingMemberIds, ...blockedIds] } },
        orderBy: { displayName: 'asc' },
      });
      return { users: candidates.map(toUserDto) };
    },
  );

  // "Generate a new code" / "Reset the invite link" - the old code and link stop working.
  app.post<{ Params: { roomId: string } }>(
    '/api/rooms/:roomId/invite/regenerate',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request) => {
      const userId = await request.requireAuth();
      const { roomId } = request.params;
      await requireElevated(roomId, userId);
      const inviteCode = await generateUniqueInviteCode();
      await prisma.room.update({ where: { id: roomId }, data: { inviteCode } });
      return { inviteCode };
    },
  );

  app.post<{ Params: { roomId: string }; Body: { userId: string } }>(
    '/api/rooms/:roomId/members',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const actorId = await request.requireAuth();
      const { roomId } = request.params;
      const { userId: targetUserId } = request.body;
      await requireCanInvite(roomId, actorId);
      if (!targetUserId) throw new HttpError(400, 'A user id is required');

      // Only the caller's friends can be added directly - the same set invite-candidates offers.
      // Anyone else joins with the invite link, so nobody can be put into a room by a stranger.
      if (typeof targetUserId !== 'string' || !(await areFriends(actorId, targetUserId)) || (await isBlockedEitherWay(actorId, targetUserId))) {
        throw new HttpError(404, 'User not found');
      }
      const targetUser = await prisma.user.findUnique({ where: { id: targetUserId } });
      if (!targetUser) throw new HttpError(404, 'User not found');

      const existing = await prisma.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId: targetUserId } },
      });
      if (existing) throw new HttpError(400, 'That user is already a member of this room');

      const room = await getRoom(roomId);
      await prisma.roomMember.create({ data: { roomId, userId: targetUserId, role: 'member' } });
      await notifyRoom({
        roomId,
        roomName: room.name,
        actorId,
        type: 'member_joined',
        message: (actorName) => `${actorName} added ${targetUser.displayName} to the room`,
      });
      reply.status(201);
      return { added: true };
    },
  );

  app.patch<{ Params: { roomId: string; userId: string }; Body: { role: RoomRole } }>(
    '/api/rooms/:roomId/members/:userId/role',
    async (request) => {
      const actorId = await request.requireAuth();
      const { roomId, userId: targetUserId } = request.params;
      const { role } = request.body;
      if (!ROOM_ROLES.includes(role)) throw new HttpError(400, 'A valid role is required');

      const actor = await requireMembership(roomId, actorId);
      if (actor.role !== 'room_master') {
        throw new HttpError(403, 'Only the Room Master can change member roles');
      }
      if (targetUserId === actorId) {
        throw new HttpError(400, 'Transfer ownership to another member instead of changing your own role');
      }
      const target = await requireMembership(roomId, targetUserId);
      if (target.adminManaged) throw new HttpError(400, "An administrator managing this room isn't a member, so their role can't change");
      // An administrator managing the room (#792) acts as its Room Master without a membership row,
      // so a transfer they make moves ownership from the room's actual Room Master.
      const fromUserId = actor.adminManaged
        ? ((await prisma.roomMember.findFirst({ where: { roomId, role: 'room_master' }, select: { userId: true } }))?.userId ?? null)
        : actorId;

      if (role === 'room_master') {
        if (actor.adminManaged) await requireSuperAdmin(actorId);
        if (!fromUserId || fromUserId === targetUserId) throw new HttpError(400, 'They are already the Room Master');
        const [targetUser, room] = await Promise.all([
          prisma.user.findUniqueOrThrow({ where: { id: targetUserId }, select: { displayName: true } }),
          getRoom(roomId),
        ]);
        // Ownership transfer: the outgoing Room Master steps down to Moderator rather than being
        // left without a role, and this happens atomically so the room is never left without
        // exactly one Room Master. Room.createdBy moves with it - otherwise it silently keeps
        // pointing at whoever originally created the room even after they've fully stepped back,
        // which both misrepresents current ownership (e.g. the admin Rooms table's "Created by")
        // and - since that column has no cascade/set-null - would block the outgoing master from
        // ever deleting their account (see DELETE /api/me) despite no longer actually owning this
        // room.
        const [, updatedTarget] = await prisma.$transaction([
          prisma.roomMember.update({
            where: { roomId_userId: { roomId, userId: fromUserId } },
            data: { role: 'moderator' },
          }),
          prisma.roomMember.update({
            where: { roomId_userId: { roomId, userId: targetUserId } },
            data: { role: 'room_master' },
          }),
          prisma.room.update({
            where: { id: roomId },
            data: { createdBy: targetUserId },
          }),
        ]);
        await notifyRoom({
          roomId,
          roomName: room.name,
          actorId,
          type: 'room_owner_changed',
          message: (actorName) => `${actorName} transferred room ownership to ${targetUser.displayName}`,
        });
        // Promoted (issue: "what other achievements can you think of") - an ownership transfer is
        // unambiguously a promotion for the target (they can't have already been room_master, per
        // the "only one room_master" invariant this whole branch exists to preserve), so this one
        // doesn't need the target.role-before-update check the plain role-change branch below does.
        // Not surfaced in the response: the actor can never be the target (blocked above), so
        // there's no toast to show *them* for someone else's unlock - it just lands for real
        // (unlockBadges' own DB write), same as Spin Winner in roomSpin.ts crediting whoever added
        // the winning game rather than whoever clicked "Let's play".
        await unlockBadges(targetUserId, ['first_promoted']);
        return { role: updatedTarget.role };
      }

      if (target.role === 'room_master') {
        throw new HttpError(400, 'Transfer ownership to someone else instead of demoting the Room Master directly');
      }

      const updated = await prisma.roomMember.update({
        where: { roomId_userId: { roomId, userId: targetUserId } },
        data: { role },
      });
      // Promoted, continued - only member -> moderator counts (target.role is the value from
      // before this update, fetched above by requireMembership) - moderator -> member is a
      // demotion, not an achievement. Same "not surfaced in the response" reasoning as above.
      if (target.role === 'member' && role === 'moderator') {
        await unlockBadges(targetUserId, ['first_promoted']);
        // Room activity feed (issue #509) - demotions aren't logged here, same "promotion only"
        // scope as the badge just above.
        const targetUser = await prisma.user.findUniqueOrThrow({ where: { id: targetUserId }, select: { displayName: true } });
        void logRoomActivity({
          roomId,
          actorId,
          type: 'member_promoted',
          message: (actorName) => `${actorName} promoted ${targetUser.displayName} to Moderator`,
        });
      }
      return { role: updated.role };
    },
  );

  app.delete<{ Params: { roomId: string; userId: string } }>(
    '/api/rooms/:roomId/members/:userId',
    async (request, reply) => {
      const actorId = await request.requireAuth();
      const { roomId, userId: targetUserId } = request.params;

      const target = await requireMembership(roomId, targetUserId);
      if (target.role === 'room_master') {
        throw new HttpError(400, 'The Room Master cannot be removed');
      }

      const isSelfLeave = actorId === targetUserId;
      if (!isSelfLeave) {
        const actor = await requireElevated(roomId, actorId);
        // Issue #519: removal must be at least as restrictive as the role-change route, which
        // requires the Room Master to even demote a Moderator - a Moderator removing a peer
        // Moderator outright is strictly stronger than a demotion, so it can't be looser.
        if (target.role === 'moderator' && actor.role !== 'room_master') {
          throw new HttpError(403, 'Only the Room Master can remove a Moderator');
        }
      }

      // deleteMany, not delete: requireMembership also answers for an admin managing the room
      // without a membership row, and a concurrent leave can remove the row first - delete would
      // throw P2025 (500) in both cases. Nothing removed means nothing to log.
      const removed = await prisma.roomMember.deleteMany({ where: { roomId, userId: targetUserId } });
      if (removed.count === 0) {
        reply.status(204);
        return null;
      }
      // Membership is only checked when the mini game connection opens, so end the removed person's now.
      spinLobbyHub.kick(roomId, targetUserId);
      // Room activity feed (issue #509).
      const targetUser = await prisma.user.findUnique({ where: { id: targetUserId }, select: { displayName: true } });
      void logRoomActivity({
        roomId,
        actorId,
        type: 'member_left',
        message: (actorName) =>
          isSelfLeave ? `${actorName} left the room` : `${actorName} removed ${targetUser?.displayName ?? 'a member'} from the room`,
      });
      reply.status(204);
      return null;
    },
  );

  const ROOM_ACTIVITY_PAGE_SIZE = 30;

  // Issue #509 - the room activity feed itself. Cursor-paginated on createdAt (`before`), oldest
  // page boundary passed back as `nextBefore` - see RoomActivityPage's own doc comment. Membership
  // gated the same as every other room read (requireMembership), not requireElevated - a plain
  // Member should be able to see their own room's history, not just Moderators/Room Masters.
  app.get<{ Params: { roomId: string }; Querystring: { before?: string } }>(
    '/api/rooms/:roomId/activity',
    // Same tier as this file's other on-demand, paginate-by-clicking room reads (e.g.
    // invite-candidates above) - a member scrolling back through history via `before` can
    // legitimately fire several requests in a row, well within this ceiling, while still sitting
    // below the 200/min global default (app.ts).
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request) => {
      const userId = await request.requireAuth();
      const { roomId } = request.params;
      await requireMembership(roomId, userId);

      const before = request.query.before ? decodeActivityCursor(request.query.before) : undefined;
      const rows = await getRoomActivityPage(roomId, { before, take: ROOM_ACTIVITY_PAGE_SIZE + 1 });
      const hasMore = rows.length > ROOM_ACTIVITY_PAGE_SIZE;
      const page = hasMore ? rows.slice(0, ROOM_ACTIVITY_PAGE_SIZE) : rows;
      const last = page[page.length - 1];

      const result: RoomActivityPage = {
        entries: page.map((row) => ({
          id: row.id,
          type: row.type,
          message: row.message,
          actor: row.actor ? toUserDto(row.actor) : null,
          createdAt: row.createdAt.toISOString(),
        })),
        nextBefore: hasMore ? encodeActivityCursor({ createdAt: last.createdAt, id: last.id }) : null,
      };
      return result;
    },
  );
}
