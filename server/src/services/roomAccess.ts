import { randomInt } from 'node:crypto';
import type { Prisma, RoomMember } from '@prisma/client';
import { prisma } from '../db/client.js';
import { redis } from './redisClient.js';
import { HttpError } from '../util/httpError.js';
import type { RoomPlatform } from '@queueup/shared';

/** A game on the Personal Shelf or in a room that has not been deleted (#1103): a deleted room's games are hidden from everyone until it is restored. */
export const NOT_IN_DELETED_ROOM = { OR: [{ roomId: null }, { room: { deletedAt: null } }] } satisfies Prisma.GameWhereInput;

/** Null return means the room has no platform restriction (issue #473, "any platform"). */
export async function getRoomPlatform(roomId: string): Promise<RoomPlatform | null> {
  const room = await prisma.room.findUniqueOrThrow({ where: { id: roomId } });
  return room.platform;
}

/** Batched version of getRoomPlatform - one query for any number of rooms, used wherever a list of
 * games spans several rooms at once (see gameSerializer.ts's platform-scoped pricing) instead of a
 * round trip per room. */
export async function getRoomPlatforms(roomIds: string[]): Promise<Map<string, RoomPlatform | null>> {
  const uniqueIds = [...new Set(roomIds)];
  if (uniqueIds.length === 0) return new Map();
  // Deleted rooms (#1103) are left out, so callers that skip a missing room skip their games too.
  const rooms = await prisma.room.findMany({ where: { id: { in: uniqueIds }, deletedAt: null }, select: { id: true, platform: true } });
  return new Map(rooms.map((r) => [r.id, r.platform]));
}

/** Full room row, for callers that need more than one field (e.g. platform + name) - fetching it
 * once here instead of calling getRoomPlatform and then a second query for the rest. */
export async function getRoom(roomId: string) {
  return prisma.room.findUniqueOrThrow({ where: { id: roomId } });
}

/** How long "Manage as Room Master" (Administrator settings) lasts before it has to be renewed. */
export const ADMIN_MANAGE_TTL_SECONDS = 60 * 60;

export function adminManageKey(userId: string, roomId: string): string {
  return `admin-manage:${userId}:${roomId}`;
}

/** True while an administrator has chosen "Manage as Room Master" for a room they aren't in (#792).
 * Rechecks that they're still an administrator, so demoting someone ends it straight away. */
export async function isAdminManaging(userId: string, roomId: string): Promise<boolean> {
  if (!(await redis.exists(adminManageKey(userId, roomId)))) return false;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isAdmin: true } });
  return !!user?.isAdmin;
}

/** Rooms an administrator is currently managing without being a member. */
export async function adminManagedRoomIds(userId: string): Promise<string[]> {
  // Only administrators can manage rooms, so everyone else skips Redis entirely.
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isAdmin: true } });
  if (!user?.isAdmin) return [];
  const prefix = adminManageKey(userId, '');
  const ids: string[] = [];
  let cursor = '0';
  do {
    const [next, keys] = await redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 200);
    cursor = next;
    ids.push(...keys.map((k) => k.slice(prefix.length)));
  } while (cursor !== '0');
  return [...new Set(ids)];
}

/** The caller's membership of the room. An administrator managing the room (see isAdminManaging)
 * gets a stand-in Room Master membership, so every room route treats them as the owner without
 * them joining or the real Room Master being replaced. */
export async function requireMembership(roomId: string, userId: string): Promise<RoomMember & { adminManaged?: true }> {
  const membership = await prisma.roomMember.findUnique({
    where: { roomId_userId: { roomId, userId } },
  });
  if (membership) return membership;
  // A deleted room has no members left (#1103), so this only matters for an administrator managing it.
  if (await isAdminManaging(userId, roomId)) {
    const room = await prisma.room.findUnique({ where: { id: roomId }, select: { deletedAt: true } });
    if (!room || room.deletedAt) throw new HttpError(404, 'Room not found');
    return { roomId, userId, role: 'room_master', joinedAt: new Date(), notificationsReadAt: null, sortOrder: null, adminManaged: true };
  }
  throw new HttpError(403, 'You are not a member of this room');
}

export async function requireElevated(roomId: string, userId: string) {
  const membership = await requireMembership(roomId, userId);
  if (membership.role !== 'room_master' && membership.role !== 'moderator') {
    throw new HttpError(403, 'Only the Room Master or a Moderator can do this');
  }
  return membership;
}

/** Room Master/Moderator always; a plain member only when the room lets members invite. */
export async function requireCanInvite(roomId: string, userId: string) {
  const membership = await requireMembership(roomId, userId);
  if (membership.role === 'room_master' || membership.role === 'moderator') return membership;
  const room = await prisma.room.findUniqueOrThrow({ where: { id: roomId }, select: { invitePermission: true } });
  if (room.invitePermission !== 'members') {
    throw new HttpError(403, 'Only the Room Master or a Moderator can invite people to this room');
  }
  return membership;
}

// A room's invite code is its sole access-control secret, so it needs a CSPRNG rather than
// Math.random() (whose internal state can potentially be inferred from observed outputs).
const INVITE_CODE_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const INVITE_CODE_LENGTH = 10;

function randomInviteCode(): string {
  let code = '';
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) {
    code += INVITE_CODE_ALPHABET[randomInt(INVITE_CODE_ALPHABET.length)];
  }
  return code;
}

export async function generateUniqueInviteCode(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomInviteCode();
    const existing = await prisma.room.findUnique({ where: { inviteCode: code } });
    if (!existing) return code;
  }
  throw new HttpError(500, 'Could not generate a unique invite code, try again');
}
