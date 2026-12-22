import { z } from 'zod';
import { ATTACHMENTS_PER_MESSAGE, attachmentSchema } from './attachments.js';
import { authorTypeSchema, ticketStatusSchema } from './enums.js';

/** A message can be edited by its author during this window (SPEC §6 "Mensajes"). */
export const MESSAGE_EDIT_WINDOW_MS = 5 * 60 * 1000;

export const messageSchema = z.object({
  id: z.uuid(),
  ticketId: z.uuid(),
  author: z.object({
    type: authorTypeSchema,
    id: z.uuid().nullable(),
    name: z.string().nullable(),
  }),
  /** Markdown; rendered without raw HTML (RNF-06). */
  body: z.string(),
  isInternal: z.boolean(),
  attachments: z.array(attachmentSchema),
  editedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type Message = z.infer<typeof messageSchema>;

const bodySchema = z.string().trim().max(10000, 'Usá como máximo 10000 caracteres');

/** `POST /tickets/:number/messages` (RF-19, RF-22, RF-25). */
export const sendMessageSchema = z
  .object({
    /** Chosen by the client: sending the same message again answers the one already saved. */
    id: z.uuid().optional(),
    body: bodySchema.default(''),
    isInternal: z.boolean().default(false),
    attachmentIds: z
      .array(z.uuid())
      .max(ATTACHMENTS_PER_MESSAGE, `Adjuntá como máximo ${ATTACHMENTS_PER_MESSAGE} archivos`)
      .default([]),
    /** Status after sending ("Al enviar: Esperando al cliente"), staff only. */
    status: ticketStatusSchema.optional(),
  })
  .refine((value) => value.body.length > 0 || value.attachmentIds.length > 0, {
    message: 'Escribí un mensaje o adjuntá un archivo',
    path: ['body'],
  });
export type SendMessageInput = z.input<typeof sendMessageSchema>;
export type SendMessageData = z.infer<typeof sendMessageSchema>;

export const editMessageSchema = z.object({
  body: bodySchema.min(1, 'Escribí un mensaje'),
});
export type EditMessageInput = z.infer<typeof editMessageSchema>;

/** `?after=<id>` recovers what was missed while disconnected (SPEC §5.4). */
export const listMessagesQuerySchema = z.object({
  after: z.uuid().optional(),
  before: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export type ListMessagesQuery = z.infer<typeof listMessagesQuerySchema>;

export const markReadSchema = z.object({ messageId: z.uuid() });
export type MarkReadInput = z.infer<typeof markReadSchema>;

/** Last message each side read (RF-21): "Leído 10:11" under the last own message. */
export const readReceiptSchema = z.object({
  side: z.enum(['staff', 'customer']),
  messageId: z.uuid(),
  readAt: z.iso.datetime(),
  reader: z.object({ id: z.uuid(), name: z.string().nullable() }),
});
export type ReadReceipt = z.infer<typeof readReceiptSchema>;

export const ticketReadsSchema = z.object({
  staff: readReceiptSchema.nullable(),
  customer: readReceiptSchema.nullable(),
});
export type TicketReads = z.infer<typeof ticketReadsSchema>;
