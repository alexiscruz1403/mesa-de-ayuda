import type { Role } from '@helpdesk/shared';
import type { MetadataRoute } from 'next';
import { homeFor } from '@/lib/auth/routes';

interface RoleApp {
  name: string;
  /** Under the icon on a phone, where long names are cut: the role goes first. */
  shortName: string;
  description: string;
  shortcuts: { name: string; url: string }[];
}

const inbox = { name: 'Bandeja', url: '/app/inbox' };
const newTicket = { name: 'Nuevo ticket', url: '/app/tickets/new' };
const dashboard = { name: 'Dashboard', url: '/app/dashboard' };

/** One installable app per role (SPEC §5.8). The name only identifies it: the session decides access. */
export const roleApps: Record<Role, RoleApp> = {
  admin: {
    name: 'Mesa de ayuda Administración',
    shortName: 'Admin Mesa',
    description: 'Usuarios, equipos, SLA y configuración del soporte.',
    shortcuts: [inbox, dashboard, { name: 'Usuarios', url: '/app/admin/users' }],
  },
  supervisor: {
    name: 'Mesa de ayuda Supervisor',
    shortName: 'Supervisor Mesa',
    description: 'Tickets de todos los equipos, métricas y reglas de asignación.',
    shortcuts: [inbox, dashboard, newTicket],
  },
  agent: {
    name: 'Mesa de ayuda Agente',
    shortName: 'Agente Mesa',
    description: 'Bandeja de tickets, respuestas y vencimientos de SLA.',
    shortcuts: [inbox, newTicket],
  },
  customer: {
    name: 'Mesa de ayuda Cliente',
    shortName: 'Cliente Mesa',
    description: 'Tus consultas al soporte y sus respuestas.',
    shortcuts: [
      { name: 'Mis tickets', url: '/portal/tickets' },
      { name: 'Nuevo ticket', url: '/portal/tickets/new' },
    ],
  },
};

export const manifestPath = (role: Role) => `/manifests/${role}`;

export function manifestFor(role: Role): MetadataRoute.Manifest {
  const app = roleApps[role];
  return {
    // Browsers tell the four apps apart by `id`.
    id: `/?app=${role}`,
    name: app.name,
    short_name: app.shortName,
    description: app.description,
    lang: 'es-AR',
    start_url: homeFor(role),
    // The whole site, so an expired session signs in again without leaving the app.
    scope: '/',
    display: 'standalone',
    background_color: '#fafafa',
    theme_color: '#fafafa',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    shortcuts: app.shortcuts,
  };
}
