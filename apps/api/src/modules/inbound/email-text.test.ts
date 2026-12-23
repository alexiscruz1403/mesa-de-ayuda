import { describe, expect, it } from 'vitest';
import {
  bodyText,
  isAutomatic,
  parseAddress,
  referencedIds,
  senderName,
  stripQuotedText,
  ticketNumberInSubject,
} from './email-text';

describe('parseAddress', () => {
  it('reads names and bare addresses', () => {
    expect(parseAddress('"Pérez, Ana" <Ana@Acme.com>')).toEqual({
      email: 'ana@acme.com',
      name: 'Pérez, Ana',
    });
    expect(parseAddress('ana@acme.com')).toEqual({ email: 'ana@acme.com', name: null });
    expect(parseAddress('nadie')).toBeNull();
    expect(senderName({ email: 'ana.perez@acme.com', name: null })).toBe('ana.perez');
  });
});

describe('bodyText', () => {
  it('prefers the plain text and converts the html otherwise', () => {
    expect(bodyText({ text: 'Hola\r\n\r\n\r\n\r\nchau\u0000', html: '<p>x</p>' })).toBe(
      'Hola\n\nchau',
    );
    const text = bodyText({
      text: null,
      html: '<style>p{}</style><p>No <b>anda</b></p><img src="cid:1"><script>x()</script><p><a href="https://a.com/x">link</a></p>',
    });
    expect(text).toContain('No anda');
    expect(text).toContain('https://a.com/x');
    expect(text).not.toMatch(/cid|x\(\)|p\{\}/);
  });
});

describe('stripQuotedText', () => {
  it.each([
    ['Gmail', 'El lun, 21 dic 2026 a las 10:02, Soporte (<a@b.com>) escribió:\n> Hola'],
    [
      'wrapped',
      'El lun, 21 dic 2026 a las 10:02, Soporte de la empresa\n<a@b.com> escribió:\n> Hola',
    ],
    ['English', 'On Mon, Dec 21, 2026 at 10:02 AM Support <a@b.com> wrote:\n> Hi'],
    ['Outlook', '________________________________\nDe: Soporte <a@b.com>\nHola'],
    ['original', '-----Mensaje original-----\nHola'],
    ['bare quote', '> Hola\n>\n> chau'],
  ])('cuts the quoted message (%s)', (_name, quoted) => {
    expect(stripQuotedText(`Sigue igual.\nGracias\n\n${quoted}`)).toBe('Sigue igual.\nGracias');
  });

  it('keeps answers between the lines and sentences that look like an attribution', () => {
    const inline = '> ¿Qué error ves?\nEl 500\n> ¿Desde cuándo?\nDesde ayer';
    expect(stripQuotedText(inline)).toBe(inline);
    const sentence = 'El técnico me escribió:\nreiniciá el equipo';
    expect(stripQuotedText(sentence)).toBe(sentence);
  });
});

describe('threads and automatic emails', () => {
  it('finds the messages and the ticket it answers', () => {
    expect(referencedIds({ 'in-reply-to': '<b@x>', references: '<a@x> <b@x>' })).toEqual([
      'b@x',
      'a@x',
    ]);
    expect(ticketNumberInSubject('Re: Recibimos tu consulta #1042 · Mesa de ayuda')).toBe(1042);
    expect(ticketNumberInSubject('Problema #1')).toBeNull();
  });

  it.each([
    [{ 'auto-submitted': 'auto-replied' }],
    [{ precedence: 'bulk' }],
    [{ 'list-id': '<news.acme.com>' }],
    [{ 'return-path': '<>' }],
  ])('recognises %o', (headers) => {
    expect(isAutomatic('ana@acme.com', headers as unknown as Record<string, string>)).toBe(true);
  });

  it('lets people through', () => {
    expect(isAutomatic('ana@acme.com', { 'auto-submitted': 'no' })).toBe(false);
    expect(isAutomatic('mailer-daemon@acme.com', {})).toBe(true);
  });
});
