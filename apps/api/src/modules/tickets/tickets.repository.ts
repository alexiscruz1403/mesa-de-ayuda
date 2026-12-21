import type {
  ListTicketsQuery,
  TicketDetail,
  TicketSort,
  TicketSummary,
  TicketView,
} from '@helpdesk/shared';
import { activeTicketStatuses } from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';
import type { Actor } from '../../lib/actor';
import { type Cursor, decodeCursor } from '../../lib/pagination';

export const summaryInclude = {
  customer: {
    select: {
      id: true,
      fullName: true,
      email: true,
      company: { select: { id: true, name: true, deletedAt: true } },
    },
  },
  category: { select: { id: true, name: true } },
  department: { select: { id: true, name: true } },
  team: { select: { id: true, name: true } },
  assignee: { select: { id: true, fullName: true } },
  tags: { include: { tag: true }, orderBy: { tag: { name: 'asc' } } },
} satisfies Prisma.TicketInclude;

export const detailInclude = {
  ...summaryInclude,
  createdBy: { select: { id: true, fullName: true } },
} satisfies Prisma.TicketInclude;

export type SummaryRow = Prisma.TicketGetPayload<{ include: typeof summaryInclude }>;
export type DetailRow = Prisma.TicketGetPayload<{ include: typeof detailInclude }>;

const iso = (date: Date | null) => (date ? date.toISOString() : null);

export function toSummaryDto(row: SummaryRow): TicketSummary {
  const { company } = row.customer;
  return {
    id: row.id,
    number: Number(row.number),
    subject: row.subject,
    status: row.status,
    priority: row.priority,
    channel: row.channel,
    customer: {
      id: row.customer.id,
      fullName: row.customer.fullName,
      email: row.customer.email,
      company: company && !company.deletedAt ? { id: company.id, name: company.name } : null,
    },
    category: row.category,
    department: row.department,
    team: row.team,
    assignee: row.assignee,
    tags: row.tags.map(({ tag }) => ({ id: tag.id, name: tag.name, color: tag.color })),
    firstResponseDueAt: iso(row.firstResponseDueAt),
    resolutionDueAt: iso(row.resolutionDueAt),
    firstResponseWarnAt: iso(row.firstResponseWarnAt),
    resolutionWarnAt: iso(row.resolutionWarnAt),
    slaFirstResponseState: row.slaFirstResponseState,
    slaResolutionState: row.slaResolutionState,
    slaPausedAt: iso(row.slaPausedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toDetailDto(row: DetailRow): TicketDetail {
  return {
    ...toSummaryDto(row),
    description: row.description,
    createdBy: row.createdBy,
    firstRespondedAt: iso(row.firstRespondedAt),
    resolvedAt: iso(row.resolvedAt),
    closedAt: iso(row.closedAt),
  };
}

const active = { status: { in: [...activeTicketStatuses] } } satisfies Prisma.TicketWhereInput;

/** Quick views (RF-15). The scope already limits agents to their teams. */
export function viewWhere(view: TicketView, actor: Actor): Prisma.TicketWhereInput {
  switch (view) {
    case 'mine':
      return { ...active, assigneeId: actor.id };
    case 'unassigned':
      return { ...active, assigneeId: null };
    case 'sla_risk':
      return { ...active, slaResolutionState: 'warning' };
    case 'breached':
      return { ...active, slaResolutionState: 'breached' };
    case 'all':
      return {};
  }
}

/** `#1042` / `1042` → the number; anything else → text in the subject or the customer. */
function searchWhere(q: string): Prisma.TicketWhereInput {
  const number = /^#?(\d{1,15})$/.exec(q);
  if (number) return { number: BigInt(number[1]!) };
  return {
    OR: [
      { subject: { contains: q, mode: 'insensitive' } },
      { customer: { fullName: { contains: q, mode: 'insensitive' } } },
      { customer: { email: { contains: q, mode: 'insensitive' } } },
    ],
  };
}

export function filtersWhere(query: ListTicketsQuery, actor: Actor): Prisma.TicketWhereInput[] {
  const and: Prisma.TicketWhereInput[] = [];
  if (query.view) and.push(viewWhere(query.view, actor));
  if (query.status) and.push({ status: { in: query.status } });
  if (query.priority) and.push({ priority: { in: query.priority } });
  if (query.assigneeId === 'me') and.push({ assigneeId: actor.id });
  else if (query.assigneeId === 'none') and.push({ assigneeId: null });
  else if (query.assigneeId) and.push({ assigneeId: query.assigneeId });
  if (query.teamId) and.push({ teamId: query.teamId });
  if (query.categoryId) and.push({ categoryId: query.categoryId });
  if (query.customerId) and.push({ customerId: query.customerId });
  if (query.tag) and.push({ tags: { some: { tagId: query.tag } } });
  if (query.sla) and.push({ slaResolutionState: query.sla });
  if (query.q) and.push(searchWhere(query.q));
  return and;
}

// ─── Keyset pagination per sort ───────────────────────────────────────────────

type DateField = 'updatedAt' | 'createdAt';

const dateSorts: Record<Exclude<TicketSort, 'dueAt'>, { field: DateField; dir: 'asc' | 'desc' }> = {
  '-updatedAt': { field: 'updatedAt', dir: 'desc' },
  '-createdAt': { field: 'createdAt', dir: 'desc' },
  createdAt: { field: 'createdAt', dir: 'asc' },
};

export function orderBy(sort: TicketSort): Prisma.TicketOrderByWithRelationInput[] {
  if (sort === 'dueAt') {
    return [{ resolutionDueAt: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }];
  }
  const { field, dir } = dateSorts[sort];
  return [{ [field]: dir }, { id: dir }];
}

/** Rows after the cursor, in the same order as `orderBy(sort)`. */
export function afterCursor(sort: TicketSort, raw: string | undefined): Prisma.TicketWhereInput {
  const cursor = decodeCursor(raw);
  if (!cursor) return {};
  if (sort === 'dueAt') {
    // Nulls go last: once in the null tail, only the id moves forward.
    if (cursor.v === '') return { resolutionDueAt: null, id: { gt: cursor.id } };
    const due = new Date(cursor.v);
    return {
      OR: [
        { resolutionDueAt: { gt: due } },
        { resolutionDueAt: due, id: { gt: cursor.id } },
        { resolutionDueAt: null },
      ],
    };
  }
  const { field, dir } = dateSorts[sort];
  const op = dir === 'desc' ? 'lt' : 'gt';
  const value = new Date(cursor.v);
  return { OR: [{ [field]: { [op]: value } }, { [field]: value, id: { [op]: cursor.id } }] };
}

export function cursorOf(sort: TicketSort, row: SummaryRow): Cursor {
  if (sort === 'dueAt') return { v: row.resolutionDueAt?.toISOString() ?? '', id: row.id };
  return { v: row[dateSorts[sort].field].toISOString(), id: row.id };
}

export class TicketsRepository {
  constructor(private readonly db: Db) {}

  /** Teams of an agent, for the scope. */
  async teamIdsOf(userId: string): Promise<string[]> {
    const rows = await this.db.teamMember.findMany({ where: { userId }, select: { teamId: true } });
    return rows.map((row) => row.teamId);
  }

  list(where: Prisma.TicketWhereInput, sort: TicketSort, limit: number) {
    return this.db.ticket.findMany({
      where,
      include: summaryInclude,
      orderBy: orderBy(sort),
      take: limit + 1,
    });
  }

  count(where: Prisma.TicketWhereInput) {
    return this.db.ticket.count({ where });
  }

  findByNumber(number: number, scope: Prisma.TicketWhereInput) {
    return this.db.ticket.findFirst({
      where: { AND: [{ number: BigInt(number) }, scope] },
      include: detailInclude,
    });
  }

  findById(tx: Prisma.TransactionClient, id: string) {
    return tx.ticket.findUniqueOrThrow({ where: { id }, include: detailInclude });
  }

  async reopenWindowDays(): Promise<number | undefined> {
    const row = await this.db.setting.findUnique({ where: { key: 'reopen_window_days' } });
    return typeof row?.value === 'number' && row.value >= 0 ? row.value : undefined;
  }

  findCustomer(id: string) {
    return this.db.customer.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
  }

  findCategory(id: string) {
    return this.db.category.findUnique({ where: { id } });
  }

  findDepartment(id: string) {
    return this.db.department.findUnique({ where: { id }, select: { id: true, name: true } });
  }

  findTeam(id: string) {
    return this.db.team.findUnique({
      where: { id },
      select: { id: true, name: true, departmentId: true },
    });
  }

  findActiveStaff(id: string) {
    return this.db.user.findFirst({
      where: { id, isActive: true, deletedAt: null },
      select: { id: true, fullName: true },
    });
  }

  isMember(teamId: string, userId: string) {
    return this.db.teamMember
      .count({ where: { teamId, userId } })
      .then((count: number) => count > 0);
  }

  findTags(ids: readonly string[]) {
    return this.db.tag.findMany({ where: { id: { in: [...ids] } } });
  }
}
