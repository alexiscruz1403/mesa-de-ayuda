import type { AssignStrategy, StaffRole } from '@helpdesk/shared';
import { demoId } from './ids';

export interface SeedStaff {
  id: string;
  email: string;
  fullName: string;
  role: StaffRole;
}

const staff = (user: string, fullName: string, role: StaffRole): SeedStaff => {
  const email = `${user}@demo.mesadeayuda`;
  return { id: demoId('user', email), email, fullName, role };
};

export const ADMIN = staff('admin', 'Valeria Admin', 'admin');
/** The account behind «Entrar como supervisor»; also triages what belongs to no department. */
export const DEMO_SUPERVISOR = staff('supervisor', 'Martín Supervisor', 'supervisor');
const paula = staff('supervisor2', 'Paula Giménez', 'supervisor');
const ezequiel = staff('supervisor3', 'Ezequiel Vera', 'supervisor');

/** The account behind «Entrar como agente». */
const lucia = staff('agente', 'Lucía Fernández', 'agent');
const diego = staff('agente2', 'Diego Romero', 'agent');
const sofia = staff('agente3', 'Sofía Herrera', 'agent');
const tomas = staff('agente4', 'Tomás Medina', 'agent');
const julieta = staff('agente5', 'Julieta Acosta', 'agent');
const nicolas = staff('agente6', 'Nicolás Ferreyra', 'agent');
const camila = staff('agente7', 'Camila Ponce', 'agent');
const bruno = staff('agente8', 'Bruno Aguirre', 'agent');
const florencia = staff('agente9', 'Florencia Sosa', 'agent');

export const AGENTS = [lucia, diego, sofia, tomas, julieta, nicolas, camila, bruno, florencia];
export const STAFF = [ADMIN, DEMO_SUPERVISOR, paula, ezequiel, ...AGENTS];
export const MAX_ACTIVE_TICKETS = 14;

const department = (name: string, description: string) => ({
  id: demoId('department', name),
  name,
  description,
});
const support = department('Soporte técnico', 'Problemas de uso, errores y accesos');
const billing = department('Facturación', 'Pagos, facturas y reintegros');
const onboarding = department('Implementaciones', 'Integraciones, puesta en marcha y capacitación');
const accounts = department('Atención comercial', 'Planes, contratos y cuentas clave');
export const DEPARTMENTS = [support, billing, onboarding, accounts];

export interface SeedTeam {
  id: string;
  name: string;
  departmentId: string;
  strategy: AssignStrategy;
  lead: SeedStaff;
  members: SeedStaff[];
}

const team = (
  name: string,
  departmentId: string,
  strategy: AssignStrategy,
  lead: SeedStaff,
  members: SeedStaff[],
): SeedTeam => ({ id: demoId('team', name), name, departmentId, strategy, lead, members });

export const TEAM = {
  level1: team('Nivel 1', support.id, 'round_robin', DEMO_SUPERVISOR, [
    lucia,
    diego,
    julieta,
    bruno,
  ]),
  level2: team('Nivel 2', support.id, 'least_loaded', DEMO_SUPERVISOR, [diego, sofia, nicolas]),
  payments: team('Cobranzas', billing.id, 'round_robin', paula, [lucia, tomas, bruno]),
  integrations: team('Integraciones', onboarding.id, 'least_loaded', ezequiel, [sofia, nicolas]),
  onboarding: team('Puesta en marcha', onboarding.id, 'round_robin', ezequiel, [
    julieta,
    camila,
    florencia,
  ]),
  accounts: team('Cuentas clave', accounts.id, 'manual', paula, [tomas, florencia, camila]),
};
export type TeamKey = keyof typeof TEAM;
export const TEAMS: SeedTeam[] = Object.values(TEAM);
