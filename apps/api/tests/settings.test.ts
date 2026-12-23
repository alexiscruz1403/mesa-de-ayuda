import { generalSettingsSchema } from '@helpdesk/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../src/lib/event-bus';
import { runAutoClose } from '../src/modules/tickets/auto-close.job';
import { createCustomer, createTicket, db, resetDb, signedIn, testApp } from './helpers';

const bus = new EventBus();
const app = testApp({ bus });
const api = '/api/v1';
const DAY = 24 * 60 * 60 * 1000;

beforeEach(resetDb);
afterAll(async () => {
  await db.$disconnect();
});

describe('General settings (RF-52)', () => {
  it('returns the defaults and saves partial changes, admin only', async () => {
    const admin = await signedIn(app, 'admin');
    const supervisor = await signedIn(app, 'supervisor');
    const initial = await request(app)
      .get(`${api}/settings/general`)
      .set('Authorization', admin.auth)
      .expect(200);
    expect(generalSettingsSchema.parse(initial.body)).toEqual({
      companyName: 'Mesa de ayuda',
      autoCloseDays: 7,
      reopenWindowDays: 7,
      autoEscalateUrgent: true,
      widgetEnabled: true,
      aiClassification: true,
      aiSuggestions: true,
    });

    await request(app)
      .patch(`${api}/settings`)
      .set('Authorization', supervisor.auth)
      .send({ companyName: 'Acme' })
      .expect(403);
    const saved = await request(app)
      .patch(`${api}/settings`)
      .set('Authorization', admin.auth)
      .send({ companyName: 'Acme Soporte', autoCloseDays: 10 })
      .expect(200);
    expect(saved.body).toMatchObject({ companyName: 'Acme Soporte', autoCloseDays: 10 });
    const pub = await request(app).get(`${api}/settings`).expect(200);
    expect(pub.body.companyName).toBe('Acme Soporte');
  });

  it('checks the reopen window against the saved auto-close days', async () => {
    const admin = await signedIn(app, 'admin');
    const res = await request(app)
      .patch(`${api}/settings`)
      .set('Authorization', admin.auth)
      .send({ reopenWindowDays: 9 })
      .expect(400);
    expect(res.body.error.details[0].path).toBe('reopenWindowDays');
    // With auto-close off, any window is fine.
    await request(app)
      .patch(`${api}/settings`)
      .set('Authorization', admin.auth)
      .send({ autoCloseDays: 0, reopenWindowDays: 30 })
      .expect(200);
  });
});

describe('Auto-close job (RF-17)', () => {
  it('closes resolved tickets after the configured days, once', async () => {
    const customer = await createCustomer();
    const old = await createTicket({
      customerId: customer.id,
      status: 'resolved',
      resolvedAt: new Date(Date.now() - 8 * DAY),
    });
    const recent = await createTicket({
      customerId: customer.id,
      status: 'resolved',
      resolvedAt: new Date(Date.now() - 2 * DAY),
    });
    const open = await createTicket({ customerId: customer.id, status: 'open' });

    const updates: number[] = [];
    bus.on('ticket.updated', ({ ticket }) => updates.push(ticket.number));
    expect(await runAutoClose(db, bus)).toBe(1);
    expect(await runAutoClose(db, bus)).toBe(0);
    expect(updates).toEqual([old.number]);

    const rows = await db.ticket.findMany({
      where: { id: { in: [old.id, recent.id, open.id] } },
      select: { id: true, status: true, closedAt: true },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(old.id)).toMatchObject({ status: 'closed', closedAt: expect.any(Date) });
    expect(byId.get(recent.id)!.status).toBe('resolved');
    expect(byId.get(open.id)!.status).toBe('open');
    const events = await db.ticketEvent.findMany({ where: { ticketId: old.id } });
    expect(events).toEqual([
      expect.objectContaining({ type: 'auto_closed', actorType: 'system', data: { days: 7 } }),
    ]);
  });

  it('does nothing when auto-close is off', async () => {
    const customer = await createCustomer();
    await createTicket({
      customerId: customer.id,
      status: 'resolved',
      resolvedAt: new Date(Date.now() - 60 * DAY),
    });
    await db.setting.create({ data: { key: 'auto_close_days', value: 0 } });
    expect(await runAutoClose(db, bus)).toBe(0);
  });
});
