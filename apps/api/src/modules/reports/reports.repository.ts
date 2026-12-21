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

export interface CsatRow {
  average: number | null;
  responses: number;
}

/** One row of `GET /reports/export.csv`. Dates are local text in the report's zone. */
export interface ExportRow {
  number: bigint;
  subject: string;
  status: string;
  priority: string;
  channel: string;
  customer: string;
  customerEmail: string;
  company: string | null;
  team: string | null;
  assignee: string | null;
  category: string | null;
  createdAt: string;
  firstRespondedAt: string | null;
  resolvedAt: string | null;
  firstResponseMinutes: number | null;
  resolutionMinutes: number | null;
  slaFirstResponse: string;
  slaResolution: string;
  csat: number | null;
  mergedInto: bigint | null;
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

  /** CSAT (RF-47): ratings given in the range, of the tickets in scope. */
  async csat(db: Db, range: Range, scope: ReportScope): Promise<CsatRow> {
    const [row] = await db.$queryRaw<CsatRow[]>`
      ${bounds(range)}
      SELECT avg(c.rating)::float8 AS average, count(*)::int AS responses
        FROM csat_ratings c
        JOIN tickets t ON t.id = c.ticket_id
       CROSS JOIN b
       WHERE c.created_at >= b.s AND c.created_at < b.e ${scopeSql(scope)}`;
    return row!;
  },

  /** Mean CSAT per assignee, for the agent ranking. */
  async csatByAgent(
    db: Db,
    range: Range,
    scope: ReportScope,
  ): Promise<{ userId: string; average: number }[]> {
    return db.$queryRaw`
      ${bounds(range)}
      SELECT t.assignee_id AS "userId", avg(c.rating)::float8 AS average
        FROM csat_ratings c
        JOIN tickets t ON t.id = c.ticket_id
       CROSS JOIN b
       WHERE c.created_at >= b.s AND c.created_at < b.e
         AND t.assignee_id IS NOT NULL ${scopeSql(scope)}
       GROUP BY t.assignee_id`;
  },

  /** Every ticket created in the range, for the CSV export (RF-48). */
  async exportRows(db: Db, range: Range, scope: ReportScope): Promise<ExportRow[]> {
    const local = (column: Prisma.Sql) =>
      sql`to_char(${column} AT TIME ZONE ${range.tz}, 'YYYY-MM-DD HH24:MI')`;
    return db.$queryRaw`
      ${bounds(range)}
      SELECT t.number, t.subject, t.status::text AS status, t.priority::text AS priority,
             t.channel::text AS channel, cu.full_name AS customer, cu.email::text AS "customerEmail",
             co.name AS company, tm.name AS team, u.full_name AS assignee, ca.name AS category,
             ${local(sql`t.created_at`)} AS "createdAt",
             ${local(sql`t.first_responded_at`)} AS "firstRespondedAt",
             ${local(sql`t.resolved_at`)} AS "resolvedAt",
             round(extract(epoch FROM t.first_responded_at - t.created_at) / 60)::float8
               AS "firstResponseMinutes",
             round(extract(epoch FROM t.resolved_at - t.created_at) / 60)::float8
               AS "resolutionMinutes",
             t.sla_first_response_state::text AS "slaFirstResponse",
             t.sla_resolution_state::text AS "slaResolution",
             c.rating::int AS csat,
             m.number AS "mergedInto"
        FROM tickets t
       CROSS JOIN b
        JOIN customers cu ON cu.id = t.customer_id
        LEFT JOIN companies co ON co.id = cu.company_id AND co.deleted_at IS NULL
        LEFT JOIN teams tm ON tm.id = t.team_id
        LEFT JOIN users u ON u.id = t.assignee_id
        LEFT JOIN categories ca ON ca.id = t.category_id
        LEFT JOIN csat_ratings c ON c.ticket_id = t.id
        LEFT JOIN tickets m ON m.id = t.merged_into_id
       WHERE ${created} ${scopeSql(scope)}
       ORDER BY t.created_at, t.number`;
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
