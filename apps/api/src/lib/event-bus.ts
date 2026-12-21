import type {
  Message,
  Notification,
  PresenceStatus,
  ReadReceipt,
  TicketPriority,
  TicketStatus,
} from '@helpdesk/shared';
import type { Logger } from 'pino';
import type { Actor } from './actor';

/** What every ticket signal carries: enough to pick the rooms, nothing staff-only leaks out. */
export interface TicketRef {
  id: string;
  number: number;
  subject: string;
  customerId: string;
  teamId: string | null;
  assigneeId: string | null;
}

/**
 * Domain events (SPEC §5.3). Services emit them after the commit; subscribers (notifications,
 * Socket.IO) run the side effects. `actor: null` is the system.
 */
export interface DomainEvents {
  'ticket.created': { ticket: TicketRef; actor: Actor | null };
  'ticket.updated': {
    ticket: TicketRef;
    actor: Actor | null;
    previous: { teamId: string | null; assigneeId: string | null };
    /** Set only by an explicit status change (not by a reply that moves the status). */
    statusChange?: { from: TicketStatus; to: TicketStatus };
  };
  /** The ticket moved to `resolved`, explicitly or with a reply (transactional email, RF-50). */
  'ticket.resolved': { ticket: TicketRef; actor: Actor | null };
  'message.created': { ticket: TicketRef; message: Message; actor: Actor };
  'message.updated': { ticket: TicketRef; message: Message };
  'ticket.read': { ticket: TicketRef; receipt: ReadReceipt };
  'presence.changed': { userId: string; presence: PresenceStatus };
  'notification.created': { userId: string; notification: Notification };
  /** The customer rated the service (RF-47, stage 6). */
  'ticket.rated': { ticket: TicketRef; rating: number; comment: string | null };
  /** An urgent ticket past its SLA moved to another agent of its team (RF-42, stage 6). */
  'ticket.escalated': {
    ticket: TicketRef;
    from: { id: string; name: string } | null;
    to: { id: string; name: string };
  };
  /** The SLA job raised a state (RF-36): 80 % reached or due date passed. */
  'ticket.sla': {
    ticket: TicketRef;
    kind: 'warning' | 'breached';
    target: 'first_response' | 'resolution';
    priority: TicketPriority;
    dueAt: string;
  };
}

export type DomainEventName = keyof DomainEvents;
type Handler<K extends DomainEventName> = (payload: DomainEvents[K]) => unknown;

/**
 * Small typed event bus. `emit` waits for every handler and never throws: a failing side effect
 * (a socket, a notification) is logged and does not undo the request that caused it.
 */
export class EventBus {
  private readonly handlers = new Map<DomainEventName, Set<Handler<DomainEventName>>>();

  constructor(private readonly logger?: Logger) {}

  on<K extends DomainEventName>(event: K, handler: Handler<K>): () => void {
    const set = this.handlers.get(event) ?? new Set();
    set.add(handler as Handler<DomainEventName>);
    this.handlers.set(event, set);
    return () => set.delete(handler as Handler<DomainEventName>);
  }

  async emit<K extends DomainEventName>(event: K, payload: DomainEvents[K]): Promise<void> {
    const set = this.handlers.get(event);
    if (!set) return;
    await Promise.all(
      [...set].map(async (handler) => {
        try {
          await handler(payload);
        } catch (error) {
          this.logger?.error({ err: error, event }, 'Domain event handler failed');
        }
      }),
    );
  }
}
