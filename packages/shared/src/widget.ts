import { z } from 'zod';
import { emailSchema, fullNameSchema } from './auth.js';
import { ticketStatusSchema } from './enums.js';

/**
 * Embeddable chat widget (stage 7). The visitor types an email nobody verified, so its token only
 * opens the conversation it created, and these payloads never carry stored customer data.
 */

export const WIDGET_TOKEN_DAYS = 7;

const messageBody = z
  .string()
  .trim()
  .min(1, 'Escribí un mensaje')
  .max(5000, 'Usá como máximo 5000 caracteres');

/** `POST /widget/sessions`: starts a conversation (a `chat` ticket). */
export const createWidgetSessionSchema = z.object({
  name: fullNameSchema,
  email: emailSchema,
  message: messageBody,
});
export type CreateWidgetSessionInput = z.infer<typeof createWidgetSessionSchema>;

/** `POST /widget/messages`. */
export const sendWidgetMessageSchema = z.object({ body: messageBody });
export type SendWidgetMessageInput = z.infer<typeof sendWidgetMessageSchema>;

export const widgetMessageSchema = z.object({
  id: z.uuid(),
  author: z.enum(['visitor', 'agent']),
  /** First name of the agent; null for the visitor. */
  agentName: z.string().nullable(),
  body: z.string(),
  /** The widget does not open files: it says how many there are in the portal. */
  attachmentCount: z.number().int(),
  createdAt: z.iso.datetime(),
});
export type WidgetMessage = z.infer<typeof widgetMessageSchema>;

export const widgetConversationSchema = z.object({
  number: z.number().int(),
  status: ticketStatusSchema,
  messages: z.array(widgetMessageSchema),
});
export type WidgetConversation = z.infer<typeof widgetConversationSchema>;

export const widgetSessionSchema = widgetConversationSchema.extend({ token: z.string() });
export type WidgetSession = z.infer<typeof widgetSessionSchema>;

/** Subject of a chat ticket: the first line of the first message. */
export function widgetSubject(message: string): string {
  const line = message.trim().split(/\r?\n/)[0]!.trim();
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line;
}
