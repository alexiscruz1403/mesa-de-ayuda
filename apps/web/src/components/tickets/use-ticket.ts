'use client';

import type { TicketDetail, TimelineItem } from '@helpdesk/shared';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-client';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';

export const ticketQuery = (number: number) =>
  queryOptions({
    queryKey: queryKeys.ticket(number),
    queryFn: () => apiFetch<TicketDetail>(`/tickets/${number}`),
  });

export const timelineQuery = (number: number) =>
  queryOptions({
    queryKey: queryKeys.ticketTimeline(number),
    queryFn: () => apiFetch<TimelineItem[]>(`/tickets/${number}/timeline`),
  });

export const useTicket = (number: number) => useQuery(ticketQuery(number));
export const useTimeline = (number: number) => useQuery(timelineQuery(number));

/**
 * Every ticket change answers with the updated ticket: it replaces the cache, and the timeline
 * and the lists are refetched (they gained an event or moved).
 */
export function useTicketMutation<V>(
  number: number,
  request: (vars: V) => Promise<TicketDetail>,
  success?: (ticket: TicketDetail, vars: V) => string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (ticket, vars) => {
      queryClient.setQueryData(queryKeys.ticket(number), ticket);
      void queryClient.invalidateQueries({ queryKey: queryKeys.ticketTimeline(number) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.ticketsAll });
      const message = success?.(ticket, vars);
      if (message) toast.success(message);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}

export const ticketApi = {
  update: (number: number, json: object) =>
    apiFetch<TicketDetail>(`/tickets/${number}`, { method: 'PATCH', json }),
  status: (number: number, json: { status: string; reason?: string }) =>
    apiFetch<TicketDetail>(`/tickets/${number}/status`, { method: 'POST', json }),
  assign: (number: number, json: object) =>
    apiFetch<TicketDetail>(`/tickets/${number}/assign`, { method: 'POST', json }),
  addTag: (number: number, tagId: string) =>
    apiFetch<TicketDetail>(`/tickets/${number}/tags`, { method: 'POST', json: { tagId } }),
  removeTag: (number: number, tagId: string) =>
    apiFetch<TicketDetail>(`/tickets/${number}/tags/${tagId}`, { method: 'DELETE' }),
};
