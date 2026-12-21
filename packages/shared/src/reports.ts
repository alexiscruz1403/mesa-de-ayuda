import { z } from 'zod';
import { ticketPrioritySchema, ticketStatusSchema } from './enums.js';
import { isValidTimeZone } from './sla.js';

/**
 * Dashboard reports (RF-45, RF-46, SPEC §6 "Reportes"). Every range is a list of whole local days
 * in `tz`: `from` 00:00 up to the end of `to`.
 */

export const REPORT_MAX_DAYS = 366;
export const REPORT_DEFAULT_TIME_ZONE = 'America/Argentina/Buenos_Aires';

const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Usá el formato AAAA-MM-DD')
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'Fecha inválida');

/** Days between two `YYYY-MM-DD`, both included. */
export function daysInRange(from: string, to: string): number {
  return (
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  );
}

/** `YYYY-MM-DD` moved by `days` (negative goes back). */
export function shiftDay(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export const reportQuerySchema = z
  .object({
    from: isoDay,
    to: isoDay,
    teamId: z.uuid().optional(),
    tz: z
      .string()
      .refine(isValidTimeZone, 'Zona horaria desconocida')
      .default(REPORT_DEFAULT_TIME_ZONE),
  })
  .refine((q) => q.from <= q.to, {
    message: 'El inicio tiene que ser anterior al fin',
    path: ['to'],
  })
  .refine((q) => daysInRange(q.from, q.to) <= REPORT_MAX_DAYS, {
    message: `El rango no puede superar ${REPORT_MAX_DAYS} días`,
    path: ['from'],
  });
export type ReportQuery = z.infer<typeof reportQuerySchema>;
export type ReportQueryInput = z.input<typeof reportQuerySchema>;

/** met / (met + breached), or null when no ticket reached either state. */
const rateSchema = z.number().min(0).max(1).nullable();

export const reportMetricsSchema = z.object({
  /** Tickets created in the range. */
  created: z.number().int(),
  /** Tickets resolved in the range. */
  resolved: z.number().int(),
  /** Mean minutes from creation to the first public staff reply (tickets created in the range). */
  avgFirstResponseMinutes: z.number().nullable(),
  /** Mean minutes from creation to resolution (tickets resolved in the range). */
  avgResolutionMinutes: z.number().nullable(),
  /** Resolution SLA compliance of the tickets created in the range. */
  slaCompliance: rateSchema,
  /** Mean CSAT (1 to 5) of the ratings given in the range (stage 6). */
  csatAverage: z.number().nullable(),
  csatResponses: z.number().int(),
});
export type ReportMetrics = z.infer<typeof reportMetricsSchema>;

export const reportOverviewSchema = z.object({
  from: z.string(),
  to: z.string(),
  days: z.number().int(),
  /** True when the numbers only cover the signed-in agent's tickets. */
  ownOnly: z.boolean(),
  current: reportMetricsSchema,
  /** Same metrics for the same number of days right before `from`. */
  previous: reportMetricsSchema,
  /** Open work right now, by status (resolved and closed are not backlog). */
  backlog: z.array(z.object({ status: ticketStatusSchema, count: z.number().int() })),
});
export type ReportOverview = z.infer<typeof reportOverviewSchema>;

export const ticketsOverTimePointSchema = z.object({
  date: z.string(),
  created: z.number().int(),
  resolved: z.number().int(),
  /** Resolution SLA of the tickets created that day (met / breached), to roll up longer windows. */
  slaMet: z.number().int(),
  slaBreached: z.number().int(),
  slaCompliance: rateSchema,
});
export type TicketsOverTimePoint = z.infer<typeof ticketsOverTimePointSchema>;

export const agentReportRowSchema = z.object({
  userId: z.uuid(),
  fullName: z.string(),
  /** Tickets created in the range that are assigned to the agent. */
  assigned: z.number().int(),
  resolved: z.number().int(),
  avgFirstResponseMinutes: z.number().nullable(),
  avgResolutionMinutes: z.number().nullable(),
  slaCompliance: rateSchema,
  csatAverage: z.number().nullable(),
  /** Active tickets assigned right now. */
  openLoad: z.number().int(),
});
export type AgentReportRow = z.infer<typeof agentReportRowSchema>;

export const slaCountsSchema = z.object({
  met: z.number().int(),
  breached: z.number().int(),
  rate: rateSchema,
});
export type SlaCounts = z.infer<typeof slaCountsSchema>;

export const slaReportSchema = z.object({
  byPriority: z.array(
    z.object({
      priority: ticketPrioritySchema,
      firstResponse: slaCountsSchema,
      resolution: slaCountsSchema,
    }),
  ),
  byTeam: z.array(
    z.object({
      teamId: z.uuid().nullable(),
      teamName: z.string().nullable(),
      firstResponse: slaCountsSchema,
      resolution: slaCountsSchema,
    }),
  ),
});
export type SlaReport = z.infer<typeof slaReportSchema>;
