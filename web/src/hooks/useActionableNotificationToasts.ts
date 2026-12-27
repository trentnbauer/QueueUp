import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router';
import { useUi } from '../context/UiContext';
import { useToast } from '../context/ToastContext';
import { notificationsApi } from '../api/notifications';
import { gamesApi } from '../api/games';
import { apiPost } from '../api/client';
import { recentlyReportedAiResult, wasShownAsAiError } from '../ai/backgroundAi';
import { t } from '../i18n';

const POLL_INTERVAL_MS = 30_000;
/** Only notifications this recent when the app opens pop up as toasts. Anything older (say, a week of price lows
 * after time away) waits quietly in the notification list instead of covering the screen. */
const TOAST_MAX_AGE_ON_OPEN_MS = 5 * 60_000;

/** Bridges the notification feed to bottom-right toasts (issue #554, built on #553's
 * infrastructure) for notification types that carry an action - `playtime_mark_playing` (its own
 * Mark Playing action) and `price_drop` (issue #563 - a View action, jumping to the room/Personal
 * Shelf the game's in, same navigation NotificationFlyout.tsx's own room-scoped Link already
 * offers). What friends do (a game they rate highly, and so on) is deliberately not toasted: it
 * stays in the notifications list for when the person looks. Mounted once at the app root (see App.tsx) so a toast can appear regardless of which
 * view is on screen, not just when the notification flyout happens to be open. Shares the same
 * `['notifications', 'feed']` query key as the flyout's own useNotificationFeed - this hook's
 * always-on 30s poll keeps that cache warm for both, rather than the two independently fetching
 * the same endpoint. */
export function useActionableNotificationToasts() {
  const { user, refetch } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const ui = useUi();
  const queryClient = useQueryClient();
  const [toastSince] = useState(() => Date.now() - TOAST_MAX_AGE_ON_OPEN_MS);

  const { data } = useQuery({
    queryKey: ['notifications', 'feed'],
    queryFn: notificationsApi.feed,
    enabled: !!user,
    refetchInterval: POLL_INTERVAL_MS,
  });

  const markRead = useMutation({
    mutationFn: notificationsApi.markRead,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications', 'feed'] });
      queryClient.invalidateQueries({ queryKey: ['notifications', 'summary'] });
    },
  });

  const markPlaying = useMutation({
    mutationFn: (gameId: string) => gamesApi.updateStatus(gameId, { status: 'playing' }),
    onSuccess: () => {
      // Broad invalidation, same as useGames' own status mutation - a shelf/room game list
      // wherever this game happens to be shown should reflect the new status.
      queryClient.invalidateQueries({ queryKey: ['games'] });
    },
  });

  useEffect(() => {
    for (const notification of data?.notifications ?? []) {
      if (Date.parse(notification.createdAt) < toastSince) continue;
      // A sync found games on a console the person had unticked: ask before adding it back.
      if (notification.type === 'platform_unowned' && notification.platform && !notification.read) {
        const platform = notification.platform;
        const answer = async (add: boolean) => {
          try {
            await apiPost(`/api/me/owned-platforms/${platform}/answer`, { add });
          } catch (err) {
            ui.showError(err instanceof Error ? err.message : t('shell.toasts.saveFailed'));
            throw err;
          }
          queryClient.invalidateQueries({ queryKey: ['notifications', 'feed'] });
          queryClient.invalidateQueries({ queryKey: ['notifications', 'summary'] });
          if (add) void refetch();
        };
        showToast({
          id: `notification-${notification.id}`,
          message: notification.message,
          actions: [
            { label: t('shell.toasts.yesAddIt'), onClick: () => answer(true) },
            { label: t('common.no'), onClick: () => answer(false) },
          ],
          onDismiss: () => markRead.mutate(notification.id),
        });
        continue;
      }
      // The AI duplicate finder finished with games ready to merge. If the Find duplicates dialog is
      // open the person is already looking at the result, so just clear it; otherwise a toast with a
      // Review button (also reachable from the bell).
      if (notification.type === 'merge_suggestions' && !notification.read) {
        // (Or this browser has just announced the same scan itself.)
        if (ui.isOpen('duplicates') || recentlyReportedAiResult()) {
          markRead.mutate(notification.id);
          continue;
        }
        showToast({
          id: `notification-${notification.id}`,
          message: notification.message,
          onOpen: () => ui.openDialog('duplicates'),
          actions: [{ label: t('shell.toasts.reviewMerges'), onClick: () => ui.openDialog('duplicates') }],
          onDismiss: () => markRead.mutate(notification.id),
        });
        continue;
      }
      // An AI request failed (out of tokens, a provider error, the daily limit): say why, with a way to the AI settings. A
      // failure the screen that asked already showed is only marked read, so it is not announced twice.
      if (notification.type === 'ai_error' && !notification.read) {
        if (wasShownAsAiError(notification.message)) {
          markRead.mutate(notification.id);
          continue;
        }
        showToast({
          id: `notification-${notification.id}`,
          message: notification.message,
          onOpen: () => navigate('/settings/ai'),
          actions: [{ label: t('shell.toasts.aiSettings'), onClick: () => navigate('/settings/ai') }],
          onDismiss: () => markRead.mutate(notification.id),
        });
        continue;
      }
      // A background AI job finished with nothing to review.
      if (notification.type === 'ai_update' && !notification.read) {
        if (recentlyReportedAiResult()) {
          markRead.mutate(notification.id);
          continue;
        }
        showToast({ id: `notification-${notification.id}`, message: notification.message, actions: [], onDismiss: () => markRead.mutate(notification.id) });
        continue;
      }
      // A sync found games that look adult: one toast that opens the "hide from your public library?" prompt.
      if (notification.type === 'sensitive_games' && !notification.read) {
        if (ui.isOpen('sensitiveGames')) {
          markRead.mutate(notification.id);
          continue;
        }
        showToast({
          id: `notification-${notification.id}`,
          message: notification.message,
          onOpen: () => ui.openDialog('sensitiveGames'),
          actions: [{ label: t('shell.toasts.reviewHidden'), onClick: () => ui.openDialog('sensitiveGames') }],
          onDismiss: () => markRead.mutate(notification.id),
        });
        continue;
      }
      if (notification.gameId === null) continue;
      const gameId = notification.gameId;

      // Jump to the room/Personal Shelf the game's in and open its card (clicking the toast text, or
      // View, both do this).
      const openGame = () => {
        navigate(notification.roomId ? `/room/${notification.roomId}` : '/');
        ui.selectGame(gameId);
      };

      if (notification.type === 'playtime_mark_playing') {
        showToast({
          onOpen: openGame,
          id: `notification-${notification.id}`,
          message: notification.message,
          // mutateAsync (not the fire-and-forget mutate) so ToastStack's action handler can await
          // it and only dismiss the toast on actual success - see ToastStack.tsx's bug-fix comment.
          actions: [{ label: t('shell.toasts.markPlaying'), onClick: () => markPlaying.mutateAsync(gameId) }],
          onDismiss: () => markRead.mutate(notification.id),
        });
      } else if (notification.type === 'room_game_beaten') {
        // Another member beat a room game: review it, and mark it Beaten on your own shelf (the
        // review sheet does the shelf sync once it's saved or skipped, so the review goes with it).
        showToast({
          id: `notification-${notification.id}`,
          message: notification.message,
          onOpen: openGame,
          actions: [
            {
              label: t('shell.toasts.reviewIt'),
              onClick: () => {
                openGame();
                ui.openDialog('review', { gameId, syncShelf: true });
              },
            },
            {
              label: t('shell.toasts.markBeaten'),
              onClick: async () => {
                try {
                  await gamesApi.syncShelfBeaten(gameId);
                } catch (err) {
                  ui.showError(err instanceof Error ? err.message : t('shell.toasts.shelfFailed'));
                  throw err;
                }
                void queryClient.invalidateQueries({ queryKey: ['games'] });
                ui.notify(t('shell.toasts.markedBeaten'));
              },
            },
          ],
          onDismiss: () => markRead.mutate(notification.id),
        });
      } else if (notification.type === 'price_drop') {
        showToast({
          id: `notification-${notification.id}`,
          message: notification.message,
          onOpen: openGame,
          actions: [{ label: t('common.view'), onClick: openGame }],
          onDismiss: () => markRead.mutate(notification.id),
        });
      }
    }
    // markRead/markPlaying/switchView are stable across renders (useMutation identity /
    // useState setter), and including them would re-run this for every unrelated render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, showToast, toastSince]);
}
