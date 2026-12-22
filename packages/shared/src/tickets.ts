import { z } from 'zod';
import { tagSchema } from './catalog.js';
import { messageSchema } from './messages.js';
import {
  type Role,
  type TicketStatus,
  authorTypeSchema,
  slaStateSchema,
  ticketChannelSchema,
  ticketPrioritySchema,
  ticketStatusSchema,
} from './enums.js';
import { paginationQuerySchema } from './pagination.js';

// ─── Read models ───────────────────────────────────────────────────────────────

const ref = z.object({ id: z.uuid(), name: z.string() });
const person = z.object({ id: z.uuid(), fullName: z.string() });

/** One inbox row (RF-14). */
export const ticketSummarySchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  subject: z.string(),
  status: ticketStatusSchema,
  priority: ticketPrioritySchema,
  channel: ticketChannelSchema,
  customer: person.extend({ email: z.string(), company: ref.nullable() }),
  category: ref.nullable(),
  department: ref.nullable(),
  team: ref.nullable(),
  assignee: person.nullable(),
  tags: z.array(tagSchema),
  firstResponseDueAt: z.iso.datetime().nullable(),
  resolutionDueAt: z.iso.datetime().nullable(),
  /** From here the SLA is «en riesgo» (80 % of its business time). */
  firstResponseWarnAt: z.iso.datetime().nullable(),
  resolutionWarnAt: z.iso.datetime().nullable(),
  slaFirstResponseState: slaStateSchema,
  slaResolutionState: slaStateSchema,
  slaPausedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /**
   * Full-text matches of `?q=` (stage 6): the subject and a fragment of the description, with the
   * matched words between `HIGHLIGHT_START` and `HIGHLIGHT_END`. Absent without a text search.
   */
  highlight: z.object({ subject: z.string(), snippet: z.string().nullable() }).optional(),
});
export type TicketSummary = z.infer<typeof ticketSummarySchema>;

/** `GET /tickets/:number`. Customers get the same shape. */
export const ticketDetailSchema = ticketSummarySchema.extend({
  description: z.string(),
  createdBy: person.nullable(),
  firstRespondedAt: z.iso.datetime().nullable(),
  resolvedAt: z.iso.datetime().nullable(),
  closedAt: z.iso.datetime().nullable(),
  /** Set when the ticket was merged into another one (it is closed then). */
  mergedInto: z.object({ number: z.number().int(), subject: z.string() }).nullable(),
  /** The customer's satisfaction rating (RF-47), once given. */
  csat: z
    .object({
      rating: z.number().int().min(1).max(5),
      comment: z.string().nullable(),
      createdAt: z.iso.datetime(),
    })
    .nullable(),
});
export type TicketDetail = z.infer<typeof ticketDetailSchema>;

// ─── Activity (RF-43, RF-44) ──────────────────────────────────────────────────

export const ticketEventTypes = [
  'created',
  'subject_changed',
  'status_changed',
  'reopened',
  'priority_changed',
  'category_changed',
  'department_changed',
  'team_changed',
  'assigned',
  'unassigned',
  'tag_added',
  'tag_removed',
  // Stage 4: SLA and automation.
  'sla_warning',
  'sla_breached',
  'sla_met',
  'rule_applied',
  'auto_assigned',
  // Stage 6: improvements.
  'auto_closed',
  'escalated',
  'merged_into',
  'merged_from',
  'csat_rated',
  // Stage 7: category and priority chosen by the AI. Staff only.
  'ai_classified',
] as const;
export type TicketEventType = (typeof ticketEventTypes)[number];

/** Events a customer sees in the portal timeline. */
export const customerVisibleEventTypes: readonly TicketEventType[] = [
  'created',
  'status_changed',
  'reopened',
  'auto_closed',
  'merged_into',
  'merged_from',
  'csat_rated',
];

export const ticketEventSchema = z.object({
  id: z.uuid(),
  type: z.string(),
  actor: z.object({
    type: authorTypeSchema,
    id: z.uuid().nullable(),
    name: z.string().nullable(),
  }),
  /** `{ from, to }` and names, depending on the type. */
  data: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime(),
});
export type TicketEvent = z.infer<typeof ticketEventSchema>;

/** `GET /tickets/:number/timeline` (RF-44): messages and events in one list, oldest first. */
export const timelineEventItemSchema = ticketEventSchema.extend({ kind: z.literal('event') });
export const timelineMessageItemSchema = messageSchema.extend({ kind: z.literal('message') });
export const timelineItemSchema = z.discriminatedUnion('kind', [
  timelineEventItemSchema,
  timelineMessageItemSchema,
]);
export type TimelineEventItem = z.infer<typeof timelineEventItemSchema>;
export type TimelineMessageItem = z.infer<typeof timelineMessageItemSchema>;
export type TimelineItem = z.infer<typeof timelineItemSchema>;

// ─── Writes ────────────────────────────────────────────────────────────────────

const subjectSchema = z
  .string()
  .trim()
  .min(5, 'Contanos en pocas palabras qué pasa (al menos 5 caracteres)')
  .max(200, 'Usá como máximo 200 caracteres');
const descriptionSchema = z
  .string()
  .trim()
  .min(10, 'Agregá un poco más de detalle (al menos 10 caracteres)')
  .max(10000, 'Usá como máximo 10000 caracteres');
const optionalId = z.preprocess((v) => (v === '' ? null : v), z.uuid().nullable()).optional();
const reasonSchema = z.string().trim().max(500, 'Usá como máximo 500 caracteres').optional();

/** Customer, from the portal (RF-08). */
export const createTicketSchema = z.object({
  /** Chosen by the client: sending the same ticket again answers the one already created. */
  id: z.uuid().optional(),
  subject: subjectSchema,
  description: descriptionSchema,
  categoryId: optionalId,
});
export type CreateTicketInput = z.infer<typeof createTicketSchema>;

/** Staff on behalf of a customer (RF-09). */
export const createStaffTicketSchema = createTicketSchema.extend({
  customerId: z.uuid('Elegí un cliente'),
  channel: z.enum(['phone', 'email', 'internal']).default('phone'),
  priority: ticketPrioritySchema.default('medium'),
  teamId: optionalId,
  assigneeId: optionalId,
  tagIds: z.array(z.uuid()).max(10).default([]),
});
export type CreateStaffTicketInput = z.infer<typeof createStaffTicketSchema>;

export const updateTicketSchema = z
  .object({
    subject: subjectSchema,
    priority: ticketPrioritySchema,
    categoryId: optionalId,
    departmentId: optionalId,
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Enviá al menos un campo');
export type UpdateTicketInput = z.infer<typeof updateTicketSchema>;

export const changeStatusSchema = z.object({
  status: ticketStatusSchema,
  reason: reasonSchema,
});
export type ChangeStatusInput = z.infer<typeof changeStatusSchema>;

/** `undefined` keeps the field, `null` clears it (RF-30). */
export const assignTicketSchema = z
  .object({
    teamId: z.uuid().nullable().optional(),
    assigneeId: z.uuid().nullable().optional(),
    reason: reasonSchema,
  })
  .refine(
    (value) => value.teamId !== undefined || value.assigneeId !== undefined,
    'Elegí un equipo o un agente',
  );
export type AssignTicketInput = z.infer<typeof assignTicketSchema>;

export const addTicketTagSchema = z.object({ tagId: z.uuid('Elegí una etiqueta') });
export type AddTicketTagInput = z.infer<typeof addTicketTagSchema>;

/** `POST /tickets/:number/merge`: closes this ticket into another one of the same customer. */
export const mergeTicketSchema = z.object({
  targetNumber: z.coerce
    .number({ error: 'Escribí el número del ticket' })
    .int('Escribí el número del ticket')
    .positive('Escribí el número del ticket'),
});
export type MergeTicketInput = z.infer<typeof mergeTicketSchema>;

/** `POST /tickets/:number/csat` (RF-47). */
export const csatInputSchema = z.object({
  rating: z.number().int().min(1, 'Elegí de 1 a 5').max(5, 'Elegí de 1 a 5'),
  comment: z
    .string()
    .trim()
    .max(1000, 'Usá como máximo 1000 caracteres')
    .optional()
    .transform((v) => (v ? v : undefined)),
});
export type CsatInput = z.infer<typeof csatInputSchema>;

// ─── Search highlight ─────────────────────────────────────────────────────────

/** Markers around matched words in `highlight` (control characters: never in real text). */
export const HIGHLIGHT_START = '\u0001';
export const HIGHLIGHT_END = '\u0002';

/** Splits a highlighted string into plain and matched parts, so the UI renders `<mark>` safely. */
export function splitHighlight(text: string): { text: string; match: boolean }[] {
  const parts: { text: string; match: boolean }[] = [];
  let match = false;
  let current = '';
  for (const char of text) {
    if (char === HIGHLIGHT_START || char === HIGHLIGHT_END) {
      if (current) parts.push({ text: current, match });
      current = '';
      match = char === HIGHLIGHT_START;
      continue;
    }
    current += char;
  }
  if (current) parts.push({ text: current, match });
  return parts;
}

// ─── Inbox query (RF-14, RF-15) ───────────────────────────────────────────────

export const ticketViews = ['mine', 'unassigned', 'sla_risk', 'breached', 'all'] as const;
export type TicketView = (typeof ticketViews)[number];

export const ticketSorts = ['-updatedAt', '-createdAt', 'createdAt', 'dueAt'] as const;
export type TicketSort = (typeof ticketSorts)[number];

/** `?status=open,pending` → `['open', 'pending']`. */
const csv = <T extends z.ZodType>(item: T) =>
  z.preprocess(
    (v) =>
      typeof v === 'string'
        ? v
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : v,
    z.array(item).min(1).optional(),
  );

export const listTicketsQuerySchema = paginationQuerySchema.extend({
  view: z.enum(ticketViews).optional(),
  status: csv(ticketStatusSchema),
  priority: csv(ticketPrioritySchema),
  assigneeId: z.union([z.literal('me'), z.literal('none'), z.uuid()]).optional(),
  teamId: z.uuid().optional(),
  categoryId: z.uuid().optional(),
  customerId: z.uuid().optional(),
  tag: z.uuid().optional(),
  sla: z.enum(['warning', 'breached']).optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(ticketSorts).default('-updatedAt'),
});
export type ListTicketsQuery = z.infer<typeof listTicketsQuerySchema>;

export const viewCountsSchema = z.object({
  mine: z.number().int(),
  unassigned: z.number().int(),
  sla_risk: z.number().int(),
  breached: z.number().int(),
  all: z.number().int(),
});
export type ViewCounts = z.infer<typeof viewCountsSchema>;

// ─── Status rules (RF-11, RF-16) ──────────────────────────────────────────────

export const DEFAULT_REOPEN_WINDOW_DAYS = 7;
/** Resolved tickets close by themselves after these days (0 turns it off). */
export const DEFAULT_AUTO_CLOSE_DAYS = 7;

export type StatusChangeCheck =
  { ok: true } | { ok: false; reason: 'same' | 'closed' | 'not_allowed' | 'reopen_window' };

interface StatusChange {
  role: Role;
  from: TicketStatus;
  to: TicketStatus;
  /** When the ticket was resolved, for the customer's reopen window. */
  resolvedAt?: Date | null;
  now?: Date;
  reopenWindowDays?: number;
}

/**
 * Who may move a ticket from one status to another. `closed` is terminal and nobody goes back to
 * `new`. Staff move freely between the rest; the customer may only mark it resolved or reopen a
 * resolved ticket within the window.
 */
export function checkStatusChange(change: StatusChange): StatusChangeCheck {
  const { role, from, to } = change;
  if (from === to) return { ok: false, reason: 'same' };
  if (from === 'closed') return { ok: false, reason: 'closed' };
  if (to === 'new') return { ok: false, reason: 'not_allowed' };
  if (role !== 'customer') return { ok: true };

  if (to === 'resolved') return { ok: true };
  if (from === 'resolved' && to === 'open') {
    const days = change.reopenWindowDays ?? DEFAULT_REOPEN_WINDOW_DAYS;
    const now = change.now ?? new Date();
    const resolvedAt = change.resolvedAt ?? now;
    const limit = resolvedAt.getTime() + days * 24 * 60 * 60 * 1000;
    return now.getTime() <= limit ? { ok: true } : { ok: false, reason: 'reopen_window' };
  }
  return { ok: false, reason: 'not_allowed' };
}

/** Statuses that count as "active" work (not finished). */
export const activeTicketStatuses: readonly TicketStatus[] = ['new', 'open', 'pending', 'on_hold'];

/** Formats `1042` as `#1042`. */
export function ticketRef(number: number): string {
  return `#${number}`;
}
