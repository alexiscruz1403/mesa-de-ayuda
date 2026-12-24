import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Prisma } from '../../../generated/prisma/client';
import type { ObjectStorage } from '../../../lib/storage';
import type { HistoryAttachment } from './history';

/** Next to the Prisma schema: the same path from `src/` (tsx) and from `dist/` (node). */
export const ASSETS_DIR = path.resolve(__dirname, '../../../../prisma/seed-assets');

const mimeTypes: Record<string, string> = { '.png': 'image/png', '.pdf': 'application/pdf' };

/**
 * Uploads the files of the seeded conversations and returns their rows. Without R2 there are none.
 * It runs before the transaction: if the seed fails, the next cleanup finds files without a row.
 */
export async function uploadAttachments(
  files: readonly HistoryAttachment[],
  storage: ObjectStorage | null,
): Promise<Prisma.AttachmentCreateManyInput[]> {
  if (!storage) return [];
  return Promise.all(
    files.map(async (file) => {
      const body = await readFile(path.join(ASSETS_DIR, file.fileName));
      const mimeType = mimeTypes[path.extname(file.fileName)]!;
      const storageKey = storage.key('attachments', file.ticketId, `${file.id}-${file.fileName}`);
      await storage.upload(storageKey, body, mimeType);
      return {
        id: file.id,
        ticketId: file.ticketId,
        messageId: file.messageId,
        uploadedByType: file.userId ? ('user' as const) : ('customer' as const),
        uploadedByUserId: file.userId,
        uploadedByCustomerId: file.customerId,
        fileName: file.fileName,
        mimeType,
        sizeBytes: body.byteLength,
        storageKey,
        status: 'uploaded',
        createdAt: file.createdAt,
      };
    }),
  );
}
