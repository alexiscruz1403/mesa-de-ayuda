'use client';

import type { Notification, UnreadCount } from '@helpdesk/shared';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { queryKeys } from '@/lib/query-keys';

/** Unread notifications of the signed-in staff member; kept fresh by `notification:new`. */
export function useUnreadCount() {
  const { user } = useSession();
  return useQuery({
    queryKey: queryKeys.unreadCount,
    queryFn: () => apiFetch<UnreadCount>('/notifications/unread-count'),
    enabled: user?.kind === 'staff',
    staleTime: 60_000,
  });
}

/** One line for the toast and the list. */
export function describeNotification(n: Notification): { title: string; detail: string | null } {
  const by = typeof n.data.by === 'string' ? n.data.by : null;
  const ticket = n.ticket ? `#${n.ticket.number} ${n.ticket.subject}` : 'un ticket';
  switch (n.type) {
    case 'ticket_assigned':
      return {
        title: by ? `${by} te asignó ${ticket}` : `Te asignaron ${ticket}`,
        detail: null,
      };
    case 'new_message': {
      const preview = typeof n.data.preview === 'string' ? n.data.preview : null;
      const files = typeof n.data.attachments === 'number' ? n.data.attachments : 0;
      return {
        title: `${by ?? 'El cliente'} respondió en ${ticket}`,
        detail:
          preview ??
          (files > 0
            ? `${files} archivo${files === 1 ? '' : 's'} adjunto${files === 1 ? '' : 's'}`
            : null),
      };
    }
    default:
      return { title: `Novedad en ${ticket}`, detail: null };
  }
}
