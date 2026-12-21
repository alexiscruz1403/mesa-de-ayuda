import { notificationSchema } from '@helpdesk/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTeam, createTicket, db, resetDb, signedIn, testApp } from './helpers';

const app = testApp();
const api = '/api/v1';

beforeEach(resetDb);
afterAll(async () => {
  await db.$disconnect();
});

const list = (auth: string, query = '') =>
  request(app).get(`${api}/notifications${query}`).set('Authorization', auth).expect(200);

describe('notifications (RF-49)', () => {
  it('tells an agent a supervisor assigned them a ticket, but not when they take it', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const agent = await signedIn(app, 'agent');
    const customer = await signedIn(app, 'customer');
    const team = await createTeam([agent.id]);
    const ticket = await createTicket({ customerId: customer.id, teamId: team.id });

    await request(app)
      .post(`${api}/tickets/${ticket.number}/assign`)
      .set('Authorization', supervisor.auth)
      .send({ assigneeId: agent.id })
      .expect(200);
    const res = await list(agent.auth);
    expect(res.body.data).toHaveLength(1);
    expect(notificationSchema.parse(res.body.data[0])).toMatchObject({
      type: 'ticket_assigned',
      ticket: { number: ticket.number },
      readAt: null,
    });

    const other = await createTicket({ customerId: customer.id, teamId: team.id });
    await request(app)
      .post(`${api}/tickets/${other.number}/assign`)
      .set('Authorization', agent.auth)
      .send({ assigneeId: agent.id })
      .expect(200);
    expect((await list(agent.auth)).body.data).toHaveLength(1);
  });

  it('tells the assignee when the customer writes, and nobody about internal notes', async () => {
    const agent = await signedIn(app, 'agent');
    const customer = await signedIn(app, 'customer');
    const team = await createTeam([agent.id]);
    const ticket = await createTicket({
      customerId: customer.id,
      teamId: team.id,
      assigneeId: agent.id,
      status: 'open',
    });
    await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', customer.auth)
      .send({ body: 'Les mando el comprobante' })
      .expect(201);
    await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', agent.auth)
      .send({ body: 'Nota', isInternal: true })
      .expect(201);
    const res = await list(agent.auth);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      type: 'new_message',
      data: { preview: 'Les mando el comprobante' },
    });
  });

  it('marks one or all as read, only for their owner', async () => {
    const agent = await signedIn(app, 'agent');
    const other = await signedIn(app, 'agent');
    const notes = await Promise.all(
      [1, 2].map(() => db.notification.create({ data: { userId: agent.id, type: 'new_message' } })),
    );
    const count = () =>
      request(app)
        .get(`${api}/notifications/unread-count`)
        .set('Authorization', agent.auth)
        .expect(200);
    expect((await count()).body.count).toBe(2);

    const denied = await request(app)
      .post(`${api}/notifications/${notes[0]!.id}/read`)
      .set('Authorization', other.auth);
    expect(denied.status).toBe(404);

    await request(app)
      .post(`${api}/notifications/${notes[0]!.id}/read`)
      .set('Authorization', agent.auth)
      .expect(200);
    expect((await count()).body.count).toBe(1);
    expect((await list(agent.auth, '?unread=true')).body.data).toHaveLength(1);

    await request(app)
      .post(`${api}/notifications/read-all`)
      .set('Authorization', agent.auth)
      .expect(200);
    expect((await count()).body.count).toBe(0);
  });

  it('is staff only', async () => {
    const customer = await signedIn(app, 'customer');
    const res = await request(app).get(`${api}/notifications`).set('Authorization', customer.auth);
    expect(res.status).toBe(403);
  });
});
