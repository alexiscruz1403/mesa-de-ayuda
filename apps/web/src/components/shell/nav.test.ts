import { describe, expect, it } from 'vitest';
import { isActive, navForRole } from './nav';

describe('navForRole', () => {
  it('shows every group to the admin', () => {
    expect(navForRole('admin').map((g) => g.id)).toEqual(['daily', 'admin', 'portal']);
  });

  it('hides administration from agents', () => {
    expect(navForRole('agent').map((g) => g.id)).toEqual(['daily', 'portal']);
  });

  it('keeps the general settings for admins only', () => {
    const labels = (role: 'admin' | 'supervisor') =>
      navForRole(role).flatMap((g) => g.items.map((i) => i.label));
    expect(labels('admin')).toContain('Configuración');
    expect(labels('supervisor')).not.toContain('Configuración');
    expect(labels('supervisor')).toContain('Usuarios');
  });

  it('lists the canned responses once for every staff role', () => {
    for (const role of ['admin', 'supervisor', 'agent'] as const) {
      const hrefs = navForRole(role).flatMap((g) => g.items.map((i) => i.href));
      expect(hrefs.filter((h) => h === '/app/admin/canned')).toHaveLength(1);
    }
  });

  it('shows nothing of the console to customers', () => {
    expect(navForRole('customer')).toEqual([]);
  });
});

describe('isActive', () => {
  it('matches the item and its children only', () => {
    expect(isActive('/app/inbox', '/app/inbox')).toBe(true);
    expect(isActive('/app/inbox/views', '/app/inbox')).toBe(true);
    expect(isActive('/app/inboxes', '/app/inbox')).toBe(false);
  });
});
