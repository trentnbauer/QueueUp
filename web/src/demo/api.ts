/** The GitHub Pages demo's stand-in for the server: made-up people, rooms and games held in memory.
 * Votes, statuses, ownership and the like change this copy only, so a reload starts over. Loaded only
 * by the demo build (see api/client.ts and demo/flag.ts); nothing here reaches a real server. */
import { LOBBY_GAME_IDS, type Game, type GameStatus, type LobbyGameId, type MiniGameLobbyDto, type Room, type RoomMember, type RoomPlatform, type User, type VoteValue } from '@queueup/shared';

const NOW = new Date().toISOString();
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

const person = (id: string, displayName: string, avatarColor: string): User => ({ id, displayName, avatarColor, avatarUrl: null, isAdmin: false });
export const ME: User = { ...person('demo-me', 'You', '#e0a43a'), isAdmin: false };
const SAM = person('demo-sam', 'Sam', '#5aa9e6');
const RIO = person('demo-rio', 'Rio', '#e65a8a');
const ALEX = person('demo-alex', 'Alex', '#6bcf7f');
const PEOPLE = [ME, SAM, RIO, ALEX];

/** A plain generated cover (no real game art): two colours and the title. */
function cover(title: string, a: string, b: string): string {
  const words = title.split(' ');
  const lines = words.reduce<string[]>((out, w) => {
    const last = out[out.length - 1];
    if (last && (last + ' ' + w).length <= 12) out[out.length - 1] = last + ' ' + w;
    else out.push(w);
    return out;
  }, []);
  const text = lines.map((l, i) => `<text x="132" y="${300 + i * 42 - lines.length * 21}" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="34" fill="#fff">${l}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="264" height="352"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="264" height="352" fill="url(#g)"/><circle cx="210" cy="70" r="90" fill="#fff" opacity=".08"/>${text}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

interface Seed {
  title: string;
  genre: string;
  year: number;
  ttb: number;
  score: number;
  price: number | null;
  coop: number | null;
  colours: [string, string];
}
// Made-up titles, so the demo carries no one's game art or trademarks.
const SEEDS: Seed[] = [
  { title: 'Starfall Outpost', genre: 'Strategy', year: 2023, ttb: 28, score: 86, price: 24.99, coop: 4, colours: ['#1d2b64', '#f8cdda'] },
  { title: 'Moss & Lantern', genre: 'Adventure', year: 2022, ttb: 9, score: 91, price: 14.99, coop: null, colours: ['#134e5e', '#71b280'] },
  { title: 'Neon Drift', genre: 'Racing', year: 2024, ttb: 12, score: 78, price: 29.99, coop: 4, colours: ['#fc466b', '#3f5efb'] },
  { title: 'Hollow Keep', genre: 'Role-playing (RPG)', year: 2021, ttb: 45, score: 88, price: 19.99, coop: 2, colours: ['#232526', '#a73737'] },
  { title: 'Tiny Harbour', genre: 'Simulator', year: 2023, ttb: 20, score: 82, price: 17.49, coop: 4, colours: ['#2193b0', '#6dd5ed'] },
  { title: 'Ironclad Rally', genre: 'Shooter', year: 2022, ttb: 8, score: 74, price: 9.99, coop: 4, colours: ['#3a3a3a', '#d38312'] },
  { title: 'Paper Planets', genre: 'Puzzle', year: 2020, ttb: 6, score: 89, price: 7.99, coop: 2, colours: ['#ee9ca7', '#ffdde1'] },
  { title: 'Deep Signal', genre: 'Adventure', year: 2024, ttb: 14, score: 85, price: 22.5, coop: null, colours: ['#000428', '#004e92'] },
  { title: 'Kitchen Chaos Co.', genre: 'Simulator', year: 2021, ttb: 10, score: 80, price: 12.99, coop: 4, colours: ['#f12711', '#f5af19'] },
  { title: 'Ember Saga', genre: 'Role-playing (RPG)', year: 2019, ttb: 60, score: 90, price: 39.99, coop: null, colours: ['#cb2d3e', '#ef473a'] },
  { title: 'Gridlock Heroes', genre: 'Strategy', year: 2023, ttb: 18, score: 77, price: 15.0, coop: 3, colours: ['#4b6cb7', '#182848'] },
  { title: 'Wild Orchard', genre: 'Simulator', year: 2022, ttb: 35, score: 84, price: 19.99, coop: 4, colours: ['#56ab2f', '#a8e063'] },
  { title: 'Rogue Comet', genre: 'Shooter', year: 2024, ttb: 16, score: 83, price: 24.0, coop: 2, colours: ['#200122', '#6f0000'] },
  { title: 'Lighthouse 9', genre: 'Puzzle', year: 2021, ttb: 5, score: 87, price: 4.99, coop: null, colours: ['#16222a', '#3a6073'] },
  { title: 'Summit Party', genre: 'Platform', year: 2020, ttb: 7, score: 81, price: 9.99, coop: 4, colours: ['#e96443', '#904e95'] },
  { title: 'Voidrunners', genre: 'Platform', year: 2025, ttb: 11, score: 0, price: 34.99, coop: 2, colours: ['#0f2027', '#2c5364'] },
];

type Vote = { user: User; value: VoteValue; createdAt: string };
interface DemoGame {
  id: string;
  seed: Seed;
  roomId: string | null;
  status: GameStatus;
  addedBy: User;
  votes: Vote[];
  owners: string[];
  removeVoters: string[];
  createdAt: string;
}

const ROOM_DEFAULTS = {
  shortName: null,
  createdAt: daysAgo(120),
  spinOwnershipMaxPrice: 20,
  spinWheelTheme: 'reel' as const,
  spinDefaults: {},
  isPublic: false,
  requireGameApproval: false,
  typicalSessionHours: 2,
  invitePermission: 'members' as const,
  inviteCode: 'DEMO42',
  discordWebhookUrl: null,
  discordInviteUrl: null,
};
const rooms: Room[] = [
  { ...ROOM_DEFAULTS, id: 'room-friday', name: 'Friday Night Co-op', platform: 'pc', accentColor: '#e0a43a', createdBy: ME.id, myRole: 'room_master' },
  { ...ROOM_DEFAULTS, id: 'room-couch', name: 'Couch Crew', platform: null, accentColor: '#5aa9e6', createdBy: SAM.id, myRole: 'member' },
];
const roomMembers: Record<string, User[]> = { 'room-friday': [ME, SAM, RIO, ALEX], 'room-couch': [ME, SAM, RIO] };

let nextId = 1;
const games: DemoGame[] = [];
function seedGame(seedIndex: number, roomId: string | null, status: GameStatus, votes: [User, VoteValue][], owners: User[], addedBy: User = ME) {
  games.push({
    id: `g${nextId++}`,
    seed: SEEDS[seedIndex],
    roomId,
    status,
    addedBy,
    votes: votes.map(([user, value], i) => ({ user, value, createdAt: daysAgo(3 + i * 4) })),
    owners: owners.map((u) => u.id),
    removeVoters: [],
    createdAt: daysAgo(10 + seedIndex * 3),
  });
}
// Personal Shelf.
seedGame(1, null, 'playing', [], [ME]);
seedGame(3, null, 'backlog', [], [ME]);
seedGame(7, null, 'backlog', [], [ME]);
seedGame(9, null, 'paused', [], [ME]);
seedGame(13, null, 'done', [], [ME]);
seedGame(6, null, 'done', [], [ME]);
seedGame(15, null, 'wishlist', [], []);
seedGame(11, null, 'wishlist', [], []);
seedGame(4, null, 'play_next', [], [ME]);
// Friday Night Co-op.
seedGame(0, 'room-friday', 'backlog', [[SAM, 5], [RIO, 4], [ALEX, 3]], [ME, SAM, RIO, ALEX]);
seedGame(2, 'room-friday', 'backlog', [[RIO, 5], [ALEX, 4]], [SAM, RIO], RIO);
seedGame(4, 'room-friday', 'playing', [[ME, 4], [SAM, 4], [RIO, 3], [ALEX, 5]], [ME, SAM, RIO, ALEX]);
seedGame(5, 'room-friday', 'backlog', [[ALEX, 2]], [ME, ALEX], ALEX);
seedGame(8, 'room-friday', 'backlog', [[SAM, 5], [RIO, 5]], [ME, SAM, RIO, ALEX], SAM);
seedGame(10, 'room-friday', 'backlog', [[SAM, 3]], [SAM], SAM);
seedGame(12, 'room-friday', 'backlog', [[RIO, 4], [ALEX, 4], [SAM, 2]], [RIO, ALEX], RIO);
seedGame(3, 'room-friday', 'done', [[ME, 5], [SAM, 4]], [ME, SAM, RIO, ALEX]);
seedGame(15, 'room-friday', 'wishlist', [[ALEX, 5]], [], ALEX);
// Couch Crew.
seedGame(14, 'room-couch', 'backlog', [[SAM, 4], [RIO, 5]], [ME, SAM, RIO], SAM);
seedGame(6, 'room-couch', 'backlog', [[RIO, 3]], [ME, RIO], RIO);
seedGame(8, 'room-couch', 'playing', [[ME, 5], [SAM, 5]], [ME, SAM, RIO], SAM);
seedGame(11, 'room-couch', 'backlog', [], [SAM]);

function toGame(g: DemoGame): Game {
  const s = g.seed;
  const members = g.roomId ? roomMembers[g.roomId] : null;
  const owned = members ? members.filter((m) => g.owners.includes(m.id)) : [];
  const myVote = g.votes.find((v) => v.user.id === ME.id);
  return {
    id: g.id,
    roomId: g.roomId,
    igdbId: 9000 + SEEDS.indexOf(s),
    addedBy: g.addedBy,
    title: s.title,
    platform: 'PC (Microsoft Windows), PlayStation 5, Nintendo Switch',
    genre: s.genre,
    releaseYear: s.year,
    releaseDate: `${s.year}-05-14T00:00:00.000Z`,
    maxCoopPlayers: s.coop,
    timeToBeatHours: s.ttb,
    timeToBeatRushedHours: Math.round(s.ttb * 0.7),
    timeToBeatCompletionistHours: Math.round(s.ttb * 1.8),
    ggDealsUrl: null,
    coverImageUrl: cover(s.title, ...s.colours),
    status: g.status,
    steamFullyCompleted: false,
    myAchievements: null,
    memberAchievements: [],
    price: { amount: s.price === null ? null : s.price.toFixed(2), currency: 'USD', source: s.price === null ? 'unavailable' : 'live', historicalLow: s.price === null ? null : (s.price * 0.6).toFixed(2), lastRefreshedAt: NOW },
    targetPrice: null,
    manualPrice: null,
    votes: g.votes,
    myVote: myVote?.value ?? null,
    voteScore: g.votes.reduce((sum, v) => sum + v.value, 0),
    youOwn: g.owners.includes(ME.id),
    ownership: members ? { owned: owned.length, total: members.length } : null,
    ownerIds: owned.map((m) => m.id),
    wishlist: members ? { wishlisted: 0, total: members.length } : null,
    wishlisterIds: [],
    ownedPlatforms: !g.roomId && g.owners.includes(ME.id) ? (['pc'] as RoomPlatform[]) : [],
    tags: [],
    igdbCollectionId: null,
    reviewScore: s.score || null,
    downloadSizeMb: 2048 + s.ttb * 300,
    singlePlayerOnly: s.coop === null,
    prerequisiteGameId: null,
    prerequisiteAuto: false,
    baseGameId: null,
    bundleGameId: null,
    heroImageUrl: null,
    playtimeSinceCheckpointMinutes: null,
    currentPlaytimeMinutes: null,
    replayedAt: null,
    purchasedAt: null,
    hiddenFromOthers: false,
    removeVotes: g.removeVoters.length,
    removeVotesNeeded: members ? Math.floor(members.length / 2) + 1 : 0,
    youVotedRemove: g.removeVoters.includes(ME.id),
    syncSources: g.roomId ? [] : ['manual'],
    sensitiveContent: false,
    review: null,
    releaseAlert: false,
    createdAt: g.createdAt,
    updatedAt: g.createdAt,
  };
}

const list = (roomId: string | null) => {
  const out = games.filter((g) => g.roomId === roomId).map(toGame);
  return { games: out, truncated: false, totalCount: out.length };
};
const roomOut = (r: Room): Room => ({ ...r, memberCount: roomMembers[r.id].length, queuedCount: games.filter((g) => g.roomId === r.id && g.status === 'backlog').length });
const members = (roomId: string): RoomMember[] =>
  (roomMembers[roomId] ?? []).map((user, i) => ({ roomId, user, role: rooms.find((r) => r.id === roomId)?.createdBy === user.id ? 'room_master' : 'member', joinedAt: daysAgo(100 - i) }));

function findGame(id: string): DemoGame {
  const g = games.find((x) => x.id === id);
  if (!g) throw new Error('That game is not in the demo.');
  return g;
}

type Body = Record<string, unknown>;
type Handler = (m: RegExpMatchArray, body: Body, query: URLSearchParams) => unknown;
const routes: [string, RegExp, Handler][] = [];
const on = (method: string, pattern: string, handler: Handler) => routes.push([method, new RegExp(`^${pattern}$`), handler]);
const ID = '([^/]+)';

// Who you are, and the app's switches.
on('GET', '/api/me', () => ({
  user: ME,
  banned: null,
  mustChangeName: false,
  termsRequired: null,
  isSuperAdmin: false,
  viewingAs: null,
  steamLinked: false,
  ownedPlatforms: ['pc', 'ps5', 'switch'],
  profileVisibility: 'friends',
  profileSlug: null,
  shelfColor: null,
  primaryProvider: 'demo',
  linkedProviders: ['demo'],
  isNewAccount: false,
  onboardingPending: false,
}));
on('GET', '/api/auth/providers', () => ({ providers: [], turnstileSiteKey: null, signupMode: 'open', guestPlay: false }));
on('POST', '/api/me/onboarding-complete', () => ({ ok: true }));
on('GET', '/api/version', () => ({ version: 'demo', sha: null }));
on('GET', '/api/me/library-limits', () => ({ limits: {} }));
on('GET', '/api/me/xbox', () => ({ configured: false, connected: false, gamertag: null, lastSyncedAt: null }));
on('GET', '/api/me/exophase', () => ({ connected: false, playerId: null, lastSyncedAt: null }));
on('GET', '/api/me/psn', () => ({ connected: false, lastSyncedAt: null, linkExpiresAt: null }));
on('GET', '/api/me/retroachievements', () => ({ connected: false, username: null, lastSyncedAt: null }));
on('GET', '/api/me/alert-email', () => ({ accountEmail: '', alertEmail: null, effectiveEmail: '', pending: null, verified: false, canSend: false }));
on('GET', '/api/me/notification-preferences', () => ({ emailAvailable: false, email: '', preferences: [] }));
on('GET', '/api/me/attention', () => ({ rooms: [] }));
on('GET', '/api/me/analytics-consent', () => ({ consent: 'denied' }));
// No AI provider: the app hides its AI features, as on a server without one.
on('GET', '/api/me/ai', () => ({ user: null, server: null, lastFallback: null, effectiveSource: 'none', userSettingsAllowed: false, userBaseUrlAllowed: false, providers: [] }));
on('GET', '/api/me/sensitive-games', () => ({ games: [] }));
on('GET', '/api/me/currently-playing', () => ({
  groups: [null, ...rooms.map((r) => r.id)]
    .map((roomId) => ({ roomId, roomName: rooms.find((r) => r.id === roomId)?.name ?? null, games: list(roomId).games.filter((g) => g.status === 'playing' || g.status === 'play_next') }))
    .filter((group) => group.games.length),
}));
on('GET', '/api/library/pending-imports/count', () => ({ count: 0 }));
on('GET', '/api/library/import-playnite/progress', () => ({ progress: null }));
on('GET', '/api/notifications', () => ({ notifications: [] }));
on('GET', '/api/notifications/summary', () => ({ totalUnread: 0, rooms: [] }));
on('GET', '/api/friends/incoming-count', () => ({ count: 0 }));
on('GET', '/api/friends', () => ({
  myCode: 'DEMO-FRIEND',
  myCodeExpiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
  privateInstance: false,
  friends: [SAM, RIO, ALEX].map((u, i) => ({ ...u, since: daysAgo(90 + i * 20), beatenCount: 4 + i * 3, achievementCount: 12 + i * 9, sharedRoomCount: i === 2 ? 1 : 2, lastEvent: null, profilePrivate: false })),
  incoming: [],
  outgoing: [],
}));
on('GET', '/api/friends/activity', () => ({ entries: [], nextBefore: null }));
on('GET', '/api/me/backlog-insights', () => ({
  averageDaysToBeat: 18,
  finishedEntryCount: 2,
  averageHoursToBeat: null,
  hoursTrackedEntryCount: 0,
  backlogCount: games.filter((g) => g.status === 'backlog').length,
  mostNeglectedGame: null,
  ageDistribution: [],
}));
on('GET', '/api/minigames/me', (_m, _b, q) => ({ game: q.get('game'), best: null, friendRank: null, friendCount: 0, runsPlayed: 0, nextFriend: null, lastRuns: [] }));

// Games.
on('GET', '/api/games', () => list(null));
on('GET', `/api/rooms/${ID}/games`, (m) => list(m[1]));
on('GET', `/api/rooms/${ID}/games-version`, (m) => ({ version: JSON.stringify(list(m[1]).games.map((g) => [g.id, g.status, g.voteScore, g.youOwn])) }));
on('GET', `/api/games/${ID}`, (m) => ({ game: toGame(findGame(m[1])) }));
on('PUT', `/api/games/${ID}/vote`, (m, body) => {
  const g = findGame(m[1]);
  const value = Number(body.value) as VoteValue;
  if (![1, 2, 3, 4, 5].includes(value)) throw new Error('A vote is 1 to 5.');
  g.votes = [...g.votes.filter((v) => v.user.id !== ME.id), { user: ME, value, createdAt: new Date().toISOString() }];
  return { game: toGame(g), unlockedBadges: [] };
});
on('DELETE', `/api/games/${ID}/vote`, (m) => {
  const g = findGame(m[1]);
  g.votes = g.votes.filter((v) => v.user.id !== ME.id);
  return { game: toGame(g) };
});
on('PATCH', `/api/games/${ID}/status`, (m, body) => {
  const g = findGame(m[1]);
  g.status = body.status as GameStatus;
  return { game: toGame(g), unlockedBadges: [] };
});
on('PATCH', '/api/games/bulk-status', (_m, body) => {
  const ids = Array.isArray(body.gameIds) ? body.gameIds : [];
  const changed = games.filter((g) => ids.includes(g.id));
  for (const g of changed) g.status = body.status as GameStatus;
  return { games: changed.map(toGame), unlockedBadges: [] };
});
on('PATCH', `/api/games/${ID}/ownership`, (m, body) => {
  const g = findGame(m[1]);
  g.owners = g.owners.filter((id) => id !== ME.id).concat(body.owned === true ? [ME.id] : []);
  return { game: toGame(g), unlockedBadges: [] };
});
const removeVote = (add: boolean) => (m: RegExpMatchArray) => {
  const g = findGame(m[1]);
  g.removeVoters = g.removeVoters.filter((id) => id !== ME.id).concat(add ? [ME.id] : []);
  const game = toGame(g);
  if (game.removeVotes < game.removeVotesNeeded) return { removed: false, game };
  games.splice(games.indexOf(g), 1);
  return { removed: true, game: null };
};
on('POST', `/api/games/${ID}/remove-vote`, removeVote(true));
on('DELETE', `/api/games/${ID}/remove-vote`, removeVote(false));
on('DELETE', `/api/games/${ID}`, (m) => {
  games.splice(games.indexOf(findGame(m[1])), 1);
  return undefined;
});
on('GET', `/api/games/${ID}/(history|play-log)`, () => ({ entries: [] }));
on('GET', `/api/games/${ID}/achievements`, () => ({ players: [], unlockedBadges: [] }));
on('GET', `/api/games/${ID}/price-history`, () => ({ points: [] }));
on('GET', `/api/games/${ID}/(dlc|bundle-suggestions)`, () => ({ results: [], suggestions: [] }));
on('GET', `/api/games/${ID}/series`, () => ({ series: null }));
on('GET', `/api/games/${ID}/requirements`, () => ({ requirements: null }));
on('GET', `/api/games/${ID}/trailer`, () => ({ trailer: null }));
on('GET', `/api/games/${ID}/related`, () => ({ related: [] }));
on('GET', `/api/games/${ID}/remaster`, () => ({ remaster: null }));

// Rooms.
on('GET', '/api/rooms', () => ({ rooms: rooms.map(roomOut) }));
on('GET', '/api/rooms/active-spins', () => ({ spins: [] }));
on('GET', '/api/rooms/public', () => ({ rooms: [] }));
on('GET', '/api/rooms/deleted', () => ({ rooms: [] }));
on('GET', `/api/rooms/${ID}`, (m) => {
  const room = rooms.find((r) => r.id === m[1]);
  if (!room) throw new Error('That room is not in the demo.');
  return { room: roomOut(room) };
});
on('GET', `/api/rooms/${ID}/systems`, () => ({ systems: ['pc'] }));
on('GET', `/api/rooms/${ID}/members`, (m) => ({ members: members(m[1]) }));
on('GET', `/api/rooms/${ID}/suggestions`, () => ({ suggestions: [] }));
on('GET', `/api/rooms/${ID}/spin`, () => ({ spin: null }));
on('GET', `/api/rooms/${ID}/members/${ID}/stats`, () => ({ completedCount: 1, fullyCompletedCount: 0 }));
on('GET', `/api/rooms/${ID}/activity`, () => ({ entries: [], nextBefore: null }));

// Mini games: practice on your own only (see demo/lobby.ts). No lobbies with others, and no saved scores.
/** The game each practice lobby the demo opened plays, by lobby id (demo/lobby.ts runs them). */
export const soloLobbies = new Map<string, LobbyGameId>();
on('POST', '/api/minigames/lobbies', (_m, body): MiniGameLobbyDto => {
  if (body.solo !== true || !LOBBY_GAME_IDS.includes(body.game as LobbyGameId)) throw new Error('In the demo, mini games are played on your own.');
  const id = `solo-${soloLobbies.size + 1}`;
  soloLobbies.set(id, body.game as LobbyGameId);
  return { id, hostId: ME.id, visibility: 'code', game: body.game as LobbyGameId, timeLimit: false, solo: true, mine: true, code: null, players: [ME] };
});
on('DELETE', `/api/minigames/lobbies/${ID}`, () => undefined);
on('GET', '/api/minigames/lobbies', () => ({ lobbies: [] }));
on('GET', '/api/minigames/public-lobbies', () => ({ lobbies: [] }));
on('GET', '/api/minigames/bests', () => ({ bests: {}, friendRanks: {} }));
on('GET', '/api/minigames/ratings', () => ({ ratings: {} }));
on('GET', '/api/minigames/scores', (_m, _b, q) => ({ game: q.get('game'), version: 1, scope: q.get('scope'), period: q.get('period'), rows: [], myRank: null }));

/** Answers one API call the way the server would, from the demo's own data. */
export async function demoRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const url = new URL(path, 'http://demo');
  let body: Body = {};
  if (typeof options.body === 'string') {
    try {
      body = JSON.parse(options.body) as Body;
    } catch {
      body = {};
    }
  }
  for (const [m, pattern, handler] of routes) {
    if (m !== method) continue;
    const match = url.pathname.match(pattern);
    if (match) return structuredClone(handler(match, body, url.searchParams)) as T;
  }
  console.info('[demo] not handled:', method, url.pathname);
  throw new Error(method === 'GET' ? 'Not available in the demo.' : 'This is a demo: that change is not available here.');
}
