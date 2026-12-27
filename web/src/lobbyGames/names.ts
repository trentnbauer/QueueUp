import type { LobbyGameId } from '@queueup/shared';
import type { MessageKey } from '../i18n';

// The text keys of a lobby game, without its renderer: the shell, the Games page and the admin
// lists only need the name, and importing LOBBY_GAME_VIEWS for it pulled every game's drawing code
// into the first download. Each view's own nameKey/taglineKey/hintKey follow the same pattern.
export const lobbyGameNameKey = (id: LobbyGameId): MessageKey => `spin.lobby.${id}.name`;
export const lobbyGameTaglineKey = (id: LobbyGameId): MessageKey => `spin.lobby.${id}.tagline`;
