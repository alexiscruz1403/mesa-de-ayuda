import type {
  AssignStrategy,
  Role,
  TicketChannel,
  TicketPriority,
  TicketStatus,
} from '@helpdesk/shared';

/** UI texts of the domain values (the code stays in English, the UI in Spanish). */
export const roleLabels: Record<Role, string> = {
  admin: 'Administrador',
  supervisor: 'Supervisor',
  agent: 'Agente',
  customer: 'Cliente',
};

export const strategyLabels: Record<AssignStrategy, string> = {
  round_robin: 'Por turnos (round-robin)',
  least_loaded: 'Menor carga',
  manual: 'Manual',
};

const dateFormat = new Intl.DateTimeFormat('es-AR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** Dates in the user's time zone (RNF-18). */
export function formatDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}

// ─── Tickets (DESIGN §7, §11) ─────────────────────────────────────────────────

export const statusLabels: Record<TicketStatus, string> = {
  new: 'Nuevo',
  open: 'Abierto',
  pending: 'Pendiente',
  on_hold: 'En espera',
  resolved: 'Resuelto',
  closed: 'Cerrado',
};

/** Longer names for selects, where there is room to explain. */
export const statusOptionLabels: Record<TicketStatus, string> = {
  ...statusLabels,
  pending: 'Pendiente (esperando al cliente)',
  on_hold: 'En espera (de un tercero)',
};

export const priorityLabels: Record<TicketPriority, string> = {
  low: 'Baja',
  medium: 'Media',
  high: 'Alta',
  urgent: 'Urgente',
};

export const channelLabels: Record<TicketChannel, string> = {
  portal: 'Portal',
  email: 'Email',
  phone: 'Teléfono',
  chat: 'Chat',
  internal: 'Interno',
};

const timeFormat = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit' });
const dayFormat = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long' });
const shortDayFormat = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short' });

/** 24 h: `10:02`. */
export function formatTime(iso: string): string {
  return timeFormat.format(new Date(iso));
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** «Hoy · 19 de diciembre», «Ayer · 18 de diciembre», «3 de diciembre». */
export function formatDay(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, now)) return `Hoy · ${dayFormat.format(date)}`;
  if (sameDay(date, yesterday)) return `Ayer · ${dayFormat.format(date)}`;
  return dayFormat.format(date);
}

/** «hace 2 min», «hace 3 h», «ayer», «12 dic.». */
export function formatRelative(iso: string, now = new Date()): string {
  const diff = now.getTime() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60_000);
  if (minutes < 1) return 'recién';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(new Date(iso), yesterday)) return 'ayer';
  return shortDayFormat.format(new Date(iso));
}

/** «19 de diciembre, 10:02». */
export function formatDateTime(iso: string): string {
  return `${dayFormat.format(new Date(iso))}, ${formatTime(iso)}`;
}
