import { type Role, roles } from '@helpdesk/shared';

/** Where each role lands after signing in. */
export function homeFor(role: Role): string {
  return role === 'customer' ? '/portal/tickets' : '/app/inbox';
}

export function isRole(value: string | undefined): value is Role {
  return roles.includes(value as Role);
}

/** Console sections reserved to some roles (SPEC §3). The API enforces them too. */
const restricted: { prefix: string; roles: readonly Role[] }[] = [
  { prefix: '/app/admin/users', roles: ['admin', 'supervisor'] },
  { prefix: '/app/admin/settings', roles: ['admin'] },
  // Agents keep their own canned responses.
  { prefix: '/app/admin/canned', roles: ['admin', 'supervisor', 'agent'] },
  { prefix: '/app/admin', roles: ['admin', 'supervisor'] },
  { prefix: '/app', roles: ['admin', 'supervisor', 'agent'] },
  // Staff can preview the portal from the rail.
  { prefix: '/portal', roles: ['admin', 'supervisor', 'agent', 'customer'] },
];

export function canVisit(role: Role, pathname: string): boolean {
  const rule = restricted.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`));
  return rule ? rule.roles.includes(role) : true;
}

/** Pages for signed-out people: a signed-in visitor goes home instead. */
export const guestOnlyPaths = ['/login', '/register', '/forgot-password'];

/** Only same-site paths are valid `?next=` targets (no open redirects). */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\'))
    return null;
  return next;
}
