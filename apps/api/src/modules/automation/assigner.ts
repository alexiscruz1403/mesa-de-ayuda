import type { AssignStrategy } from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';
import { activity } from '../activity/activity.repository';

/**
 * Picks an agent inside a team (RF-40, SPEC §5.6). The team row is locked with `FOR UPDATE`, so
 * two tickets of the same team are assigned one after the other and the round-robin pointer and
 * the loads they read are always the latest ones (RNF-10).
 */

export interface Candidate {
  id: string;
  fullName: string;
  maxActiveTickets: number;
  activeTickets: number;
  /** When they last received a ticket (null: never). */
  lastAssignedAt: Date | null;
}

/** Who gets the next ticket. Candidates arrive ordered by id; full ones are left out. */
export function pickCandidate(
  strategy: AssignStrategy,
  candidates: readonly Candidate[],
  lastAssignedUserId: string | null,
): Candidate | null {
  const free = candidates.filter((c) => c.activeTickets < c.maxActiveTickets);
  if (strategy === 'manual' || free.length === 0) return null;
  if (strategy === 'round_robin') {
    if (!lastAssignedUserId) return free[0]!;
    return free.find((c) => c.id > lastAssignedUserId) ?? free[0]!;
  }
  // least_loaded: fewest active tickets; on a tie, whoever has waited longest for one.
  const waited = (c: Candidate) => c.lastAssignedAt?.getTime() ?? -Infinity;
  return [...free].sort(
    (a, b) =>
      a.activeTickets - b.activeTickets || waited(a) - waited(b) || a.id.localeCompare(b.id),
  )[0]!;
}

interface TeamRow {
  id: string;
  name: string;
  strategy: AssignStrategy;
  lastAssignedUserId: string | null;
}

type Tx = Prisma.TransactionClient;

/** Online, active members of the team with their load, ordered by id. */
function candidatesOf(tx: Tx | Db, teamId: string) {
  return tx.$queryRaw<Candidate[]>`
    SELECT u.id,
           u.full_name AS "fullName",
           u.max_active_tickets AS "maxActiveTickets",
           (SELECT count(*)::int FROM tickets t
             WHERE t.assignee_id = u.id
               AND t.status IN ('new', 'open', 'pending', 'on_hold')) AS "activeTickets",
           (SELECT max(e.created_at) FROM ticket_events e
             WHERE e.type IN ('assigned', 'auto_assigned', 'escalated')
               AND e.data -> 'to' ->> 'id' = u.id::text) AS "lastAssignedAt"
      FROM team_members m
      JOIN users u ON u.id = m.user_id
     WHERE m.team_id = ${teamId}::uuid
       AND u.is_active AND u.deleted_at IS NULL
       AND u.presence = 'online'
     ORDER BY u.id`;
}

export type AssignOutcome =
  | { assigned: true; assignee: { id: string; name: string }; strategy: AssignStrategy }
  | { assigned: false; reason: 'not_eligible' | 'manual' | 'no_candidates' };

export type EscalateOutcome =
  | {
      escalated: true;
      from: { id: string; name: string } | null;
      to: { id: string; name: string };
    }
  | { escalated: false; reason: 'not_eligible' | 'already' | 'manual' | 'no_candidates' };

export class Assigner {
  constructor(private readonly db: Db) {}

  /**
   * Gives an unassigned active ticket of a team to one of its agents. Nothing changes when the team
   * assigns by hand or nobody is available: the ticket waits in the team's queue (RF-41).
   */
  async assign(
    ticketId: string,
    rule: { id: string; name: string } | null = null,
  ): Promise<AssignOutcome> {
    return this.db.$transaction(async (tx) => {
      const ticket = await tx.ticket.findUnique({
        where: { id: ticketId },
        select: { teamId: true, assigneeId: true, status: true },
      });
      if (
        !ticket?.teamId ||
        ticket.assigneeId ||
        !['new', 'open', 'pending', 'on_hold'].includes(ticket.status)
      ) {
        return { assigned: false, reason: 'not_eligible' } as const;
      }

      const [team] = await tx.$queryRaw<TeamRow[]>`
        SELECT id, name, assign_strategy::text AS strategy,
               last_assigned_user_id AS "lastAssignedUserId"
          FROM teams WHERE id = ${ticket.teamId}::uuid
           FOR UPDATE`;
      if (!team) return { assigned: false, reason: 'not_eligible' } as const;
      if (team.strategy === 'manual') return { assigned: false, reason: 'manual' } as const;

      const pick = pickCandidate(
        team.strategy,
        await candidatesOf(tx, team.id),
        team.lastAssignedUserId,
      );
      if (!pick) return { assigned: false, reason: 'no_candidates' } as const;

      // Someone may have taken it by hand meanwhile: only an unassigned ticket moves.
      const now = new Date();
      const { count } = await tx.ticket.updateMany({
        where: { id: ticketId, assigneeId: null },
        data: {
          assigneeId: pick.id,
          updatedAt: now,
          ...(ticket.status === 'new' && { status: 'open' }),
        },
      });
      if (count === 0) return { assigned: false, reason: 'not_eligible' } as const;
      await tx.team.update({ where: { id: team.id }, data: { lastAssignedUserId: pick.id } });

      const assignee = { id: pick.id, name: pick.fullName };
      await activity.record(tx, ticketId, null, [
        {
          type: 'auto_assigned',
          data: {
            to: assignee,
            strategy: team.strategy,
            rule,
            team: { id: team.id, name: team.name },
          },
        },
        ...(ticket.status === 'new'
          ? [{ type: 'status_changed' as const, data: { from: 'new', to: 'open', reason: null } }]
          : []),
      ]);
      return { assigned: true, assignee, strategy: team.strategy } as const;
    });
  }

  /** Who would get a ticket of the team right now, without writing anything (simulation). */
  async preview(teamId: string): Promise<AssignOutcome> {
    const team = await this.db.team.findUnique({
      where: { id: teamId },
      select: { assignStrategy: true, lastAssignedUserId: true },
    });
    if (!team) return { assigned: false, reason: 'not_eligible' };
    if (team.assignStrategy === 'manual') return { assigned: false, reason: 'manual' };
    const pick = pickCandidate(
      team.assignStrategy,
      await candidatesOf(this.db, teamId),
      team.lastAssignedUserId,
    );
    return pick
      ? {
          assigned: true,
          assignee: { id: pick.id, name: pick.fullName },
          strategy: team.assignStrategy,
        }
      : { assigned: false, reason: 'no_candidates' };
  }

  /**
   * RF-42 (stage 6): an urgent ticket past its SLA moves to the least loaded available agent of
   * its team other than the current one. Once per ticket; teams that assign by hand keep it.
   */
  async escalate(
    ticketId: string,
    target: 'first_response' | 'resolution',
  ): Promise<EscalateOutcome> {
    return this.db.$transaction(async (tx) => {
      const ticket = await tx.ticket.findUnique({
        where: { id: ticketId },
        select: {
          teamId: true,
          status: true,
          assignee: { select: { id: true, fullName: true } },
          _count: { select: { events: { where: { type: 'escalated' } } } },
        },
      });
      if (!ticket?.teamId || !['new', 'open'].includes(ticket.status)) {
        return { escalated: false, reason: 'not_eligible' } as const;
      }
      if (ticket._count.events > 0) return { escalated: false, reason: 'already' } as const;

      const [team] = await tx.$queryRaw<TeamRow[]>`
        SELECT id, name, assign_strategy::text AS strategy,
               last_assigned_user_id AS "lastAssignedUserId"
          FROM teams WHERE id = ${ticket.teamId}::uuid
           FOR UPDATE`;
      if (!team) return { escalated: false, reason: 'not_eligible' } as const;
      if (team.strategy === 'manual') return { escalated: false, reason: 'manual' } as const;

      const current = ticket.assignee?.id ?? null;
      const others = (await candidatesOf(tx, team.id)).filter((c) => c.id !== current);
      const pick = pickCandidate('least_loaded', others, null);
      if (!pick) return { escalated: false, reason: 'no_candidates' } as const;

      // Someone may have reassigned it by hand meanwhile: only move it from where we saw it.
      const now = new Date();
      const { count } = await tx.ticket.updateMany({
        where: { id: ticketId, assigneeId: current },
        data: {
          assigneeId: pick.id,
          updatedAt: now,
          ...(ticket.status === 'new' && { status: 'open' }),
        },
      });
      if (count === 0) return { escalated: false, reason: 'not_eligible' } as const;

      const from = ticket.assignee
        ? { id: ticket.assignee.id, name: ticket.assignee.fullName }
        : null;
      const to = { id: pick.id, name: pick.fullName };
      await activity.record(tx, ticketId, null, [
        { type: 'escalated', data: { from, to, target, team: { id: team.id, name: team.name } } },
        ...(ticket.status === 'new'
          ? [{ type: 'status_changed' as const, data: { from: 'new', to: 'open', reason: null } }]
          : []),
      ]);
      return { escalated: true, from, to } as const;
    });
  }
}
