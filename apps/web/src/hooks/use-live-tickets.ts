'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { queryKeys } from '@/lib/query-keys';
import { useSocketEvent, useSocketStatus } from './use-socket';

/**
 * Inbox that updates itself (SPEC §8 stage 3): `ticket:created` / `ticket:updated` refetch the
 * lists and the counters, batched so a burst of changes costs one request.
 */
export function useLiveTickets() {
  const queryClient = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = () => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      void queryClient.invalidateQueries({ queryKey: queryKeys.ticketsAll });
    }, 400);
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  useSocketEvent('ticket:created', refresh);
  useSocketEvent('ticket:updated', refresh);
  // Whatever changed while disconnected.
  useSocketStatus(refresh);
}
