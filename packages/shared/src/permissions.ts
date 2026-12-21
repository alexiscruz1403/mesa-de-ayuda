import type { Role } from './enums.js';

/**
 * Permissions of SPEC §3. The API checks them with `authorize(...)` and the web uses them to show
 * or hide actions. Ownership (own / team) is applied afterwards by each service on its queries.
 */
export const permissions = [
  // Staff users
  'users:read',
  'users:manage',
  'presence:update',
  // Departments and teams
  'departments:read',
  'departments:manage',
  'teams:read',
  'teams:create',
  /** Edit or delete a team. Supervisors only on the teams they lead. */
  'teams:update',
  /** Add or remove members. Supervisors only on the teams they lead. */
  'teams:members:manage',
  // Customers and companies
  'customers:read',
  'customers:create',
  'customers:update',
  'customers:delete',
  'companies:read',
  'companies:create',
  'companies:update',
  'companies:delete',
  // Tickets (stage 2 onwards)
  'tickets:create',
  'tickets:read:any',
  'tickets:read:team',
  'tickets:read:own',
  'tickets:update',
  'tickets:assign',
  'tickets:internal-notes',
  /** Merge duplicates (stage 6). */
  'tickets:merge',
  // In-app notifications (stage 3)
  'notifications:read',
  // Configuration and reports (stages 4 and 5)
  'sla:manage',
  'rules:manage',
  /** Tags. Categories are admin only (SPEC §6 "Catálogos"). */
  'catalog:manage',
  'categories:manage',
  'canned:manage',
  /** Canned responses shared with the whole team (the own ones only need `canned:manage`). */
  'canned:manage:shared',
  /** Own metrics (agents) or, with `reports:read:any`, the whole operation. */
  'reports:read',
  /** Global reports: every team and agent (SPEC §3 "Ver dashboard"). */
  'reports:read:any',
  'reports:export',
  'settings:manage',
] as const;

export type Permission = (typeof permissions)[number];

const staffCommon: Permission[] = [
  'presence:update',
  'departments:read',
  'teams:read',
  'customers:read',
  'customers:create',
  'customers:update',
  'companies:read',
  'companies:create',
  'companies:update',
  'tickets:create',
  'tickets:update',
  'tickets:internal-notes',
  'notifications:read',
  'canned:manage',
  'reports:read',
];

export const rolePermissions: Record<Role, readonly Permission[]> = {
  // Full access.
  admin: [...permissions],
  supervisor: [
    ...staffCommon,
    'users:read',
    'teams:update',
    'teams:members:manage',
    'customers:delete',
    'companies:delete',
    'tickets:read:any',
    'tickets:assign',
    'tickets:merge',
    'canned:manage:shared',
    'sla:manage',
    'rules:manage',
    'catalog:manage',
    'reports:read:any',
    'reports:export',
  ],
  agent: [...staffCommon, 'tickets:read:team', 'tickets:assign'],
  customer: ['tickets:create', 'tickets:read:own'],
};

export function can(role: Role, permission: Permission): boolean {
  return rolePermissions[role].includes(permission);
}

/** True when the role has every permission in the list. */
export function canAll(role: Role, required: readonly Permission[]): boolean {
  return required.every((permission) => can(role, permission));
}
