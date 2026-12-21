import type { TicketStatus } from '@helpdesk/shared';
import { Prisma } from '../../generated/prisma/client';
import type { Db } from '../../db/prisma';

/** Which tickets a report covers: a team, an agent's own tickets, or everything. */
export interface ReportScope {
  teamId?: string;
  assigneeId?: string;
}

export interface Range {
  /** Local days `YYYY-MM-DD`, both included. */
  from: string;
  to: string;
  tz: string;
}

/** Counts come back as `int` and means as `float8` (the casts are in the SQL). */
export interface MetricsRow {
  created: number;
  resolved: number;
  frt: number | null;
  resolution: number | null;
  met: number;
  breached: number;
}

export interface DayRow {
  date: string;
  created: number;
  resolved: number;
  met: number;
  breached: number;
}

export interface AgentRow extends MetricsRow {
  userId: string;
  fullName: string;
  openLoad: number;
}

export interface SlaRow {
  key: string | null;
  name: string | null;
  frMet: number;
  frBreached: number;
  resMet: number;
  resBreached: number;
}

const { sql, empty } = Prisma;

/** `[from 00:00, to + 1 day 00:00)` in the report's time zone, as timestamptz. */
const bounds = ({ from, to, tz }: Range) => sql`
  WITH b AS (
    SELECT (${from}::date)::timestamp AT TIME ZONE ${tz} AS s,
           ((${to}::date + 1))::timestamp AT TIME ZONE ${tz} AS e
  )`;

const scopeSql = (scope: ReportScope) => sql`
  ${scope.teamId ? sql`AND t.team_id = ${scope.teamId}::uuid` : empty}
  ${scope.assigneeId ? sql`AND t.assignee_id = ${scope.assigneeId}::uuid` : empty}`;

const created = sql`(t.created_at >= b.s AND t.created_at < b.e)`;
const resolved = sql`(t.resolved_at >= b.s AND t.resolved_at < b.e)`;

/** The aggregate columns shared by the overview and the agent ranking. */
const metricColumns = sql`
  count(*) FILTER (WHERE ${created})::int AS created,
  count(*) FILTER (WHERE ${resolved})::int AS resolved,
  (avg(extract(epoch FROM t.first_responded_at - t.created_at) / 60)
     FILTER (WHERE ${created} AND t.first_responded_at IS NOT NULL))::float8 AS frt,
  (avg(extract(epoch FROM t.resolved_at - t.created_at) / 60) FILTER (WHERE ${resolved}))::float8
     AS resolution,
  count(*) FILTER (WHERE ${created} AND t.sla_resolution_state = 'met')::int AS met,
  count(*) FILTER (WHERE ${created} AND t.sla_resolution_state = 'breached')::int AS breached`;

/** Met / breached counts of both SLA targets. */
const slaColumns = sql`
  count(*) FILTER (WHERE t.sla_first_response_state = 'met')::int AS "frMet",
  count(*) FILTER (WHERE t.sla_first_response_state = 'breached')::int AS "frBreached",
  count(*) FILTER (WHERE t.sla_resolution_state = 'met')::int AS "resMet",
  count(*) FILTER (WHERE t.sla_resolution_state = 'breached')::int AS "resBreached"`;

/** Aggregated SQL for the dashboard (SPEC §7: `$queryRaw` for reports). */
export const reportsRepository = {
  async metrics(db: Db, range: Range, scope: ReportScope): Promise<MetricsRow> {
    const [row] = await db.$queryRaw<MetricsRow[]>`
      ${bounds(range)}
      SELECT ${metricColumns}
        FROM tickets t, b
       WHERE (${created} OR ${resolved}) ${scopeSql(scope)}`;
    return row!;
  },

  async backlog(db: Db, scope: ReportScope): Promise<{ status: TicketStatus; count: number }[]> {
    return db.$queryRaw`
      SELECT t.status::text AS status, count(*)::int AS count
        FROM tickets t
       WHERE t.status IN ('new', 'open', 'pending', 'on_hold') ${scopeSql(scope)}
       GROUP BY t.status`;
  },

  async perDay(db: Db, range: Range, scope: ReportScope): Promise<DayRow[]> {
    return db.$queryRaw`
      ${bounds(range)},
      days AS (
        SELECT d::date AS day
          FROM generate_series(${range.from}::date, ${range.to}::date, interval '1 day') d
      ),
      c AS (
        SELECT (t.created_at AT TIME ZONE ${range.tz})::date AS day,
               count(*)::int AS created,
               count(*) FILTER (WHERE t.sla_resolution_state = 'met')::int AS met,
               count(*) FILTER (WHERE t.sla_resolution_state = 'breached')::int AS breached
          FROM tickets t, b
         WHERE ${created} ${scopeSql(scope)}
         GROUP BY 1
      ),
      r AS (
        SELECT (t.resolved_at AT TIME ZONE ${range.tz})::date AS day, count(*)::int AS resolved
          FROM tickets t, b
         WHERE ${resolved} ${scopeSql(scope)}
         GROUP BY 1
      )
      SELECT to_char(days.day, 'YYYY-MM-DD') AS date,
             coalesce(c.created, 0) AS created,
             coalesce(r.resolved, 0) AS resolved,
             coalesce(c.met, 0) AS met,
             coalesce(c.breached, 0) AS breached
        FROM days
        LEFT JOIN c ON c.day = days.day
        LEFT JOIN r ON r.day = days.day
       ORDER BY days.day`;
  },

  /** Active agents (and any other staff with tickets in the range), best first. */
  async agents(db: Db, range: Range, scope: ReportScope): Promise<AgentRow[]> {
    return db.$queryRaw`
      ${bounds(range)}
      SELECT u.id AS "userId", u.full_name AS "fullName",
             m.created, m.resolved, m.frt, m.resolution, m.met, m.breached,
             (SELECT count(*)::int FROM tickets x
               WHERE x.assignee_id = u.id
                 AND x.status IN ('new', 'open', 'pending', 'on_hold')) AS "openLoad"
        FROM users u
       CROSS JOIN b
       CROSS JOIN LATERAL (
         SELECT ${metricColumns}
           FROM tickets t
          WHERE t.assignee_id = u.id AND (${created} OR ${resolved}) ${scopeSql(scope)}
       ) m
       WHERE u.is_active
         AND (u.role = 'agent' OR m.created > 0 OR m.resolved > 0)
         ${
           scope.teamId
             ? sql`AND EXISTS (SELECT 1 FROM team_members tm
                                WHERE tm.user_id = u.id AND tm.team_id = ${scope.teamId}::uuid)`
             : empty
         }
       ORDER BY m.resolved DESC, m.created DESC, u.full_name`;
  },

  async slaByPriority(db: Db, range: Range, scope: ReportScope): Promise<SlaRow[]> {
    return db.$queryRaw`
      ${bounds(range)}
      SELECT t.priority::text AS key, NULL AS name, ${slaColumns}
        FROM tickets t, b
       WHERE ${created} ${scopeSql(scope)}
       GROUP BY t.priority`;
  },

  async slaByTeam(db: Db, range: Range, scope: ReportScope): Promise<SlaRow[]> {
    return db.$queryRaw`
      ${bounds(range)}
      SELECT tm.id::text AS key, tm.name AS name, ${slaColumns}
        FROM tickets t
       CROSS JOIN b
        LEFT JOIN teams tm ON tm.id = t.team_id
       WHERE ${created} ${scopeSql(scope)}
       GROUP BY tm.id, tm.name
       ORDER BY tm.name NULLS LAST`;
  },
};
