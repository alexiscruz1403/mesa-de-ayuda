'use client';

import type { Team, User } from '@helpdesk/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';
import { toast } from 'sonner';
import { describeNotification } from '@/components/notifications/use-notifications';
import { useSocketEvent } from '@/hooks/use-socket';
import { queryKeys } from '@/lib/query-keys';
import { startSocket } from '@/lib/socket';
import { requestLeave } from '@/lib/unsaved';

/** Opens the socket with the session and keeps app-wide caches in sync (tickets opened anywhere). */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  useEffect(() => startSocket(), []);

  // A ticket that changed: its detail and timeline refetch if someone is looking at them.
  useSocketEvent('ticket:updated', ({ number }) => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.ticket(number) });
  });

  // RF-49: a toast, plus the bell and the list catch up.
  useSocketEvent('notification:new', (notification) => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll });
    const { title, detail } = describeNotification(notification);
    const ticket = notification.ticket;
    toast(title, {
      description: detail ?? undefined,
      action: ticket
        ? {
            label: 'Ver',
            onClick: () => requestLeave(() => router.push(`/app/tickets/${ticket.number}`)),
          }
        : undefined,
    });
  });

  // Presence of any staff member: the own menu and the team cards.
  useSocketEvent('presence:changed', ({ userId, presence }) => {
    queryClient.setQueryData<User>(queryKeys.me, (me) =>
      me && me.id === userId ? { ...me, presence } : me,
    );
    queryClient.setQueryData<Team[]>(queryKeys.teams, (teams) =>
      teams?.map((team) => ({
        ...team,
        members: team.members.map((m) => (m.userId === userId ? { ...m, presence } : m)),
      })),
    );
  });
  return children;
}
