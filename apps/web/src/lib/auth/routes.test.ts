import { describe, expect, it } from 'vitest';
import { canVisit, homeFor, safeNext } from './routes';

describe('route access by role', () => {
  it('sends each role to its home', () => {
    expect(homeFor('customer')).toBe('/portal/tickets');
    expect(homeFor('agent')).toBe('/app/inbox');
  });

  it('keeps customers out of the console and agents out of administration', () => {
    expect(canVisit('customer', '/app/inbox')).toBe(false);
    expect(canVisit('agent', '/app/customers/1')).toBe(true);
    expect(canVisit('agent', '/app/admin/teams')).toBe(false);
    expect(canVisit('supervisor', '/app/admin/teams')).toBe(true);
    expect(canVisit('supervisor', '/app/admin/settings')).toBe(false);
    expect(canVisit('admin', '/app/admin/settings')).toBe(true);
    expect(canVisit('agent', '/portal/tickets')).toBe(true);
    expect(canVisit('agent', '/app/admin/canned')).toBe(true);
    expect(canVisit('customer', '/app/admin/canned')).toBe(false);
  });

  it('does not confuse prefixes', () => {
    expect(canVisit('customer', '/application')).toBe(true);
  });
});

describe('safeNext', () => {
  it.each(['https://evil.com', '//evil.com', '/\\evil.com', '', null])('rejects %s', (value) => {
    expect(safeNext(value)).toBeNull();
  });

  it('accepts local paths', () => {
    expect(safeNext('/app/customers?q=a')).toBe('/app/customers?q=a');
  });
});
