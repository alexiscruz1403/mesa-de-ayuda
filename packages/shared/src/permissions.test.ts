import { describe, expect, it } from 'vitest';
import { loginSchema } from './auth.js';
import { createCustomerSchema } from './customers.js';
import { can, permissions, rolePermissions } from './permissions.js';

describe('permission matrix (SPEC §3)', () => {
  it('gives the admin every permission', () => {
    expect(rolePermissions.admin).toEqual(permissions);
  });

  it('lets only the admin manage staff users and settings', () => {
    for (const role of ['supervisor', 'agent', 'customer'] as const) {
      expect(can(role, 'users:manage')).toBe(false);
      expect(can(role, 'settings:manage')).toBe(false);
    }
  });

  it('lets supervisors read users and manage members of their teams, but not departments', () => {
    expect(can('supervisor', 'users:read')).toBe(true);
    expect(can('supervisor', 'teams:members:manage')).toBe(true);
    expect(can('supervisor', 'departments:manage')).toBe(false);
    expect(can('supervisor', 'teams:create')).toBe(false);
  });

  it('lets agents edit customers but not delete them', () => {
    expect(can('agent', 'customers:update')).toBe(true);
    expect(can('agent', 'customers:delete')).toBe(false);
    expect(can('agent', 'users:read')).toBe(false);
    expect(can('agent', 'teams:members:manage')).toBe(false);
  });

  it('gives agents their own metrics and supervisors the global dashboard', () => {
    expect(can('agent', 'reports:read')).toBe(true);
    expect(can('agent', 'reports:read:any')).toBe(false);
    expect(can('agent', 'reports:export')).toBe(false);
    expect(can('supervisor', 'reports:read:any')).toBe(true);
    expect(can('customer', 'reports:read')).toBe(false);
  });

  it('keeps customers out of the console', () => {
    expect(rolePermissions.customer).toEqual(['tickets:create', 'tickets:read:own']);
    expect(can('customer', 'customers:read')).toBe(false);
  });

  it('has no duplicated or unknown permissions', () => {
    for (const list of Object.values(rolePermissions)) {
      expect(new Set(list).size).toBe(list.length);
      for (const permission of list) expect(permissions).toContain(permission);
    }
  });
});

describe('auth and customer schemas', () => {
  it('normalizes the login email', () => {
    const parsed = loginSchema.parse({
      email: ' Admin@DEMO.MESADEAYUDA ',
      password: 'x',
      type: 'staff',
    });
    expect(parsed.email).toBe('admin@demo.mesadeayuda');
  });

  it('turns empty optional form fields into null', () => {
    const parsed = createCustomerSchema.parse({
      email: 'ana@empresa.com',
      fullName: 'Ana Pérez',
      phone: '',
      companyId: '',
    });
    expect(parsed).toMatchObject({ phone: null, companyId: null });
  });
});
