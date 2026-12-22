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
import type { Cache } from '../../lib/cache';
import {
  type CsatRow,
  type MetricsRow,
  type ReportScope,
  reportsRepository,
} from './reports.repository';
import { toCsv } from '../../lib/csv';

/** Heavy queries over figures that move with every ticket: a short life instead of invalidation. */
const REPORT_TTL_SECONDS = 60;

const BACKLOG_STATUSES = ticketStatuses.filter((s) => s !== 'resolved' && s !== 'closed');

const rate = (met: number, breached: number) =>
  met + breached === 0 ? null : met / (met + breached);

const counts = (met: number, breached: number): SlaCounts => ({
  met,
  breached,
  rate: rate(met, breached),
});

function toMetrics(row: MetricsRow, csat: CsatRow): ReportMetrics {
  return {
    created: row.created,
    resolved: row.resolved,
    avgFirstResponseMinutes: row.frt,
    avgResolutionMinutes: row.resolution,
    slaCompliance: rate(row.met, row.breached),
    csatAverage: csat.responses ? csat.average : null,
    csatResponses: csat.responses,
  };
}

const statusLabels: Record<string, string> = {
  new: 'Nuevo',
  open: 'Abierto',
  pending: 'Esperando al cliente',
  on_hold: 'En espera',
  resolved: 'Resuelto',
  closed: 'Cerrado',
};
const priorityLabels: Record<string, string> = {
  low: 'Baja',
  medium: 'Media',
  high: 'Alta',
  urgent: 'Urgente',
};
const channelLabels: Record<string, string> = {
  portal: 'Portal',
  email: 'Email',
  phone: 'Teléfono',
  chat: 'Chat',
  internal: 'Interno',
};
const slaLabels: Record<string, string> = {
  ok: 'En tiempo',
  warning: 'En riesgo',
  breached: 'Vencido',
  met: 'Cumplido',
};

const exportHeader = [
  'Número',
  'Asunto',
  'Estado',
  'Prioridad',
  'Canal',
  'Cliente',
  'Email',
  'Empresa',
  'Equipo',
  'Asignado',
  'Categoría',
  'Creado',
  'Primera respuesta',
  'Resuelto',
  'Minutos a primera respuesta',
  'Minutos a resolución',
  'SLA primera respuesta',
  'SLA resolución',
  'CSAT',
  'Fusionado en',
];

/**
 * Dashboard metrics (RF-45, RF-46). Supervisors and admins see the whole operation (optionally one
 * team); an agent only their own tickets (SPEC §3 "Ver dashboard": solo sus métricas).
 */
export class ReportsService {
  /** Zones PostgreSQL knows, checked once each (see `withKnownZone`). */
  private readonly zones = new Map<string, boolean>();

  constructor(
    private readonly db: Db,
    private readonly cache: Cache,
  ) {}

  /** The scope is part of the key, so an agent never gets the numbers of someone else. */
  private cached<T>(
    name: string,
    query: ReportQuery,
    scope: ReportScope,
    fresh: boolean,
    load: () => Promise<T>,
  ): Promise<T> {
    const { from, to, tz } = query;
    const key = `${name}:${JSON.stringify([from, to, tz, scope.teamId ?? null, scope.assigneeId ?? null])}`;
    return this.cache.wrap('reports', key, load, { ttlSeconds: REPORT_TTL_SECONDS, fresh });
  }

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

  overview(actor: Actor, query: ReportQuery, fresh = false): Promise<ReportOverview> {
    const { scope, ownOnly } = this.scope(actor, query);
    return this.cached('overview', query, scope, fresh, () =>
      this.loadOverview(query, scope, ownOnly),
    );
  }

  private async loadOverview(
    query: ReportQuery,
    scope: ReportScope,
    ownOnly: boolean,
  ): Promise<ReportOverview> {
    const days = daysInRange(query.from, query.to);
    const previous = {
      from: shiftDay(query.from, -days),
      to: shiftDay(query.from, -1),
      tz: query.tz,
    };
    const [current, before, backlog, csatNow, csatBefore] = await Promise.all([
      reportsRepository.metrics(this.db, query, scope),
      reportsRepository.metrics(this.db, previous, scope),
      reportsRepository.backlog(this.db, scope),
      reportsRepository.csat(this.db, query, scope),
      reportsRepository.csat(this.db, previous, scope),
    ]);
    const byStatus = new Map(backlog.map((row) => [row.status, row.count]));
    return {
      from: query.from,
      to: query.to,
      days,
      ownOnly,
      current: toMetrics(current, csatNow),
      previous: toMetrics(before, csatBefore),
      backlog: BACKLOG_STATUSES.map((status) => ({ status, count: byStatus.get(status) ?? 0 })),
    };
  }

  ticketsOverTime(query: ReportQuery, fresh = false): Promise<TicketsOverTimePoint[]> {
    return this.cached('ticketsOverTime', query, { teamId: query.teamId }, fresh, () =>
      this.loadTicketsOverTime(query),
    );
  }

  private async loadTicketsOverTime(query: ReportQuery): Promise<TicketsOverTimePoint[]> {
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

  agents(query: ReportQuery, fresh = false): Promise<AgentReportRow[]> {
    return this.cached('agents', query, { teamId: query.teamId }, fresh, () =>
      this.loadAgents(query),
    );
  }

  private async loadAgents(query: ReportQuery): Promise<AgentReportRow[]> {
    const scope = { teamId: query.teamId };
    const [rows, csat] = await Promise.all([
      reportsRepository.agents(this.db, query, scope),
      reportsRepository.csatByAgent(this.db, query, scope),
    ]);
    const csatOf = new Map(csat.map((row) => [row.userId, row.average]));
    return rows.map((row) => ({
      userId: row.userId,
      fullName: row.fullName,
      assigned: row.created,
      resolved: row.resolved,
      avgFirstResponseMinutes: row.frt,
      avgResolutionMinutes: row.resolution,
      slaCompliance: rate(row.met, row.breached),
      csatAverage: csatOf.get(row.userId) ?? null,
      openLoad: row.openLoad,
    }));
  }

  sla(query: ReportQuery, fresh = false): Promise<SlaReport> {
    return this.cached('sla', query, { teamId: query.teamId }, fresh, () => this.loadSla(query));
  }

  private async loadSla(query: ReportQuery): Promise<SlaReport> {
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

  /** RF-48: one row per ticket created in the range, as CSV for a spreadsheet. */
  async exportCsv(query: ReportQuery): Promise<string> {
    const rows = await reportsRepository.exportRows(this.db, query, { teamId: query.teamId });
    return toCsv(
      exportHeader,
      rows.map((row) => [
        Number(row.number),
        row.subject,
        statusLabels[row.status] ?? row.status,
        priorityLabels[row.priority] ?? row.priority,
        channelLabels[row.channel] ?? row.channel,
        row.customer,
        row.customerEmail,
        row.company,
        row.team,
        row.assignee,
        row.category,
        row.createdAt,
        row.firstRespondedAt,
        row.resolvedAt,
        row.firstResponseMinutes,
        row.resolutionMinutes,
        slaLabels[row.slaFirstResponse] ?? row.slaFirstResponse,
        slaLabels[row.slaResolution] ?? row.slaResolution,
        row.csat,
        row.mergedInto === null ? null : Number(row.mergedInto),
      ]),
    );
  }
}
