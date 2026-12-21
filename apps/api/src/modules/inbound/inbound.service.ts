import { randomUUID } from 'node:crypto';
import {
  ATTACHMENTS_PER_MESSAGE,
  ATTACHMENT_MAX_BYTES,
  isAllowedAttachmentType,
} from '@helpdesk/shared';
import type { Logger } from 'pino';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';
import type { Actor } from '../../lib/actor';
import { isUniqueViolation } from '../../lib/db-errors';
import { ConflictError } from '../../lib/errors';
import type { InboundContent, InboundMail, InboundNotice } from '../../lib/inbound-mail';
import { type ObjectStorage, sanitizeFileName } from '../../lib/storage';
import type { CustomersService } from '../customers/customers.service';
import type { MessagesService } from '../messages/messages.service';
import type { TicketsService } from '../tickets/tickets.service';
import {
  bodyText,
  isAutomatic,
  parseAddress,
  referencedIds,
  senderName,
  stripQuotedText,
  ticketNumberInSubject,
} from './email-text';

/** Minutes until the next try after each failure; when they run out the email is given up. */
const RETRY_MINUTES = [1, 5, 15, 60];
const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;
/** A run that takes longer than this died: another one may take the email. */
const LEASE_MINUTES = 10;
const MAX_PER_SENDER_AND_HOUR = 10;
const BATCH = 20;
const MAX_BODY = 10_000;
const LOGO_MAX_BYTES = 20 * 1024;
const HOUR = 60 * 60_000;

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000);
const cleanId = (id: string | null) => id?.trim().replace(/^<|>$/g, '') || null;

interface StoredFile {
  id: string;
  key: string;
  fileName: string;
  mimeType: string;
  size: number;
}

/**
 * Tickets by email (stage 7). The webhook only stores the notice, so it always answers quickly;
 * the content is fetched and processed apart, with retries. The row is closed in the transaction
 * that writes the ticket or the message: an email can never be counted twice.
 */
export class InboundService {
  private readonly own: Set<string>;

  constructor(
    private readonly deps: {
      db: Db;
      mail: InboundMail;
      address: string;
      /** MAIL_FROM, to ignore our own emails. */
      sender: string;
      storage: ObjectStorage | null;
      customers: CustomersService;
      tickets: TicketsService;
      messages: MessagesService;
      logger?: Logger;
    },
  ) {
    const sender = parseAddress(deps.sender)?.email;
    this.own = new Set([deps.address, ...(sender ? [sender] : [])]);
  }

  /** Stores a verified notice. Null when it was already known (repeated webhook). */
  async receive(notice: InboundNotice): Promise<string | null> {
    try {
      const row = await this.deps.db.inboundEmail.create({
        data: {
          providerId: notice.providerId,
          messageId: cleanId(notice.messageId),
          fromEmail: parseAddress(notice.from)?.email ?? '',
          subject: notice.subject.slice(0, 500),
        },
        select: { id: true },
      });
      return row.id;
    } catch (error) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  }

  /** Job: the emails that failed before, and the ones a restart left halfway. */
  async processPending(): Promise<number> {
    const rows = await this.deps.db.inboundEmail.findMany({
      where: { status: { in: ['pending', 'processing'] }, nextAttemptAt: { lte: new Date() } },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
      select: { id: true },
    });
    for (const { id } of rows) await this.process(id);
    return rows.length;
  }

  /** Takes one email and turns it into a ticket or a message. Never throws. */
  async process(id: string): Promise<void> {
    const { db, logger } = this.deps;
    try {
      // The claim and its lease: the webhook and the job never work on the same email at once.
      const { count } = await db.inboundEmail.updateMany({
        where: {
          id,
          status: { in: ['pending', 'processing'] },
          nextAttemptAt: { lte: new Date() },
          attempts: { lt: MAX_ATTEMPTS },
        },
        data: {
          status: 'processing',
          attempts: { increment: 1 },
          nextAttemptAt: inMinutes(LEASE_MINUTES),
        },
      });
      if (count === 0) {
        // Died on its last attempt: nobody will take it again.
        await db.inboundEmail.updateMany({
          where: {
            id,
            status: 'processing',
            nextAttemptAt: { lte: new Date() },
            attempts: { gte: MAX_ATTEMPTS },
          },
          data: { status: 'failed' },
        });
        return;
      }
      const row = await db.inboundEmail.findUniqueOrThrow({ where: { id } });
      try {
        const reason = await this.handle(row.id, await this.deps.mail.content(row.providerId));
        if (reason) {
          await db.inboundEmail.updateMany({
            where: { id, status: 'processing' },
            data: { status: 'discarded', error: reason, processedAt: new Date() },
          });
          logger?.info({ inboundEmailId: id, reason }, 'Inbound email discarded');
        }
      } catch (error) {
        const delay = RETRY_MINUTES[row.attempts - 1];
        await db.inboundEmail.updateMany({
          where: { id, status: 'processing' },
          data: {
            status: delay === undefined ? 'failed' : 'pending',
            error: (error instanceof Error ? error.message : String(error)).slice(0, 1000),
            ...(delay !== undefined && { nextAttemptAt: inMinutes(delay) }),
          },
        });
        logger?.error(
          { err: error, inboundEmailId: id, attempt: row.attempts },
          'Inbound email could not be processed',
        );
      }
    } catch (error) {
      logger?.error({ err: error, inboundEmailId: id }, 'Inbound email processing failed');
    }
  }

  /** Answers why the email was discarded, or null when it became a ticket or a message. */
  private async handle(id: string, content: InboundContent): Promise<string | null> {
    const { db, address, customers } = this.deps;
    const from = parseAddress(content.from);
    if (!from) return 'invalid_sender';
    await db.inboundEmail.update({
      where: { id },
      data: { fromEmail: from.email, messageId: cleanId(content.messageId) },
    });
    if (!content.recipients.some((to) => parseAddress(to)?.email === address)) {
      return 'other_recipient';
    }
    if (this.own.has(from.email)) return 'own_address';
    if (isAutomatic(from.email, content.headers)) return 'automatic';
    if (content.dmarc === 'fail') return 'dmarc_failed';
    const recent = await db.inboundEmail.count({
      where: {
        fromEmail: from.email,
        status: 'processed',
        createdAt: { gte: new Date(Date.now() - HOUR) },
      },
    });
    if (recent >= MAX_PER_SENDER_AND_HOUR) return 'too_many';

    const customer = await customers.findOrCreateByEmail({
      email: from.email,
      fullName: senderName(from),
      linkCompany: true,
    });
    if (!customer) return 'removed_customer';
    const actor: Actor = { id: customer.id, kind: 'customer', role: 'customer' };

    const thread = await this.findThread(customer.id, content);
    if (thread) {
      try {
        await this.reply(id, actor, thread, content);
        return null;
      } catch (error) {
        // Closed meanwhile, or past the reopen window: it goes on as a new ticket.
        const closed =
          error instanceof ConflictError &&
          ['TICKET_CLOSED', 'REOPEN_WINDOW_EXPIRED'].includes(error.code);
        if (!closed) throw error;
      }
    }
    await this.open(id, actor, content);
    return null;
  }

  /** The open ticket this email continues. It must belong to the same sender. */
  private async findThread(customerId: string, content: InboundContent) {
    const { db } = this.deps;
    const open = { customerId, status: { not: 'closed' } } satisfies Prisma.TicketWhereInput;
    const ids = referencedIds(content.headers);
    if (ids.length) {
      const previous = await db.inboundEmail.findFirst({
        where: { messageId: { in: ids }, ticket: open },
        orderBy: { createdAt: 'desc' },
        select: { ticket: { select: { id: true, number: true } } },
      });
      if (previous?.ticket) return previous.ticket;
    }
    const number = ticketNumberInSubject(content.subject);
    if (number === null) return null;
    return db.ticket.findFirst({
      where: { ...open, number: BigInt(number) },
      select: { id: true, number: true },
    });
  }

  private async open(id: string, actor: Actor, content: InboundContent): Promise<void> {
    const ticketId = randomUUID();
    const { stored, notes } = await this.storeFiles(id, ticketId, content);
    try {
      await this.deps.tickets.createAsCustomer(
        actor,
        {
          subject:
            content.subject
              .replace(/\p{Cc}+/gu, ' ')
              .trim()
              .slice(0, 200) || '(sin asunto)',
          description: compose(bodyText(content) || '(email sin texto)', notes),
        },
        {
          id: ticketId,
          channel: 'email',
          onCreate: async (tx) => {
            if (stored.length) {
              const message = await tx.message.create({
                data: { ticketId, authorType: 'customer', authorCustomerId: actor.id },
              });
              await tx.attachment.createMany({
                data: this.attachmentRows(stored, ticketId, actor, message.id),
              });
            }
            await this.finish(tx, id, ticketId);
          },
        },
      );
    } catch (error) {
      await this.removeFiles(stored);
      throw error;
    }
  }

  private async reply(
    id: string,
    actor: Actor,
    ticket: { id: string; number: bigint },
    content: InboundContent,
  ): Promise<void> {
    const { db, messages } = this.deps;
    const { stored, notes } = await this.storeFiles(id, ticket.id, content);
    const text = bodyText(content);
    // Someone who only quoted, or a client with a quote we do not recognise: better the whole text.
    const body = compose(
      stripQuotedText(text) ||
        (stored.length ? '' : text) ||
        (stored.length ? '' : '(email sin texto)'),
      notes,
    );
    try {
      await db.attachment.createMany({ data: this.attachmentRows(stored, ticket.id, actor, null) });
      await messages.send(
        actor,
        Number(ticket.number),
        { body, isInternal: false, attachmentIds: stored.map((file) => file.id) },
        (tx) => this.finish(tx, id, ticket.id),
      );
    } catch (error) {
      await db.attachment.deleteMany({ where: { id: { in: stored.map((file) => file.id) } } });
      await this.removeFiles(stored);
      throw error;
    }
  }

  /** Closes the row, only if this run still owns it: otherwise everything rolls back. */
  private async finish(tx: Prisma.TransactionClient, id: string, ticketId: string): Promise<void> {
    const { count } = await tx.inboundEmail.updateMany({
      where: { id, status: 'processing' },
      data: { status: 'processed', ticketId, error: null, processedAt: new Date() },
    });
    if (count === 0) throw new Error('The email was already processed by another run');
  }

  /** Same types and limits as the portal (RF-25). What does not fit is mentioned in the text. */
  private async storeFiles(id: string, ticketId: string, content: InboundContent) {
    const { db, mail, storage } = this.deps;
    const stored: StoredFile[] = [];
    const notes: string[] = [];
    if (!content.hasFiles) return { stored, notes };
    const { providerId } = await db.inboundEmail.findUniqueOrThrow({ where: { id } });
    try {
      for (const file of await mail.files(providerId)) {
        // Small images inside the text are logos of a signature; a pasted screenshot is bigger.
        const logo = file.inline && file.size < LOGO_MAX_BYTES;
        if (logo && file.mimeType.startsWith('image/')) continue;
        const mimeType = file.mimeType.toLowerCase().split(';')[0]!.trim();
        const fileName = sanitizeFileName(file.fileName);
        if (!storage) notes.push(`${fileName} (los adjuntos no están disponibles)`);
        else if (!isAllowedAttachmentType(mimeType)) notes.push(`${fileName} (tipo no permitido)`);
        else if (file.size > ATTACHMENT_MAX_BYTES) notes.push(`${fileName} (supera los 10 MB)`);
        else if (stored.length >= ATTACHMENTS_PER_MESSAGE) {
          notes.push(`${fileName} (más de ${ATTACHMENTS_PER_MESSAGE} archivos)`);
        } else {
          const bytes = await file.download();
          if (bytes.byteLength === 0 || bytes.byteLength > ATTACHMENT_MAX_BYTES) {
            notes.push(`${fileName} (${bytes.byteLength ? 'supera los 10 MB' : 'está vacío'})`);
            continue;
          }
          const fileId = randomUUID();
          const key = storage.key('attachments', ticketId, `${fileId}-${fileName}`);
          await storage.upload(key, bytes, mimeType);
          stored.push({ id: fileId, key, fileName, mimeType, size: bytes.byteLength });
        }
      }
    } catch (error) {
      await this.removeFiles(stored);
      throw error;
    }
    return { stored, notes };
  }

  private attachmentRows(
    files: StoredFile[],
    ticketId: string,
    actor: Actor,
    messageId: string | null,
  ): Prisma.AttachmentCreateManyInput[] {
    return files.map((file) => ({
      id: file.id,
      ticketId,
      messageId,
      uploadedByType: 'customer',
      uploadedByCustomerId: actor.id,
      fileName: file.fileName,
      mimeType: file.mimeType,
      sizeBytes: file.size,
      storageKey: file.key,
      status: 'uploaded',
    }));
  }

  private async removeFiles(files: StoredFile[]): Promise<void> {
    for (const file of files) {
      await this.deps.storage
        ?.delete(file.key)
        .catch((error: unknown) =>
          this.deps.logger?.warn({ err: error, key: file.key }, 'A file was left in the bucket'),
        );
    }
  }
}

/** Body within the limit, with the files that could not be kept at the end. */
function compose(text: string, notes: string[]): string {
  const suffix = notes.length
    ? `\n\nArchivos que no se pudieron adjuntar: ${notes.join(', ')}.`.slice(0, 1000)
    : '';
  const room = MAX_BODY - suffix.length;
  const body = text.length > room ? `${text.slice(0, room - 1)}…` : text;
  return `${body}${suffix}`.trim();
}
