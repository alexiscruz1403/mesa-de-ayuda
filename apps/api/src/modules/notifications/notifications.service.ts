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
      if (ticket.assigneeId && ticket.assigneeId !== actor?.id) {
        await this.notify(ticket.assigneeId, 'ticket_assigned', ticket, {
          by: await this.actorName(actor),
        });
      }
    });
    this.bus.on('ticket.updated', async ({ ticket, actor, previous }) => {
      if (
        ticket.assigneeId &&
        ticket.assigneeId !== previous.assigneeId &&
        ticket.assigneeId !== actor?.id
      ) {
        await this.notify(ticket.assigneeId, 'ticket_assigned', ticket, {
          by: await this.actorName(actor),
        });
      }
    });
    this.bus.on('message.created', async ({ ticket, message, actor }) => {
      if (actor.kind !== 'customer' || !ticket.assigneeId) return;
      await this.notify(ticket.assigneeId, 'new_message', ticket, {
        by: message.author.name,
        preview: preview(message.body) || null,
        attachments: message.attachments.length,
      });
    });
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
