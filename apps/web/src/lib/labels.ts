import type {
  AssignStrategy,
  RuleActionType,
  RuleField,
  RuleOp,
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

// ─── SLA and rules (stage 4) ──────────────────────────────────────────────────

/** 0 = Sunday, like `Date.getDay()`; listed from Monday in the UI. */
export const weekDayLabels = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
];
export const weekDayOrder = [1, 2, 3, 4, 5, 6, 0] as const;

export const slaTargetLabels = {
  first_response: 'primera respuesta',
  resolution: 'resolución',
} as const;

/** 90 → «1 h 30 min», 1440 → «24 h», 2880 → «48 h». */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** 540 → «09:00». */
export function formatClock(minuteOfDay: number): string {
  const h = Math.floor(minuteOfDay / 60);
  const m = minuteOfDay % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** «09:00» → 540; «24:00» is the end of the day. Null when it does not parse. */
export function parseClock(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return Number(match[2]) < 60 && minutes <= 1440 ? minutes : null;
}

export const ruleFieldLabels: Record<RuleField, string> = {
  subject: 'Asunto',
  priority: 'Prioridad',
  channel: 'Canal',
  category: 'Categoría',
  department: 'Departamento',
  company: 'Empresa del cliente',
};

export const ruleOpLabels: Record<RuleOp, string> = {
  eq: 'es',
  neq: 'no es',
  in: 'es alguno de',
  contains: 'contiene alguna de',
  not_contains: 'no contiene ninguna de',
};

export const ruleActionLabels: Record<RuleActionType, string> = {
  set_team: 'Asignar al equipo',
  set_assignee: 'Asignar al agente',
  set_priority: 'Fijar prioridad',
  add_tag: 'Agregar etiqueta',
};

/** «19 de diciembre, 10:02». */
export function formatDateTime(iso: string): string {
  return `${dayFormat.format(new Date(iso))}, ${formatTime(iso)}`;
}
