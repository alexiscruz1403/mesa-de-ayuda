import type { TicketChannel, TicketPriority, TicketStatus } from '@helpdesk/shared';
import { DAY, HOUR, MINUTE, isWeekend, localHour } from './clock';
import { roll, rollBetween, rollPick, rollWeighted } from './random';
import type { Line } from './scenarios';

/**
 * How long each thing takes in the demo. Everything comes from the ticket id, so the seed and the
 * simulator agree, and a restart of the API neither loses nor repeats a step.
 */

// ─── Arrivals ─────────────────────────────────────────────────────────────────

/** Tickets per hour of a working day (about 70) and of a weekend day (about 25). */
const weekday = [
  0.5, 0.3, 0.2, 0.2, 0.2, 0.4, 0.9, 1.7, 3.2, 5.6, 6.4, 6.3, 5.4, 4.6, 5.4, 5.7, 5.3, 4.4, 3.4,
  2.8, 2.6, 2.2, 1.5, 0.9,
];
const weekend = [
  0.6, 0.4, 0.2, 0.2, 0.1, 0.2, 0.3, 0.5, 0.8, 1.2, 1.5, 1.7, 1.9, 1.7, 1.3, 1.2, 1.2, 1.3, 1.5,
  1.7, 2.0, 1.9, 1.3, 0.9,
];
export const arrivalsPerHour = (at: number): number =>
  (isWeekend(at) ? weekend : weekday)[localHour(at)]!;

export function channelOf(id: string, person: { hasPassword: boolean }): TicketChannel {
  const channel = rollWeighted<TicketChannel>(id, 'channel', [
    ['portal', 60],
    ['chat', 15],
    ['email', 13],
    ['phone', 10],
    ['internal', 2],
  ]);
  // Without an account there is no portal.
  return channel === 'portal' && !person.hasPassword ? 'email' : channel;
}
/** Tickets that an agent writes for the customer. */
export const isByStaff = (channel: TicketChannel) => channel === 'phone' || channel === 'internal';

// ─── Late tickets ─────────────────────────────────────────────────────────────

const lateShare: Record<TicketPriority, number> = {
  low: 0.09,
  medium: 0.1,
  high: 0.16,
  urgent: 0.2,
};

/** About 12 % of the tickets miss the SLA, by a few minutes or a couple of hours. */
export function lateness(
  id: string,
  priority: TicketPriority,
): { target: 'first_response' | 'resolution'; by: number } | null {
  if (roll(id, 'late') >= lateShare[priority]) return null;
  return {
    target: roll(id, 'late-target') < 0.5 ? 'first_response' : 'resolution',
    by: rollBetween(id, 'late-by', 6, 110) * MINUTE,
  };
}

// ─── Conversation ─────────────────────────────────────────────────────────────

const firstReply: Record<TicketPriority, [number, number]> = {
  urgent: [2, 12],
  high: [6, 28],
  medium: [12, 65],
  low: [25, 140],
};

export interface TimedTicket {
  id: string;
  priority: TicketPriority;
  channel: TicketChannel;
  status: TicketStatus;
  firstRespondedAt: Date | null;
  firstResponseDueAt: Date | null;
  resolutionDueAt: Date | null;
}

/** Minutes between the last thing that happened and this line. */
function lineMinutes(ticket: TimedTicket, line: Line, index: number, longWait: boolean): number {
  const { id, priority, status } = ticket;
  const step = `line-${index}`;
  const between = (min: number, max: number) => rollBetween(id, step, min, max);
  const pace = ticket.channel === 'chat' ? 0.3 : 1;
  const stalls = roll(id, `${step}-stall`);

  if (line.by === 'customer') {
    if (status === 'resolved') return between(30, 420);
    // Some people take days to answer, and those tickets stay in «Pendiente».
    if (status === 'pending' && ticket.channel !== 'chat' && stalls < 0.07) {
      return between(18 * 60, 5 * 24 * 60);
    }
    if (longWait) return between(18 * 60, 40 * 60);
    return pace * between(3, 40);
  }
  if (line.note) return between(2, 9);
  if (index === 0) return pace * between(...firstReply[priority]);
  if (status === 'on_hold') {
    if (priority === 'urgent') return between(15, 50);
    return stalls < 0.12 ? between(20 * 60, 4 * 24 * 60) : between(50, 400);
  }
  return pace * between(4, 26);
}

/** When this line is due, counting from the last thing that happened on the ticket. */
export function lineDueAt(
  ticket: TimedTicket,
  line: Line,
  index: number,
  from: number,
  longWait = false,
): number {
  let minutes = lineMinutes(ticket, line, index, longWait);
  // Few people work at dawn.
  if (ticket.priority !== 'urgent' && localHour(from) < 7) minutes *= 2.5;
  const due = from + minutes * MINUTE;
  if (line.by === 'customer' || line.note) return due;

  const late = lateness(ticket.id, ticket.priority);
  if (late?.target === 'first_response' && !ticket.firstRespondedAt && ticket.firstResponseDueAt) {
    return Math.max(due, ticket.firstResponseDueAt.getTime() + late.by);
  }
  if (late?.target === 'resolution' && line.status === 'resolved' && ticket.resolutionDueAt) {
    return Math.max(due, ticket.resolutionDueAt.getTime() + late.by);
  }
  return due;
}

// ─── Around the conversation ──────────────────────────────────────────────────

/** The agent looks at a new ticket and sets its priority and tags. */
export const triageDelay = (id: string) => rollBetween(id, 'triage', 0.8, 2) * MINUTE;
/** The supervisor sends a ticket without a team to one. Some wait for hours. */
export const routeDelay = (id: string) =>
  roll(id, 'route-stall') < 0.08
    ? rollBetween(id, 'route', 2, 14) * HOUR
    : rollBetween(id, 'route', 3, 16) * MINUTE;

export const reassignReasons = [
  'Balance de carga del equipo',
  'Termina el turno',
  'Conoce mejor esta cuenta',
];
/** A few tickets change hands. */
export const reassignment = (id: string): { delay: number; reason: string } | null =>
  roll(id, 'reassign') < 0.05
    ? {
        delay: rollBetween(id, 'reassign-delay', 8, 40) * MINUTE,
        reason: rollPick(id, 'reassign-reason', reassignReasons),
      }
    : null;

export const breachNotes = [
  'Se venció el SLA de este ticket. ¿Necesitás ayuda para cerrarlo?',
  'Ojo con este, ya está vencido. Priorizalo antes de tomar otro.',
  'Venció el plazo. Avisale al cliente cómo seguimos, aunque todavía no esté resuelto.',
];
/** The supervisor's note on an overdue ticket (not on all of them). */
export const breachNote = (id: string): { delay: number; text: string } | null =>
  roll(id, 'breach-note') < 0.6
    ? {
        delay: rollBetween(id, 'breach-note-delay', 2, 20) * MINUTE,
        text: rollPick(id, 'breach-note-text', breachNotes),
      }
    : null;

// ─── Satisfaction ─────────────────────────────────────────────────────────────

const comments: Record<number, readonly string[]> = {
  1: ['Tardaron demasiado.', 'Tuve que insistir varias veces.'],
  2: ['La respuesta fue confusa.', 'Tuve que explicar todo dos veces.'],
  3: ['Se resolvió, pero tardó bastante.', 'Bien, aunque esperaba algo más rápido.'],
  4: ['Buena atención, gracias.', 'Resolvieron rápido.', 'Todo bien, muy claros.'],
  5: [
    '¡Excelente atención!',
    'Súper claros y rápidos, gracias.',
    'Muy amables, lo resolvieron en el momento.',
    'Da gusto cuando te atiende una persona.',
  ],
};

export function ratingOf(
  id: string,
  late: boolean,
): { delay: number; rating: number; comment?: string } | null {
  if (roll(id, 'rates') >= 0.62) return null;
  const weights = late ? [14, 20, 30, 24, 12] : [2, 4, 9, 30, 55];
  const rating = rollWeighted(
    id,
    'rating',
    weights.map((weight, i) => [i + 1, weight] as const),
  );
  const comment =
    roll(id, 'comments') < 0.45 ? rollPick(id, 'comment', comments[rating]!) : undefined;
  return { delay: rollBetween(id, 'rating-delay', 4, 150) * MINUTE, rating, comment };
}

/** Resolved tickets close by themselves after these days (`auto_close_days`). */
export const AUTO_CLOSE = 7 * DAY;
