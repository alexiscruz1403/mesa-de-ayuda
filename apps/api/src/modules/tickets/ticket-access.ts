import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';
import type { Actor } from '../../lib/actor';
import type { TicketRef } from '../../lib/event-bus';
import { NotFoundError } from '../../lib/errors';
import { slaTicketSelect } from '../sla/sla.service';
import { scopeWhere } from './tickets.policy';

export const ticketRefSelect = {
  id: true,
  number: true,
  subject: true,
  customerId: true,
  teamId: true,
  assigneeId: true,
  resolvedAt: true,
  ...slaTicketSelect,
} satisfies Prisma.TicketSelect;

export type AccessibleTicket = Omit<
  Prisma.TicketGetPayload<{ select: typeof ticketRefSelect }>,
  'number'
> & { number: number };

export const ticketNotFound = () =>
  new NotFoundError('TICKET_NOT_FOUND', 'No encontramos ese ticket');

export function toTicketRef(row: {
  id: string;
  number: number | bigint;
  subject: string;
  customerId: string;
  teamId: string | null;
  assigneeId: string | null;
}): TicketRef {
  return {
    id: row.id,
    number: Number(row.number),
    subject: row.subject,
    customerId: row.customerId,
    teamId: row.teamId,
    assigneeId: row.assigneeId,
  };
}

/**
 * The ownership scope of `tickets.policy.ts` for the modules that hang from a ticket (messages,
 * attachments, sockets). Out of scope is "not found" (RNF-03).
 */
export class TicketAccess {
  constructor(private readonly db: Db) {}

  async scope(actor: Actor): Promise<Prisma.TicketWhereInput> {
    if (actor.kind !== 'staff' || actor.role !== 'agent') return scopeWhere(actor, []);
    const rows = await this.db.teamMember.findMany({
      where: { userId: actor.id },
      select: { teamId: true },
    });
    return scopeWhere(
      actor,
      rows.map((row) => row.teamId),
    );
  }

  async byNumber(actor: Actor, number: number): Promise<AccessibleTicket> {
    const row = await this.db.ticket.findFirst({
      where: { AND: [{ number: BigInt(number) }, await this.scope(actor)] },
      select: ticketRefSelect,
    });
    if (!row) throw ticketNotFound();
    return { ...row, number: Number(row.number) };
  }

  async byId(actor: Actor, id: string): Promise<AccessibleTicket | null> {
    const row = await this.db.ticket.findFirst({
      where: { AND: [{ id }, await this.scope(actor)] },
      select: ticketRefSelect,
    });
    return row ? { ...row, number: Number(row.number) } : null;
  }
}
