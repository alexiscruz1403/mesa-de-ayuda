import { roles } from '@helpdesk/shared';
import { describe, expect, it } from 'vitest';
import { canVisit } from '@/lib/auth/routes';
import { manifestFor } from './apps';

describe('manifestFor', () => {
  it('gives each role its own app', () => {
    const manifests = roles.map(manifestFor);
    expect(new Set(manifests.map((m) => m.id)).size).toBe(roles.length);
    expect(new Set(manifests.map((m) => m.name)).size).toBe(roles.length);
  });

  it.each(roles)('only opens pages the %s can visit', (role) => {
    const { start_url, shortcuts } = manifestFor(role);
    for (const url of [start_url!, ...shortcuts!.map((s) => s.url)])
      expect(canVisit(role, url)).toBe(true);
  });
});
