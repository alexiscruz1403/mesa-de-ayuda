import {
  type AgentReportRow,
  type ReportMetrics,
  type ReportOverview,
  REPORT_DEFAULT_TIME_ZONE,
  type ReportQuery,
  type SlaCounts,
  type SlaReport,
  type TicketsOverTimePoint,
  can,
  daysInRange,
  shiftDay,
  ticketPriorities,
  ticketStatuses,
} from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Actor } from '../../lib/actor';
import { type MetricsRow, type ReportScope, reportsRepository } from './reports.repository';

const BACKLOG_STATUSES = ticketStatuses.filter((s) => s !== 'resolved' && s !== 'closed');

const rate = (met: number, breached: number) =>
  met + breached === 0 ? null : met / (met + breached);

const counts = (met: number, breached: number): SlaCounts => ({
  met,
  breached,
  rate: rate(met, breached),
});

function toMetrics(row: MetricsRow): ReportMetrics {
  return {
    created: row.created,
    resolved: row.resolved,
    avgFirstResponseMinutes: row.frt,
    avgResolutionMinutes: row.resolution,
    slaCompliance: rate(row.met, row.breached),
  };
}

/**
 * Dashboard metrics (RF-45, RF-46). Supervisors and admins see the whole operation (optionally one
 * team); an agent only their own tickets (SPEC §3 "Ver dashboard": solo sus métricas).
 */
export class ReportsService {
  /** Zones PostgreSQL knows, checked once each (see `withKnownZone`). */
  private readonly zones = new Map<string, boolean>();

  constructor(private readonly db: Db) {}

  /**
   * Browsers may report legacy zone names (`America/Buenos_Aires`) that `Intl` accepts but the
   * database's tzdata does not ship. Those fall back to the default zone instead of failing.
   */
  async withKnownZone(query: ReportQuery): Promise<ReportQuery> {
    let known = this.zones.get(query.tz);
    if (known === undefined) {
      const [row] = await this.db.$queryRaw<{ known: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = ${query.tz}) AS known`;
      known = row?.known ?? false;
      this.zones.set(query.tz, known);
    }
    return known ? query : { ...query, tz: REPORT_DEFAULT_TIME_ZONE };
  }

  private scope(actor: Actor, query: ReportQuery): { scope: ReportScope; ownOnly: boolean } {
    if (can(actor.role, 'reports:read:any'))
      return { scope: { teamId: query.teamId }, ownOnly: false };
    return { scope: { assigneeId: actor.id }, ownOnly: true };
  }

  async overview(actor: Actor, query: ReportQuery): Promise<ReportOverview> {
    const { scope, ownOnly } = this.scope(actor, query);
    const days = daysInRange(query.from, query.to);
    const previous = {
      from: shiftDay(query.from, -days),
      to: shiftDay(query.from, -1),
      tz: query.tz,
    };
    const [current, before, backlog] = await Promise.all([
      reportsRepository.metrics(this.db, query, scope),
      reportsRepository.metrics(this.db, previous, scope),
      reportsRepository.backlog(this.db, scope),
    ]);
    const byStatus = new Map(backlog.map((row) => [row.status, row.count]));
    return {
      from: query.from,
      to: query.to,
      days,
      ownOnly,
      current: toMetrics(current),
      previous: toMetrics(before),
      backlog: BACKLOG_STATUSES.map((status) => ({ status, count: byStatus.get(status) ?? 0 })),
    };
  }

  async ticketsOverTime(query: ReportQuery): Promise<TicketsOverTimePoint[]> {
    const rows = await reportsRepository.perDay(this.db, query, { teamId: query.teamId });
    return rows.map((row) => ({
      date: row.date,
      created: row.created,
      resolved: row.resolved,
      slaMet: row.met,
      slaBreached: row.breached,
      slaCompliance: rate(row.met, row.breached),
    }));
  }

  async agents(query: ReportQuery): Promise<AgentReportRow[]> {
    const rows = await reportsRepository.agents(this.db, query, { teamId: query.teamId });
    return rows.map((row) => ({
      userId: row.userId,
      fullName: row.fullName,
      assigned: row.created,
      resolved: row.resolved,
      avgFirstResponseMinutes: row.frt,
      avgResolutionMinutes: row.resolution,
      slaCompliance: rate(row.met, row.breached),
      openLoad: row.openLoad,
    }));
  }

  async sla(query: ReportQuery): Promise<SlaReport> {
    const scope = { teamId: query.teamId };
    const [byPriority, byTeam] = await Promise.all([
      reportsRepository.slaByPriority(this.db, query, scope),
      reportsRepository.slaByTeam(this.db, query, scope),
    ]);
    const priorities = new Map(byPriority.map((row) => [row.key, row]));
    return {
      byPriority: ticketPriorities.map((priority) => {
        const row = priorities.get(priority);
        return {
          priority,
          firstResponse: counts(row?.frMet ?? 0, row?.frBreached ?? 0),
          resolution: counts(row?.resMet ?? 0, row?.resBreached ?? 0),
        };
      }),
      byTeam: byTeam.map((row) => ({
        teamId: row.key,
        teamName: row.name,
        firstResponse: counts(row.frMet, row.frBreached),
        resolution: counts(row.resMet, row.resBreached),
      })),
    };
  }
}
