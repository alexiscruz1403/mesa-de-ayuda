import type { CannedResponse } from '@helpdesk/shared';
import { describe, expect, it } from 'vitest';
import { filterCanned } from './canned-picker';

const item = (title: string, body: string): CannedResponse => ({
  id: crypto.randomUUID(),
  title,
  body,
  shared: true,
  owner: null,
  updatedAt: new Date().toISOString(),
});

describe('filterCanned', () => {
  const items = [
    item('Saludo', 'Hola {{customer.firstName}}, gracias por escribirnos.'),
    item('Facturación', 'Te enviamos la factura por email.'),
    item('Cierre', 'Si necesitás algo más sobre la facturación, escribinos.'),
  ];

  it('returns everything for an empty query', () => {
    expect(filterCanned(items, '  ')).toHaveLength(3);
  });

  it('ignores accents and case, and lists title matches first', () => {
    expect(filterCanned(items, 'FACTURACION').map((i) => i.title)).toEqual([
      'Facturación',
      'Cierre',
    ]);
  });
});
