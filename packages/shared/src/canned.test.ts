import { describe, expect, it } from 'vitest';
import { renderCannedResponse } from './canned.js';

const ctx = {
  customer: { fullName: 'Lucía  Fernández', email: 'lucia@example.com', company: { name: 'Acme' } },
  ticket: { number: 1042, subject: 'No puedo entrar' },
  agent: { fullName: 'Diego Pérez' },
};

describe('renderCannedResponse', () => {
  it('fills every known variable', () => {
    const body =
      'Hola {{customer.firstName}} ({{customer.name}}, {{customer.email}}, {{company.name}}): ' +
      'sobre {{ticket.number}} «{{ticket.subject}}». {{agent.name}} / {{ agent.firstName }}';
    expect(renderCannedResponse(body, ctx)).toBe(
      'Hola Lucía (Lucía  Fernández, lucia@example.com, Acme): sobre #1042 «No puedo entrar». ' +
        'Diego Pérez / Diego',
    );
  });

  it('leaves unknown variables and plain braces alone', () => {
    expect(renderCannedResponse('{{foo.bar}} {x} {{customer.firstName}}', ctx)).toBe(
      '{{foo.bar}} {x} Lucía',
    );
  });

  it('renders an empty company when the customer has none', () => {
    const noCompany = { ...ctx, customer: { ...ctx.customer, company: null } };
    expect(renderCannedResponse('[{{company.name}}]', noCompany)).toBe('[]');
  });
});
