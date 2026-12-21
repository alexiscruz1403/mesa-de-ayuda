import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

/** In-app notifications for staff (RF-49, RF-36). */
export const notificationTypes = [
  'ticket_assigned',
  'new_message',
  'new_ticket',
  'ticket_status',
  'sla_warning',
  'sla_breached',
  // Stage 6.
  'ticket_escalated',
  'csat_received',
] as const;
export type NotificationType = (typeof notificationTypes)[number];

export const notificationSchema = z.object({
  id: z.uuid(),
  type: z.string(),
  ticket: z.object({ id: z.uuid(), number: z.number().int(), subject: z.string() }).nullable(),
  /** Who caused it and a short preview, depending on the type. */
  data: z.record(z.string(), z.unknown()),
  readAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type Notification = z.infer<typeof notificationSchema>;

export const listNotificationsQuerySchema = paginationQuerySchema.extend({
  unread: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;

export const unreadCountSchema = z.object({ count: z.number().int() });
export type UnreadCount = z.infer<typeof unreadCountSchema>;
