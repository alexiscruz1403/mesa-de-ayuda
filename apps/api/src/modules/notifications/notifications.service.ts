import type {
  ListNotificationsQuery,
  Notification,
  NotificationType,
  Page,
  UnreadCount,
} from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';
import type { Actor } from '../../lib/actor';
import { NotFoundError } from '../../lib/errors';
import type { EventBus, TicketRef } from '../../lib/event-bus';
import { decodeCursor, toPage } from '../../lib/pagination';

const include = {
  ticket: { select: { id: true, number: true, subject: true } },
} satisfies Prisma.NotificationInclude;

type Row = Prisma.NotificationGetPayload<{ include: typeof include }>;

function toDto(row: Row): Notification {
  return {
    id: row.id,
    type: row.type,
    ticket: row.ticket
      ? { id: row.ticket.id, number: Number(row.ticket.number), subject: row.ticket.subject }
      : null,
    data: (row.data ?? {}) as Record<string, unknown>,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

const preview = (body: string) => body.replace(/\s+/g, ' ').trim().slice(0, 140);

/** In-app notifications (RF-49): written by domain events, pushed by Socket.IO. */
export class NotificationsService {
  constructor(
    private readonly db: Db,
    private readonly bus: EventBus,
  ) {}

  /** Subscribes to the domain events that notify someone. Call once per bus. */
  register(): void {
    this.bus.on('ticket.created', async ({ ticket, actor }) => {
      const by = await this.actorName(actor);
      if (ticket.assigneeId && ticket.assigneeId !== actor?.id) {
        await this.notify(ticket.assigneeId, 'ticket_assigned', ticket, { by });
      }
      // A customer opened it from the portal: whoever should pick it up hears about it.
      if (actor?.kind === 'customer') {
        const exclude = [ticket.assigneeId];
        await this.notifyMany(await this.watchers(ticket), exclude, 'new_ticket', ticket, { by });
      }
    });
    this.bus.on('ticket.updated', async ({ ticket, actor, previous, statusChange }) => {
      if (
        ticket.assigneeId &&
        ticket.assigneeId !== previous.assigneeId &&
        ticket.assigneeId !== actor?.id
      ) {
        await this.notify(ticket.assigneeId, 'ticket_assigned', ticket, {
          by: await this.actorName(actor),
        });
      }
      // The customer resolved or reopened it: the assignee should know.
      if (statusChange && actor?.kind === 'customer' && ticket.assigneeId) {
        await this.notify(ticket.assigneeId, 'ticket_status', ticket, {
          by: await this.actorName(actor),
          from: statusChange.from,
          to: statusChange.to,
        });
      }
    });
    this.bus.on('message.created', async ({ ticket, message, actor }) => {
      const data = {
        by: message.author.name,
        preview: preview(message.body) || null,
        attachments: message.attachments.length,
        isInternal: message.isInternal,
      };
      if (actor.kind === 'customer') {
        // The assignee; with nobody assigned, the team; with no team, triage.
        const to = ticket.assigneeId ? [ticket.assigneeId] : await this.watchers(ticket);
        await this.notifyMany(to, [], 'new_message', ticket, data);
        return;
      }
      // Another staff member replied or left a note on someone else's ticket.
      if (ticket.assigneeId && ticket.assigneeId !== actor.id) {
        await this.notify(ticket.assigneeId, 'new_message', ticket, data);
      }
    });
    this.bus.on('ticket.rated', async ({ ticket, rating, comment }) => {
      if (!ticket.assigneeId) return;
      await this.notify(ticket.assigneeId, 'csat_received', ticket, {
        rating,
        preview: comment ? preview(comment) : null,
      });
    });
    this.bus.on('ticket.escalated', async ({ ticket, from, to }) => {
      // The new agent hears through `ticket_assigned` (ticket.updated); the previous one here.
      if (from) await this.notify(from.id, 'ticket_escalated', ticket, { to: to.name });
    });
    this.registerSla();
  }

  /**
   * RF-36, RF-42: at 80 % the assignee hears about it (or the team, if nobody has it); at the due
   * date the leads of the team (or supervisors and admins) hear too. Urgent ones may also move to
   * another agent (automatic escalation, AutomationService).
   */
  private registerSla(): void {
    this.bus.on('ticket.sla', async ({ ticket, kind, target, priority, dueAt }) => {
      const data = { target, priority, dueAt };
      const owners = ticket.assigneeId ? [ticket.assigneeId] : await this.watchers(ticket);
      if (kind === 'warning') {
        await this.notifyMany(owners, [], 'sla_warning', ticket, data);
        return;
      }
      const escalation = await this.leads(ticket);
      await this.notifyMany([...owners, ...escalation], [], 'sla_breached', ticket, data);
    });
  }

  /** The leads of the ticket's team; without a team or leads, supervisors and admins. */
  private async leads(ticket: TicketRef): Promise<string[]> {
    const active = { isActive: true, deletedAt: null };
    if (ticket.teamId) {
      const rows = await this.db.user.findMany({
        where: { ...active, teamMemberships: { some: { teamId: ticket.teamId, isLead: true } } },
        select: { id: true },
      });
      if (rows.length) return rows.map((r) => r.id);
    }
    const rows = await this.db.user.findMany({
      where: { ...active, role: { in: ['supervisor', 'admin'] } },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  /** Who looks after an unassigned ticket: its team's agents, or supervisors and admins. */
  private async watchers(ticket: TicketRef): Promise<string[]> {
    const active = { isActive: true, deletedAt: null };
    const rows = ticket.teamId
      ? await this.db.user.findMany({
          where: { ...active, teamMemberships: { some: { teamId: ticket.teamId } } },
          select: { id: true },
        })
      : await this.db.user.findMany({
          where: { ...active, role: { in: ['supervisor', 'admin'] } },
          select: { id: true },
        });
    return rows.map((r) => r.id);
  }

  private async notifyMany(
    userIds: string[],
    exclude: (string | null)[],
    type: NotificationType,
    ticket: TicketRef,
    data: Record<string, unknown>,
  ): Promise<void> {
    const skip = new Set(exclude);
    for (const userId of new Set(userIds)) {
      if (!skip.has(userId)) await this.notify(userId, type, ticket, data);
    }
  }

  async notify(
    userId: string,
    type: NotificationType,
    ticket: TicketRef | null,
    data: Record<string, unknown>,
  ): Promise<Notification> {
    const row = await this.db.notification.create({
      data: { userId, type, ticketId: ticket?.id ?? null, data: data as Prisma.InputJsonValue },
      include,
    });
    const notification = toDto(row);
    await this.bus.emit('notification.created', { userId, notification });
    return notification;
  }

  async list(actor: Actor, query: ListNotificationsQuery): Promise<Page<Notification>> {
    const cursor = decodeCursor(query.cursor);
    const where: Prisma.NotificationWhereInput = {
      userId: actor.id,
      ...(query.unread !== undefined && { readAt: query.unread ? null : { not: null } }),
      ...(cursor && {
        OR: [
          { createdAt: { lt: new Date(cursor.v) } },
          { createdAt: new Date(cursor.v), id: { lt: cursor.id } },
        ],
      }),
    };
    const rows = await this.db.notification.findMany({
      where,
      include,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit, (row) => ({
      v: row.createdAt.toISOString(),
      id: row.id,
    }));
    return { data: page.data.map(toDto), nextCursor: page.nextCursor };
  }

  async unreadCount(actor: Actor): Promise<UnreadCount> {
    return {
      count: await this.db.notification.count({ where: { userId: actor.id, readAt: null } }),
    };
  }

  async markRead(actor: Actor, id: string): Promise<Notification> {
    const row = await this.db.notification.findFirst({ where: { id, userId: actor.id } });
    if (!row) throw new NotFoundError('NOTIFICATION_NOT_FOUND', 'No encontramos esa notificación');
    const updated = await this.db.notification.update({
      where: { id },
      data: { readAt: row.readAt ?? new Date() },
      include,
    });
    return toDto(updated);
  }

  async markAllRead(actor: Actor): Promise<UnreadCount> {
    await this.db.notification.updateMany({
      where: { userId: actor.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { count: 0 };
  }

  private async actorName(actor: Actor | null): Promise<string | null> {
    if (!actor) return null;
    const row =
      actor.kind === 'customer'
        ? await this.db.customer.findUnique({ where: { id: actor.id }, select: { fullName: true } })
        : await this.db.user.findUnique({ where: { id: actor.id }, select: { fullName: true } });
    return row?.fullName ?? null;
  }
}
