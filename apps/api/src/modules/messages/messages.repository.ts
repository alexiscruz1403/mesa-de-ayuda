import { type Attachment, type Message, isImageType } from '@helpdesk/shared';
import type { Prisma } from '../../generated/prisma/client';
import type { Actor } from '../../lib/actor';

export const messageInclude = {
  authorUser: { select: { fullName: true } },
  authorCustomer: { select: { fullName: true } },
  attachments: { where: { status: 'uploaded' }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.MessageInclude;

export type MessageRow = Prisma.MessageGetPayload<{ include: typeof messageInclude }>;

export function toAttachmentDto(row: {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}): Attachment {
  return {
    id: row.id,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    isImage: isImageType(row.mimeType),
  };
}

export function toMessageDto(row: MessageRow): Message {
  return {
    id: row.id,
    ticketId: row.ticketId,
    author: {
      type: row.authorType,
      id: row.authorUserId ?? row.authorCustomerId,
      name: row.authorUser?.fullName ?? row.authorCustomer?.fullName ?? null,
    },
    body: row.body,
    isInternal: row.isInternal,
    attachments: row.attachments.map(toAttachmentDto),
    editedAt: row.editedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Author columns of a message (or uploader columns of an attachment) for the actor. */
export function authorColumns(actor: Actor) {
  return actor.kind === 'customer'
    ? { authorType: 'customer' as const, authorCustomerId: actor.id }
    : { authorType: 'user' as const, authorUserId: actor.id };
}

export function isAuthor(
  actor: Actor,
  row: { authorUserId: string | null; authorCustomerId: string | null },
): boolean {
  return actor.kind === 'customer'
    ? row.authorCustomerId === actor.id
    : row.authorUserId === actor.id;
}

/** Customers never see internal notes (RF-22). */
export function visibleTo(actor: Actor): Prisma.MessageWhereInput {
  return actor.kind === 'customer' ? { isInternal: false } : {};
}

export const messages = {
  /** The whole thread for the timeline, oldest first. */
  listForTicket(db: Prisma.TransactionClient, ticketId: string, actor: Actor) {
    return db.message.findMany({
      where: { ticketId, ...visibleTo(actor) },
      include: messageInclude,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  },
};
