import { z } from 'zod';

/** RF-25, RNF-05: 10 MB per file and 5 files per message. */
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const ATTACHMENTS_PER_MESSAGE = 5;

/** Images, PDF, plain text and zip (RF-25). */
export const attachmentMimeTypes = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'application/zip',
  'application/x-zip-compressed',
] as const;
export type AttachmentMimeType = (typeof attachmentMimeTypes)[number];

/** For the file picker's `accept`. */
export const attachmentAccept = '.png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.zip';

export function isAllowedAttachmentType(mimeType: string): mimeType is AttachmentMimeType {
  return (attachmentMimeTypes as readonly string[]).includes(mimeType.toLowerCase());
}

export function isImageType(mimeType: string): boolean {
  return mimeType.startsWith('image/');
}

/** `POST /tickets/:number/attachments/presign`. */
export const presignAttachmentSchema = z.object({
  fileName: z.string().trim().min(1, 'El archivo no tiene nombre').max(255),
  mimeType: z
    .string()
    .trim()
    .toLowerCase()
    .refine(
      isAllowedAttachmentType,
      'Ese tipo de archivo no está permitido (imágenes, PDF, txt o zip)',
    ),
  size: z
    .number()
    .int()
    .min(1, 'El archivo está vacío')
    .max(ATTACHMENT_MAX_BYTES, 'El archivo supera los 10 MB'),
});
export type PresignAttachmentInput = z.infer<typeof presignAttachmentSchema>;

export const attachmentSchema = z.object({
  id: z.uuid(),
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int(),
  isImage: z.boolean(),
});
export type Attachment = z.infer<typeof attachmentSchema>;

export const presignResponseSchema = z.object({
  attachment: attachmentSchema,
  uploadUrl: z.string(),
  headers: z.record(z.string(), z.string()),
});
export type PresignResponse = z.infer<typeof presignResponseSchema>;

/** `GET /attachments/:id/download`: a signed URL valid for a few minutes. */
export const downloadResponseSchema = z.object({ url: z.string() });
export type DownloadResponse = z.infer<typeof downloadResponseSchema>;

/** "2,4 MB", "820 KB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}
