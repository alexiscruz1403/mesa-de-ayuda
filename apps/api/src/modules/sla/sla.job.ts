import type { TicketPriority } from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import { Prisma } from '../../generated/prisma/client';
import type { EventBus } from '../../lib/event-bus';
import { activity } from '../activity/activity.repository';
import { toTicketRef } from '../tickets/ticket-access';

type Kind = 'warning' | 'breached';
type Target = 'first_response' | 'resolution';

interface RaisedRow {
  id: string;
  number: bigint;
  subject: string;
  customerId: string;
  teamId: string | null;
  assigneeId: string | null;
  priority: TicketPriority;
  dueAt: Date;
}

export interface SlaCheckResult {
  warning: number;
  breached: number;
}

const returning = Prisma.sql`RETURNING id, number, subject, customer_id AS "customerId",
  team_id AS "teamId", assignee_id AS "assigneeId", priority::text AS priority`;

/**
 * One `UPDATE … WHERE state = X … RETURNING` per transition (SPEC §5.5 step 6). The WHERE only
 * matches tickets that still have to move, so running it twice changes nothing the second time
 * (RNF-11). Breaches go first: a ticket already past its due date skips the warning.
 */
function raise(now: Date, target: Target, kind: Kind) {
  const running = Prisma.sql`sla_paused_at IS NULL AND status IN ('new', 'open')`;
  if (target === 'first_response') {
    const pending = Prisma.sql`${running} AND first_responded_at IS NULL`;
    return kind === 'breached'
      ? Prisma.sql`UPDATE tickets SET sla_first_response_state = 'breached', updated_at = ${now}
          WHERE sla_first_response_state IN ('ok', 'warning') AND ${pending}
            AND first_response_due_at < ${now}
          ${returning}, first_response_due_at AS "dueAt"`
      : Prisma.sql`UPDATE tickets SET sla_first_response_state = 'warning', updated_at = ${now}
          WHERE sla_first_response_state = 'ok' AND ${pending}
            AND first_response_warn_at <= ${now}
          ${returning}, first_response_due_at AS "dueAt"`;
  }
  return kind === 'breached'
    ? Prisma.sql`UPDATE tickets SET sla_resolution_state = 'breached', updated_at = ${now}
        WHERE sla_resolution_state IN ('ok', 'warning') AND ${running}
          AND resolution_due_at < ${now}
        ${returning}, resolution_due_at AS "dueAt"`
    : Prisma.sql`UPDATE tickets SET sla_resolution_state = 'warning', updated_at = ${now}
        WHERE sla_resolution_state = 'ok' AND ${running}
          AND resolution_warn_at <= ${now}
        ${returning}, resolution_due_at AS "dueAt"`;
}

const steps: [Target, Kind][] = [
  ['first_response', 'breached'],
  ['first_response', 'warning'],
  ['resolution', 'breached'],
  ['resolution', 'warning'],
];

/**
 * The SLA check that runs every minute: raises states, writes the activity in the same
 * transaction, and then alerts (notifications and sockets) through the event bus.
 */
export async function runSlaCheck(
  db: Db,
  bus: EventBus,
  now = new Date(),
): Promise<SlaCheckResult> {
  const raised: { row: RaisedRow; target: Target; kind: Kind }[] = [];
  await db.$transaction(async (tx) => {
    for (const [target, kind] of steps) {
      const rows = await tx.$queryRaw<RaisedRow[]>(raise(now, target, kind));
      for (const row of rows) {
        await activity.record(tx, row.id, null, [
          {
            type: kind === 'warning' ? 'sla_warning' : 'sla_breached',
            data: { target, dueAt: row.dueAt.toISOString() },
          },
        ]);
        raised.push({ row, target, kind });
      }
    }
  });

  for (const { row, target, kind } of raised) {
    const ticket = toTicketRef(row);
    await bus.emit('ticket.sla', {
      ticket,
      kind,
      target,
      priority: row.priority,
      dueAt: row.dueAt.toISOString(),
    });
    await bus.emit('ticket.updated', {
      ticket,
      actor: null,
      previous: { teamId: ticket.teamId, assigneeId: ticket.assigneeId },
    });
  }
  return {
    warning: raised.filter((r) => r.kind === 'warning').length,
    breached: raised.filter((r) => r.kind === 'breached').length,
  };
}
