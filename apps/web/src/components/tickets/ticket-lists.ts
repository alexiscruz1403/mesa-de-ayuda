import type { Page, TicketStatus, TicketSummary, ViewCounts } from '@helpdesk/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { qs } from '@/lib/query-string';

/** The lists of tickets, shared by their screens and by what is saved to read offline. */

export interface InboxFilters {
  view: string;
  sort: string;
  q: string;
  status: string;
  priority: string;
  teamId: string;
  assigneeId: string;
  tag: string;
}

export const noInboxFilters: Omit<InboxFilters, 'view'> = {
  sort: '-updatedAt',
  q: '',
  status: '',
  priority: '',
  teamId: '',
  assigneeId: '',
  tag: '',
};

const ticketPages = (key: object, query: object, limit: number) =>
  infiniteQueryOptions({
    queryKey: queryKeys.tickets(key),
    queryFn: ({ pageParam }) =>
      apiFetch<Page<TicketSummary>>(`/tickets${qs({ ...query, limit, cursor: pageParam })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

export const inboxQuery = (filters: InboxFilters) => ticketPages(filters, filters, 25);

export type PortalFilter = 'active' | 'done';
export const doneStatuses: TicketStatus[] = ['resolved', 'closed'];
const activeStatuses: TicketStatus[] = ['new', 'open', 'pending', 'on_hold'];

export function portalQuery(filter: PortalFilter) {
  const query = {
    status: (filter === 'active' ? activeStatuses : doneStatuses).join(','),
    sort: '-updatedAt',
  };
  return ticketPages({ portal: true, ...query }, query, 20);
}

export const viewCountsQuery = queryOptions({
  queryKey: queryKeys.viewCounts,
  queryFn: () => apiFetch<ViewCounts>('/tickets/views/counts'),
});
