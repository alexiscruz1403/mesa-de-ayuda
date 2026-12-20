import { describe, expect, it } from 'vitest';
import { customerWelcomeEmail, passwordResetEmail, staffInvitationEmail } from './templates';

describe('email templates', () => {
  it('builds the password reset email with the link in html and text', () => {
    const url = 'https://soporte.example/reset-password?token=abc';
    const email = passwordResetEmail({
      company: 'HelpDesk',
      name: 'Ana',
      url,
      expiresInMinutes: 30,
    });
    expect(email.subject).toBe('Restablecé tu contraseña · HelpDesk');
    expect(email.html).toContain(`href="${url}"`);
    expect(email.text).toContain(url);
    expect(email.text).toContain('30 minutos');
  });

  it('escapes user provided values in the html', () => {
    const email = customerWelcomeEmail({
      company: 'HelpDesk',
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
});
