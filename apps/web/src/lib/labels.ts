import type { AssignStrategy, Role } from '@helpdesk/shared';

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
