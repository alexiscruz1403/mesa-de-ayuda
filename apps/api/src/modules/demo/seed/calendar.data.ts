import type { TicketPriority } from '@helpdesk/shared';
import type { Calendar } from '../../sla/business-time';
import type { PolicyLike } from '../../sla/sla.calc';
import { demoId } from './ids';

/** National holidays of Argentina: the office calendar does not run on them. */
export const HOLIDAYS: [string, string][] = [
  ['2026-01-01', 'Año Nuevo'],
  ['2026-02-16', 'Carnaval'],
  ['2026-02-17', 'Carnaval'],
  ['2026-03-24', 'Día de la Memoria'],
  ['2026-04-02', 'Día del Veterano y de los Caídos en Malvinas'],
  ['2026-04-03', 'Viernes Santo'],
  ['2026-05-01', 'Día del Trabajador'],
  ['2026-05-25', 'Revolución de Mayo'],
  ['2026-06-15', 'Paso a la Inmortalidad de Güemes'],
  ['2026-06-20', 'Paso a la Inmortalidad de Belgrano'],
  ['2026-07-09', 'Día de la Independencia'],
  ['2026-08-17', 'Paso a la Inmortalidad de San Martín'],
  ['2026-10-12', 'Día del Respeto a la Diversidad Cultural'],
  ['2026-11-23', 'Día de la Soberanía Nacional'],
  ['2026-12-08', 'Inmaculada Concepción de María'],
  ['2026-12-25', 'Navidad'],
  ['2027-01-01', 'Año Nuevo'],
  ['2027-02-08', 'Carnaval'],
  ['2027-02-09', 'Carnaval'],
  ['2027-03-24', 'Día de la Memoria'],
  ['2027-03-26', 'Viernes Santo'],
  ['2027-04-02', 'Día del Veterano y de los Caídos en Malvinas'],
  ['2027-05-01', 'Día del Trabajador'],
  ['2027-05-25', 'Revolución de Mayo'],
  ['2027-06-17', 'Paso a la Inmortalidad de Güemes'],
  ['2027-06-20', 'Paso a la Inmortalidad de Belgrano'],
  ['2027-07-09', 'Día de la Independencia'],
  ['2027-08-16', 'Paso a la Inmortalidad de San Martín'],
  ['2027-10-11', 'Día del Respeto a la Diversidad Cultural'],
  ['2027-11-22', 'Día de la Soberanía Nacional'],
  ['2027-12-08', 'Inmaculada Concepción de María'],
  ['2027-12-25', 'Navidad'],
];

export const OFFICE_HOURS = {
  id: demoId('business-hours', 'office'),
  name: 'Lunes a viernes de 9 a 18',
  timezone: 'America/Argentina/Buenos_Aires',
  slots: [1, 2, 3, 4, 5].map((dayOfWeek) => ({
    dayOfWeek,
    startMinute: 9 * 60,
    endMinute: 18 * 60,
  })),
};
const calendar: Calendar = {
  timezone: OFFICE_HOURS.timezone,
  slots: OFFICE_HOURS.slots,
  holidays: new Set(HOLIDAYS.map(([date]) => date)),
};

export interface SeedPolicy extends PolicyLike {
  name: string;
  priority: TicketPriority;
}
const policy = (
  priority: TicketPriority,
  label: string,
  firstResponseMinutes: number,
  resolutionMinutes: number,
  inOfficeHours: boolean,
): SeedPolicy => ({
  id: demoId('sla-policy', priority),
  name: `Prioridad ${label}`,
  priority,
  firstResponseMinutes,
  resolutionMinutes,
  calendar: inOfficeHours ? calendar : null,
});

/** The policies suggested in SPEC §4.3. Urgent tickets run 24/7: an outage does not wait. */
export const POLICIES: Record<TicketPriority, SeedPolicy> = {
  urgent: policy('urgent', 'urgente', 30, 4 * 60, false),
  high: policy('high', 'alta', 60, 8 * 60, true),
  medium: policy('medium', 'media', 4 * 60, 24 * 60, true),
  low: policy('low', 'baja', 8 * 60, 48 * 60, true),
};
