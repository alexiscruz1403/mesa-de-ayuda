import type { TicketEvent, TicketEventType } from '@helpdesk/shared';
import type { Prisma } from '../../generated/prisma/client';
import type { Actor } from '../../lib/actor';

export interface EventInput {
  type: TicketEventType;
  data?: Record<string, unknown>;
}

const eventInclude = {
  actorUser: { select: { fullName: true } },
  actorCustomer: { select: { fullName: true } },
} satisfies Prisma.TicketEventInclude;

type EventRow = Prisma.TicketEventGetPayload<{ include: typeof eventInclude }>;

/** `null` actor = the system (automations and jobs, stage 4). */
function actorColumns(actor: Actor | null) {
  if (!actor) return { actorType: 'system' as const };
  return actor.kind === 'customer'
    ? { actorType: 'customer' as const, actorCustomerId: actor.id }
    : { actorType: 'user' as const, actorUserId: actor.id };
}

export function toEventDto(row: EventRow): TicketEvent {
  return {
    id: row.id,
    type: row.type,
    actor: {
      type: row.actorType,
      id: row.actorUserId ?? row.actorCustomerId,
      name: row.actorUser?.fullName ?? row.actorCustomer?.fullName ?? null,
    },
    data: (row.data ?? {}) as Record<string, unknown>,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Ticket activity history (RF-43). Writes go inside the caller's transaction. */
export const activity = {
  async record(
    tx: Prisma.TransactionClient,
    ticketId: string,
    actor: Actor | null,
    events: EventInput[],
  ): Promise<void> {
    if (events.length === 0) return;
    const columns = actorColumns(actor);
    // One millisecond apart so the timeline keeps the order in which they happened.
    const base = Date.now();
    await tx.ticketEvent.createMany({
      data: events.map((event, index) => ({
        ticketId,
        ...columns,
        type: event.type,
        data: (event.data ?? {}) as Prisma.InputJsonValue,
        createdAt: new Date(base + index),
      })),
    });
  },

  async list(
    db: Prisma.TransactionClient,
    ticketId: string,
    types?: readonly string[],
  ): Promise<TicketEvent[]> {
    const rows = await db.ticketEvent.findMany({
      where: { ticketId, ...(types && { type: { in: [...types] } }) },
      include: eventInclude,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toEventDto);
  },
};
