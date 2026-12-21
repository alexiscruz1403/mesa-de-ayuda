import { HIGHLIGHT_END, HIGHLIGHT_START, ticketDetailSchema } from '@helpdesk/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createCustomer,
  createTeam,
  createTicket,
  db,
  resetDb,
  signedIn,
  testApp,
} from './helpers';

const app = testApp();
const api = '/api/v1';

beforeEach(resetDb);
afterAll(async () => {
  await db.$disconnect();
});

describe('Merging duplicates (RF-18)', () => {
  it('closes the duplicate into the target, copies tags and records both sides', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const customer = await signedIn(app, 'customer');
    const source = await createTicket({ customerId: customer.id, status: 'open' });
    const target = await createTicket({ customerId: customer.id, status: 'open' });
    const tag = await db.tag.create({ data: { name: 'bug' } });
    await db.ticketTag.create({ data: { ticketId: source.id, tagId: tag.id } });

    const res = await request(app)
      .post(`${api}/tickets/${source.number}/merge`)
      .set('Authorization', supervisor.auth)
      .send({ targetNumber: target.number })
      .expect(200);
    const merged = ticketDetailSchema.parse(res.body);
    expect(merged).toMatchObject({
      status: 'closed',
      mergedInto: { number: target.number, subject: target.subject },
    });

    const after = await request(app)
      .get(`${api}/tickets/${target.number}`)
      .set('Authorization', supervisor.auth)
      .expect(200);
    expect(after.body.tags.map((t: { name: string }) => t.name)).toEqual(['bug']);

    // The customer sees both events in their timelines.
    const timeline = await request(app)
      .get(`${api}/tickets/${source.number}/timeline`)
      .set('Authorization', customer.auth)
      .expect(200);
    expect(timeline.body.map((i: { type?: string }) => i.type)).toContain('merged_into');
    const targetTimeline = await request(app)
      .get(`${api}/tickets/${target.number}/timeline`)
      .set('Authorization', customer.auth)
      .expect(200);
    expect(targetTimeline.body).toEqual([
      expect.objectContaining({
        type: 'merged_from',
        data: { from: { id: source.id, number: source.number, subject: source.subject } },
      }),
    ]);

    // A merged ticket is closed for good: no reopening, no second merge.
    await request(app)
      .post(`${api}/tickets/${source.number}/status`)
      .set('Authorization', supervisor.auth)
      .send({ status: 'open' })
      .expect(409);
    const again = await request(app)
      .post(`${api}/tickets/${source.number}/merge`)
      .set('Authorization', supervisor.auth)
      .send({ targetNumber: target.number })
      .expect(409);
    expect(again.body.error.code).toBe('MERGE_CLOSED');
  });

  it('refuses other customers, the same ticket and agents', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const agent = await signedIn(app, 'agent');
    const a = await createCustomer();
    const b = await createCustomer();
    const mine = await createTicket({ customerId: a.id, status: 'open' });
    const theirs = await createTicket({ customerId: b.id, status: 'open' });

    const other = await request(app)
      .post(`${api}/tickets/${mine.number}/merge`)
      .set('Authorization', supervisor.auth)
      .send({ targetNumber: theirs.number })
      .expect(409);
    expect(other.body.error.code).toBe('MERGE_DIFFERENT_CUSTOMER');
    await request(app)
      .post(`${api}/tickets/${mine.number}/merge`)
      .set('Authorization', supervisor.auth)
      .send({ targetNumber: mine.number })
      .expect(400);
    await request(app)
      .post(`${api}/tickets/${mine.number}/merge`)
      .set('Authorization', supervisor.auth)
      .send({ targetNumber: 999999 })
      .expect(400);
    await request(app)
      .post(`${api}/tickets/${mine.number}/merge`)
      .set('Authorization', agent.auth)
      .send({ targetNumber: theirs.number })
      .expect(403);
  });
});

describe('CSAT (RF-47)', () => {
  it('lets the customer rate a resolved ticket once and tells the assignee', async () => {
    const agent = await signedIn(app, 'agent');
    const customer = await signedIn(app, 'customer');
    const ticket = await createTicket({
      customerId: customer.id,
      status: 'resolved',
      assigneeId: agent.id,
      resolvedAt: new Date(),
    });
    const rate = (auth: string, body: Record<string, unknown>) =>
      request(app)
        .post(`${api}/tickets/${ticket.number}/csat`)
        .set('Authorization', auth)
        .send(body);

    await rate(customer.auth, { rating: 6 }).expect(400);
    const res = await rate(customer.auth, { rating: 5, comment: 'Excelente' }).expect(201);
    expect(res.body.csat).toMatchObject({ rating: 5, comment: 'Excelente' });

    const twice = await rate(customer.auth, { rating: 1 }).expect(409);
    expect(twice.body.error.code).toBe('CSAT_ALREADY_RATED');

    const notification = await db.notification.findFirst({
      where: { userId: agent.id, type: 'csat_received' },
    });
    expect(notification?.data).toMatchObject({ rating: 5, preview: 'Excelente' });

    // Staff cannot rate, and other customers do not even see the ticket.
    await rate(agent.auth, { rating: 3 }).expect(403);
    const stranger = await signedIn(app, 'customer');
    await rate(stranger.auth, { rating: 3 }).expect(404);
  });

  it('waits until the ticket is resolved', async () => {
    const customer = await signedIn(app, 'customer');
    const ticket = await createTicket({ customerId: customer.id, status: 'open' });
    const res = await request(app)
      .post(`${api}/tickets/${ticket.number}/csat`)
      .set('Authorization', customer.auth)
      .send({ rating: 4 })
      .expect(409);
    expect(res.body.error.code).toBe('CSAT_NOT_AVAILABLE');
  });
});

describe('Full-text search (RNF-08)', () => {
  it('finds words without accents or with another ending, and highlights them', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const customer = await createCustomer({ fullName: 'Ana Gómez' });
    const invoice = await createTicket({
      customerId: customer.id,
      subject: 'Error en la facturación de diciembre',
    });
    await createTicket({ customerId: customer.id, subject: 'No puedo iniciar sesión' });

    const search = (q: string) =>
      request(app)
        .get(`${api}/tickets`)
        .query({ q })
        .set('Authorization', supervisor.auth)
        .expect(200);

    for (const q of ['facturacion', 'facturación', 'FACTURACIÓN diciembre']) {
      const res = await search(q);
      expect(res.body.data.map((t: { number: number }) => t.number)).toEqual([invoice.number]);
      expect(res.body.data[0].highlight.subject).toContain(
        `${HIGHLIGHT_START}facturación${HIGHLIGHT_END}`,
      );
    }

    // Words of the description match too, with a highlighted fragment.
    const byDescription = await search('contrasena');
    expect(byDescription.body.data).toHaveLength(2);
    expect(byDescription.body.data[0].highlight.snippet).toContain(
      `${HIGHLIGHT_START}contraseña${HIGHLIGHT_END}`,
    );

    // The customer's name still works (without highlight) and so does the number.
    const byName = await search('Gómez');
    expect(byName.body.data).toHaveLength(2);
    const byNumber = await search(`#${invoice.number}`);
    expect(byNumber.body.data.map((t: { number: number }) => t.number)).toEqual([invoice.number]);
    expect(byNumber.body.data[0].highlight).toBeUndefined();
  });

  it('keeps the scope of an agent', async () => {
    const agent = await signedIn(app, 'agent');
    const team = await createTeam([agent.id]);
    const customer = await createCustomer();
    const visible = await createTicket({
      customerId: customer.id,
      teamId: team.id,
      subject: 'Falla la integración',
    });
    await createTicket({ customerId: customer.id, subject: 'Falla la integración de otro' });
    const res = await request(app)
      .get(`${api}/tickets`)
      .query({ q: 'integracion' })
      .set('Authorization', agent.auth)
      .expect(200);
    expect(res.body.data.map((t: { number: number }) => t.number)).toEqual([visible.number]);
  });
});
