import { describe, expect, it } from 'vitest';
import { can } from './permissions.js';
import {
  assignTicketSchema,
  HIGHLIGHT_END,
  HIGHLIGHT_START,
  checkStatusChange,
  splitHighlight,
  createStaffTicketSchema,
  listTicketsQuerySchema,
} from './tickets.js';

const day = 24 * 60 * 60 * 1000;

describe('checkStatusChange (RF-11, RF-16)', () => {
  it('lets staff move between working statuses', () => {
    expect(checkStatusChange({ role: 'agent', from: 'new', to: 'open' })).toEqual({ ok: true });
    expect(checkStatusChange({ role: 'agent', from: 'open', to: 'on_hold' })).toEqual({ ok: true });
    expect(checkStatusChange({ role: 'supervisor', from: 'resolved', to: 'closed' })).toEqual({
      ok: true,
    });
  });

  it('keeps closed terminal and never goes back to new', () => {
    expect(checkStatusChange({ role: 'admin', from: 'closed', to: 'open' })).toEqual({
      ok: false,
      reason: 'closed',
    });
    expect(checkStatusChange({ role: 'admin', from: 'open', to: 'new' })).toEqual({
      ok: false,
      reason: 'not_allowed',
    });
    expect(checkStatusChange({ role: 'agent', from: 'open', to: 'open' })).toEqual({
      ok: false,
      reason: 'same',
    });
  });

  it('lets the customer only resolve or reopen', () => {
    expect(checkStatusChange({ role: 'customer', from: 'open', to: 'resolved' }).ok).toBe(true);
    expect(checkStatusChange({ role: 'customer', from: 'open', to: 'pending' })).toEqual({
      ok: false,
      reason: 'not_allowed',
    });
    expect(checkStatusChange({ role: 'customer', from: 'resolved', to: 'closed' }).ok).toBe(false);
  });

  it('applies the reopen window to customers', () => {
    const now = new Date('2026-12-20T12:00:00Z');
    const inside = new Date(now.getTime() - 6 * day);
    const outside = new Date(now.getTime() - 8 * day);
    const base = { role: 'customer', from: 'resolved', to: 'open', now } as const;
    expect(checkStatusChange({ ...base, resolvedAt: inside }).ok).toBe(true);
    expect(checkStatusChange({ ...base, resolvedAt: outside })).toEqual({
      ok: false,
      reason: 'reopen_window',
    });
    expect(checkStatusChange({ ...base, resolvedAt: outside, reopenWindowDays: 10 }).ok).toBe(true);
  });
});

describe('ticket schemas', () => {
  it('parses csv filters of the inbox', () => {
    const parsed = listTicketsQuerySchema.parse({ status: 'open, pending', assigneeId: 'me' });
    expect(parsed).toMatchObject({ status: ['open', 'pending'], assigneeId: 'me', limit: 25 });
    expect(parsed.sort).toBe('-updatedAt');
    expect(() => listTicketsQuerySchema.parse({ status: 'wrong' })).toThrow();
  });

  it('defaults staff tickets to phone and medium priority', () => {
    const parsed = createStaffTicketSchema.parse({
      customerId: '3f8f1c7e-2a4b-4c39-9d7e-6b1a2c3d4e5f',
      subject: 'No puedo entrar',
      description: 'Me dice contraseña incorrecta',
      teamId: '',
    });
    expect(parsed).toMatchObject({ channel: 'phone', priority: 'medium', teamId: null });
  });

  it('requires a team or an assignee to assign', () => {
    expect(assignTicketSchema.safeParse({ reason: 'x' }).success).toBe(false);
    expect(assignTicketSchema.safeParse({ assigneeId: null }).success).toBe(true);
  });

  it('keeps categories for the admin and tags for supervisors too', () => {
    expect(can('admin', 'categories:manage')).toBe(true);
    expect(can('supervisor', 'categories:manage')).toBe(false);
    expect(can('supervisor', 'catalog:manage')).toBe(true);
  });
});

describe('splitHighlight', () => {
  it('splits plain and matched parts', () => {
    const text = `Error al ${HIGHLIGHT_START}facturar${HIGHLIGHT_END} el ${HIGHLIGHT_START}pedido${HIGHLIGHT_END}`;
    expect(splitHighlight(text)).toEqual([
      { text: 'Error al ', match: false },
      { text: 'facturar', match: true },
      { text: ' el ', match: false },
      { text: 'pedido', match: true },
    ]);
  });

  it('returns the whole text when nothing matched', () => {
    expect(splitHighlight('sin coincidencias')).toEqual([
      { text: 'sin coincidencias', match: false },
    ]);
  });
});
