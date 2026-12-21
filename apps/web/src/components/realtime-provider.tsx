'use client';

import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect } from 'react';
import { useSocketEvent } from '@/hooks/use-socket';
import { queryKeys } from '@/lib/query-keys';
import { startSocket } from '@/lib/socket';

/** Opens the socket with the session and keeps app-wide caches in sync (tickets opened anywhere). */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  useEffect(() => startSocket(), []);

  // A ticket that changed: its detail and timeline refetch if someone is looking at them.
  useSocketEvent('ticket:updated', ({ number }) => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.ticket(number) });
  });

  return children;
}
