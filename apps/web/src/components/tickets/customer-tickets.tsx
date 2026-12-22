'use client';

import type { Page, TicketSummary } from '@helpdesk/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Plus, Ticket } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/empty-state';
import { NotSaved, QueryError } from '@/components/query-state';
import { RowsSkeleton } from '@/components/skeletons';
import { Button } from '@/components/ui/button';
import { TableFooter } from '@/components/ui/table';
import { apiFetch } from '@/lib/api-client';
import { qs } from '@/lib/query-string';
import { queryKeys } from '@/lib/query-keys';
import { TicketTable } from './ticket-table';

/** Tickets of one customer, newest activity first, in the customer card (RF-07). */
export function CustomerTickets({ customerId }: { customerId: string }) {
  const tickets = useInfiniteQuery({
    queryKey: queryKeys.tickets({ customerId }),
    queryFn: ({ pageParam }) =>
      apiFetch<Page<TicketSummary>>(
        `/customers/${customerId}/tickets${qs({ limit: 10, cursor: pageParam })}`,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = tickets.data?.pages.flatMap((p) => p.data) ?? [];
  const newTicket = (
    <Button asChild variant="secondary" size="sm">
      <Link href={`/app/tickets/new?customerId=${customerId}`}>
        <Plus aria-hidden />
        Nuevo ticket
      </Link>
    </Button>
  );

  return (
    <section className="mt-4 rounded-lg bg-surface shadow-ring">
      <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
        <h2 className="text-[15px] font-semibold">Tickets</h2>
        {rows.length > 0 ? newTicket : null}
      </div>
      {tickets.isPending && tickets.isPaused ? (
        <NotSaved />
      ) : tickets.isPending ? (
        <RowsSkeleton rows={3} rowHeight={51} />
      ) : tickets.isError ? (
        <QueryError error={tickets.error} onRetry={() => void tickets.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Ticket}
          title="Todavía no hay tickets de este cliente"
          description="Cuando abra una consulta o la registrés por teléfono, aparece acá."
          action={newTicket}
          className="py-10"
        />
      ) : (
        <>
          <TicketTable
            tickets={rows}
            hrefOf={(t) => `/app/tickets/${t.number}`}
            showCustomer={false}
          />
          {tickets.hasNextPage ? (
            <TableFooter className="justify-center">
              <Button
                variant="secondary"
                size="sm"
                loading={tickets.isFetchingNextPage}
                onClick={() => void tickets.fetchNextPage()}
              >
                {tickets.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
              </Button>
            </TableFooter>
          ) : null}
        </>
      )}
    </section>
  );
}
