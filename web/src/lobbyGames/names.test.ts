import { describe, expect, it } from 'vitest';
import { LOBBY_GAME_IDS } from '@queueup/shared';
import { LOBBY_GAME_VIEWS } from '.';
import { lobbyGameNameKey, lobbyGameTaglineKey } from './names';

describe('lobby game text keys', () => {
  it('match every view', () => {
    for (const id of LOBBY_GAME_IDS) {
      expect(lobbyGameNameKey(id)).toBe(LOBBY_GAME_VIEWS[id].nameKey);
      expect(lobbyGameTaglineKey(id)).toBe(LOBBY_GAME_VIEWS[id].taglineKey);
    }
  });
});
