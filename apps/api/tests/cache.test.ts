import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Cache, cacheScopes } from '../src/lib/cache';
import {
  createCustomer,
  createStaff,
  createTeam,
  createTicket,
  db,
  resetDb,
  signedIn,
  testApp,
} from './helpers';

const url = process.env.REDIS_URL_TEST;
const api = '/api/v1';

describe.skipIf(!url)('read cache with Redis', () => {
  const cache = new Cache(url);
  const app = testApp({ cache });

  beforeAll(async () => {
    expect(await cache.connected()).toBe(true);
  });
  beforeEach(async () => {
    await resetDb();
    await cache.invalidate(...cacheScopes);
  });
  afterAll(async () => {
    cache.close();
    await db.$disconnect();
  });

  const get = async (path: string, auth: string, headers: Record<string, string> = {}) =>
    (
      await request(app)
        .get(`${api}${path}`)
        .set({ Authorization: auth, ...headers })
        .expect(200)
    ).body;

  it('reports its status in /health', async () => {
    expect((await request(app).get(`${api}/health`).expect(200)).body.cache).toBe('ok');
  });

  it('serves what is stored until a write goes through the API', async () => {
    const admin = await signedIn(app, 'admin');
    const tag = await db.tag.create({ data: { name: 'uno', color: '#112233' } });
    const names = async (headers = {}) =>
      (await get('/tags', admin.auth, headers)).map((t: { name: string }) => t.name);
    expect(await names()).toEqual(['uno']);

    // A change outside the API does not invalidate: the second read comes from the cache.
    await db.tag.update({ where: { id: tag.id }, data: { name: 'dos' } });
    expect(await names()).toEqual(['uno']);
    // The "Actualizar" button skips it, and leaves the new data stored.
    expect(await names({ 'Cache-Control': 'no-cache' })).toEqual(['dos']);
    expect(await names()).toEqual(['dos']);

    await request(app)
      .patch(`${api}/tags/${tag.id}`)
      .set('Authorization', admin.auth)
      .send({ name: 'tres' })
      .expect(200);
    expect(await names()).toEqual(['tres']);
  });

  it('keeps inactive categories away from customers', async () => {
    const admin = await signedIn(app, 'admin');
    const customer = await signedIn(app, 'customer');
    await db.category.createMany({
      data: [
        { name: 'Activa', isActive: true },
        { name: 'Vieja', isActive: false },
      ],
    });
    expect(await get('/categories', admin.auth)).toHaveLength(2);
    expect(await get('/categories', customer.auth)).toHaveLength(1);
  });

  it('shows new settings right away', async () => {
    const admin = await signedIn(app, 'admin');
    await get('/settings', admin.auth);
    await request(app)
      .patch(`${api}/settings`)
      .set('Authorization', admin.auth)
      .send({ companyName: 'Acme' })
      .expect(200);
    expect((await get('/settings', admin.auth)).companyName).toBe('Acme');
    expect((await get('/settings/general', admin.auth)).companyName).toBe('Acme');
  });

  it('updates teams when a member is renamed or changes presence', async () => {
    const admin = await signedIn(app, 'admin');
    const agent = await signedIn(app, 'agent');
    await createTeam([agent.id]);
    const member = async () => (await get('/teams', admin.auth))[0].members[0];
    expect((await member()).presence).toBe('offline');

    await request(app)
      .patch(`${api}/users/me/presence`)
      .set('Authorization', agent.auth)
      .send({ presence: 'online' })
      .expect(200);
    expect((await member()).presence).toBe('online');

    await request(app)
      .patch(`${api}/users/${agent.id}`)
      .set('Authorization', admin.auth)
      .send({ fullName: 'Nombre Nuevo' })
      .expect(200);
    expect((await member()).fullName).toBe('Nombre Nuevo');
  });

  it('counts a new ticket in its category', async () => {
    const admin = await signedIn(app, 'admin');
    const customer = await signedIn(app, 'customer');
    const category = await db.category.create({ data: { name: 'Acceso' } });
    expect((await get('/categories', admin.auth))[0].ticketCount).toBe(0);
    await request(app)
      .post(`${api}/tickets`)
      .set('Authorization', customer.auth)
      .send({
        subject: 'No puedo entrar',
        description: 'La contraseña no funciona desde ayer.',
        categoryId: category.id,
      })
      .expect(201);
    expect((await get('/categories', admin.auth))[0].ticketCount).toBe(1);
  });

  it('keeps own canned responses private', async () => {
    const one = await signedIn(app, 'agent');
    const two = await signedIn(app, 'agent');
    expect(await get('/canned-responses', one.auth)).toHaveLength(0);
    await request(app)
      .post(`${api}/canned-responses`)
      .set('Authorization', one.auth)
      .send({ title: 'Saludo', body: 'Hola, ¿cómo estás?', shared: false })
      .expect(201);
    expect(await get('/canned-responses', one.auth)).toHaveLength(1);
    expect(await get('/canned-responses', two.auth)).toHaveLength(0);
  });

  it('never mixes the metrics of an agent with the global ones', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const agent = await signedIn(app, 'agent');
    const other = await createStaff('agent');
    const customer = await createCustomer();
    const createdAt = new Date('2026-03-02T10:00:00Z');
    await createTicket({ customerId: customer.id, assigneeId: agent.id, createdAt });
    await createTicket({ customerId: customer.id, assigneeId: other.id, createdAt });

    const path = '/reports/overview?from=2026-03-01&to=2026-03-03&tz=UTC';
    const created = async (auth: string, headers = {}) =>
      (await get(path, auth, headers)).current.created;
    expect(await created(supervisor.auth)).toBe(2);
    expect(await created(agent.auth)).toBe(1);

    await createTicket({ customerId: customer.id, createdAt });
    expect(await created(supervisor.auth)).toBe(2);
    expect(await created(supervisor.auth, { 'Cache-Control': 'no-cache' })).toBe(3);
  });
});
