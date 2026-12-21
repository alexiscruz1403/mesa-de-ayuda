import { randomUUID } from 'node:crypto';
import {
  type Attachment,
  type DownloadResponse,
  type PresignAttachmentInput,
  type PresignResponse,
  isImageType,
} from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Actor } from '../../lib/actor';
import { AppError, ConflictError, NotFoundError, ServiceUnavailableError } from '../../lib/errors';
import { type ObjectStorage, sanitizeFileName } from '../../lib/storage';
import { toAttachmentDto } from '../messages/messages.repository';
import { TicketAccess } from '../tickets/ticket-access';

const attachmentNotFound = () =>
  new NotFoundError('ATTACHMENT_NOT_FOUND', 'No encontramos ese archivo');

/** Content types that differ only in name (browsers send either for zip files). */
const sameType = (a: string, b: string) => {
  const zip = ['application/zip', 'application/x-zip-compressed'];
  const x = a.toLowerCase().split(';')[0]!.trim();
  const y = b.toLowerCase().split(';')[0]!.trim();
  return x === y || (zip.includes(x) && zip.includes(y));
};

/**
 * Attachments in R2 (RF-25 to RF-27, SPEC §5.1.1). The browser uploads straight to the bucket with
 * a signed URL; the API never handles the bytes, only the record and the signatures.
 */
export class AttachmentsService {
  private readonly access: TicketAccess;

  constructor(
    private readonly db: Db,
    private readonly storage: ObjectStorage | null,
  ) {
    this.access = new TicketAccess(db);
  }

  private requireStorage(): ObjectStorage {
    if (!this.storage) {
      throw new ServiceUnavailableError(
        'ATTACHMENTS_DISABLED',
        'Los adjuntos no están disponibles en este momento',
      );
    }
    return this.storage;
  }

  async presign(
    actor: Actor,
    number: number,
    input: PresignAttachmentInput,
  ): Promise<PresignResponse> {
    const storage = this.requireStorage();
    const ticket = await this.access.byNumber(actor, number);
    if (ticket.status === 'closed') {
      throw new ConflictError('TICKET_CLOSED', 'El ticket está cerrado y no admite archivos');
    }
    const id = randomUUID();
    const fileName = sanitizeFileName(input.fileName);
    const key = storage.key('attachments', ticket.id, `${id}-${fileName}`);
    const row = await this.db.attachment.create({
      data: {
        id,
        ticketId: ticket.id,
        ...(actor.kind === 'customer'
          ? { uploadedByType: 'customer', uploadedByCustomerId: actor.id }
          : { uploadedByType: 'user', uploadedByUserId: actor.id }),
        fileName,
        mimeType: input.mimeType,
        sizeBytes: input.size,
        storageKey: key,
        status: 'pending',
      },
    });
    const upload = await storage.presignUpload({
      key,
      contentType: input.mimeType,
      contentLength: input.size,
    });
    return { attachment: toAttachmentDto(row), uploadUrl: upload.url, headers: upload.headers };
  }

  /** Checks with HeadObject that what reached the bucket is what was signed (RNF-05). */
  async complete(actor: Actor, id: string): Promise<Attachment> {
    const storage = this.requireStorage();
    const row = await this.findOwn(actor, id);
    if (row.status === 'uploaded') return toAttachmentDto(row);
    const object = await storage.head(row.storageKey);
    if (!object) {
      throw new AppError(422, 'UPLOAD_NOT_FOUND', 'El archivo no llegó a subirse. Probá de nuevo.');
    }
    if (object.size !== row.sizeBytes || !sameType(object.contentType ?? '', row.mimeType)) {
      await storage.delete(row.storageKey);
      await this.db.attachment.delete({ where: { id } });
      throw new AppError(
        422,
        'UPLOAD_MISMATCH',
        'El archivo subido no coincide con el declarado. Probá de nuevo.',
      );
    }
    const updated = await this.db.attachment.update({
      where: { id },
      data: { status: 'uploaded' },
    });
    return toAttachmentDto(updated);
  }

  /**
   * A short-lived signed URL (RF-26). Only people who reach the ticket get it; files of internal
   * notes never reach the customer and unsent files only their uploader (RF-27).
   */
  async download(actor: Actor, id: string, inline: boolean): Promise<DownloadResponse> {
    const storage = this.requireStorage();
    const row = await this.db.attachment.findUnique({
      where: { id },
      include: { message: { select: { isInternal: true } } },
    });
    if (!row || row.status !== 'uploaded') throw attachmentNotFound();
    const ticket = await this.access.byId(actor, row.ticketId);
    if (!ticket) throw attachmentNotFound();
    if (!row.message && !this.isUploader(actor, row)) throw attachmentNotFound();
    if (row.message?.isInternal && actor.kind === 'customer') throw attachmentNotFound();
    const url = await storage.presignDownload(row.storageKey, row.fileName, {
      inline: inline && isImageType(row.mimeType),
    });
    return { url };
  }

  /** Removes a file that was not sent in a message yet. */
  async remove(actor: Actor, id: string): Promise<void> {
    const storage = this.requireStorage();
    const row = await this.findOwn(actor, id);
    if (row.messageId) {
      throw new ConflictError('ATTACHMENT_SENT', 'El archivo ya se envió y no se puede borrar');
    }
    await storage.delete(row.storageKey);
    await this.db.attachment.delete({ where: { id } });
  }

  private isUploader(
    actor: Actor,
    row: { uploadedByUserId: string | null; uploadedByCustomerId: string | null },
  ) {
    return actor.kind === 'customer'
      ? row.uploadedByCustomerId === actor.id
      : row.uploadedByUserId === actor.id;
  }

  private async findOwn(actor: Actor, id: string) {
    const row = await this.db.attachment.findUnique({ where: { id } });
    if (!row || !this.isUploader(actor, row)) throw attachmentNotFound();
    return row;
  }
}
