'use client';

import type { TicketSummary } from '@helpdesk/shared';
import { User } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { channelLabels, formatRelative } from '@/lib/labels';
import { Avatar, PriorityIndicator, SlaBadge, StatusBadge } from './indicators';

/**
 * Inbox rows (DESIGN §6.3): the whole row opens the ticket. Under 920 px priority and update
 * time hide; under 640 px status and assignee too, the SLA always stays (DESIGN §13).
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
  return (
    <Table className="table-fixed">
      <thead>
        <tr>
          <Th>Ticket</Th>
          <Th className="w-[128px] max-sm:hidden">Estado</Th>
          <Th className="w-[104px] max-nav:hidden">Prioridad</Th>
          <Th className="w-[118px]">SLA</Th>
          <Th className="w-[150px] max-sm:hidden">Asignado</Th>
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
                    {ticket.subject}
                  </Link>
                </span>
                <span className="block truncate text-[12.5px] text-ink-3">
                  {showCustomer ? (
                    <>
                      {ticket.customer.fullName}
                      {ticket.customer.company ? ` · ${ticket.customer.company.name}` : ''} ·{' '}
                    </>
                  ) : null}
                  {channelLabels[ticket.channel]}
                  {ticket.team ? ` · ${ticket.team.name}` : ''}
                </span>
              </Td>
              <Td className="max-sm:hidden">
                <StatusBadge status={ticket.status} />
              </Td>
              <Td className="max-nav:hidden">
                <PriorityIndicator priority={ticket.priority} />
              </Td>
              <Td>
                <SlaBadge
                  state={ticket.slaResolutionState}
                  dueAt={ticket.resolutionDueAt}
                  pausedAt={ticket.slaPausedAt}
                />
              </Td>
              <Td className="max-sm:hidden">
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
  );
}
