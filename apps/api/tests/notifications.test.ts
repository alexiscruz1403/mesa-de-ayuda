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

  const send = (auth: string, number: number, body: Record<string, unknown>) =>
    request(app)
      .post(`${api}/tickets/${number}/messages`)
      .set('Authorization', auth)
      .send(body)
      .expect(201);
  const types = async (auth: string) =>
    ((await list(auth)).body.data as { type: string }[]).map((n) => n.type);

  it('sends an unassigned customer reply to the team, and without a team to triage', async () => {
    const agent = await signedIn(app, 'agent');
    const outsider = await signedIn(app, 'agent');
    const supervisor = await signedIn(app, 'supervisor');
    const admin = await signedIn(app, 'admin');
    const customer = await signedIn(app, 'customer');
    const team = await createTeam([agent.id]);

    const teamTicket = await createTicket({ customerId: customer.id, teamId: team.id });
    await send(customer.auth, teamTicket.number, { body: '¿Alguien lo mira?' });
    expect(await types(agent.auth)).toEqual(['new_message']);
    expect(await types(outsider.auth)).toEqual([]);
    expect(await types(supervisor.auth)).toEqual([]);

    const triageTicket = await createTicket({ customerId: customer.id });
    await send(customer.auth, triageTicket.number, { body: 'Hola' });
    expect(await types(supervisor.auth)).toEqual(['new_message']);
    expect(await types(admin.auth)).toEqual(['new_message']);
    expect(await types(agent.auth)).toEqual(['new_message']);
  });

  it('tells triage when a customer opens a ticket from the portal', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const agent = await signedIn(app, 'agent');
    const customer = await signedIn(app, 'customer');
    await request(app)
      .post(`${api}/tickets`)
      .set('Authorization', customer.auth)
      .send({ subject: 'No me llega el email', description: 'Desde ayer no recibo nada.' })
      .expect(201);
    const res = await list(supervisor.auth);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      type: 'new_ticket',
      data: { by: expect.any(String) },
    });
    expect(await types(agent.auth)).toEqual([]);
  });

  it("tells the assignee about another staff member's note, never the author", async () => {
    const agent = await signedIn(app, 'agent');
    const supervisor = await signedIn(app, 'supervisor');
    const customer = await signedIn(app, 'customer');
    const team = await createTeam([agent.id]);
    const ticket = await createTicket({
      customerId: customer.id,
      teamId: team.id,
      assigneeId: agent.id,
      status: 'open',
    });
    await send(supervisor.auth, ticket.number, { body: 'Revisá el log', isInternal: true });
    const res = await list(agent.auth);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ type: 'new_message', data: { isInternal: true } });
    expect(await types(supervisor.auth)).toEqual([]);
  });

  it('tells the assignee when the customer resolves, and a reopening reply notifies once', async () => {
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
      .post(`${api}/tickets/${ticket.number}/status`)
      .set('Authorization', customer.auth)
      .send({ status: 'resolved' })
      .expect(200);
    const res = await list(agent.auth);
    expect(res.body.data[0]).toMatchObject({
      type: 'ticket_status',
      data: { from: 'open', to: 'resolved' },
    });

    await send(customer.auth, ticket.number, { body: 'Volvió a pasar' });
    expect(await types(agent.auth)).toEqual(['new_message', 'ticket_status']);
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
