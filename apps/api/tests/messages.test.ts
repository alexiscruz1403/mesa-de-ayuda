import { messageSchema, ticketReadsSchema, timelineItemSchema } from '@helpdesk/shared';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createStaff,
  createTeam,
  createTicket,
  db,
  login,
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

/** A customer with a ticket in a team where `agent` works. */
async function scenario(status: 'new' | 'open' | 'pending' | 'resolved' | 'closed' = 'new') {
  const customer = await signedIn(app, 'customer');
  const agent = await signedIn(app, 'agent');
  const team = await createTeam([agent.id]);
  const ticket = await createTicket({
    customerId: customer.id,
    teamId: team.id,
    assigneeId: agent.id,
    status,
    resolvedAt: status === 'resolved' ? new Date() : null,
  });
  return { customer, agent, team, ticket };
}

const send = (auth: string, number: number, body: object) =>
  request(app).post(`${api}/tickets/${number}/messages`).set('Authorization', auth).send(body);

describe('sending messages', () => {
  it('lets the customer and the agent talk and keeps them in order', async () => {
    const { customer, agent, ticket } = await scenario('open');
    const first = await send(customer.auth, ticket.number, { body: 'Hola, sigo sin poder entrar' });
    expect(first.status).toBe(201);
    expect(messageSchema.parse(first.body)).toMatchObject({
      author: { type: 'customer', id: customer.id },
      isInternal: false,
      attachments: [],
    });
    await send(agent.auth, ticket.number, { body: 'Ya lo reviso' }).expect(201);

    const list = await request(app)
      .get(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', agent.auth)
      .expect(200);
    expect(list.body.map((m: { body: string }) => m.body)).toEqual([
      'Hola, sigo sin poder entrar',
      'Ya lo reviso',
    ]);

    const row = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(row.lastCustomerMessageAt).not.toBeNull();
    expect(row.lastAgentMessageAt).not.toBeNull();
  });

  it('rejects an empty message', async () => {
    const { customer, ticket } = await scenario();
    const res = await send(customer.auth, ticket.number, { body: '  ' });
    expect(res.status).toBe(400);
  });

  it('answers 404 to people outside the ticket scope (RNF-03)', async () => {
    const { ticket } = await scenario();
    const stranger = await signedIn(app, 'customer');
    const otherAgent = await signedIn(app, 'agent');
    expect((await send(stranger.auth, ticket.number, { body: 'Hola' })).status).toBe(404);
    expect((await send(otherAgent.auth, ticket.number, { body: 'Hola' })).status).toBe(404);
    const read = await request(app)
      .get(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', stranger.auth);
    expect(read.status).toBe(404);
  });

  it('refuses messages on closed tickets', async () => {
    const { customer, ticket } = await scenario('closed');
    const res = await send(customer.auth, ticket.number, { body: 'Hola de nuevo' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('TICKET_CLOSED');
  });
});

describe('internal notes (RF-22)', () => {
  it('stays out of the customer view and cannot be written by customers', async () => {
    const { customer, agent, ticket } = await scenario('open');
    await send(agent.auth, ticket.number, {
      body: 'El cliente ya llamó dos veces',
      isInternal: true,
    }).expect(201);
    await send(agent.auth, ticket.number, { body: 'Hola, ¿cómo te ayudo?' }).expect(201);

    const forbidden = await send(customer.auth, ticket.number, { body: 'x', isInternal: true });
    expect(forbidden.status).toBe(403);

    const asCustomer = await request(app)
      .get(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', customer.auth)
      .expect(200);
    expect(asCustomer.body).toHaveLength(1);
    expect(asCustomer.body[0].isInternal).toBe(false);

    const timeline = await request(app)
      .get(`${api}/tickets/${ticket.number}/timeline`)
      .set('Authorization', customer.auth)
      .expect(200);
    const items = timelineItemSchema.array().parse(timeline.body);
    expect(items.filter((i) => i.kind === 'message')).toHaveLength(1);

    const staffTimeline = await request(app)
      .get(`${api}/tickets/${ticket.number}/timeline`)
      .set('Authorization', agent.auth)
      .expect(200);
    expect(staffTimeline.body.filter((i: { kind: string }) => i.kind === 'message')).toHaveLength(
      2,
    );
  });

  it('does not count as the first response', async () => {
    const { agent, ticket } = await scenario('new');
    await send(agent.auth, ticket.number, { body: 'Nota', isInternal: true }).expect(201);
    const row = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(row.firstRespondedAt).toBeNull();
    expect(row.status).toBe('new');
  });
});

describe('status moves on reply', () => {
  it('opens a new ticket on the first public staff reply and records the first response', async () => {
    const { agent, ticket } = await scenario('new');
    await send(agent.auth, ticket.number, { body: 'Hola, lo vemos' }).expect(201);
    const row = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(row.status).toBe('open');
    expect(row.firstRespondedAt).not.toBeNull();
    const events = await db.ticketEvent.findMany({ where: { ticketId: ticket.id } });
    expect(events.map((e) => e.type)).toEqual(['status_changed']);
  });

  it('applies the status chosen in the composer ("Al enviar: Esperando al cliente")', async () => {
    const { agent, customer, ticket } = await scenario('open');
    await send(agent.auth, ticket.number, {
      body: '¿Probaste de nuevo?',
      status: 'pending',
    }).expect(201);
    expect((await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe(
      'pending',
    );
    const denied = await send(customer.auth, ticket.number, { body: 'x', status: 'resolved' });
    expect(denied.status).toBe(403);
  });

  it('moves a pending ticket back to open when the customer answers', async () => {
    const { customer, ticket } = await scenario('pending');
    await send(customer.auth, ticket.number, { body: 'Sí, probé y sigue igual' }).expect(201);
    expect((await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe('open');
  });

  it('reopens a resolved ticket within the window, and refuses after it', async () => {
    const { customer, ticket } = await scenario('resolved');
    await send(customer.auth, ticket.number, { body: 'Volvió a pasar' }).expect(201);
    const row = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(row.status).toBe('open');
    expect(row.resolvedAt).toBeNull();

    await db.ticket.update({
      where: { id: ticket.id },
      data: { status: 'resolved', resolvedAt: new Date(Date.now() - 30 * 86_400_000) },
    });
    const late = await send(customer.auth, ticket.number, { body: 'Otra vez' });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('REOPEN_WINDOW_EXPIRED');
  });
});

describe('recovering and editing', () => {
  it('returns only the messages after a given one (reconnect)', async () => {
    const { customer, agent, ticket } = await scenario('open');
    const a = await send(customer.auth, ticket.number, { body: 'uno' }).expect(201);
    await send(agent.auth, ticket.number, { body: 'dos' }).expect(201);
    await send(customer.auth, ticket.number, { body: 'tres' }).expect(201);
    const res = await request(app)
      .get(`${api}/tickets/${ticket.number}/messages?after=${a.body.id}`)
      .set('Authorization', customer.auth)
      .expect(200);
    expect(res.body.map((m: { body: string }) => m.body)).toEqual(['dos', 'tres']);
  });

  it('lets the author edit within 5 minutes only', async () => {
    const { customer, agent, ticket } = await scenario('open');
    const sent = await send(customer.auth, ticket.number, { body: 'Hloa' }).expect(201);
    const edited = await request(app)
      .patch(`${api}/messages/${sent.body.id}`)
      .set('Authorization', customer.auth)
      .send({ body: 'Hola' })
      .expect(200);
    expect(edited.body.body).toBe('Hola');
    expect(edited.body.editedAt).not.toBeNull();

    const other = await request(app)
      .patch(`${api}/messages/${sent.body.id}`)
      .set('Authorization', agent.auth)
      .send({ body: 'No' });
    expect(other.status).toBe(403);

    await db.message.update({
      where: { id: sent.body.id },
      data: { createdAt: new Date(Date.now() - 6 * 60_000) },
    });
    const late = await request(app)
      .patch(`${api}/messages/${sent.body.id}`)
      .set('Authorization', customer.auth)
      .send({ body: 'Hola!' });
    expect(late.status).toBe(409);
  });
});

describe('read receipts (RF-21)', () => {
  it('remembers the last message each side read, moving only forward', async () => {
    const { customer, agent, ticket } = await scenario('open');
    const first = await send(customer.auth, ticket.number, { body: 'uno' }).expect(201);
    const second = await send(customer.auth, ticket.number, { body: 'dos' }).expect(201);

    const read = (messageId: string) =>
      request(app)
        .post(`${api}/tickets/${ticket.number}/read`)
        .set('Authorization', agent.auth)
        .send({ messageId })
        .expect(200);
    await read(second.body.id);
    await read(first.body.id);

    const reads = await request(app)
      .get(`${api}/tickets/${ticket.number}/reads`)
      .set('Authorization', customer.auth)
      .expect(200);
    const parsed = ticketReadsSchema.parse(reads.body);
    expect(parsed.staff?.messageId).toBe(second.body.id);
    expect(parsed.customer).toBeNull();
  });

  it('does not let customers mark internal notes', async () => {
    const { customer, agent, ticket } = await scenario('open');
    const note = await send(agent.auth, ticket.number, { body: 'interna', isInternal: true });
    const res = await request(app)
      .post(`${api}/tickets/${ticket.number}/read`)
      .set('Authorization', customer.auth)
      .send({ messageId: note.body.id });
    expect(res.status).toBe(404);
  });
});

describe('sending the same message again', () => {
  const eventsOf = (ticketId: string) => db.ticketEvent.count({ where: { ticketId } });

  it('answers the saved message without repeating its effects', async () => {
    const { agent, ticket } = await scenario('new');
    const body = { id: randomUUID(), body: 'Lo escribí sin conexión' };
    const first = await send(agent.auth, ticket.number, body).expect(201);
    expect(first.body.id).toBe(body.id);
    const events = await eventsOf(ticket.id);

    const again = await send(agent.auth, ticket.number, body).expect(201);
    expect(again.body).toEqual(first.body);
    expect(await db.message.count({ where: { ticketId: ticket.id } })).toBe(1);
    expect(await eventsOf(ticket.id)).toBe(events);
  });

  it('saves one when both arrive at once', async () => {
    const { customer, ticket } = await scenario('open');
    const body = { id: randomUUID(), body: 'Dos veces a la vez' };
    const answers = await Promise.all(
      Array.from({ length: 4 }, () => send(customer.auth, ticket.number, body)),
    );
    expect(answers.map((a) => a.status)).toEqual([201, 201, 201, 201]);
    expect(await db.message.count({ where: { ticketId: ticket.id } })).toBe(1);
  });

  it('answers it even if the ticket closed in between, and rejects a new one', async () => {
    const { customer, ticket } = await scenario('open');
    const body = { id: randomUUID(), body: 'Llegó antes del cierre' };
    await send(customer.auth, ticket.number, body).expect(201);
    await db.ticket.update({ where: { id: ticket.id }, data: { status: 'closed' } });
    await send(customer.auth, ticket.number, body).expect(201);
    const late = await send(customer.auth, ticket.number, { id: randomUUID(), body: 'Tarde' });
    expect(late.body.error.code).toBe('TICKET_CLOSED');
  });

  it('does not answer a message of someone else', async () => {
    const { customer, agent, ticket } = await scenario('open');
    const body = { id: randomUUID(), body: 'interna', isInternal: true };
    await send(agent.auth, ticket.number, body).expect(201);
    const res = await send(customer.auth, ticket.number, { id: body.id, body: 'Hola' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ID_IN_USE');
  });
});

describe('GET /users/me', () => {
  it('returns the signed-in staff member with their presence', async () => {
    const user = await createStaff('agent');
    const { token } = await login(app, user.email, 'staff');
    const res = await request(app)
      .get(`${api}/users/me`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body).toMatchObject({ id: user.id, presence: 'offline' });
  });
});
