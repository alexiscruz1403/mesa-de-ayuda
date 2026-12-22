import type { SessionUser, TicketDetail, TicketSummary } from '@helpdesk/shared';
import type { QueryClient } from '@tanstack/react-query';
import { cannedQuery } from '@/components/canned/use-canned';
import { settingsQuery } from '@/components/chat/uploads';
import {
  inboxQuery,
  noInboxFilters,
  portalQuery,
  viewCountsQuery,
} from '@/components/tickets/ticket-lists';
import { categoriesQuery, tagsQuery, teamsQuery } from '@/components/tickets/use-catalog';
import { ticketQuery, timelineQuery } from '@/components/tickets/use-ticket';
import { isOffline } from '@/lib/offline/connection';
import { queryKeys } from '@/lib/query-keys';

const MAX_TICKETS = 25;
const AT_ONCE = 3;

/** The person asked the browser to use less data. */
const savesData = () =>
  (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;

/** Asks the service worker to keep these pages, so they open without a connection. */
export async function savePages(paths: string[]) {
  if (!('serviceWorker' in navigator)) return;
  const { active } = await navigator.serviceWorker.ready;
  active?.postMessage({ type: 'save-pages', paths });
}

/** The ticket changed since it was saved, or it never was. */
function isOutdated(queryClient: QueryClient, ticket: TicketSummary): boolean {
  const saved = queryClient.getQueryData<TicketDetail>(queryKeys.ticket(ticket.number));
  const timeline = queryClient.getQueryState(queryKeys.ticketTimeline(ticket.number));
  return (
    !timeline?.data ||
    timeline.dataUpdatedAt < new Date(ticket.updatedAt).getTime() ||
    saved?.updatedAt !== ticket.updatedAt
  );
}

/**
 * Saves what the person will probably need without a connection: the first page of their list, those
 * tickets with their conversations, and what the forms use. It only asks for what changed.
 */
export async function prefetchForOffline(
  queryClient: QueryClient,
  user: SessionUser,
  cancelled: () => boolean,
): Promise<void> {
  const stop = () => cancelled() || isOffline();
  if (savesData() || stop()) return;
  const staff = user.kind === 'staff';
  const base = staff ? '/app' : '/portal';
  const screens = staff
    ? ['/app/inbox', '/app/tickets/new', '/app/notifications', '/app/customers']
    : ['/portal/tickets', '/portal/tickets/new'];

  // One list that fails does not stop the rest: what can be saved is saved.
  const lists = staff
    ? [inboxQuery({ ...noInboxFilters, view: user.role === 'agent' ? 'mine' : 'all' })]
    : [portalQuery('active'), portalQuery('done')];
  const [pages] = await Promise.all([
    Promise.allSettled(
      lists.map((list) => queryClient.fetchInfiniteQuery({ ...list, staleTime: 30_000 })),
    ),
    queryClient.prefetchQuery(categoriesQuery),
    queryClient.prefetchQuery(settingsQuery),
    ...(staff
      ? [
          queryClient.prefetchQuery(tagsQuery),
          queryClient.prefetchQuery(teamsQuery),
          queryClient.prefetchQuery(cannedQuery),
          queryClient.prefetchQuery({ ...viewCountsQuery, staleTime: 30_000 }),
        ]
      : []),
  ]);
  const tickets = pages
    .flatMap((page) => (page.status === 'fulfilled' ? (page.value.pages[0]?.data ?? []) : []))
    .slice(0, MAX_TICKETS);
  if (stop()) return;
  void savePages([...screens, ...tickets.map((t) => `${base}/tickets/${t.number}`)]);

  const queue = tickets.filter((ticket) => isOutdated(queryClient, ticket));
  const worker = async () => {
    for (let ticket = queue.shift(); ticket && !stop(); ticket = queue.shift()) {
      await queryClient.prefetchQuery({ ...ticketQuery(ticket.number), staleTime: 0 });
      await queryClient.prefetchQuery({ ...timelineQuery(ticket.number), staleTime: 0 });
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
}
