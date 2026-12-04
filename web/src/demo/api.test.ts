import { describe, expect, it } from 'vitest';
import type { Game } from '@queueup/shared';
import { demoRequest } from './api';

const get = <T,>(path: string) => demoRequest<T>(path);
const send = <T,>(method: string, path: string, body?: unknown) => demoRequest<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

describe('demo API', () => {
  it('serves the shelf and a room', async () => {
    expect((await get<{ games: Game[] }>('/api/games')).games.length).toBeGreaterThan(0);
    expect((await get<{ games: Game[] }>('/api/rooms/room-friday/games?region=us')).games.every((g) => g.roomId === 'room-friday')).toBe(true);
  });

  it('keeps a vote in memory and takes it back', async () => {
    const [game] = (await get<{ games: Game[] }>('/api/rooms/room-couch/games')).games;
    const before = game.voteScore - (game.myVote ?? 0);
    const voted = await send<{ game: Game }>('PUT', `/api/games/${game.id}/vote`, { value: 5 });
    expect(voted.game.myVote).toBe(5);
    expect(voted.game.voteScore).toBe(before + 5);
    expect((await get<{ game: Game }>(`/api/games/${game.id}`)).game.myVote).toBe(5);
    const unvoted = await send<{ game: Game }>('DELETE', `/api/games/${game.id}/vote`);
    expect(unvoted.game.myVote).toBeNull();
    expect(unvoted.game.voteScore).toBe(before);
  });

  it('changes a status', async () => {
    const [game] = (await get<{ games: Game[] }>('/api/games')).games;
    const res = await send<{ game: Game }>('PATCH', `/api/games/${game.id}/status`, { status: 'dropped' });
    expect(res.game.status).toBe('dropped');
  });

  it('opens only solo mini game lobbies', async () => {
    await expect(send('POST', '/api/minigames/lobbies', { visibility: 'public', game: null })).rejects.toThrow();
    expect(await send<{ solo: boolean }>('POST', '/api/minigames/lobbies', { visibility: 'code', game: 'snake', solo: true })).toMatchObject({ solo: true });
  });

  it('refuses anything it does not know', async () => {
    await expect(get('/api/admin/users')).rejects.toThrow();
    await expect(send('POST', '/api/rooms', { name: 'x' })).rejects.toThrow();
  });
});
