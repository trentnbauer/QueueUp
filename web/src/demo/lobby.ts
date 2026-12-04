/** The demo's mini games, played on your own: the server's own practice lobby (SpinLobby) run right here,
 * behind a stand-in WebSocket, so the games play exactly as they do on a real server. Nothing is saved. */
import { LOBBY_TICK_HZ, createLobbyGame } from '@queueup/shared';
import { SpinLobby } from '../../../server/src/services/spinLobby';
import { ME, soloLobbies } from './api';


const LOBBY_PATH = /\/api\/minigames\/lobbies\/([^/]+)\/lobby$/;

class DemoLobbySocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = 0;
  onopen: ((e: Event) => void) | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onclose: ((e: CloseEvent) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly lobby: SpinLobby | null;

  constructor(url: string) {
    super();
    const id = decodeURIComponent(new URL(url).pathname.match(LOBBY_PATH)?.[1] ?? '');
    const game = soloLobbies.get(id);
    this.lobby = game ? new SpinLobby(createLobbyGame(game), undefined, undefined, true) : null;
    setTimeout(() => this.open(), 0);
  }

  private open() {
    if (this.readyState !== 0) return;
    if (!this.lobby) return this.close(1008, 'Mini games with other people are not in the demo');
    const lobby = this.lobby;
    this.readyState = 1;
    this.onopen?.(new Event('open'));
    lobby.join(ME.id);
    let last = Date.now();
    const step = () => {
      try {
        const now = Date.now();
        lobby.tick(now - last);
        last = now;
        this.emit(lobby.snapshot(false, now, ME.id));
      } catch (err) {
        console.error('[demo] the mini game stopped', err);
        this.close(1011, 'The game stopped');
      }
    };
    this.emit(lobby.snapshot(false, Date.now(), ME.id));
    this.timer = setInterval(step, Math.round(1000 / LOBBY_TICK_HZ));
  }

  private emit(message: unknown) {
    if (this.readyState === 1) this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(message) }));
  }

  /** The same messages the server's hub takes (see spinLobbyHub.ts), for the one player. */
  send(raw: string) {
    const lobby = this.lobby;
    if (!lobby || this.readyState !== 1) return;
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    if (m.t === 'input') lobby.setInput(ME.id, m.dx, m.dy, m.run, m.at);
    else if (m.t === 'action') lobby.action(ME.id, m.name, m.run, m.at, m.behind);
    else if (m.t === 'tap') lobby.tap(ME.id, m.target, m.ms, m.run, m.at, m.behind);
    else if (m.t === 'ping' && typeof m.c === 'number') this.emit({ t: 'pong', c: m.c, s: Date.now() });
  }

  close(code = 1000, reason = '') {
    if (this.readyState >= 2) return;
    this.readyState = 3;
    clearInterval(this.timer);
    this.lobby?.leave(ME.id);
    this.onclose?.(new CloseEvent('close', { code, reason }));
  }
}

/** Sends the demo's lobby connections to DemoLobbySocket; anything else would need a server, so it is refused the same way. */
export function installDemoLobby() {
  window.WebSocket = DemoLobbySocket as unknown as typeof WebSocket;
}
