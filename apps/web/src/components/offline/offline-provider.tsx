'use client';

import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { mergeMessages } from '@/components/chat/use-ticket-room';
import { getAccessToken, refreshSession } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { onConnectionChange, startConnection } from '@/lib/offline/connection';
import { type Sent, closeOutbox, flushOutbox, openOutbox } from '@/lib/offline/outbox';
import { clearOtherPeople, startPersist } from '@/lib/offline/persist';
import { OfflineReadyContext } from '@/lib/offline/ready';
import { readSavedSession } from '@/lib/offline/saved-session';
import { queryKeys } from '@/lib/query-keys';
import { prefetchForOffline } from './prefetch';

/** Never hold the screen for long because of the storage of the browser. */
const OPEN_TIMEOUT_MS = 3_000;
/** The screen the person is waiting for goes first. */
const PREFETCH_DELAY_MS = 2_000;

/** Renews the session that was opened from the copy on the device. */
async function restoreSession() {
  if (!getAccessToken() && readSavedSession()) await refreshSession();
}

function onSent(queryClient: QueryClient, sent: Sent) {
  if (sent.kind === 'message') {
    mergeMessages(queryClient, sent.item.number, [sent.result]);
    void queryClient.invalidateQueries({ queryKey: queryKeys.ticket(sent.item.number) });
  } else {
    toast.success(
      sent.result ? `Creamos el ticket #${sent.result.number}` : 'Creamos tu ticket pendiente',
    );
  }
  void queryClient.invalidateQueries({ queryKey: queryKeys.ticketsAll });
}

/**
 * Work without a connection (SPEC §5.8): loads the data saved on the device before the screens,
 * keeps it up to date, and on reconnection renews the session, sends what was waiting and asks for
 * everything again, in that order.
 */
export function OfflineProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { user } = useSession();
  const userId = user?.id;
  const current = useRef(user);
  const lastUserId = useRef<string | null>(null);
  const [readyFor, setReadyFor] = useState<string | null>(null);
  useEffect(() => {
    current.current = user;
  });

  const prefetch = useCallback(
    (id: string) => {
      const person = current.current;
      if (person?.id !== id) return;
      prefetchForOffline(queryClient, person, () => current.current?.id !== id).catch(
        () => undefined,
      );
    },
    [queryClient],
  );

  useEffect(() => startConnection(restoreSession), []);

  useEffect(() => {
    if (!userId) return;
    let closed = false;
    let stopPersist: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Their session ended without signing out and someone else signed in.
    if (lastUserId.current && lastUserId.current !== userId) queryClient.clear();
    lastUserId.current = userId;

    const open = async () => {
      await clearOtherPeople(userId);
      const stop = await startPersist(queryClient, userId);
      if (closed) return stop();
      stopPersist = stop;
      await openOutbox(userId, (sent) => onSent(queryClient, sent));
    };
    const timeout = new Promise((resolve) => setTimeout(resolve, OPEN_TIMEOUT_MS));
    // Without storage (blocked, or full) the app works as always, only with a connection.
    void Promise.race([open().catch(() => undefined), timeout]).then(() => {
      if (closed) return;
      setReadyFor(userId);
      void flushOutbox();
      timer = setTimeout(() => prefetch(userId), PREFETCH_DELAY_MS);
    });

    const off = onConnectionChange((offline) => {
      if (offline) return;
      void flushOutbox()
        .then(() => queryClient.invalidateQueries())
        .then(() => prefetch(userId));
    });
    return () => {
      closed = true;
      clearTimeout(timer);
      off();
      stopPersist?.();
      closeOutbox();
    };
  }, [userId, queryClient, prefetch]);

  return (
    <OfflineReadyContext.Provider value={!userId || readyFor === userId}>
      {children}
    </OfflineReadyContext.Provider>
  );
}
