import {
  type EditMessageInput,
  type ListMessagesQuery,
  MESSAGE_EDIT_WINDOW_MS,
  type Message,
  type ReadReceipt,
  type SendMessageData,
  type TicketReads,
  type TicketStatus,
  can,
  checkStatusChange,
} from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';
import type { Actor } from '../../lib/actor';
import { isUniqueViolation } from '../../lib/db-errors';
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../lib/errors';
import type { EventBus } from '../../lib/event-bus';
import { type EventInput, activity } from '../activity/activity.repository';
import {
  type AccessibleTicket,
  TicketAccess,
  ticketRefSelect,
  toTicketRef,
} from '../tickets/ticket-access';
import { TicketsRepository } from '../tickets/tickets.repository';
import { SlaService } from '../sla/sla.service';
import {
  type MessageRow,
  authorColumns,
  isAuthor,
  messageInclude,
  toMessageDto,
  visibleTo,
} from './messages.repository';

const messageNotFound = () => new NotFoundError('MESSAGE_NOT_FOUND', 'No encontramos ese mensaje');

/** Conversations (RF-19 to RF-22). Messages arrive by REST and are broadcast by the event bus. */
export class MessagesService {
  private readonly access: TicketAccess;
  private readonly tickets: TicketsRepository;
  private readonly sla: SlaService;

  constructor(
    private readonly db: Db,
    private readonly bus: EventBus,
  ) {
    this.access = new TicketAccess(db);
    this.tickets = new TicketsRepository(db);
    this.sla = new SlaService(db);
  }

  /** `?after=<id>` recovers what was missed while the socket was down (SPEC §5.4). */
  async list(actor: Actor, number: number, query: ListMessagesQuery): Promise<Message[]> {
    const ticket = await this.access.byNumber(actor, number);
    const where: Prisma.MessageWhereInput = { ticketId: ticket.id, ...visibleTo(actor) };
    const anchorId = query.after ?? query.before;
    if (anchorId) {
      const anchor = await this.db.message.findFirst({
        where: { id: anchorId, ticketId: ticket.id },
        select: { createdAt: true, id: true },
      });
      if (!anchor) throw new BadRequestError('El mensaje de referencia no es de este ticket');
      const op = query.after ? 'gt' : 'lt';
      where.OR = [
        { createdAt: { [op]: anchor.createdAt } },
        { createdAt: anchor.createdAt, id: { [op]: anchor.id } },
      ];
    }
    const desc = !query.after && !!query.before;
    const rows = await this.db.message.findMany({
      where,
      include: messageInclude,
      orderBy: [{ createdAt: desc ? 'desc' : 'asc' }, { id: desc ? 'desc' : 'asc' }],
      take: query.limit,
    });
    if (desc) rows.reverse();
    return rows.map(toMessageDto);
  }

  /** `onSend` runs inside the transaction that writes the message (tickets by email, stage 7). */
  async send(
    actor: Actor,
    number: number,
    input: SendMessageData,
    onSend?: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<Message> {
    const ticket = await this.access.byNumber(actor, number);
    const isCustomer = actor.kind === 'customer';
    // A retry whose first answer was lost: whatever happened to the ticket since, it was sent.
    const sent = await this.findSent(actor, ticket.id, input.id);
    if (sent) return sent;
    if (ticket.status === 'closed') {
      throw new ConflictError(
        'TICKET_CLOSED',
        isCustomer
          ? 'Este ticket está cerrado. Si necesitás algo más, creá un ticket nuevo.'
          : 'El ticket está cerrado y no admite mensajes',
      );
    }
    if (input.isInternal && !can(actor.role, 'tickets:internal-notes')) {
      throw new ForbiddenError('Solo el personal puede escribir notas internas');
    }
    if (input.status && isCustomer) {
      throw new ForbiddenError('Solo el personal puede cambiar el estado al responder');
    }

    const attachmentIds = [...new Set(input.attachmentIds)];
    if (attachmentIds.length) {
      const owned = await this.db.attachment.count({
        where: {
          id: { in: attachmentIds },
          ticketId: ticket.id,
          messageId: null,
          status: 'uploaded',
          ...(isCustomer ? { uploadedByCustomerId: actor.id } : { uploadedByUserId: actor.id }),
        },
      });
      if (owned !== attachmentIds.length) {
        throw new BadRequestError('Algún adjunto no terminó de subirse o ya se envió', [
          { path: 'attachmentIds', message: 'Volvé a adjuntar los archivos' },
        ]);
      }
    }

    const now = new Date();
    const update: Prisma.TicketUncheckedUpdateInput = { updatedAt: now };
    const events: EventInput[] = [];
    let target: TicketStatus | undefined;

    if (isCustomer) {
      update.lastCustomerMessageAt = now;
      // The customer answering moves a waiting ticket back to work.
      if (ticket.status === 'pending') target = 'open';
      else if (ticket.status === 'resolved') target = 'open';
    } else if (!input.isInternal) {
      update.lastAgentMessageAt = now;
      // The first public reply of an agent settles the first response SLA (SPEC §5.5).
      const first = this.sla.forFirstResponse(ticket, now);
      Object.assign(update, first.patch);
      events.push(...first.events);
      if (ticket.status === 'new') target = 'open';
    }
    if (input.status) target = input.status;

    if (target && target !== ticket.status) {
      // Implicit moves (new → open, pending → open) need no check; an explicit status and a
      // reopen (which has the customer's window) do.
      if (input.status || ticket.status === 'resolved') {
        await this.checkTransition(actor, ticket, target);
      }
      update.status = target;
      if (target === 'resolved') update.resolvedAt = now;
      else if (target === 'closed') update.closedAt = now;
      else if (ticket.status === 'resolved') update.resolvedAt = null;
      const reopen = ticket.status === 'resolved' && target !== 'closed';
      events.push({
        type: reopen ? 'reopened' : 'status_changed',
        data: { from: ticket.status, to: target, reason: null },
      });
      // The clock pauses or resumes; the first response above already counts.
      const sla = await this.sla.forStatus(
        {
          ...ticket,
          firstRespondedAt:
            ticket.firstRespondedAt ?? (update.firstRespondedAt as Date | undefined) ?? null,
        },
        target,
        now,
      );
      Object.assign(update, sla.patch);
      events.push(...sla.events);
    }

    const write = async (tx: Prisma.TransactionClient) => {
      const created = await tx.message.create({
        data: {
          id: input.id,
          ticketId: ticket.id,
          ...authorColumns(actor),
          body: input.body,
          isInternal: input.isInternal,
          createdAt: now,
        },
      });
      if (attachmentIds.length) {
        await tx.attachment.updateMany({
          where: { id: { in: attachmentIds } },
          data: { messageId: created.id },
        });
      }
      const updated = await tx.ticket.update({
        where: { id: ticket.id },
        data: update,
        select: ticketRefSelect,
      });
      await activity.record(tx, ticket.id, actor, events);
      await onSend?.(tx);
      const full = await tx.message.findUniqueOrThrow({
        where: { id: created.id },
        include: messageInclude,
      });
      return { row: full, after: updated };
    };
    let written: Awaited<ReturnType<typeof write>>;
    try {
      written = await this.db.$transaction(write);
    } catch (error) {
      // The same message arrived twice at once and the other request won.
      const winner = isUniqueViolation(error) && (await this.findSent(actor, ticket.id, input.id));
      if (winner) return winner;
      throw error;
    }
    const { row, after } = written;

    const message = toMessageDto(row);
    const ref = toTicketRef(after);
    await this.bus.emit('message.created', { ticket: ref, message, actor });
    await this.bus.emit('ticket.updated', {
      ticket: ref,
      actor,
      previous: { teamId: ticket.teamId, assigneeId: ticket.assigneeId },
    });
    if (target === 'resolved' && ticket.status !== 'resolved') {
      await this.bus.emit('ticket.resolved', { ticket: ref, actor });
    }
    return message;
  }

  /** The author may fix a message within 5 minutes (SPEC §6 "Mensajes"). */
  async edit(actor: Actor, id: string, input: EditMessageInput): Promise<Message> {
    const row = await this.db.message.findUnique({ where: { id } });
    if (!row) throw messageNotFound();
    const ticket = await this.access.byId(actor, row.ticketId);
    if (!ticket || (actor.kind === 'customer' && row.isInternal)) throw messageNotFound();
    if (!isAuthor(actor, row)) throw new ForbiddenError('Solo podés editar tus mensajes');
    if (Date.now() - row.createdAt.getTime() > MESSAGE_EDIT_WINDOW_MS) {
      throw new ConflictError(
        'EDIT_WINDOW_EXPIRED',
        'Solo podés editar un mensaje durante los primeros 5 minutos',
      );
    }
    if (input.body === row.body) return this.load(id);
    const updated = await this.db.message.update({
      where: { id },
      data: { body: input.body, editedAt: new Date() },
      include: messageInclude,
    });
    const message = toMessageDto(updated);
    await this.bus.emit('message.updated', { ticket: toTicketRef(ticket), message });
    return message;
  }

  /** RF-21: remembers the last message each participant read. It only moves forward. */
  async markRead(actor: Actor, ticket: AccessibleTicket, messageId: string): Promise<ReadReceipt> {
    const message = await this.db.message.findFirst({
      where: { id: messageId, ticketId: ticket.id, ...visibleTo(actor) },
      select: { id: true, createdAt: true },
    });
    if (!message) throw messageNotFound();

    const reader =
      actor.kind === 'customer'
        ? { customerId: actor.id, userId: null }
        : { userId: actor.id, customerId: null };
    const existing = await this.db.ticketRead.findFirst({
      where: { ticketId: ticket.id, ...reader },
      include: { lastReadMessage: { select: { createdAt: true } } },
    });
    const now = new Date();
    let row;
    if (!existing) {
      row = await this.db.ticketRead.create({
        data: { ticketId: ticket.id, ...reader, lastReadMessageId: message.id, lastReadAt: now },
      });
    } else if (existing.lastReadMessage.createdAt < message.createdAt) {
      row = await this.db.ticketRead.update({
        where: { id: existing.id },
        data: { lastReadMessageId: message.id, lastReadAt: now },
      });
    } else {
      row = existing;
    }

    const name =
      actor.kind === 'customer'
        ? (
            await this.db.customer.findUnique({
              where: { id: actor.id },
              select: { fullName: true },
            })
          )?.fullName
        : (await this.db.user.findUnique({ where: { id: actor.id }, select: { fullName: true } }))
            ?.fullName;
    const receipt: ReadReceipt = {
      side: actor.kind === 'customer' ? 'customer' : 'staff',
      messageId: row.lastReadMessageId,
      readAt: row.lastReadAt.toISOString(),
      reader: { id: actor.id, name: name ?? null },
    };
    if (row !== existing)
      await this.bus.emit('ticket.read', { ticket: toTicketRef(ticket), receipt });
    return receipt;
  }

  async markReadByNumber(actor: Actor, number: number, messageId: string) {
    return this.markRead(actor, await this.access.byNumber(actor, number), messageId);
  }

  /** Latest read of each side, for "Leído 10:11" when the ticket opens. */
  async reads(actor: Actor, number: number): Promise<TicketReads> {
    const ticket = await this.access.byNumber(actor, number);
    const rows = await this.db.ticketRead.findMany({
      where: { ticketId: ticket.id },
      include: {
        user: { select: { fullName: true } },
        customer: { select: { fullName: true } },
      },
      orderBy: { lastReadAt: 'desc' },
    });
    const pick = (side: 'staff' | 'customer'): ReadReceipt | null => {
      const row = rows.find((r) => (side === 'staff' ? r.userId : r.customerId));
      if (!row) return null;
      return {
        side,
        messageId: row.lastReadMessageId,
        readAt: row.lastReadAt.toISOString(),
        reader: {
          id: (row.userId ?? row.customerId)!,
          name: row.user?.fullName ?? row.customer?.fullName ?? null,
        },
      };
    };
    return { staff: pick('staff'), customer: pick('customer') };
  }

  /** The message already saved with an id chosen by the client, if any. */
  private async findSent(
    actor: Actor,
    ticketId: string,
    id: string | undefined,
  ): Promise<Message | null> {
    if (!id) return null;
    const row = await this.db.message.findUnique({ where: { id }, include: messageInclude });
    if (!row) return null;
    if (row.ticketId !== ticketId || !isAuthor(actor, row)) {
      throw new ConflictError('ID_IN_USE', 'No pudimos enviar el mensaje. Escribilo de nuevo.');
    }
    return toMessageDto(row);
  }

  private async load(id: string): Promise<Message> {
    const row: MessageRow = await this.db.message.findUniqueOrThrow({
      where: { id },
      include: messageInclude,
    });
    return toMessageDto(row);
  }

  private async checkTransition(actor: Actor, ticket: AccessibleTicket, to: TicketStatus) {
    const check = checkStatusChange({
      // The customer's implicit reopen follows the customer rules (reopen window).
      role: actor.role,
      from: ticket.status,
      to,
      resolvedAt: ticket.resolvedAt,
      reopenWindowDays: await this.tickets.reopenWindowDays(),
    });
    if (check.ok || check.reason === 'same') return;
    if (check.reason === 'reopen_window') {
      throw new ConflictError(
        'REOPEN_WINDOW_EXPIRED',
        'Pasó el plazo para reabrir este ticket. Abrí uno nuevo y lo vemos.',
      );
    }
    if (check.reason === 'closed') {
      throw new ConflictError('TICKET_CLOSED', 'El ticket está cerrado y no se puede cambiar');
    }
    throw new AppError(400, 'INVALID_STATUS', 'No se puede pasar el ticket a ese estado');
  }
}
