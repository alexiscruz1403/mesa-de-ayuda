import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTeam, createTicket, db, resetDb, signedIn, testApp } from './helpers';

const app = testApp();
const api = '/api/v1';

beforeEach(async () => {
  await resetDb();
  app.mailer.sent.length = 0;
});
afterAll(async () => {
  await db.$disconnect();
});

const emailOf = async (customerId: string) =>
  (await db.customer.findUniqueOrThrow({ where: { id: customerId } })).email;

async function scenario() {
  const customer = await signedIn(app, 'customer');
  const agent = await signedIn(app, 'agent');
  const team = await createTeam([agent.id]);
  const ticket = await createTicket({
    customerId: customer.id,
    teamId: team.id,
    assigneeId: agent.id,
    status: 'open',
  });
  return { customer, agent, ticket, to: await emailOf(customer.id) };
}

describe('transactional ticket emails (RF-50)', () => {
  it('tells the customer their ticket was received', async () => {
    const customer = await signedIn(app, 'customer');
    const res = await request(app)
      .post(`${api}/tickets`)
      .set('Authorization', customer.auth)
      .send({ subject: 'Me cobraron dos veces', description: 'Aparece el cargo duplicado.' })
      .expect(201);

    const email = app.mailer.lastTo(await emailOf(customer.id));
    expect(email?.subject).toContain(`Recibimos tu consulta #${res.body.number}`);
    expect(email?.text).toContain('Me cobraron dos veces');
    expect(email?.text).toContain(`http://localhost:3002/portal/tickets/${res.body.number}`);
  });

  it('does not email replies: they go to the portal and the in-app notifications', async () => {
    const { agent, ticket } = await scenario();
    await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', agent.auth)
      .send({ body: '¿Podés mandarnos una captura?' })
      .expect(201);
    expect(app.mailer.sent).toHaveLength(0);
  });

  it('emails once per resolution, also when a reply resolves the ticket', async () => {
    const { agent, customer, ticket, to } = await scenario();
    await request(app)
      .post(`${api}/tickets/${ticket.number}/status`)
      .set('Authorization', agent.auth)
      .send({ status: 'resolved' })
      .expect(200);
    expect(app.mailer.sent).toHaveLength(1);
    expect(app.mailer.lastTo(to)?.subject).toContain(`Resolvimos tu consulta #${ticket.number}`);
    expect(app.mailer.lastTo(to)?.text).toContain('7 días');

    // The customer reopens it by answering (no email), the agent resolves it with a reply.
    await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', customer.auth)
      .send({ body: 'Volvió a pasar' })
      .expect(201);
    await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', agent.auth)
      .send({ body: 'Listo, ya quedó corregido.', status: 'resolved' })
      .expect(201);
    expect(app.mailer.sent).toHaveLength(2);
  });

  it('does not email the customer who resolved the ticket themselves', async () => {
    const { customer, ticket } = await scenario();
    await request(app)
      .post(`${api}/tickets/${ticket.number}/status`)
      .set('Authorization', customer.auth)
      .send({ status: 'resolved' })
      .expect(200);
    expect(app.mailer.sent).toHaveLength(0);
  });
});
