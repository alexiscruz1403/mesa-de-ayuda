import type { Prisma } from '../../generated/prisma/client';
import type { Actor } from '../../lib/actor';

/**
 * Ownership scope of SPEC §3 / RNF-03, applied to every ticket query: a customer only reaches
 * their tickets, an agent the tickets of their teams plus the ones assigned to them, and
 * supervisors and admins every ticket. Out of scope means "not found", never "forbidden".
 */
export function scopeWhere(actor: Actor, teamIds: readonly string[]): Prisma.TicketWhereInput {
  if (actor.kind === 'customer') return { customerId: actor.id };
  if (actor.role === 'agent') {
    return { OR: [{ teamId: { in: [...teamIds] } }, { assigneeId: actor.id }] };
  }
  return {};
}

/** Assignment, internal history and staff-only data stay out of the portal. */
export function isStaff(actor: Actor): boolean {
  return actor.kind === 'staff';
}
