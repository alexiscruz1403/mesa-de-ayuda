import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { type AiClient, AiError, type AiRequest } from '../src/lib/ai';
import { createTeam, createTicket, db, resetDb, signedIn, testApp } from './helpers';

/** Answers what each test sets and keeps what it was asked. */
class FakeAi implements AiClient {
  requests: AiRequest[] = [];
  answer: unknown = {};
  error: Error | null = null;
  async generateJson(input: AiRequest) {
    this.requests.push(input);
    if (this.error) throw this.error;
    return this.answer;
  }
}

const ai = new FakeAi();
const app = testApp({ ai });
const api = '/api/v1';

beforeEach(async () => {
  await resetDb();
  ai.requests = [];
  ai.answer = {};
  ai.error = null;
});
afterAll(async () => {
  await db.$disconnect();
});

async function catalog() {
  const team = await createTeam([], 'Cobranzas');
  const category = await db.category.create({
    data: { name: 'Pagos', defaultDepartmentId: team.departmentId },
  });
  await db.category.create({ data: { name: 'Vieja', isActive: false } });
  return { team, category };
}

const open = (auth: string, body: object = {}) =>
  request(app)
    .post(`${api}/tickets`)
    .set('Authorization', auth)
    .send({
      subject: 'Me cobraron dos veces',
      description: 'Aparece el cargo duplicado en la tarjeta 4509 9535 6623 3704.',
      ...body,
    });

describe('automatic classification', () => {
  it('fills category, department and priority before the rules run', async () => {
    const { team, category } = await catalog();
    await db.assignmentRule.create({
      data: {
        name: 'Pagos a Cobranzas',
        position: 1,
        matchMode: 'all',
        conditions: [{ field: 'category', op: 'eq', value: category.id }],
        actions: [{ type: 'set_team', value: team.id }],
      },
    });
    ai.answer = { category: 'Pagos', priority: 'high' };
    const customer = await signedIn(app, 'customer');
    const res = await open(customer.auth).expect(201);

    expect(res.body).toMatchObject({
      priority: 'high',
      category: { name: 'Pagos' },
      department: { id: team.departmentId },
      team: { id: team.id },
    });
    const events = await db.ticketEvent.findMany({
      where: { ticketId: res.body.id },
      orderBy: { createdAt: 'asc' },
    });
    const types = events.map((e) => e.type);
    expect(types.indexOf('ai_classified')).toBeLessThan(types.indexOf('rule_applied'));
    expect(events.find((e) => e.type === 'ai_classified')).toMatchObject({
      actorType: 'system',
      data: { category: { name: 'Pagos' }, priority: { from: 'medium', to: 'high' } },
    });

    // The customer does not see it in the portal.
    const timeline = await request(app)
      .get(`${api}/tickets/${res.body.number}/timeline`)
      .set('Authorization', customer.auth)
      .expect(200);
    expect(timeline.body.map((i: { type?: string }) => i.type)).not.toContain('ai_classified');

    // Only active categories are offered and the personal data stays here.
    const sent = ai.requests[0]!;
    expect(JSON.stringify(sent.schema)).not.toContain('Vieja');
    const row = await db.customer.findUniqueOrThrow({ where: { id: customer.id } });
    expect(sent.input).not.toMatch(new RegExp(`4509|${row.email}|${row.fullName}`));
  });

  it('follows the SLA of the new priority', async () => {
    await db.slaPolicy.createMany({
      data: [
        { name: 'Media', priority: 'medium', firstResponseMinutes: 480, resolutionMinutes: 960 },
        { name: 'Urgente', priority: 'urgent', firstResponseMinutes: 30, resolutionMinutes: 240 },
      ],
    });
    ai.answer = { category: 'ninguna', priority: 'urgent' };
    const res = await open((await signedIn(app, 'customer')).auth).expect(201);
    const due = new Date(res.body.firstResponseDueAt).getTime();
    expect(Math.round((due - new Date(res.body.createdAt).getTime()) / 60_000)).toBe(30);
  });

  it('never replaces what the person or the staff chose', async () => {
    const { category } = await catalog();
    const other = await db.category.create({ data: { name: 'Acceso' } });
    ai.answer = { category: 'Pagos', priority: 'urgent' };

    const customer = await signedIn(app, 'customer');
    const own = await open(customer.auth, { categoryId: other.id }).expect(201);
    expect(own.body.category.id).toBe(other.id);

    const admin = await signedIn(app, 'admin');
    const staff = await open(admin.auth, { customerId: customer.id, priority: 'low' }).expect(201);
    expect(staff.body).toMatchObject({ priority: 'low', category: { id: category.id } });
  });

  it.each([
    ['an error', new AiError('timeout', 'slow'), {}],
    ['a wrong answer', null, { category: 'Pagos', priority: 'altísima' }],
  ])('creates the ticket anyway with %s', async (_name, error, answer) => {
    await catalog();
    ai.error = error;
    ai.answer = answer;
    const res = await open((await signedIn(app, 'customer')).auth).expect(201);
    expect(res.body).toMatchObject({ priority: 'medium', category: null });
  });

  it('asks nothing when the setting is off', async () => {
    await catalog();
    await db.setting.create({ data: { key: 'ai_classification', value: false } });
    await open((await signedIn(app, 'customer')).auth).expect(201);
    expect(ai.requests).toHaveLength(0);
  });
});

describe('suggested replies', () => {
  const suggest = (auth: string, number: number) =>
    request(app).post(`${api}/tickets/${number}/suggest-reply`).set('Authorization', auth);

  async function scenario() {
    const customer = await signedIn(app, 'customer');
    const agent = await signedIn(app, 'agent');
    const team = await createTeam([agent.id]);
    const ticket = await createTicket({ customerId: customer.id, teamId: team.id });
    await db.message.createMany({
      data: [
        {
          ticketId: ticket.id,
          authorType: 'user',
          authorUserId: agent.id,
          body: 'NOTA-SECRETA',
          isInternal: true,
        },
        {
          ticketId: ticket.id,
          authorType: 'customer',
          authorCustomerId: customer.id,
          body: 'Ya probé con otro navegador',
        },
      ],
    });
    return { customer, agent, ticket };
  }

  it('drafts from the public conversation and sends nothing', async () => {
    const { agent, ticket } = await scenario();
    await db.cannedResponse.createMany({
      data: [
        { title: 'Restablecer', body: 'Usá «Olvidé mi contraseña»' },
        { title: 'Privada', body: 'SOLO-MIA', ownerUserId: agent.id },
      ],
    });
    ai.answer = { reply: 'Hola {{customer.firstName}}, ¿qué error te aparece?' };
    const res = await suggest(agent.auth, ticket.number).expect(200);
    expect(res.body).toEqual({ body: 'Hola Test, ¿qué error te aparece?' });

    const { input } = ai.requests[0]!;
    expect(input).toContain('Ya probé con otro navegador');
    expect(input).toContain('Olvidé mi contraseña');
    expect(input).not.toMatch(/NOTA-SECRETA|SOLO-MIA|Test Customer/);
    expect(await db.message.count({ where: { ticketId: ticket.id } })).toBe(2);
  });

  it('is for staff, within their scope', async () => {
    const { customer, ticket } = await scenario();
    await suggest(customer.auth, ticket.number).expect(403);
    const outsider = await signedIn(app, 'agent');
    await suggest(outsider.auth, ticket.number).expect(404);
    expect(ai.requests).toHaveLength(0);
  });

  it('explains when it is off or out of quota', async () => {
    const { agent, ticket } = await scenario();
    ai.error = new AiError('quota', '429');
    const quota = await suggest(agent.auth, ticket.number).expect(503);
    expect(quota.body.error.code).toBe('AI_QUOTA_EXCEEDED');
    await db.setting.create({ data: { key: 'ai_suggestions', value: false } });
    const off = await suggest(agent.auth, ticket.number).expect(503);
    expect(off.body.error.code).toBe('AI_DISABLED');
    const settings = await request(app).get(`${api}/settings`).expect(200);
    expect(settings.body).toMatchObject({ aiAvailable: true, aiSuggestionsEnabled: false });
  });
});
