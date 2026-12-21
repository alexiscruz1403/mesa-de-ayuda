import type { PresenceStatus } from './enums.js';
import type { Message } from './messages.js';
import type { Notification } from './notifications.js';

/**
 * Socket.IO contract (SPEC §5.4). Messages are sent by REST and broadcast here; the socket only
 * carries typing, reads, joins and presence from the client.
 */

/** Minimal ticket payload: clients refetch what they need within their own scope. */
export interface TicketSignal {
  id: string;
  number: number;
}

export interface TypingSignal {
  ticketId: string;
  /** `user` (staff) or `customer`. */
  authorType: 'user' | 'customer';
  id: string;
  name: string;
  isTyping: boolean;
  /** Typing an internal note: only staff receive it. */
  isInternal: boolean;
}

export interface ReadSignal {
  ticketId: string;
  side: 'staff' | 'customer';
  messageId: string;
  readAt: string;
  reader: { id: string; name: string | null };
}

export interface PresenceSignal {
  userId: string;
  presence: PresenceStatus;
}

export interface MessageSignal {
  ticketId: string;
  number: number;
  message: Message;
}

/** An SLA reached 80 % or its due date (RF-36). */
export interface SlaSignal {
  id: string;
  number: number;
  target: 'first_response' | 'resolution';
}

export interface ServerToClientEvents {
  'message:new': (payload: MessageSignal) => void;
  'message:updated': (payload: MessageSignal) => void;
  'message:read': (payload: ReadSignal) => void;
  typing: (payload: TypingSignal) => void;
  'ticket:created': (payload: TicketSignal) => void;
  'ticket:updated': (payload: TicketSignal) => void;
  'notification:new': (payload: Notification) => void;
  'presence:changed': (payload: PresenceSignal) => void;
  'sla:warning': (payload: SlaSignal) => void;
  'sla:breached': (payload: SlaSignal) => void;
  /** Chat widget (stage 7): something changed in the conversation, fetch it again. */
  'widget:updated': () => void;
  'widget:typing': (payload: { isTyping: boolean }) => void;
}

/** Answer of the events that take an acknowledgement. */
export type SocketAck = { ok: true } | { ok: false; code: string };

export interface ClientToServerEvents {
  'ticket:join': (payload: { ticketId: string }, ack?: (res: SocketAck) => void) => void;
  'ticket:leave': (payload: { ticketId: string }) => void;
  'typing:start': (payload: { ticketId: string; isInternal?: boolean }) => void;
  'typing:stop': (payload: { ticketId: string; isInternal?: boolean }) => void;
  'message:read': (
    payload: { ticketId: string; messageId: string },
    ack?: (res: SocketAck) => void,
  ) => void;
  'presence:set': (payload: { presence: PresenceStatus }, ack?: (res: SocketAck) => void) => void;
}

/** Room names (SPEC §5.4). `tickets:any` holds supervisors and admins (they see every ticket). */
export const rooms = {
  user: (id: string) => `user:${id}`,
  customer: (id: string) => `customer:${id}`,
  team: (id: string) => `team:${id}`,
  ticket: (id: string) => `ticket:${id}`,
  ticketStaff: (id: string) => `ticket:${id}:staff`,
  /** Chat widget visitors: they never join `ticket:{id}`, whose events carry staff data. */
  widget: (ticketId: string) => `widget:${ticketId}`,
  staff: 'staff',
  anyTicket: 'tickets:any',
} as const;

/** After the last tab closes, presence turns offline once this delay passes (SPEC §5.4). */
export const PRESENCE_OFFLINE_DELAY_MS = 30_000;
