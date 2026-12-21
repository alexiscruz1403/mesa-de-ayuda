'use client';

import type { Notification, TicketStatus, UnreadCount } from '@helpdesk/shared';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { formatDateTime, priorityLabels, slaTargetLabels, statusLabels } from '@/lib/labels';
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
      if (n.data.isInternal === true) {
        return { title: `${by ?? 'Alguien'} dejó una nota interna en ${ticket}`, detail: preview };
      }
      return {
        title: `${by ?? 'El cliente'} respondió en ${ticket}`,
        detail:
          preview ??
          (files > 0
            ? `${files} archivo${files === 1 ? '' : 's'} adjunto${files === 1 ? '' : 's'}`
            : null),
      };
    }
    case 'new_ticket':
      return { title: `${by ?? 'Un cliente'} abrió el ticket ${ticket}`, detail: null };
    case 'ticket_status': {
      const to = n.data.to as TicketStatus | undefined;
      const from = n.data.from as TicketStatus | undefined;
      const who = by ?? 'El cliente';
      if (to === 'resolved') return { title: `${who} marcó ${ticket} como resuelto`, detail: null };
      if (from === 'resolved' || from === 'closed') {
        return { title: `${who} reabrió ${ticket}`, detail: null };
      }
      return {
        title: `${who} cambió el estado de ${ticket}`,
        detail: to && to in statusLabels ? `Ahora: ${statusLabels[to]}` : null,
      };
    }
    case 'sla_warning':
    case 'sla_breached': {
      const target =
        slaTargetLabels[n.data.target === 'first_response' ? 'first_response' : 'resolution'];
      const priority = n.data.priority as keyof typeof priorityLabels | undefined;
      const due = typeof n.data.dueAt === 'string' ? n.data.dueAt : null;
      const urgent = priority === 'urgent' ? 'Urgente. ' : '';
      return n.type === 'sla_warning'
        ? {
            title: `El SLA de ${target} de ${ticket} está en riesgo`,
            detail: due ? `${urgent}Vence el ${formatDateTime(due)}` : urgent || null,
          }
        : {
            title: `Venció el SLA de ${target} de ${ticket}`,
            detail: due ? `${urgent}Venció el ${formatDateTime(due)}` : urgent || null,
          };
    }
    case 'ticket_escalated': {
      const to = typeof n.data.to === 'string' ? n.data.to : 'otro agente';
      return {
        title: `${ticket} pasó a ${to}`,
        detail: 'Era urgente y venció su SLA: lo escalamos dentro del equipo.',
      };
    }
    case 'csat_received': {
      const rating = typeof n.data.rating === 'number' ? n.data.rating : null;
      const comment = typeof n.data.preview === 'string' ? n.data.preview : null;
      return {
        title: `${by ?? 'El cliente'} calificó ${ticket}${rating ? ` con ${rating} de 5` : ''}`,
        detail: comment,
      };
    }
    default:
      return { title: `Novedad en ${ticket}`, detail: null };
  }
}
