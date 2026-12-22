'use client';

import type { Page, TicketDetail, TicketStatus, TicketSummary } from '@helpdesk/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, ChevronRight, MessagesSquare, Plus, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { QueryError } from '@/components/query-state';
import { ListSkeleton, TicketSkeleton } from '@/components/skeletons';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { SlidingThumb } from '@/components/ui/sliding-thumb';
import { TabPanel } from '@/components/ui/tabs';
import { TicketConversation } from '@/components/chat/ticket-conversation';
import { useLiveTickets } from '@/hooks/use-live-tickets';
import { ApiRequestError, apiFetch } from '@/lib/api-client';
import { formatDateTime, formatRelative } from '@/lib/labels';
import { qs } from '@/lib/query-string';
import { queryKeys } from '@/lib/query-keys';
import { cn } from '@/lib/utils';
import { CsatCard } from './csat-card';
import { Highlighted, SearchSnippet } from './highlighted';
import { MergedBanner } from './merged-banner';
import { StatusBadge } from './indicators';
import { TicketNotFound } from './ticket-not-found';
import { ticketApi, useTicket, useTicketMutation } from './use-ticket';

type Filter = 'active' | 'done';
const doneStatuses: TicketStatus[] = ['resolved', 'closed'];
const activeStatuses: TicketStatus[] = ['new', 'open', 'pending', 'on_hold'];

function NewTicketButton() {
  return (
    <Button asChild>
      <Link href="/portal/tickets/new">
        <Plus aria-hidden />
        Nuevo ticket
      </Link>
    </Button>
  );
}

/** RF-16: the customer's own tickets, mobile first (cards instead of a table). */
export function PortalTicketList() {
  const [filter, setFilter] = useState<Filter>('active');
  useLiveTickets();
  const query = {
    status: (filter === 'active' ? activeStatuses : doneStatuses).join(','),
    sort: '-updatedAt',
  };
  const tickets = useInfiniteQuery({
    queryKey: queryKeys.tickets({ portal: true, ...query }),
    queryFn: ({ pageParam }) =>
      apiFetch<Page<TicketSummary>>(`/tickets${qs({ ...query, limit: 20, cursor: pageParam })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = tickets.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <>
      <PageHeader
        title="Mis tickets"
        refresh={[queryKeys.ticketsAll]}
        actions={<NewTicketButton />}
      />
      <div
        role="tablist"
        aria-label="Filtrar tickets"
        className="relative mb-3 inline-grid auto-cols-fr grid-flow-col gap-1 rounded-[10px] bg-surface-3 p-1"
      >
        <SlidingThumb index={filter === 'active' ? 0 : 1} count={2} />
        {(
          [
            ['active', 'En curso'],
            ['done', 'Resueltos'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            id={`portal-tab-${value}`}
            aria-controls="portal-panel"
            aria-selected={filter === value}
            onClick={() => setFilter(value)}
            className={cn(
              'relative h-[30px] cursor-pointer rounded-[7px] px-3 text-[13px] font-medium transition-colors duration-150',
              filter === value ? 'text-ink' : 'text-ink-2 hover:text-ink',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <TabPanel id="portal" value={filter} className="rounded-lg bg-surface shadow-ring">
        {tickets.isPending ? (
          <ListSkeleton />
        ) : tickets.isError ? (
          <QueryError error={tickets.error} onRetry={() => void tickets.refetch()} />
        ) : rows.length === 0 ? (
          filter === 'active' ? (
            <EmptyState
              icon={MessagesSquare}
              title="No tenés tickets en curso"
              description="Cuando nos escribas una consulta, vas a ver acá su estado y las respuestas del equipo."
              action={<NewTicketButton />}
            />
          ) : (
            <EmptyState
              icon={Check}
              title="Todavía no hay tickets resueltos"
              description="Los tickets que resolvamos van a quedar acá para que los consultes."
            />
          )
        ) : (
          <>
            <ul className="divide-y divide-line">
              {rows.map((ticket) => (
                <li key={ticket.id}>
                  <Link
                    href={`/portal/tickets/${ticket.number}`}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-hover focus-visible:bg-hover"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium">
                        <span className="font-mono text-[12.5px] font-normal text-ink-3">
                          #{ticket.number}
                        </span>{' '}
                        <Highlighted text={ticket.highlight?.subject ?? ticket.subject} />
                      </p>
                      <SearchSnippet snippet={ticket.highlight?.snippet} />
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-[12.5px] text-ink-3">
                        <StatusBadge status={ticket.status} />
                        <span>
                          {ticket.category ? `${ticket.category.name} · ` : ''}actualizado{' '}
                          {formatRelative(ticket.updatedAt)}
                        </span>
                      </p>
                    </div>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3" />
                  </Link>
                </li>
              ))}
            </ul>
            {tickets.hasNextPage ? (
              <div className="flex justify-center border-t border-line p-3">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={tickets.isFetchingNextPage}
                  onClick={() => void tickets.fetchNextPage()}
                >
                  {tickets.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </TabPanel>
    </>
  );
}

/** The customer's view of one ticket: no internal data (team, assignee, tags, internal events). */
export function PortalTicketDetail({ number }: { number: number }) {
  const ticket = useTicket(number);
  if (ticket.isPending) {
    return <TicketSkeleton />;
  }
  if (ticket.isError) {
    if (ticket.error instanceof ApiRequestError && ticket.error.status === 404) {
      return <TicketNotFound backHref="/portal/tickets" backLabel="Volver a mis tickets" />;
    }
    return (
      <div className="rounded-lg bg-surface shadow-ring">
        <QueryError error={ticket.error} onRetry={() => void ticket.refetch()} />
      </div>
    );
  }
  return <PortalLoaded ticket={ticket.data} />;
}

function PortalLoaded({ ticket }: { ticket: TicketDetail }) {
  const status = useTicketMutation(
    ticket.number,
    (next: TicketStatus) => ticketApi.status(ticket.number, { status: next }),
    (updated) =>
      updated.status === 'resolved'
        ? 'Marcaste el ticket como resuelto. ¡Gracias!'
        : 'Reabriste el ticket. El equipo lo va a retomar.',
  );
  const active = !doneStatuses.includes(ticket.status);

  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-4">
      <header>
        <div className="mb-1 flex items-center gap-1">
          <Link
            href="/portal/tickets"
            className="inline-flex items-center gap-1.5 text-[13px] text-ink-2 hover:text-ink"
          >
            <ArrowLeft aria-hidden className="size-3.5" strokeWidth={1.75} />
            Mis tickets
          </Link>
          <RefreshButton keys={[queryKeys.ticket(ticket.number), queryKeys.ticketsAll]} />
        </div>
        <h1 className="text-[18px] font-semibold tracking-[-0.025em] text-balance">
          <span className="font-mono font-normal text-ink-3">#{ticket.number}</span>{' '}
          {ticket.subject}
        </h1>
        <p className="mt-2 flex flex-wrap items-center gap-2.5 text-[12.5px] text-ink-3">
          <StatusBadge status={ticket.status} />
          <span>
            {ticket.category ? `${ticket.category.name} · ` : ''}creado{' '}
            {formatDateTime(ticket.createdAt)}
          </span>
        </p>
      </header>

      <section className="rounded-lg bg-surface p-5 shadow-ring">
        <h2 className="mb-2 text-[13px] font-semibold text-ink-2">Tu consulta</h2>
        <p className="text-[14px] leading-relaxed whitespace-pre-wrap">{ticket.description}</p>
      </section>

      {ticket.mergedInto ? (
        <MergedBanner
          target={ticket.mergedInto}
          href={`/portal/tickets/${ticket.mergedInto.number}`}
        />
      ) : null}

      {ticket.mergedInto ? null : (
        <section className="flex flex-col gap-3 rounded-lg bg-surface p-5 shadow-ring sm:flex-row sm:items-center sm:justify-between">
          {active ? (
            <>
              <p className="text-[13.5px] text-ink-2">¿Ya se solucionó? Avisanos y lo cerramos.</p>
              <Button
                variant="secondary"
                loading={status.isPending}
                onClick={() => status.mutate('resolved')}
              >
                <Check aria-hidden />
                {status.isPending ? 'Guardando…' : 'Marcar como resuelto'}
              </Button>
            </>
          ) : ticket.status === 'resolved' ? (
            <>
              <p className="text-[13.5px] text-ink-2">
                ¿El problema volvió? Podés reabrirlo durante unos días después de resuelto.
              </p>
              <Button
                variant="secondary"
                loading={status.isPending}
                onClick={() => status.mutate('open')}
              >
                <RotateCcw aria-hidden />
                {status.isPending ? 'Reabriendo…' : 'Reabrir'}
              </Button>
            </>
          ) : (
            <p className="text-[13.5px] text-ink-2">
              Este ticket está cerrado. Si necesitás algo más,{' '}
              <Link
                href="/portal/tickets/new"
                className="font-medium text-accent-text hover:underline"
              >
                creá un ticket nuevo
              </Link>
              .
            </p>
          )}
        </section>
      )}

      {(ticket.status === 'resolved' || ticket.status === 'closed') && !ticket.mergedInto ? (
        <CsatCard ticket={ticket} />
      ) : null}

      <TicketConversation ticket={ticket} perspective="customer" />
    </div>
  );
}
