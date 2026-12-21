import { SLA_WARNING_RATIO, type SlaState, type TicketStatus } from '@helpdesk/shared';
import { type Calendar, addBusinessMinutes, businessMinutesBetween } from './business-time';

/**
 * SLA rules of SPEC §5.5 as pure functions: each one gets the ticket's SLA columns and returns the
 * columns that change. The service loads policies and writes; the job raises states and alerts.
 *
 * - Due dates: `created_at + policy minutes + paused minutes`, in business time.
 * - The clock stops in `pending`, `on_hold`, `resolved` and `closed`; resuming adds the business
 *   minutes it spent stopped.
 * - States only go down here (a later due date clears a warning). Going up (`warning`, `breached`)
 *   is the job's work, because that is what alerts people.
 */

export interface PolicyLike {
  id: string;
  firstResponseMinutes: number;
  resolutionMinutes: number;
  calendar: Calendar | null;
}

export interface SlaColumns {
  slaPolicyId: string | null;
  firstResponseDueAt: Date | null;
  firstResponseWarnAt: Date | null;
  resolutionDueAt: Date | null;
  resolutionWarnAt: Date | null;
  firstRespondedAt: Date | null;
  slaPausedAt: Date | null;
  slaPausedMinutes: number;
  slaFirstResponseState: SlaState;
  slaResolutionState: SlaState;
}

export interface SlaTicket extends SlaColumns {
  createdAt: Date;
  status: TicketStatus;
}

export type SlaPatch = Partial<SlaColumns>;

/** Statuses in which the SLA clock does not run. */
export const pausedStatuses: readonly TicketStatus[] = ['pending', 'on_hold', 'resolved', 'closed'];
const runs = (status: TicketStatus) => !pausedStatuses.includes(status);

const rank: Record<SlaState, number> = { ok: 0, warning: 1, breached: 2, met: 3 };

/** What the state should be at `now` for a due date. */
export function stateAt(now: Date, warnAt: Date, dueAt: Date): SlaState {
  if (now > dueAt) return 'breached';
  if (now >= warnAt) return 'warning';
  return 'ok';
}

/** Lowers a state when the new dates allow it; never raises it and never touches `met`. */
function lowered(current: SlaState, now: Date, warnAt: Date | null, dueAt: Date | null): SlaState {
  if (current === 'met' || !warnAt || !dueAt) return current;
  const target = stateAt(now, warnAt, dueAt);
  return rank[target] < rank[current] ? target : current;
}

/** Due and warning dates of both targets. */
export function dueDates(
  createdAt: Date,
  policy: PolicyLike,
  pausedMinutes: number,
): Pick<
  SlaColumns,
  'firstResponseDueAt' | 'firstResponseWarnAt' | 'resolutionDueAt' | 'resolutionWarnAt'
> {
  const at = (minutes: number) => addBusinessMinutes(createdAt, minutes, policy.calendar);
  return {
    firstResponseDueAt: at(policy.firstResponseMinutes + pausedMinutes),
    firstResponseWarnAt: at(policy.firstResponseMinutes * SLA_WARNING_RATIO + pausedMinutes),
    resolutionDueAt: at(policy.resolutionMinutes + pausedMinutes),
    resolutionWarnAt: at(policy.resolutionMinutes * SLA_WARNING_RATIO + pausedMinutes),
  };
}

const noDates = {
  firstResponseDueAt: null,
  firstResponseWarnAt: null,
  resolutionDueAt: null,
  resolutionWarnAt: null,
};

/** A new ticket. Without a policy for its priority it has no SLA. */
export function onCreate(createdAt: Date, policy: PolicyLike | null): SlaPatch {
  if (!policy) return { slaPolicyId: null, ...noDates };
  return { slaPolicyId: policy.id, ...dueDates(createdAt, policy, 0) };
}

/**
 * Status change. `policy` is the ticket's current policy (null if it was deleted: the dates stay
 * where they are, without moving them).
 */
export function onStatusChange(
  ticket: SlaTicket,
  to: TicketStatus,
  now: Date,
  policy: PolicyLike | null,
): SlaPatch {
  const from = ticket.status;
  if (from === to) return {};
  const patch: SlaPatch = {};

  if (to === 'resolved' && ticket.resolutionDueAt && ticket.slaResolutionState !== 'met') {
    patch.slaResolutionState =
      ticket.slaResolutionState === 'breached' || now > ticket.resolutionDueAt ? 'breached' : 'met';
  }

  if (runs(from) && !runs(to)) {
    patch.slaPausedAt = now;
    return patch;
  }
  if (runs(from) || !runs(to)) return patch;

  // Resuming: the stopped time pushes the due dates forward.
  const pausedAt = ticket.slaPausedAt ?? now;
  const added = Math.round(businessMinutesBetween(pausedAt, now, policy?.calendar ?? null));
  const pausedMinutes = ticket.slaPausedMinutes + added;
  patch.slaPausedAt = null;
  patch.slaPausedMinutes = pausedMinutes;
  if (!policy) return patch;

  const dates = dueDates(ticket.createdAt, policy, pausedMinutes);
  Object.assign(patch, dates);
  // A reopened ticket works its resolution again.
  const resolutionState =
    from === 'resolved' && ticket.slaResolutionState === 'met' ? 'ok' : ticket.slaResolutionState;
  patch.slaResolutionState = lowered(
    resolutionState,
    now,
    dates.resolutionWarnAt,
    dates.resolutionDueAt,
  );
  if (!ticket.firstRespondedAt) {
    patch.slaFirstResponseState = lowered(
      ticket.slaFirstResponseState,
      now,
      dates.firstResponseWarnAt,
      dates.firstResponseDueAt,
    );
  }
  return patch;
}

/** RF-35: another priority, another policy. Dates count from the creation again. */
export function onPolicyChange(ticket: SlaTicket, policy: PolicyLike | null, now: Date): SlaPatch {
  if (!policy) {
    return {
      slaPolicyId: null,
      ...noDates,
      slaFirstResponseState: ticket.slaFirstResponseState === 'met' ? 'met' : 'ok',
      slaResolutionState: ticket.slaResolutionState === 'met' ? 'met' : 'ok',
    };
  }
  const dates = dueDates(ticket.createdAt, policy, ticket.slaPausedMinutes);
  const patch: SlaPatch = { slaPolicyId: policy.id, ...dates };
  if (!ticket.firstRespondedAt) {
    patch.slaFirstResponseState = lowered(
      ticket.slaFirstResponseState === 'met' ? 'ok' : ticket.slaFirstResponseState,
      now,
      dates.firstResponseWarnAt,
      dates.firstResponseDueAt,
    );
  }
  if (ticket.slaResolutionState !== 'met') {
    patch.slaResolutionState = lowered(
      ticket.slaResolutionState,
      now,
      dates.resolutionWarnAt,
      dates.resolutionDueAt,
    );
  }
  return patch;
}

/** The first public reply of an agent (SPEC §5.5 step 3). */
export function onFirstResponse(ticket: SlaTicket, now: Date): SlaPatch {
  if (ticket.firstRespondedAt) return {};
  const patch: SlaPatch = { firstRespondedAt: now };
  if (ticket.firstResponseDueAt) {
    patch.slaFirstResponseState =
      ticket.slaFirstResponseState === 'breached' || now > ticket.firstResponseDueAt
        ? 'breached'
        : 'met';
  }
  return patch;
}
