import { lazy, Suspense, type ComponentProps } from 'react';

// The lobby carries every mini game's rules and drawing code, about a quarter of the app's
// JavaScript, so it is only downloaded the first time someone opens a lobby.
const Panel = lazy(() => import('./LobbyPanel').then((m) => ({ default: m.LobbyPanel })));
const RoomDialog = lazy(() => import('./LobbyPanel').then((m) => ({ default: m.RoomLobbyDialog })));

export function LobbyPanel(props: ComponentProps<typeof Panel>) {
  return (
    <Suspense fallback={null}>
      <Panel {...props} />
    </Suspense>
  );
}

export function RoomLobbyDialog(props: ComponentProps<typeof RoomDialog>) {
  return (
    <Suspense fallback={null}>
      <RoomDialog {...props} />
    </Suspense>
  );
}
