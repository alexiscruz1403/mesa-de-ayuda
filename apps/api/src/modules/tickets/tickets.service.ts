import {
  type AssignTicketInput,
  type ChangeStatusInput,
  type CreateStaffTicketInput,
  type CreateTicketInput,
  type CsatInput,
  type MergeTicketInput,
  type ListTicketsQuery,
  type Page,
  type TicketChannel,
  type TicketDetail,
  type TicketEvent,
  type TicketStatus,
  type TicketSummary,
  type TimelineItem,
  type UpdateTicketInput,
  type ViewCounts,
  checkStatusChange,
  customerVisibleEventTypes,
  ticketViews,
} from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';
import type { Actor } from '../../lib/actor';
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../lib/errors';
import { isUniqueViolation } from '../../lib/db-errors';
import { toPage } from '../../lib/pagination';
import type { EventBus } from '../../lib/event-bus';
import { type EventInput, activity } from '../activity/activity.repository';
import { messages, toMessageDto } from '../messages/messages.repository';
import type { AiService } from '../ai/ai.service';
import type { AutomationService } from '../automation/automation.service';
import { SlaService } from '../sla/sla.service';
import { toTicketRef } from './ticket-access';
import { scopeWhere } from './tickets.policy';
import {
  type DetailRow,
  TicketsRepository,
  afterCursor,
  cursorOf,
  filtersWhere,
  ticketNumberOf,
  toDetailDto,
  toSummaryDto,
  viewWhere,
} from './tickets.repository';

const ticketNotFound = () => new NotFoundError('TICKET_NOT_FOUND', 'No encontramos ese ticket');
const invalidField = (path: string, message: string) =>
  new BadRequestError(message, [{ path, message }]);

type Ref = { id: string; name: string } | null;
const refOf = (value: { id: string; name: string } | null): Ref =>
  value ? { id: value.id, name: value.name } : null;
const personOf = (value: { id: string; fullName: string } | null): Ref =>
  value ? { id: value.id, name: value.fullName } : null;

/** Statuses that leave the resolved state without closing it count as a reopen. */
const isReopen = (from: TicketStatus, to: TicketStatus) => from === 'resolved' && to !== 'closed';

/** How a ticket of a customer came in, when it was not the portal form (stage 7). */
export interface CustomerTicketOptions {
  channel?: TicketChannel;
  /** Id chosen beforehand, when files were already stored under it. */
  id?: string;
  /** Runs inside the transaction that creates the ticket. */
  onCreate?: (tx: Prisma.TransactionClient, ticketId: string) => Promise<void>;
}

/** Tickets and their activity history (RF-08 to RF-16, RF-30, RF-43, RF-44). */
export class TicketsService {
  private readonly repo: TicketsRepository;
  private readonly sla: SlaService;

  constructor(
    private readonly db: Db,
    private readonly bus: EventBus,
    /** Rules and strategies for new tickets (stage 4). Optional so tests can leave it out. */
    private readonly automation?: AutomationService,
    /** Classifies new tickets before the rules (stage 7). */
    private readonly ai?: AiService,
  ) {
    this.repo = new TicketsRepository(db);
    this.sla = new SlaService(db);
  }

  // ─── Reads ──────────────────────────────────────────────────────────────────

  async list(actor: Actor, query: ListTicketsQuery): Promise<Page<TicketSummary>> {
    const scope = await this.scope(actor);
    const text = query.q && ticketNumberOf(query.q) === null ? query.q : null;
    const matchIds = text ? await this.repo.searchIds(text) : undefined;
    const where = {
      AND: [scope, ...filtersWhere(query, actor, matchIds), afterCursor(query.sort, query.cursor)],
    };
    const rows = await this.repo.list(where, query.sort, query.limit);
    const page = toPage(rows, query.limit, (row) => cursorOf(query.sort, row));
    const data = page.data.map(toSummaryDto);
    if (text) {
      // RNF-08: show why each row matched. Rows found by the customer's name keep their subject.
      const marks = await this.repo.highlights(
        data.map((t) => t.id).filter((id) => matchIds?.includes(id)),
        text,
      );
      for (const ticket of data) {
        const mark = marks.get(ticket.id);
        if (mark) ticket.highlight = mark;
      }
    }
    return { data, nextCursor: page.nextCursor };
  }

  async get(actor: Actor, number: number): Promise<TicketDetail> {
    return toDetailDto(await this.findAccessible(actor, number));
  }

  async viewCounts(actor: Actor): Promise<ViewCounts> {
    const scope = await this.scope(actor);
    const counts = await Promise.all(
      ticketViews.map((view) => this.repo.count({ AND: [scope, viewWhere(view, actor)] })),
    );
    return Object.fromEntries(ticketViews.map((view, i) => [view, counts[i]])) as ViewCounts;
  }

  /** Full history, staff only (route guarded). */
  async activity(actor: Actor, number: number): Promise<TicketEvent[]> {
    const ticket = await this.findAccessible(actor, number);
    return activity.list(this.db, ticket.id);
  }

  /**
   * Messages and events in one list (RF-44). Customers only see their side of the story: no
   * internal notes and no internal events.
   */
  async timeline(actor: Actor, number: number): Promise<TimelineItem[]> {
    const ticket = await this.findAccessible(actor, number);
    const [events, rows] = await Promise.all([
      activity.list(
        this.db,
        ticket.id,
        actor.kind === 'customer' ? customerVisibleEventTypes : undefined,
      ),
      messages.listForTicket(this.db, ticket.id, actor),
    ]);
    const items: TimelineItem[] = [
      ...rows.map((row) => ({ ...toMessageDto(row), kind: 'message' as const })),
      ...events.map((event) => ({ ...event, kind: 'event' as const })),
    ];
    // Oldest first; on the same millisecond the message goes before the event it caused.
    return items.sort(
      (a, b) =>
        a.createdAt.localeCompare(b.createdAt) ||
        (a.kind === b.kind ? 0 : a.kind === 'message' ? -1 : 1),
    );
  }

  // ─── Create ─────────────────────────────────────────────────────────────────

  /** A customer from the portal (RF-08), the chat widget or an email (stage 7). */
  async createAsCustomer(
    actor: Actor,
    input: CreateTicketInput,
    options: CustomerTicketOptions = {},
  ): Promise<TicketDetail> {
    const created = await this.findCreated(actor, input.id);
    if (created) return created;
    const category = await this.resolveCategory(input.categoryId, true);
    return this.insert(actor, {
      data: {
        id: options.id ?? input.id,
        subject: input.subject,
        description: input.description,
        channel: options.channel ?? 'portal',
        customerId: actor.id,
        categoryId: category?.id ?? null,
        departmentId: category?.defaultDepartmentId ?? null,
      },
      tagIds: [],
      onCreate: options.onCreate,
    });
  }

  /** Staff on behalf of a customer (RF-09). */
  async createAsStaff(actor: Actor, input: CreateStaffTicketInput): Promise<TicketDetail> {
    const created = await this.findCreated(actor, input.id);
    if (created) return created;
    if (!(await this.repo.findCustomer(input.customerId))) {
      throw invalidField('customerId', 'Elegí un cliente de la lista');
    }
    const category = await this.resolveCategory(input.categoryId, false);
    const team = input.teamId ? await this.repo.findTeam(input.teamId) : null;
    if (input.teamId && !team) throw invalidField('teamId', 'Elegí un equipo de la lista');

    if (actor.role === 'agent') {
      // Agents keep the tickets they create inside their own scope.
      const mine = await this.repo.teamIdsOf(actor.id);
      if (!team || !mine.includes(team.id)) {
        throw invalidField('teamId', 'Elegí uno de tus equipos');
      }
      if (input.assigneeId && input.assigneeId !== actor.id) {
        throw invalidField('assigneeId', 'Solo podés asignarte el ticket a vos');
      }
    }
    const assignee = input.assigneeId
      ? await this.resolveAssignee(input.assigneeId, team?.id)
      : null;

    const tags = input.tagIds.length ? await this.repo.findTags(input.tagIds) : [];
    if (tags.length !== new Set(input.tagIds).size) {
      throw invalidField('tagIds', 'Alguna etiqueta ya no existe');
    }

    return this.insert(actor, {
      data: {
        id: input.id,
        subject: input.subject,
        description: input.description,
        channel: input.channel,
        priority: input.priority,
        status: assignee ? 'open' : 'new',
        customerId: input.customerId,
        createdByUserId: actor.id,
        categoryId: category?.id ?? null,
        departmentId: team?.departmentId ?? category?.defaultDepartmentId ?? null,
        teamId: team?.id ?? null,
        assigneeId: assignee?.id ?? null,
      },
      tagIds: tags.map((tag) => tag.id),
      events: [
        ...(team ? [{ type: 'team_changed' as const, data: { from: null, to: refOf(team) } }] : []),
        ...(assignee
          ? [{ type: 'assigned' as const, data: { from: null, to: personOf(assignee) } }]
          : []),
        ...tags.map((tag) => ({
          type: 'tag_added' as const,
          data: { tag: { id: tag.id, name: tag.name, color: tag.color } },
        })),
      ],
    });
  }

  // ─── Updates ────────────────────────────────────────────────────────────────

  /** Subject, priority, category and department (RF-13). One event per changed field. */
  async update(actor: Actor, number: number, input: UpdateTicketInput): Promise<TicketDetail> {
    const ticket = await this.findAccessible(actor, number);
    const data: Prisma.TicketUncheckedUpdateInput = {};
    const events: EventInput[] = [];

    if (input.subject !== undefined && input.subject !== ticket.subject) {
      data.subject = input.subject;
      events.push({ type: 'subject_changed', data: { from: ticket.subject, to: input.subject } });
    }
    if (input.priority !== undefined && input.priority !== ticket.priority) {
      data.priority = input.priority;
      events.push({
        type: 'priority_changed',
        data: { from: ticket.priority, to: input.priority },
      });
      // RF-35: the due dates follow the policy of the new priority.
      Object.assign(data, await this.sla.forPriority(ticket, input.priority, new Date()));
    }
    if (input.categoryId !== undefined && input.categoryId !== ticket.categoryId) {
      const category = await this.resolveCategory(input.categoryId, false);
      data.categoryId = category?.id ?? null;
      events.push({
        type: 'category_changed',
        data: { from: refOf(ticket.category), to: refOf(category) },
      });
    }
    if (input.departmentId !== undefined && input.departmentId !== ticket.departmentId) {
      const department = input.departmentId
        ? await this.repo.findDepartment(input.departmentId)
        : null;
      if (input.departmentId && !department) {
        throw invalidField('departmentId', 'Elegí un departamento de la lista');
      }
      data.departmentId = department?.id ?? null;
      events.push({
        type: 'department_changed',
        data: { from: refOf(ticket.department), to: refOf(department) },
      });
    }
    return this.apply(actor, ticket, data, events);
  }

  /** RF-11, RF-16. The rules live in `checkStatusChange` (shared, unit-tested). */
  async changeStatus(
    actor: Actor,
    number: number,
    input: ChangeStatusInput,
  ): Promise<TicketDetail> {
    const ticket = await this.findAccessible(actor, number);
    const check = checkStatusChange({
      role: actor.role,
      from: ticket.status,
      to: input.status,
      resolvedAt: ticket.resolvedAt,
      reopenWindowDays: await this.repo.reopenWindowDays(),
    });
    if (!check.ok) {
      switch (check.reason) {
        case 'same':
          return toDetailDto(ticket);
        case 'closed':
          throw new ConflictError('TICKET_CLOSED', 'El ticket está cerrado y no se puede cambiar');
        case 'reopen_window':
          throw new ConflictError(
            'REOPEN_WINDOW_EXPIRED',
            'Pasó el plazo para reabrir este ticket. Abrí uno nuevo y lo vemos.',
          );
        case 'not_allowed':
          throw actor.kind === 'customer'
            ? new ForbiddenError('Solo podés marcar el ticket como resuelto o reabrirlo')
            : new AppError(400, 'INVALID_STATUS', 'No se puede pasar el ticket a ese estado');
      }
    }

    const now = new Date();
    const data: Prisma.TicketUncheckedUpdateInput = { status: input.status };
    if (input.status === 'resolved') data.resolvedAt = now;
    else if (input.status === 'closed') data.closedAt = now;
    else if (ticket.status === 'resolved') data.resolvedAt = null;

    const eventData = { from: ticket.status, to: input.status, reason: input.reason ?? null };
    const type = isReopen(ticket.status, input.status) ? 'reopened' : 'status_changed';
    // RF-34: the SLA clock pauses in pending, on hold and resolved, and resumes in open.
    const sla = await this.sla.forStatus(ticket, input.status, now);
    Object.assign(data, sla.patch);
    return this.apply(actor, ticket, data, [{ type, data: eventData }, ...sla.events]);
  }

  /**
   * Team and assignee (RF-13, RF-30). Supervisors and admins assign freely; an agent can only take
   * an unassigned ticket of one of their teams (SPEC §3).
   */
  async assign(actor: Actor, number: number, input: AssignTicketInput): Promise<TicketDetail> {
    const ticket = await this.findAccessible(actor, number);
    if (actor.role === 'agent') await this.assertCanTake(actor, ticket, input);

    const teamChanged = input.teamId !== undefined && input.teamId !== ticket.teamId;
    const newTeam = teamChanged && input.teamId ? await this.repo.findTeam(input.teamId) : null;
    if (teamChanged && input.teamId && !newTeam) {
      throw invalidField('teamId', 'Elegí un equipo de la lista');
    }
    const team = teamChanged ? newTeam : ticket.team;

    let assigneeId: string | null;
    if (input.assigneeId !== undefined) assigneeId = input.assigneeId;
    else if (teamChanged && ticket.assigneeId && team) {
      // Moving to another team keeps the agent only if they also work there.
      assigneeId = (await this.repo.isMember(team.id, ticket.assigneeId))
        ? ticket.assigneeId
        : null;
    } else assigneeId = ticket.assigneeId;

    const assigneeChanged = assigneeId !== ticket.assigneeId;
    // A kept agent is checked again when the team changes: they must work in the new one.
    const assignee =
      assigneeId && (assigneeChanged || teamChanged)
        ? await this.resolveAssignee(assigneeId, team?.id)
        : null;

    const reason = input.reason ?? null;
    const data: Prisma.TicketUncheckedUpdateInput = {};
    const events: EventInput[] = [];
    if (teamChanged) {
      data.teamId = team?.id ?? null;
      if (newTeam) data.departmentId = newTeam.departmentId;
      events.push({
        type: 'team_changed',
        data: { from: refOf(ticket.team), to: refOf(team), reason },
      });
    }
    if (assigneeChanged) {
      data.assigneeId = assignee?.id ?? null;
      events.push(
        assignee
          ? {
              type: 'assigned',
              data: { from: personOf(ticket.assignee), to: personOf(assignee), reason },
            }
          : { type: 'unassigned', data: { from: personOf(ticket.assignee), reason } },
      );
      if (assignee && ticket.status === 'new') {
        data.status = 'open';
        events.push({ type: 'status_changed', data: { from: 'new', to: 'open', reason: null } });
      }
    }
    return this.apply(actor, ticket, data, events);
  }

  async addTag(actor: Actor, number: number, tagId: string): Promise<TicketDetail> {
    const ticket = await this.findAccessible(actor, number);
    if (ticket.tags.some((t) => t.tagId === tagId)) return toDetailDto(ticket);
    const [tag] = await this.repo.findTags([tagId]);
    if (!tag) throw invalidField('tagId', 'Esa etiqueta ya no existe');
    return this.apply(actor, ticket, { tags: { create: { tagId } } }, [
      { type: 'tag_added', data: { tag: { id: tag.id, name: tag.name, color: tag.color } } },
    ]);
  }

  async removeTag(actor: Actor, number: number, tagId: string): Promise<TicketDetail> {
    const ticket = await this.findAccessible(actor, number);
    const link = ticket.tags.find((t) => t.tagId === tagId);
    if (!link) throw new NotFoundError('TAG_NOT_ON_TICKET', 'El ticket no tiene esa etiqueta');
    const { tag } = link;
    return this.apply(
      actor,
      ticket,
      { tags: { delete: { ticketId_tagId: { ticketId: ticket.id, tagId } } } },
      [{ type: 'tag_removed', data: { tag: { id: tag.id, name: tag.name, color: tag.color } } }],
    );
  }

  /**
   * RF-18: closes a duplicate into another ticket of the same customer. The duplicate keeps its
   * messages and points to the target; the target gets its tags. Both timelines tell the story.
   */
  async merge(actor: Actor, number: number, input: MergeTicketInput): Promise<TicketDetail> {
    if (input.targetNumber === number) {
      throw invalidField('targetNumber', 'Elegí otro ticket: no se puede fusionar consigo mismo');
    }
    const source = await this.findAccessible(actor, number);
    const target = await this.repo.findByNumber(input.targetNumber, await this.scope(actor));
    if (!target)
      throw invalidField('targetNumber', `No encontramos el ticket #${input.targetNumber}`);
    if (source.customerId !== target.customerId) {
      throw new ConflictError(
        'MERGE_DIFFERENT_CUSTOMER',
        'Solo se pueden fusionar tickets del mismo cliente',
      );
    }
    if (source.status === 'closed' || target.status === 'closed') {
      throw new ConflictError('MERGE_CLOSED', 'Los tickets cerrados no se pueden fusionar');
    }

    const now = new Date();
    const sla = await this.sla.forStatus(source, 'closed', now);
    const ref = (t: DetailRow) => ({ id: t.id, number: Number(t.number), subject: t.subject });
    const updated = await this.db.$transaction(async (tx) => {
      // Only a ticket that is still open moves: two merges at once cannot both win.
      const { count } = await tx.ticket.updateMany({
        where: { id: source.id, status: { not: 'closed' }, mergedIntoId: null },
        data: {
          ...sla.patch,
          status: 'closed',
          closedAt: now,
          mergedIntoId: target.id,
          updatedAt: now,
        },
      });
      if (count === 0) {
        throw new ConflictError('MERGE_CLOSED', 'Los tickets cerrados no se pueden fusionar');
      }
      const tagIds = source.tags.map((t) => t.tagId);
      if (tagIds.length) {
        await tx.ticketTag.createMany({
          data: tagIds.map((tagId) => ({ ticketId: target.id, tagId })),
          skipDuplicates: true,
        });
      }
      await tx.ticket.update({ where: { id: target.id }, data: { updatedAt: now } });
      await activity.record(tx, source.id, actor, [
        { type: 'merged_into', data: { to: ref(target) } },
      ]);
      await activity.record(tx, target.id, actor, [
        { type: 'merged_from', data: { from: ref(source) } },
      ]);
      return {
        source: await this.repo.findById(tx, source.id),
        target: await this.repo.findById(tx, target.id),
      };
    });
    await this.bus.emit('ticket.updated', {
      ticket: toTicketRef(updated.source),
      actor,
      previous: { teamId: source.teamId, assigneeId: source.assigneeId },
      statusChange: { from: source.status, to: 'closed' },
    });
    await this.bus.emit('ticket.updated', {
      ticket: toTicketRef(updated.target),
      actor,
      previous: { teamId: target.teamId, assigneeId: target.assigneeId },
    });
    return toDetailDto(updated.source);
  }

  /** RF-47: the customer rates a resolved (or closed) ticket once, from 1 to 5. */
  async rate(actor: Actor, number: number, input: CsatInput): Promise<TicketDetail> {
    const ticket = await this.findAccessible(actor, number);
    if (actor.kind !== 'customer') {
      throw new ForbiddenError('Solo el cliente califica la atención');
    }
    if (ticket.mergedIntoId || !['resolved', 'closed'].includes(ticket.status)) {
      throw new ConflictError(
        'CSAT_NOT_AVAILABLE',
        'Podés calificar la atención cuando el ticket esté resuelto',
      );
    }
    if (ticket.csat) throw this.alreadyRated();
    let updated: DetailRow;
    try {
      updated = await this.db.$transaction(async (tx) => {
        await tx.csatRating.create({
          data: { ticketId: ticket.id, rating: input.rating, comment: input.comment ?? null },
        });
        await activity.record(tx, ticket.id, actor, [
          { type: 'csat_rated', data: { rating: input.rating } },
        ]);
        return this.repo.findById(tx, ticket.id);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw this.alreadyRated();
      throw error;
    }
    await this.bus.emit('ticket.rated', {
      ticket: toTicketRef(updated),
      rating: input.rating,
      comment: input.comment ?? null,
    });
    await this.bus.emit('ticket.updated', {
      ticket: toTicketRef(updated),
      actor,
      previous: { teamId: updated.teamId, assigneeId: updated.assigneeId },
    });
    return toDetailDto(updated);
  }

  private alreadyRated() {
    return new ConflictError('CSAT_ALREADY_RATED', 'Ya calificaste la atención de este ticket');
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────

  private async scope(actor: Actor): Promise<Prisma.TicketWhereInput> {
    const teamIds = actor.role === 'agent' ? await this.repo.teamIdsOf(actor.id) : [];
    return scopeWhere(actor, teamIds);
  }

  /** Out of scope answers 404 as well: the ticket's existence is not revealed (RNF-03). */
  private async findAccessible(actor: Actor, number: number): Promise<DetailRow> {
    const ticket = await this.repo.findByNumber(number, await this.scope(actor));
    if (!ticket) throw ticketNotFound();
    return ticket;
  }

  /** Writes the change and its events in one transaction (RNF-10). */
  private async insert(
    actor: Actor,
    input: {
      data: Prisma.TicketUncheckedCreateInput;
      tagIds: string[];
      events?: EventInput[];
      onCreate?: CustomerTicketOptions['onCreate'];
    },
  ): Promise<TicketDetail> {
    const createdAt = new Date();
    const sla = await this.sla.forCreate(input.data.priority ?? 'medium', createdAt);
    const write = async (tx: Prisma.TransactionClient) => {
      const created = await tx.ticket.create({
        data: {
          ...input.data,
          ...sla,
          createdAt,
          tags: input.tagIds.length
            ? { createMany: { data: input.tagIds.map((tagId) => ({ tagId })) } }
            : undefined,
        },
      });
      await activity.record(tx, created.id, actor, [
        { type: 'created', data: { channel: created.channel, priority: created.priority } },
        ...(input.events ?? []),
      ]);
      await input.onCreate?.(tx, created.id);
      return this.repo.findById(tx, created.id);
    };
    let ticket: DetailRow;
    try {
      ticket = await this.db.$transaction(write);
    } catch (error) {
      // The same ticket arrived twice at once and the other request won.
      const winner = isUniqueViolation(error) && (await this.findCreated(actor, input.data.id));
      if (winner) return winner;
      throw error;
    }
    // The classification goes first: the rules can use the category and the priority it sets.
    await this.ai?.classifyTicket(ticket.id, { priority: actor.kind === 'customer' });
    // Rules and auto-assignment run before anyone hears about the ticket, so the answer, the
    // notifications and the sockets all see where it ended up (SPEC §5.6).
    await this.automation?.onTicketCreated(ticket.id);
    if (this.ai || this.automation) {
      ticket = await this.repo.findById(this.db, ticket.id);
    }
    await this.bus.emit('ticket.created', { ticket: toTicketRef(ticket), actor });
    return toDetailDto(ticket);
  }

  /**
   * The ticket already created with an id chosen by the client, if any (a retry whose first answer
   * was lost).
   */
  private async findCreated(actor: Actor, id: string | undefined): Promise<TicketDetail | null> {
    if (!id) return null;
    const row = await this.db.ticket.findUnique({
      where: { id },
      select: { number: true, customerId: true, createdByUserId: true },
    });
    if (!row) return null;
    const mine =
      actor.kind === 'customer'
        ? row.customerId === actor.id && !row.createdByUserId
        : row.createdByUserId === actor.id;
    if (!mine) {
      throw new ConflictError('ID_IN_USE', 'No pudimos crear el ticket. Cargalo de nuevo.');
    }
    const ticket = await this.repo.findByNumber(Number(row.number), await this.scope(actor));
    if (!ticket) {
      // It moved to a team the agent does not reach (RNF-03): created, but not theirs to see.
      throw new ConflictError('TICKET_ALREADY_CREATED', 'El ticket ya se creó');
    }
    return toDetailDto(ticket);
  }

  private async apply(
    actor: Actor,
    ticket: DetailRow,
    data: Prisma.TicketUncheckedUpdateInput,
    events: EventInput[],
  ): Promise<TicketDetail> {
    if (events.length === 0) return toDetailDto(ticket);
    const updated = await this.db.$transaction(async (tx) => {
      // updatedAt moves on every change, also tag-only ones (inbox sort).
      await tx.ticket.update({
        where: { id: ticket.id },
        data: { ...data, updatedAt: new Date() },
      });
      await activity.record(tx, ticket.id, actor, events);
      return this.repo.findById(tx, ticket.id);
    });
    await this.bus.emit('ticket.updated', {
      ticket: toTicketRef(updated),
      actor,
      previous: { teamId: ticket.teamId, assigneeId: ticket.assigneeId },
      statusChange:
        updated.status !== ticket.status ? { from: ticket.status, to: updated.status } : undefined,
    });
    if (updated.status === 'resolved' && ticket.status !== 'resolved') {
      await this.bus.emit('ticket.resolved', { ticket: toTicketRef(updated), actor });
    }
    return toDetailDto(updated);
  }

  private async resolveCategory(id: string | null | undefined, onlyActive: boolean) {
    if (!id) return null;
    const category = await this.repo.findCategory(id);
    if (!category || (onlyActive && !category.isActive)) {
      throw invalidField('categoryId', 'Elegí una categoría de la lista');
    }
    return category;
  }

  /** Active staff; when the ticket has a team, a member of it. */
  private async resolveAssignee(userId: string, teamId: string | undefined) {
    const user = await this.repo.findActiveStaff(userId);
    if (!user) throw invalidField('assigneeId', 'El agente no existe o está desactivado');
    if (teamId && !(await this.repo.isMember(teamId, userId))) {
      throw invalidField('assigneeId', 'El agente no es miembro del equipo del ticket');
    }
    return user;
  }

  private async assertCanTake(actor: Actor, ticket: DetailRow, input: AssignTicketInput) {
    const takesIt =
      input.assigneeId === actor.id &&
      (input.teamId === undefined || input.teamId === ticket.teamId) &&
      ticket.assigneeId === null &&
      ticket.teamId !== null &&
      (await this.repo.teamIdsOf(actor.id)).includes(ticket.teamId);
    if (!takesIt) {
      throw new ForbiddenError(
        'Solo podés tomar tickets sin asignar de tus equipos',
        'CANNOT_ASSIGN',
      );
    }
  }
}
