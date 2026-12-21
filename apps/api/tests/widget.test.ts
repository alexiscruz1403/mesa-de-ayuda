import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  type ClientToServerEvents,
  type ServerToClientEvents,
  widgetSessionSchema,
} from '@helpdesk/shared';
import pino from 'pino';
import { type Socket, io as connect } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env';
import { EventBus } from '../src/lib/event-bus';
import { createRealtime } from '../src/realtime/socket';
import {
  createCustomer,
  createTeam,
  createTicket,
  db,
  resetDb,
  signedIn,
  testApp,
} from './helpers';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const bus = new EventBus();
const app = testApp({ bus });
const server = createServer(app);
const realtime = createRealtime({
  httpServer: server,
  db,
  bus,
  logger: pino({ level: 'silent' }),
  tokens: parseEnv(process.env),
  origins: 'http://localhost:3002',
  offlineDelayMs: 50,
});
const api = '/api/v1';
let url = '';
const clients: Client[] = [];

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  url = `http://localhost:${(server.address() as AddressInfo).port}`;
});
beforeEach(async () => {
  await resetDb();
  app.mailer.sent.length = 0;
});
afterEach(() => {
  for (const client of clients.splice(0)) client.disconnect();
});
afterAll(async () => {
  await realtime.close();
  await db.$disconnect();
});

const visitor = { name: 'Vera Visitante', email: 'vera@example.com', message: 'Hola\nNo carga' };
const start = (body: object = visitor) => request(app).post(`${api}/widget/sessions`).send(body);
const conversation = (token: string) =>
  request(app).get(`${api}/widget/messages`).set('Authorization', `Bearer ${token}`);
const send = (token: string, body: string) =>
  request(app)
    .post(`${api}/widget/messages`)
    .set('Authorization', `Bearer ${token}`)
    .send({ body });

function open(auth: Record<string, string>): Promise<Client> {
  const client: Client = connect(url, {
    auth,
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

describe('conversations from the widget', () => {
  it('opens a chat ticket and talks with an agent', async () => {
    const res = await start().expect(201);
    const session = widgetSessionSchema.parse(res.body);
    expect(session).toMatchObject({ status: 'new', messages: [{ body: 'Hola\nNo carga' }] });
    const ticket = await db.ticket.findFirstOrThrow({ include: { customer: true } });
    expect(ticket).toMatchObject({
      channel: 'chat',
      subject: 'Hola',
      customer: { email: 'vera@example.com', fullName: 'Vera Visitante', passwordHash: null },
    });

    const admin = await signedIn(app, 'admin');
    const reply = (body: string, isInternal = false) =>
      request(app)
        .post(`${api}/tickets/${session.number}/messages`)
        .set('Authorization', admin.auth)
        .send({ body, isInternal })
        .expect(201);
    await reply('NOTA-SECRETA', true);
    await reply('¿Qué navegador usás?');

    const mine = await send(session.token, 'Firefox').expect(201);
    const all = await conversation(session.token).expect(200);
    expect(all.body.status).toBe('open');
    expect(
      all.body.messages.map((m: { author: string; body: string }) => [m.author, m.body]),
    ).toEqual([
      ['visitor', 'Hola\nNo carga'],
      ['agent', '¿Qué navegador usás?'],
      ['visitor', 'Firefox'],
    ]);
    expect(all.body.messages[1].agentName).toBe('Test');
    expect(JSON.stringify(all.body)).not.toContain('NOTA-SECRETA');
    expect(all.body.messages[2]).toEqual(mine.body);
  });

  it('never reveals or changes what is stored about an existing customer', async () => {
    const customer = await createCustomer({ email: 'real@example.com', fullName: 'Rita Real' });
    const other = await createTicket({ customerId: customer.id, subject: 'Tema privado' });
    const res = await start({ ...visitor, email: 'real@example.com' }).expect(201);
    expect(JSON.stringify(res.body)).not.toMatch(/Rita|Real|privado|real@example/);
    const row = await db.customer.findUniqueOrThrow({ where: { id: customer.id } });
    expect(row.fullName).toBe('Rita Real');

    // The token is not a session: neither the rest of the API nor other tickets.
    const auth = `Bearer ${res.body.token}`;
    for (const path of ['/auth/me', '/tickets', `/tickets/${other.number}`, '/notifications']) {
      await request(app).get(`${api}${path}`).set('Authorization', auth).expect(401);
    }
    // And a session is not a widget token.
    const session = await signedIn(app, 'customer');
    await conversation(session.auth.replace('Bearer ', '')).expect(401);
  });

  it('does not let the widget send its text to any address', async () => {
    await start({ ...visitor, name: 'Ganaste http://x.test', message: 'Entrá a http://x.test' });
    const email = app.mailer.lastTo('vera@example.com')!;
    expect(`${email.subject}${email.text}${email.html}`).not.toContain('x.test');
    expect(email.text).toContain('Si no fuiste vos');
    expect(email.text).toContain('/reset-password?token=');
  });

  it('stops floods, removed customers and closed conversations', async () => {
    for (let i = 0; i < 5; i++) await start().expect(201);
    await start().expect(429);

    const removed = await createCustomer({ email: 'baja@example.com' });
    await db.customer.update({ where: { id: removed.id }, data: { deletedAt: new Date() } });
    await start({ ...visitor, email: 'baja@example.com' }).expect(403);

    const session = (await start({ ...visitor, email: 'otra@example.com' }).expect(201)).body;
    await db.ticket.updateMany({
      where: { number: BigInt(session.number) },
      data: { status: 'closed' },
    });
    await send(session.token, 'Hola?').expect(409);
    await db.ticket.deleteMany({ where: { number: BigInt(session.number) } });
    const gone = await conversation(session.token).expect(401);
    expect(gone.body.error.code).toBe('INVALID_WIDGET_TOKEN');
  });

  it('can be turned off', async () => {
    await db.setting.create({ data: { key: 'widget_enabled', value: false } });
    const res = await start().expect(403);
    expect(res.body.error.code).toBe('WIDGET_DISABLED');
  });
});

describe('widget socket', () => {
  it('only hears signals of its conversation, never internal notes', async () => {
    const session = (await start().expect(201)).body;
    const ticket = await db.ticket.findFirstOrThrow();
    const agent = await signedIn(app, 'agent');
    const team = await createTeam([agent.id]);
    // Already assigned: otherwise the agent coming online takes it from the queue, which is an update.
    await db.ticket.update({
      where: { id: ticket.id },
      data: { teamId: team.id, assigneeId: agent.id },
    });

    const widget = await open({ widgetToken: session.token });
    const heard: [string, unknown[]][] = [];
    widget.onAny((event: string, ...args: unknown[]) => heard.push([event, args]));
    const staff = await open({ token: agent.auth.replace('Bearer ', '') });
    await new Promise((resolve) => staff.emit('ticket:join', { ticketId: ticket.id }, resolve));

    // No handler of the app answers a widget: joining a ticket does nothing.
    widget.emit('ticket:join', { ticketId: ticket.id });
    const typing = new Promise((resolve) => staff.once('typing', resolve));
    widget.emit('typing:start', { ticketId: 'otro' });
    expect(await typing).toMatchObject({ ticketId: ticket.id, authorType: 'customer' });

    staff.emit('typing:start', { ticketId: ticket.id, isInternal: true });
    staff.emit('typing:start', { ticketId: ticket.id });
    await expect.poll(() => heard.map(([event]) => event)).toEqual(['widget:typing']);
    await request(app)
      .post(`${api}/tickets/${session.number}/messages`)
      .set('Authorization', agent.auth)
      .send({ body: 'Hola, soy yo' })
      .expect(201);
    await expect.poll(() => heard).toContainEqual(['widget:updated', []]);
    expect(new Set(heard.map(([event]) => event))).toEqual(
      new Set(['widget:typing', 'widget:updated']),
    );
  });

  it('refuses invalid tokens', async () => {
    await expect(open({ widgetToken: 'x' })).rejects.toThrow();
    const customer = await signedIn(app, 'customer');
    await expect(open({ widgetToken: customer.auth.replace('Bearer ', '') })).rejects.toThrow();
    const session = (await start().expect(201)).body;
    await expect(open({ token: session.token })).rejects.toThrow();
  });
});
