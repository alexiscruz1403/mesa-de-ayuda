import {
  type TicketStatus,
  ticketChannelSchema,
  ticketPrioritySchema,
  ticketStatusSchema,
} from '@helpdesk/shared';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Cache } from '../src/lib/cache';
import { EventBus } from '../src/lib/event-bus';
import { MemoryMailer } from '../src/lib/mailer';
import { AutomationService } from '../src/modules/automation/automation.service';
import { DAY, HOUR, MINUTE, argentineDay } from '../src/modules/demo/clock';
import { DemoMailer } from '../src/modules/demo/demo-mailer';
import { DemoPresence } from '../src/modules/demo/demo-presence';
import { DemoReset } from '../src/modules/demo/demo-reset';
import { DemoSimulator } from '../src/modules/demo/demo-simulator';
import { randomId, seededRandom } from '../src/modules/demo/random';
import { type Story, storyOf } from '../src/modules/demo/scenarios';
import { CATEGORY } from '../src/modules/demo/seed/catalog.data';
import { CUSTOMERS, DEMO_CUSTOMER } from '../src/modules/demo/seed/companies.data';
import { ADMIN, STAFF, TEAM } from '../src/modules/demo/seed/organization.data';
import { SEEDED_AT_KEY, seedDemo } from '../src/modules/demo/seed/seed-demo';
import { channelOf, lateness, ratingOf, reassignment } from '../src/modules/demo/timing';
import { MessagesService } from '../src/modules/messages/messages.service';
import { TicketsService } from '../src/modules/tickets/tickets.service';
import { PresenceService } from '../src/modules/users/presence.service';
import { FakeStorage, createCustomer, db, login, resetDb, testApp } from './helpers';

// Each test loads the demo and plays several cycles against the database.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

const bus = new EventBus();
const mailer = new MemoryMailer();
const app = testApp({ bus, mailer: new DemoMailer(mailer) as unknown as MemoryMailer });
const api = '/api/v1';
const logger = pino({ level: 'silent' });
const connected = new Set<string>();

const automation = new AutomationService(db, bus);
const tickets = new TicketsService(db, bus, automation);
const messages = new MessagesService(db, bus);
const live = {
  isConnected: (_kind: string, id: string) => connected.has(id),
  isWatched: () => false,
  typing: vi.fn(),
};
const simulator = (random = () => 1) =>
  new DemoSimulator({
    db,
    tickets,
    messages,
    presence: new DemoPresence(db, new PresenceService(db, bus), live),
    live,
    logger,
    random,
    typingMs: 0,
  });

afterAll(async () => {
  await resetDb();
  await db.$disconnect();
});

/** The organization and the catalog, without any ticket. */
const loadEmptyDemo = async () => {
  await seedDemo(db, { days: { full: 0, light: 0 }, random: seededRandom(1) });
  await db.$executeRawUnsafe('TRUNCATE tickets, notifications CASCADE');
  connected.clear();
  mailer.sent.length = 0;
};

describe('seed', () => {
  const storage = new FakeStorage();
  beforeAll(async () => {
    await seedDemo(db, { storage, days: { full: 7, light: 10 }, random: seededRandom(5) });
  });

  it('covers every status, priority and channel', async () => {
    const distinct = async (column: 'status' | 'priority' | 'channel') =>
      (await db.ticket.groupBy({ by: [column] })).map((row) => row[column]).sort();
    expect(await distinct('status')).toEqual([...ticketStatusSchema.options].sort());
    expect(await distinct('priority')).toEqual([...ticketPrioritySchema.options].sort());
    expect(await distinct('channel')).toEqual([...ticketChannelSchema.options].sort());
  });

  it('has history, notes, ratings, merges, files and work without an owner', async () => {
    const types = (await db.ticketEvent.groupBy({ by: ['type'] })).map((row) => row.type);
    expect(types).toEqual(
      expect.arrayContaining([
        ...['created', 'rule_applied', 'auto_assigned', 'assigned', 'team_changed', 'tag_added'],
        ...['priority_changed', 'status_changed', 'reopened', 'sla_met', 'sla_warning'],
        ...['sla_breached', 'csat_rated', 'auto_closed', 'merged_into', 'merged_from'],
      ]),
    );
    expect(await db.message.count({ where: { isInternal: true } })).toBeGreaterThan(100);
    expect(await db.ticketRead.count()).toBeGreaterThan(100);
    expect(await db.notification.count()).toBeGreaterThan(20);
    expect(await db.ticket.count({ where: { teamId: null, status: 'new' } })).toBeGreaterThan(2);
    const files = await db.attachment.findMany();
    expect(files.length).toBeGreaterThan(5);
    expect(files.every((file) => storage.objects.has(file.storageKey))).toBe(true);
  });

  it('gives most of the tickets to the two big accounts and never invents the future', async () => {
    const big = await db.ticket.count({
      where: { customer: { company: { name: { in: ['Bodegón Tano', 'Ruta Nacional'] } } } },
    });
    const total = await db.ticket.count();
    expect(big / total).toBeGreaterThan(0.5);
    const later = { createdAt: { gt: new Date(Date.now() + MINUTE) } };
    expect(await db.ticket.count({ where: later })).toBe(0);
    expect(await db.ticketEvent.count({ where: later })).toBe(0);
    expect(await db.message.count({ where: later })).toBe(0);
  });

  it('misses the SLA on some tickets, but not on many', async () => {
    const breached = await db.ticket.count({
      where: { OR: [{ slaFirstResponseState: 'breached' }, { slaResolutionState: 'breached' }] },
    });
    const share = breached / (await db.ticket.count());
    expect(share).toBeGreaterThan(0.05);
    expect(share).toBeLessThan(0.22);
  });

  it('fills the reports of the last seven days', async () => {
    const { token } = await login(app, ADMIN.email, 'staff');
    const today = argentineDay(new Date());
    const from = argentineDay(Date.now() - 6 * DAY);
    const report = async (name: string) =>
      (
        await request(app)
          .get(`${api}/reports/${name}?from=${from}&to=${today}&tz=America/Argentina/Buenos_Aires`)
          .set('Authorization', `Bearer ${token}`)
          .expect(200)
      ).body;

    const days = (await report('tickets-over-time')) as { created: number; resolved: number }[];
    expect(days).toHaveLength(7);
    // Today may have just begun.
    for (const day of days.slice(0, 6)) {
      expect(day.created).toBeGreaterThan(0);
      expect(day.resolved).toBeGreaterThan(0);
    }
    const agents = (await report('agents')) as { resolved: number }[];
    expect(agents.filter((row) => row.resolved > 0).length).toBeGreaterThanOrEqual(9);
    const sla = (await report('sla')) as { byPriority: unknown[]; byTeam: unknown[] };
    expect(sla.byPriority).toHaveLength(4);
    expect(sla.byTeam.length).toBeGreaterThanOrEqual(6);
    await report('overview');
  });
});

/** A ticket whose story has nothing unusual, so it runs from start to end in one afternoon. */
function plainStory(accept: (story: Story, id: string) => boolean = () => true) {
  const random = seededRandom(21);
  for (;;) {
    const id = randomId(random);
    const story = storyOf(id, DEMO_CUSTOMER);
    const plain =
      channelOf(id, DEMO_CUSTOMER) === 'portal' &&
      CATEGORY[story.scenario.category].team === TEAM.level1 &&
      ['access', 'devices'].includes(story.scenario.category) &&
      !lateness(id, story.scenario.priority) &&
      !reassignment(id) &&
      story.reopensAt === null &&
      ratingOf(id, false) !== null &&
      story.lines.every((line) => line.status !== 'on_hold');
    if (plain && accept(story, id)) return { id, story };
  }
}

/** The delays derive from the id: with a random one, now and then the answer misses the SLA. */
function punctualId(): string {
  const random = seededRandom(13);
  let id = randomId(random);
  while (lateness(id, 'medium')) id = randomId(random);
  return id;
}

const carolina = { id: DEMO_CUSTOMER.id, kind: 'customer' as const, role: 'customer' as const };

/** Creates a scripted ticket of the demo customer, already assigned to a simulated agent. */
async function openScripted(accept?: Parameters<typeof plainStory>[0]) {
  const { id, story } = plainStory(accept);
  await new PresenceService(db, bus).set(TEAM.level1.members[0]!.id, 'online');
  await tickets.createAsCustomer(carolina, {
    id,
    subject: story.subject,
    description: story.description,
    categoryId: CATEGORY[story.scenario.category].id,
  });
  const row = await db.ticket.findUniqueOrThrow({ where: { id } });
  expect(row.assigneeId).toBe(TEAM.level1.members[0]!.id);
  return { id, story, number: Number(row.number), assigneeId: row.assigneeId! };
}

const talkOf = async (ticketId: string) =>
  (await db.message.findMany({ where: { ticketId }, orderBy: { createdAt: 'asc' } })).map(
    (message) => message.body,
  );
const statusOf = async (id: string): Promise<TicketStatus> =>
  (await db.ticket.findUniqueOrThrow({ where: { id } })).status;

/** Far enough for anything that is not waiting for days. */
const later = () => new Date(Date.now() + 11 * HOUR);

describe('simulator', () => {
  beforeEach(loadEmptyDemo);

  it('takes a ticket through its whole script, one step per cycle', async () => {
    const { id, story } = await openScripted();
    const sim = simulator();
    for (let i = 0; i < 25; i++) await sim.tick(later());
    expect(await talkOf(id)).toEqual(story.lines.map((line) => line.text));
    const ticket = await db.ticket.findUniqueOrThrow({
      where: { id },
      include: { csat: true, tags: true },
    });
    expect(ticket.status).toBe('resolved');
    expect(ticket.priority).toBe(story.scenario.priority);
    expect(ticket.tags.length).toBeGreaterThanOrEqual(story.scenario.tags.length);
    expect(ticket.csat).not.toBeNull();
    // Nothing else to do.
    expect(await sim.tick(later())).toBe(0);
  });

  it('does nothing before its time', async () => {
    const { id } = await openScripted();
    expect(await simulator().tick(new Date())).toBe(0);
    expect(await talkOf(id)).toEqual([]);
  });

  it('opens different tickets, by customers and by agents', async () => {
    const sim = simulator(seededRandom(3));
    for (let i = 0; i < 24; i++) expect(await sim.openTicket()).toBe(true);
    const rows = await db.ticket.findMany();
    expect(rows).toHaveLength(24);
    expect(new Set(rows.map((row) => row.subject)).size).toBeGreaterThan(18);
    expect(rows.some((row) => row.createdByUserId)).toBe(true);
    expect(rows.some((row) => !row.createdByUserId)).toBe(true);
  });

  it('sends the tickets without a team to one', async () => {
    const random = seededRandom(8);
    let id: string;
    do id = randomId(random);
    while (storyOf(id, DEMO_CUSTOMER).scenario.category !== 'onboarding');
    const story = storyOf(id, DEMO_CUSTOMER);
    await tickets.createAsCustomer(carolina, {
      id,
      subject: story.subject,
      description: story.description,
      categoryId: CATEGORY.onboarding.id,
    });
    expect((await db.ticket.findUniqueOrThrow({ where: { id } })).teamId).toBeNull();
    await simulator().tick(new Date(Date.now() + 20 * HOUR));
    expect((await db.ticket.findUniqueOrThrow({ where: { id } })).teamId).toBe(TEAM.onboarding.id);
  });

  it('stops acting for an agent while somebody is signed in, and goes on afterwards', async () => {
    const { id, assigneeId, story } = await openScripted();
    const agent = STAFF.find((person) => person.id === assigneeId)!;
    const { cookies } = await login(app, agent.email, 'staff');
    await db.refreshToken.updateMany({ data: { createdAt: later() } });
    for (let i = 0; i < 4; i++) await simulator().tick(later());
    expect(await talkOf(id)).toEqual([]);

    await request(app).post(`${api}/auth/logout`).set('Cookie', cookies).expect(204);
    for (let i = 0; i < 4; i++) await simulator().tick(later());
    expect((await talkOf(id))[0]).toBe(story.lines[0]!.text);
  });

  it('frees an account left open without signing out', async () => {
    const { id, assigneeId } = await openScripted();
    const agent = STAFF.find((person) => person.id === assigneeId)!;
    await login(app, agent.email, 'staff');
    // The tab is still connected.
    connected.add(assigneeId);
    for (let i = 0; i < 3; i++) await simulator().tick(later());
    expect(await talkOf(id)).toEqual([]);
    connected.clear();
    for (let i = 0; i < 3; i++) await simulator().tick(later());
    expect((await talkOf(id)).length).toBeGreaterThan(0);
  });

  it('leaves the customer alone during their session while the agent keeps working', async () => {
    const { id, story, number } = await openScripted(
      ({ lines }) => lines[1]!.by === 'customer' && lines[0]!.status === 'pending',
    );
    connected.add(DEMO_CUSTOMER.id);
    for (let i = 0; i < 5; i++) await simulator().tick(later());
    expect(await talkOf(id)).toEqual([story.lines[0]!.text]);

    // The person writes something of their own: the conversation goes on from there.
    await messages.send(carolina, number, {
      body: 'Lo escribo yo',
      isInternal: false,
      attachmentIds: [],
    });
    for (let i = 0; i < 3; i++) await simulator().tick(later());
    expect((await talkOf(id)).slice(0, 3)).toEqual([
      story.lines[0]!.text,
      'Lo escribo yo',
      story.lines[2]!.text,
    ]);
  });

  it('waits for the supervisor who is signed in', async () => {
    const ticket = await tickets.createAsCustomer(carolina, {
      subject: 'Una consulta cualquiera',
      description: 'Quería saber cómo se hace una cosa.',
      categoryId: CATEGORY.general.id,
    });
    const teamId = async () =>
      (await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).teamId;
    const at = () => new Date(Date.now() + 20 * HOUR);
    connected.add(TEAM.level1.lead.id);
    await simulator().tick(at());
    expect(await teamId()).toBeNull();
    connected.clear();
    await simulator().tick(at());
    expect(await teamId()).toBe(TEAM.level1.id);
  });

  it('does not stop because of an administrator', async () => {
    const { id } = await openScripted();
    await login(app, ADMIN.email, 'staff');
    await db.refreshToken.updateMany({ data: { createdAt: later() } });
    connected.add(ADMIN.id);
    for (let i = 0; i < 3; i++) await simulator().tick(later());
    expect((await talkOf(id)).length).toBeGreaterThan(0);
  });

  it('answers visitors, without ever writing for them', async () => {
    const visitor = await createCustomer({ email: 'visita@correo.com', fullName: 'Ana Gómez' });
    const actor = { id: visitor.id, kind: 'customer' as const, role: 'customer' as const };
    await new PresenceService(db, bus).set(TEAM.level1.members[0]!.id, 'online');
    const ticket = await tickets.createAsCustomer(actor, {
      id: punctualId(),
      subject: 'No puedo entrar a mi cuenta',
      description: 'Me dice que la contraseña no es correcta.',
      categoryId: CATEGORY.access.id,
    });
    for (let i = 0; i < 5; i++) await simulator().tick(later());
    expect(await talkOf(ticket.id)).toHaveLength(1);
    expect((await talkOf(ticket.id))[0]).toContain('Ana');
    expect(await statusOf(ticket.id)).toBe('pending');

    const say = (body: string) =>
      messages.send(actor, ticket.number, { body, isInternal: false, attachmentIds: [] });
    await say('Me pasa en el celular');
    for (let i = 0; i < 6; i++) await simulator().tick(later());
    expect(await statusOf(ticket.id)).toBe('resolved');
    // Whatever they keep saying gets an answer.
    await say('¡Gracias!');
    expect(await statusOf(ticket.id)).toBe('open');
    for (let i = 0; i < 3; i++) await simulator().tick(later());
    expect(await statusOf(ticket.id)).toBe('resolved');

    const own = await db.message.count({ where: { authorCustomerId: visitor.id } });
    expect(own).toBe(2);
    expect(await db.csatRating.count()).toBe(0);
    await vi.waitFor(() => expect(mailer.sent.length).toBeGreaterThan(0));
    expect(new Set(mailer.sent.map((message) => message.to))).toEqual(new Set([visitor.email]));
  });

  it('never acts for an agent that a visitor created', async () => {
    const { id } = await openScripted();
    const own = await db.user.create({
      data: { email: 'nuevo@correo.com', fullName: 'Nuevo', role: 'agent', passwordHash: 'x' },
    });
    await db.ticket.update({ where: { id }, data: { assigneeId: own.id } });
    for (let i = 0; i < 4; i++) await simulator().tick(later());
    expect(await talkOf(id)).toEqual([]);
  });
});

describe('daily reset', () => {
  const storage = new FakeStorage();
  const reconnectAll = vi.fn();
  const reset = () =>
    new DemoReset({
      db,
      storage,
      cache: new Cache(),
      live: { reconnectAll },
      logger,
      seed: { days: { full: 1, light: 0 }, random: seededRandom(9) },
    });
  const backdate = () =>
    db.setting.update({
      where: { key: SEEDED_AT_KEY },
      data: { value: new Date(Date.now() - DAY).toISOString() },
    });

  beforeEach(async () => {
    await loadEmptyDemo();
    storage.objects.clear();
    reconnectAll.mockClear();
  });

  it('runs once per day', async () => {
    const task = reset();
    expect(await task.check()).toBe(false);
    await backdate();
    expect(await task.check()).toBe(true);
    expect(await task.check()).toBe(false);
    expect(await reset().check()).toBe(false);
    expect(reconnectAll).toHaveBeenCalledTimes(1);
  });

  it('loads a database that never had the demo', async () => {
    await db.setting.deleteMany();
    expect(await reset().check()).toBe(true);
  });

  it('loads it only once when two processes notice at the same time', async () => {
    await backdate();
    const results = await Promise.all([reset().check(), reset().check()]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('deletes what the visitors left: rows, sessions, settings and files', async () => {
    const visitor = await createCustomer({ email: 'visita@correo.com' });
    await login(app, visitor.email, 'customer');
    await db.setting.update({ where: { key: 'company_name' }, data: { value: 'Otro nombre' } });
    storage.put('soporte/dev/attachments/x/visita.png', 10, 'image/png');
    storage.put('soporte/dev/branding/logo.png', 10, 'image/png');
    await backdate();
    await reset().check();

    expect(await db.customer.count()).toBe(CUSTOMERS.length);
    expect(await db.user.count()).toBe(STAFF.length);
    expect(await db.refreshToken.count()).toBe(0);
    const name = await db.setting.findUniqueOrThrow({ where: { key: 'company_name' } });
    expect(name.value).toBe('Mesa de ayuda Demo');
    const files = await db.attachment.findMany();
    expect([...storage.objects.keys()].sort()).toEqual(files.map((f) => f.storageKey).sort());
  });

  it('keeps a file that is still being saved, and tries again if R2 fails', async () => {
    const task = reset();
    storage.objects.set('soporte/dev/attachments/x/nuevo.png', {
      size: 1,
      contentType: 'image/png',
      modifiedAt: new Date(),
    });
    await task.check();
    expect(storage.objects.size).toBe(1);

    vi.spyOn(storage, 'list').mockRejectedValueOnce(new Error('R2 is down'));
    await task.check(new Date(Date.now() + 1));
    expect(storage.objects.size).toBe(1);

    storage.put('soporte/dev/attachments/x/nuevo.png', 1, 'image/png');
    await task.check();
    expect(storage.objects.size).toBe(0);
  });
});
