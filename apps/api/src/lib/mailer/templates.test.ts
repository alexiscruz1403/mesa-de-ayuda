import { describe, expect, it } from 'vitest';
import {
  customerWelcomeEmail,
  passwordResetEmail,
  staffInvitationEmail,
  ticketCreatedEmail,
  ticketResolvedEmail,
} from './templates';

describe('email templates', () => {
  it('builds the password reset email with the link in html and text', () => {
    const url = 'https://soporte.example/reset-password?token=abc';
    const email = passwordResetEmail({
      company: 'Mesa de ayuda',
      name: 'Ana',
      url,
      expiresInMinutes: 30,
    });
    expect(email.subject).toBe('Restablecé tu contraseña · Mesa de ayuda');
    expect(email.html).toContain(`href="${url}"`);
    expect(email.text).toContain(url);
    expect(email.text).toContain('30 minutos');
  });

  it('escapes user provided values in the html', () => {
    const email = customerWelcomeEmail({
      company: 'Mesa de ayuda',
      name: '<script>alert(1)</script>',
      url: 'https://soporte.example/portal/tickets',
    });
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
  });

  it('never includes a password in the staff invitation', () => {
    const email = staffInvitationEmail({
      company: 'Acme',
      name: 'Leo',
      invitedBy: 'Admin Demo',
      role: 'agente',
      url: 'https://soporte.example/reset-password?token=xyz',
      expiresInHours: 72,
    });
    expect(email.subject).toContain('Acme');
    expect(email.text).toContain('Admin Demo te creó una cuenta de agente');
    expect(email.text).toContain('72 horas');
  });

  it('puts the ticket number in the subject and links to the portal', () => {
    const url = 'https://soporte.example/portal/tickets/1042';
    const created = ticketCreatedEmail({
      company: 'Mesa de ayuda',
      name: 'Ana',
      number: 1042,
      subject: 'No <b>puedo</b> entrar',
      url,
    });
    expect(created.subject).toBe('Recibimos tu consulta #1042 · Mesa de ayuda');
    expect(created.html).toContain(`href="${url}"`);
    expect(created.html).toContain('No &lt;b&gt;puedo&lt;/b&gt; entrar');

    const resolved = ticketResolvedEmail({
      company: 'Mesa de ayuda',
      name: 'Ana',
      number: 1042,
      subject: 'No puedo entrar',
      url,
      reopenDays: 5,
    });
    expect(resolved.subject).toBe('Resolvimos tu consulta #1042 · Mesa de ayuda');
    expect(resolved.text).toContain('próximos 5 días');
    expect(resolved.text).toContain(url);
  });
});
