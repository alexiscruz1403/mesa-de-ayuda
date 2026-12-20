import type { Role } from '@helpdesk/shared';
import {
  Bell,
  ChartColumn,
  Clock,
  Globe,
  Inbox,
  Layers,
  type LucideIcon,
  MessagesSquare,
  Settings,
  Tag,
  User,
  Users,
  Zap,
} from 'lucide-react';

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

export interface NavGroup {
  id: 'daily' | 'admin' | 'portal';
  roles: readonly Role[];
  items: NavItem[];
}

/** Console rail (DESIGN §5.1): daily work, administration and, at the bottom, the customer portal. */
export const consoleNav: NavGroup[] = [
  {
    id: 'daily',
    roles: ['admin', 'supervisor', 'agent'],
    items: [
      { label: 'Bandeja', href: '/app/inbox', icon: Inbox },
      { label: 'Clientes', href: '/app/customers', icon: Users },
      { label: 'Dashboard', href: '/app/dashboard', icon: ChartColumn },
      { label: 'Notificaciones', href: '/app/notifications', icon: Bell },
    ],
  },
  {
    id: 'admin',
    roles: ['admin', 'supervisor'],
    items: [
      { label: 'Usuarios', href: '/app/admin/users', icon: User },
      { label: 'Departamentos y equipos', href: '/app/admin/teams', icon: Layers },
      { label: 'SLA y horario', href: '/app/admin/sla', icon: Clock },
      { label: 'Reglas de asignación', href: '/app/admin/rules', icon: Zap },
      { label: 'Categorías y etiquetas', href: '/app/admin/categories', icon: Tag },
      { label: 'Respuestas predefinidas', href: '/app/admin/canned', icon: MessagesSquare },
      { label: 'Configuración', href: '/app/admin/settings', icon: Settings },
    ],
  },
  {
    id: 'portal',
    roles: ['admin', 'supervisor', 'agent'],
    items: [{ label: 'Portal del cliente', href: '/portal/tickets', icon: Globe }],
  },
];

/** Groups the role can see. Until auth lands (stage 1) the shell shows the admin view. */
export function navForRole(role: Role): NavGroup[] {
  return consoleNav.filter((group) => group.roles.includes(role));
}

/** Active when the path is the item itself or one of its children. */
export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
