import { type AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import type { ClientToServerEvents, ServerToClientEvents, SocketAck } from '@helpdesk/shared';
import pino from 'pino';
import { type Socket, io as connect } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env';
import { EventBus } from '../src/lib/event-bus';
import { createRealtime } from '../src/realtime/socket';
import { createTeam, createTicket, db, resetDb, signedIn, testApp } from './helpers';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const env = parseEnv(process.env);
const bus = new EventBus();
const app = testApp({ bus });
const server = createServer(app);
const realtime = createRealtime({
  httpServer: server,
  db,
  bus,
  logger: pino({ level: 'silent' }),
  tokens: env,
  origins: 'http://localhost:3002',
  offlineDelayMs: 50,
});
let url = '';
const clients: Client[] = [];
const api = '/api/v1';

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  url = `http://localhost:${(server.address() as AddressInfo).port}`;
});
beforeEach(resetDb);
afterEach(() => {
  for (const client of clients.splice(0)) client.disconnect();
});
afterAll(async () => {
  await realtime.close();
  await db.$disconnect();
});

const tokenOf = (auth: string) => auth.replace(/^Bearer /, '');

/** Connects and waits until the server accepted the socket. */
function open(auth: string): Promise<Client> {
  const client: Client = connect(url, {
    auth: { token: tokenOf(auth) },
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
  clients.push(client);
  return new Promise((resolve, reject) => {
    client.once('connect', () => resolve(client));
    client.once('connect_error', reject);
  });
}

const join = (client: Client, ticketId: string) =>
  new Promise<SocketAck>((resolve) => client.emit('ticket:join', { ticketId }, resolve));

/** Resolves with the next event, or with null after `ms`. */
function next<E extends keyof ServerToClientEvents>(client: Client, event: E, ms = 800) {
  return new Promise<Parameters<ServerToClientEvents[E]>[0] | null>((resolve) => {
    const timer = setTimeout(() => {
      client.off(event, handler as never);
      resolve(null);
    }, ms);
    const handler = (payload: Parameters<ServerToClientEvents[E]>[0]) => {
      clearTimeout(timer);
      resolve(payload);
    };
    client.once(event, handler as never);
  });
}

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
  return { customer, agent, team, ticket };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Socket.IO (SPEC §5.4)', () => {
  it('rejects a socket without a valid token', async () => {
    await expect(open('Bearer nope')).rejects.toThrow();
  });

  it('only lets people with access join a ticket room', async () => {
    const { ticket } = await scenario();
    const stranger = await signedIn(app, 'customer');
    const otherAgent = await signedIn(app, 'agent');
    expect(await join(await open(stranger.auth), ticket.id)).toEqual({
      ok: false,
      code: 'TICKET_NOT_FOUND',
    });
    expect((await join(await open(otherAgent.auth), ticket.id)).ok).toBe(false);
  });

  it('broadcasts REST messages to both sides, internal notes only to staff', async () => {
    const { customer, agent, ticket } = await scenario();
    const customerSocket = await open(customer.auth);
    const agentSocket = await open(agent.auth);
    expect(await join(customerSocket, ticket.id)).toEqual({ ok: true });
    expect(await join(agentSocket, ticket.id)).toEqual({ ok: true });

    const toAgent = next(agentSocket, 'message:new');
    const toCustomer = next(customerSocket, 'message:new');
    await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', customer.auth)
      .send({ body: 'Hola' })
      .expect(201);
    expect((await toAgent)?.message.body).toBe('Hola');
    expect((await toCustomer)?.message.body).toBe('Hola');

    const noteToAgent = next(agentSocket, 'message:new');
    const noteToCustomer = next(customerSocket, 'message:new', 400);
    await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', agent.auth)
      .send({ body: 'Nota interna', isInternal: true })
      .expect(201);
    expect((await noteToAgent)?.message.isInternal).toBe(true);
    expect(await noteToCustomer).toBeNull();
  });

  it('relays typing to the other side, internal typing only to staff', async () => {
    const { customer, agent, ticket } = await scenario();
    const supervisor = await signedIn(app, 'supervisor');
    const customerSocket = await open(customer.auth);
    const agentSocket = await open(agent.auth);
    const supervisorSocket = await open(supervisor.auth);
    for (const s of [customerSocket, agentSocket, supervisorSocket]) await join(s, ticket.id);

    const seen = next(agentSocket, 'typing');
    customerSocket.emit('typing:start', { ticketId: ticket.id });
    expect(await seen).toMatchObject({ authorType: 'customer', isTyping: true, isInternal: false });
    await wait(100); // the supervisor also got the customer's typing: let it pass

    const staffSees = next(supervisorSocket, 'typing');
    const customerSees = next(customerSocket, 'typing', 400);
    agentSocket.emit('typing:start', { ticketId: ticket.id, isInternal: true });
    expect(await staffSees).toMatchObject({ isInternal: true, id: agent.id });
    expect(await customerSees).toBeNull();
  });

  it('pushes inbox changes to the team and the customer', async () => {
    const { customer, agent, ticket } = await scenario();
    const customerSocket = await open(customer.auth);
    const agentSocket = await open(agent.auth);
    const toAgent = next(agentSocket, 'ticket:updated');
    const toCustomer = next(customerSocket, 'ticket:updated');
    await request(app)
      .post(`${api}/tickets/${ticket.number}/status`)
      .set('Authorization', agent.auth)
      .send({ status: 'pending' })
      .expect(200);
    expect(await toAgent).toEqual({ id: ticket.id, number: ticket.number });
    expect(await toCustomer).toEqual({ id: ticket.id, number: ticket.number });
  });

  it('pushes notifications to the assignee', async () => {
    const { customer, agent, ticket } = await scenario();
    const agentSocket = await open(agent.auth);
    const notification = next(agentSocket, 'notification:new');
    await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', customer.auth)
      .send({ body: '¿Novedades?' })
      .expect(201);
    expect(await notification).toMatchObject({ type: 'new_message' });
  });

  it('marks reads through the socket and tells the room', async () => {
    const { customer, agent, ticket } = await scenario();
    const sent = await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', customer.auth)
      .send({ body: 'Hola' })
      .expect(201);
    const customerSocket = await open(customer.auth);
    const agentSocket = await open(agent.auth);
    await join(customerSocket, ticket.id);
    await join(agentSocket, ticket.id);
    const receipt = next(customerSocket, 'message:read');
    const ack = await new Promise<SocketAck>((resolve) =>
      agentSocket.emit('message:read', { ticketId: ticket.id, messageId: sent.body.id }, resolve),
    );
    expect(ack).toEqual({ ok: true });
    expect(await receipt).toMatchObject({ side: 'staff', messageId: sent.body.id });
  });

  it('turns an agent online on connect and offline after the last tab closes', async () => {
    const { agent } = await scenario();
    const supervisor = await signedIn(app, 'supervisor');
    const watcher = await open(supervisor.auth);
    await wait(50);

    const online = next(watcher, 'presence:changed');
    const first = await open(agent.auth);
    expect(await online).toEqual({ userId: agent.id, presence: 'online' });

    const second = await open(agent.auth);
    first.disconnect();
    await wait(150);
    expect((await db.user.findUniqueOrThrow({ where: { id: agent.id } })).presence).toBe('online');

    const offline = next(watcher, 'presence:changed');
    second.disconnect();
    expect(await offline).toEqual({ userId: agent.id, presence: 'offline' });
  });

  it('lets staff set their presence from the socket', async () => {
    const { agent } = await scenario();
    const socket = await open(agent.auth);
    await wait(50);
    const ack = await new Promise<SocketAck>((resolve) =>
      socket.emit('presence:set', { presence: 'away' }, resolve),
    );
    expect(ack).toEqual({ ok: true });
    expect((await db.user.findUniqueOrThrow({ where: { id: agent.id } })).presence).toBe('away');
  });
});
