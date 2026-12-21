'use client';

import type { TicketSummary } from '@helpdesk/shared';
import { User } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CardList, ListCard } from '@/components/ui/card-list';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { channelLabels, formatRelative } from '@/lib/labels';
import { Highlighted, SearchSnippet } from './highlighted';
import { Avatar, PriorityIndicator, SlaBadge, StatusBadge } from './indicators';

/**
 * Inbox rows (DESIGN §6.3): the whole row opens the ticket. Under 920 px priority and update
 * time hide; under 640 px the table becomes cards (DESIGN §13).
 */
export function TicketTable({
  tickets,
  hrefOf,
  showCustomer = true,
}: {
  tickets: TicketSummary[];
  hrefOf: (ticket: TicketSummary) => string;
  showCustomer?: boolean;
}) {
  const router = useRouter();
  const meta = (ticket: TicketSummary) => (
    <>
      {showCustomer ? (
        <>
          {ticket.customer.fullName}
          {ticket.customer.company ? ` · ${ticket.customer.company.name}` : ''} ·{' '}
        </>
      ) : null}
      {channelLabels[ticket.channel]}
      {ticket.team ? ` · ${ticket.team.name}` : ''}
    </>
  );
  return (
    <>
      <CardList>
        {tickets.map((ticket) => (
          <ListCard
            key={ticket.id}
            href={hrefOf(ticket)}
            title={
              <>
                <span className="mr-1.5 font-mono text-[11.5px] font-normal text-ink-3">
                  #{ticket.number}
                </span>
                <Highlighted text={ticket.highlight?.subject ?? ticket.subject} />
              </>
            }
            meta={
              <>
                {meta(ticket)}
                <SearchSnippet snippet={ticket.highlight?.snippet} />
              </>
            }
            badges={
              <>
                <StatusBadge status={ticket.status} />
                <PriorityIndicator priority={ticket.priority} />
                <SlaBadge
                  state={ticket.slaResolutionState}
                  dueAt={ticket.resolutionDueAt}
                  pausedAt={ticket.slaPausedAt}
                />
                <span className="ml-auto flex items-center gap-1.5 text-[12.5px] text-ink-3">
                  {ticket.assignee ? (
                    <>
                      <Avatar name={ticket.assignee.fullName} size="xs" />
                      {ticket.assignee.fullName.split(' ')[0]}
                    </>
                  ) : (
                    'Sin asignar'
                  )}
                </span>
              </>
            }
          />
        ))}
      </CardList>
      <Table hideOnMobile className="table-fixed">
        <thead>
          <tr>
            <Th>Ticket</Th>
            <Th className="w-[128px]">Estado</Th>
            <Th className="w-[104px] max-nav:hidden">Prioridad</Th>
            <Th className="w-[168px]">SLA</Th>
            <Th className="w-[150px]">Asignado</Th>
            <Th className="w-[104px] max-nav:hidden">Actualizado</Th>
          </tr>
        </thead>
        <tbody>
          {tickets.map((ticket) => {
            const href = hrefOf(ticket);
            return (
              <Tr
                key={ticket.id}
                className="cursor-pointer hover:bg-hover"
                onClick={() => router.push(href)}
              >
                <Td className="py-1.5">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className="shrink-0 font-mono text-[11.5px] text-ink-3">
                      #{ticket.number}
                    </span>
                    <Link
                      href={href}
                      onClick={(e) => e.stopPropagation()}
                      className="truncate font-medium outline-none focus-visible:underline"
                    >
                      <Highlighted text={ticket.highlight?.subject ?? ticket.subject} />
                    </Link>
                  </span>
                  <span className="block truncate text-[12.5px] text-ink-3">{meta(ticket)}</span>
                  <SearchSnippet snippet={ticket.highlight?.snippet} />
                </Td>
                <Td>
                  <StatusBadge status={ticket.status} />
                </Td>
                <Td className="max-nav:hidden">
                  <PriorityIndicator priority={ticket.priority} />
                </Td>
                <Td className="overflow-hidden">
                  <SlaBadge
                    compact
                    state={ticket.slaResolutionState}
                    dueAt={ticket.resolutionDueAt}
                    pausedAt={ticket.slaPausedAt}
                  />
                </Td>
                <Td>
                  {ticket.assignee ? (
                    <span className="flex min-w-0 items-center gap-2">
                      <Avatar name={ticket.assignee.fullName} size="xs" />
                      <span className="truncate text-ink-2">
                        {ticket.assignee.fullName.split(' ')[0]}
                      </span>
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5 text-ink-3">
                      <User aria-hidden className="size-3.5" strokeWidth={1.75} />
                      Sin asignar
                    </span>
                  )}
                </Td>
                <Td className="font-mono text-[11.5px] text-ink-3 max-nav:hidden">
                  <time dateTime={ticket.updatedAt}>{formatRelative(ticket.updatedAt)}</time>
                </Td>
              </Tr>
            );
          })}
        </tbody>
      </Table>
    </>
  );
}
