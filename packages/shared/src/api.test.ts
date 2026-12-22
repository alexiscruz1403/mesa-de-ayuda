import { describe, expect, it } from 'vitest';
import { apiErrorSchema, healthResponseSchema } from './api.js';
import { roles, ticketStatusSchema } from './enums.js';

describe('apiErrorSchema', () => {
  it('accepts the uniform error body', () => {
    const body = {
      error: { code: 'TICKET_NOT_FOUND', message: 'Ticket no encontrado', details: [] },
    };
    expect(apiErrorSchema.parse(body)).toEqual(body);
  });

  it('rejects a body without code', () => {
    expect(apiErrorSchema.safeParse({ error: { message: 'x', details: [] } }).success).toBe(false);
  });
});

describe('healthResponseSchema', () => {
  it('accepts a healthy response', () => {
    const result = healthResponseSchema.safeParse({
      status: 'ok',
      db: 'up',
      cache: 'ok',
      uptime: 12.5,
      version: '0.0.0',
      timestamp: new Date().toISOString(),
    });
    expect(result.success).toBe(true);
  });
});

describe('enums', () => {
  it('match the Postgres ticket_status enum', () => {
    expect(ticketStatusSchema.options).toEqual([
      'new',
      'open',
      'pending',
      'on_hold',
      'resolved',
      'closed',
    ]);
  });

  it('include the customer among the roles', () => {
    expect(roles).toContain('customer');
  });
});
