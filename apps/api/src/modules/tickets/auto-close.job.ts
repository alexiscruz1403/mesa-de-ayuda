import type { Db } from '../../db/prisma';
import { Prisma } from '../../generated/prisma/client';
import type { EventBus } from '../../lib/event-bus';
import { activity } from '../activity/activity.repository';
import { getGeneralSettings } from '../settings/settings.repository';
import { toTicketRef } from './ticket-access';

interface ClosedRow {
  id: string;
  number: bigint;
  subject: string;
  customerId: string;
  teamId: string | null;
  assigneeId: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * RF-17, SPEC §5.6: resolved tickets that nobody reopened close by themselves after
 * `auto_close_days`. One `UPDATE … WHERE status = 'resolved' RETURNING`: a second run finds nothing
 * left to close (RNF-11). 0 days turns it off.
 */
export async function runAutoClose(db: Db, bus: EventBus, now = new Date()): Promise<number> {
  const { autoCloseDays } = await getGeneralSettings(db);
  if (autoCloseDays <= 0) return 0;
  const limit = new Date(now.getTime() - autoCloseDays * DAY_MS);

  const closed = await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<ClosedRow[]>(Prisma.sql`
      UPDATE tickets SET status = 'closed', closed_at = ${now}, updated_at = ${now}
       WHERE status = 'resolved' AND resolved_at < ${limit}
      RETURNING id, number, subject, customer_id AS "customerId", team_id AS "teamId",
                assignee_id AS "assigneeId"`);
    for (const row of rows) {
      await activity.record(tx, row.id, null, [
        { type: 'auto_closed', data: { days: autoCloseDays } },
      ]);
    }
    return rows;
  });

  for (const row of closed) {
    const ticket = toTicketRef(row);
    await bus.emit('ticket.updated', {
      ticket,
      actor: null,
      previous: { teamId: ticket.teamId, assigneeId: ticket.assigneeId },
      statusChange: { from: 'resolved', to: 'closed' },
    });
  }
  return closed.length;
}
