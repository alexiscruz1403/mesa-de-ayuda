import { type ServerToClientEvents, type TicketSignal, rooms } from '@helpdesk/shared';
import type { Server } from 'socket.io';
import type { EventBus, TicketRef } from '../lib/event-bus';

/** Everyone who should see a ticket move in their lists (SPEC §5.4). */
function ticketAudience(
  ticket: TicketRef,
  previous?: { teamId: string | null; assigneeId: string | null },
) {
  const list = new Set<string>([
    rooms.anyTicket,
    rooms.customer(ticket.customerId),
    rooms.ticket(ticket.id),
  ]);
  for (const teamId of [ticket.teamId, previous?.teamId]) if (teamId) list.add(rooms.team(teamId));
  for (const userId of [ticket.assigneeId, previous?.assigneeId]) {
    if (userId) list.add(rooms.user(userId));
  }
  return [...list];
}

const signal = (ticket: TicketRef): TicketSignal => ({ id: ticket.id, number: ticket.number });

/** Turns domain events into socket events. Internal notes only reach the ticket's staff room. */
export function registerEmitter(io: Server<object, ServerToClientEvents>, bus: EventBus): void {
  bus.on('ticket.created', ({ ticket }) => {
    io.to(ticketAudience(ticket)).emit('ticket:created', signal(ticket));
  });
  bus.on('ticket.updated', ({ ticket, previous }) => {
    io.to(ticketAudience(ticket, previous)).emit('ticket:updated', signal(ticket));
    io.to(rooms.widget(ticket.id)).emit('widget:updated');
  });
  bus.on('message.created', ({ ticket, message }) => {
    const room = message.isInternal ? rooms.ticketStaff(ticket.id) : rooms.ticket(ticket.id);
    io.to(room).emit('message:new', { ticketId: ticket.id, number: ticket.number, message });
  });
  bus.on('message.updated', ({ ticket, message }) => {
    const room = message.isInternal ? rooms.ticketStaff(ticket.id) : rooms.ticket(ticket.id);
    io.to(room).emit('message:updated', { ticketId: ticket.id, number: ticket.number, message });
    if (!message.isInternal) io.to(rooms.widget(ticket.id)).emit('widget:updated');
  });
  bus.on('ticket.read', ({ ticket, receipt }) => {
    io.to(rooms.ticket(ticket.id)).emit('message:read', { ticketId: ticket.id, ...receipt });
  });
  bus.on('presence.changed', ({ userId, presence }) => {
    io.to(rooms.staff).emit('presence:changed', { userId, presence });
  });
  bus.on('ticket.sla', ({ ticket, kind, target }) => {
    io.to(ticketAudience(ticket)).emit(kind === 'warning' ? 'sla:warning' : 'sla:breached', {
      ...signal(ticket),
      target,
    });
  });
  bus.on('notification.created', ({ userId, notification }) => {
    io.to(rooms.user(userId)).emit('notification:new', notification);
  });
}
