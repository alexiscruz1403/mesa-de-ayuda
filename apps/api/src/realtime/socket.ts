import type { Server as HttpServer } from 'node:http';
import {
  type ClientToServerEvents,
  type ServerToClientEvents,
  type SocketAck,
  presenceStatusSchema,
  rooms,
} from '@helpdesk/shared';
import type { Logger } from 'pino';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import type { Db } from '../db/prisma';
import type { Actor } from '../lib/actor';
import { AppError } from '../lib/errors';
import type { EventBus } from '../lib/event-bus';
import { type TokenConfig, verifyAccessToken, verifyWidgetToken } from '../lib/tokens';
import { MessagesService } from '../modules/messages/messages.service';
import { TicketAccess } from '../modules/tickets/ticket-access';
import { findWidgetTicket } from '../modules/widget/widget.service';
import { PresenceService } from '../modules/users/presence.service';
import { registerEmitter } from './emitter';
import { PresenceTracker } from './presence';

interface SocketData {
  actor: Actor;
  name: string;
  /** Set for the visitors of the chat widget (stage 7): the only ticket they reach. */
  widgetTicketId?: string;
}

type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, object, SocketData>;
export type RealtimeServer = Server<ClientToServerEvents, ServerToClientEvents, object, SocketData>;

export interface RealtimeDeps {
  httpServer: HttpServer;
  db: Db;
  bus: EventBus;
  logger: Logger;
  tokens: TokenConfig;
  /** Comma-separated origins, as in WEB_ORIGIN. */
  origins: string;
  /** Grace delay before an agent with no tabs goes offline (tests shorten it). */
  offlineDelayMs?: number;
}

/** What the server itself needs from the sockets (the live demo). */
export interface LiveSockets {
  isConnected(kind: Actor['kind'], id: string): boolean;
  /** Somebody has this conversation on screen. */
  isWatched(ticketId: string): boolean;
  typing(signal: {
    ticketId: string;
    actor: Actor;
    name: string;
    isTyping: boolean;
    isInternal: boolean;
  }): void;
  /** Drops every connection. The clients connect again on their own. */
  reconnectAll(): void;
}

const ticketPayload = z.object({ ticketId: z.uuid() });
const typingPayload = ticketPayload.extend({ isInternal: z.boolean().optional() });
const readPayload = ticketPayload.extend({ messageId: z.uuid() });
const presencePayload = z.object({ presence: presenceStatusSchema });

const fail = (code: string): SocketAck => ({ ok: false, code });

/**
 * Socket.IO on the same http.Server as Express (SPEC §5.4). Messages travel by REST; the socket
 * authenticates with the access token, joins the rooms the scope allows and carries typing,
 * reads and presence.
 */
export function createRealtime(deps: RealtimeDeps) {
  const { db, bus, logger } = deps;
  const io: RealtimeServer = new Server(deps.httpServer, {
    // Missed messages are recovered by REST on reconnect (GET /messages?after=).
    cors: { origin: deps.origins.split(',').map((o) => o.trim()), credentials: true },
  });
  const access = new TicketAccess(db);
  const messages = new MessagesService(db, bus);
  const presenceService = new PresenceService(db, bus);
  const presence = new PresenceTracker(presenceService, deps.offlineDelayMs);
  registerEmitter(io, bus);

  io.use(async (socket, next) => {
    try {
      const widgetToken: unknown = socket.handshake.auth?.widgetToken;
      if (typeof widgetToken === 'string' && widgetToken) {
        const { customerId, ticketId } = verifyWidgetToken(widgetToken, deps.tokens);
        const ticket = await findWidgetTicket(db, customerId, ticketId);
        if (!ticket) throw new Error('unknown conversation');
        socket.data = {
          actor: { id: customerId, kind: 'customer', role: 'customer' },
          name: ticket.customer.fullName,
          widgetTicketId: ticketId,
        };
        next();
        return;
      }
      const token: unknown = socket.handshake.auth?.token;
      if (typeof token !== 'string' || !token) throw new Error('missing token');
      const payload = verifyAccessToken(token, deps.tokens);
      const actor: Actor = { id: payload.sub, kind: payload.kind, role: payload.role };
      const person =
        actor.kind === 'customer'
          ? await db.customer.findFirst({
              where: { id: actor.id, deletedAt: null },
              select: { fullName: true },
            })
          : await db.user.findFirst({
              where: { id: actor.id, isActive: true, deletedAt: null },
              select: { fullName: true },
            });
      if (!person) throw new Error('unknown principal');
      socket.data = { actor, name: person.fullName };
      next();
    } catch (error) {
      const code = error instanceof AppError ? error.code : 'UNAUTHORIZED';
      next(Object.assign(new Error(code), { data: { code } }));
    }
  });

  const logPresenceError = (error: unknown) =>
    logger.error({ err: error }, 'Presence update failed');

  io.on('connection', (socket: AppSocket) => {
    if (socket.data.widgetTicketId) {
      registerWidgetHandlers(socket, socket.data.widgetTicketId);
      return;
    }
    registerHandlers(socket);
    void setup(socket).catch((error: unknown) => {
      logger.error({ err: error }, 'Socket connection setup failed');
      socket.disconnect(true);
    });
  });

  /** Rooms of the principal and presence. Handlers are already registered (no lost events). */
  async function setup(socket: AppSocket) {
    const { actor } = socket.data;
    if (actor.kind === 'customer') {
      await socket.join(rooms.customer(actor.id));
      return;
    }
    const teams = await db.teamMember.findMany({
      where: { userId: actor.id },
      select: { teamId: true },
    });
    await socket.join([
      rooms.user(actor.id),
      rooms.staff,
      ...teams.map((t) => rooms.team(t.teamId)),
      ...(actor.role === 'agent' ? [] : [rooms.anyTicket]),
    ]);
    if (socket.disconnected) return;
    await presence.connected(actor.id);
    // Registered only once counted, so the count never goes below the open tabs.
    if (socket.disconnected) presence.disconnected(actor.id, logPresenceError);
    else socket.on('disconnect', () => presence.disconnected(actor.id, logPresenceError));
  }

  /**
   * A widget visitor only joins the room of their conversation, which carries bare signals. The
   * handlers of the app are never registered: no other ticket, no presence, no staff data.
   */
  function registerWidgetHandlers(socket: AppSocket, ticketId: string) {
    void socket.join(rooms.widget(ticketId));
    const typing = (isTyping: boolean) => () => {
      io.to(rooms.ticket(ticketId)).emit('typing', {
        ticketId,
        authorType: 'customer',
        id: socket.data.actor.id,
        name: socket.data.name,
        isTyping,
        isInternal: false,
      });
    };
    socket.on('typing:start', typing(true));
    socket.on('typing:stop', typing(false));
  }

  function registerHandlers(socket: AppSocket) {
    const { actor } = socket.data;

    socket.on('ticket:join', async (raw, ack) => {
      const parsed = ticketPayload.safeParse(raw);
      if (!parsed.success) return ack?.(fail('BAD_REQUEST'));
      const ticket = await access.byId(actor, parsed.data.ticketId).catch(() => null);
      if (!ticket) return ack?.(fail('TICKET_NOT_FOUND'));
      const joined = [rooms.ticket(ticket.id)];
      if (actor.kind === 'staff') joined.push(rooms.ticketStaff(ticket.id));
      await socket.join(joined);
      ack?.({ ok: true });
    });

    socket.on('ticket:leave', (raw) => {
      const parsed = ticketPayload.safeParse(raw);
      if (!parsed.success) return;
      void socket.leave(rooms.ticket(parsed.data.ticketId));
      void socket.leave(rooms.ticketStaff(parsed.data.ticketId));
    });

    const typing = (isTyping: boolean) => (raw: unknown) => {
      const parsed = typingPayload.safeParse(raw);
      if (!parsed.success) return;
      const { ticketId } = parsed.data;
      const isInternal = actor.kind === 'staff' && !!parsed.data.isInternal;
      if (!socket.rooms.has(rooms.ticket(ticketId))) return;
      socket.to(isInternal ? rooms.ticketStaff(ticketId) : rooms.ticket(ticketId)).emit('typing', {
        ticketId,
        authorType: actor.kind === 'customer' ? 'customer' : 'user',
        id: actor.id,
        name: socket.data.name,
        isTyping,
        isInternal,
      });
      if (actor.kind === 'staff' && !isInternal) {
        io.to(rooms.widget(ticketId)).emit('widget:typing', { isTyping });
      }
    };
    socket.on('typing:start', typing(true));
    socket.on('typing:stop', typing(false));

    socket.on('message:read', async (raw, ack) => {
      const parsed = readPayload.safeParse(raw);
      if (!parsed.success) return ack?.(fail('BAD_REQUEST'));
      try {
        const ticket = await access.byId(actor, parsed.data.ticketId);
        if (!ticket) return ack?.(fail('TICKET_NOT_FOUND'));
        await messages.markRead(actor, ticket, parsed.data.messageId);
        ack?.({ ok: true });
      } catch (error) {
        ack?.(fail(error instanceof AppError ? error.code : 'INTERNAL_ERROR'));
      }
    });

    socket.on('presence:set', async (raw, ack) => {
      const parsed = presencePayload.safeParse(raw);
      if (actor.kind !== 'staff') return ack?.(fail('FORBIDDEN'));
      if (!parsed.success) return ack?.(fail('BAD_REQUEST'));
      try {
        await presenceService.set(actor.id, parsed.data.presence);
        ack?.({ ok: true });
      } catch (error) {
        logger.error({ err: error }, 'Presence update failed');
        ack?.(fail('INTERNAL_ERROR'));
      }
    });
  }

  const occupied = (room: string) => io.sockets.adapter.rooms.has(room);
  const live: LiveSockets = {
    isConnected: (kind, id) => occupied(kind === 'customer' ? rooms.customer(id) : rooms.user(id)),
    isWatched: (ticketId) => occupied(rooms.ticket(ticketId)) || occupied(rooms.widget(ticketId)),
    typing({ ticketId, actor, name, isTyping, isInternal }) {
      const room = isInternal ? rooms.ticketStaff(ticketId) : rooms.ticket(ticketId);
      const authorType = actor.kind === 'customer' ? 'customer' : 'user';
      io.to(room).emit('typing', {
        ticketId,
        authorType,
        id: actor.id,
        name,
        isTyping,
        isInternal,
      });
      if (actor.kind === 'staff' && !isInternal) {
        io.to(rooms.widget(ticketId)).emit('widget:typing', { isTyping });
      }
    },
    reconnectAll() {
      // Closing the transport, not the socket: after a `disconnect()` clients do not come back.
      for (const socket of io.sockets.sockets.values()) socket.conn.close();
    },
  };

  return {
    io,
    presence,
    live,
    async close() {
      presence.stop();
      await io.close();
    },
  };
}
