import { cannedResponseSchema } from '@helpdesk/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db, resetDb, signedIn, testApp } from './helpers';

const app = testApp();
const api = '/api/v1';

beforeEach(resetDb);
afterAll(async () => {
  await db.$disconnect();
});

const create = (auth: string, body: Record<string, unknown>) =>
  request(app).post(`${api}/canned-responses`).set('Authorization', auth).send(body);

describe('Canned responses (RF-23)', () => {
  it('lists the shared ones and the own ones, never someone else’s', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const agent = await signedIn(app, 'agent');
    const other = await signedIn(app, 'agent');

    await create(supervisor.auth, {
      title: 'Saludo',
      body: 'Hola {{customer.firstName}}',
      shared: true,
    }).expect(201);
    const own = await create(agent.auth, { title: 'Mía', body: 'Seguimos' }).expect(201);
    expect(cannedResponseSchema.parse(own.body)).toMatchObject({ shared: false });
    await create(other.auth, { title: 'De otro', body: 'No la ves' }).expect(201);

    const list = await request(app)
      .get(`${api}/canned-responses`)
      .set('Authorization', agent.auth)
      .expect(200);
    expect(list.body.map((r: { title: string }) => r.title)).toEqual(['Saludo', 'Mía']);
  });

  it('keeps shared ones for supervisors and admins', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const agent = await signedIn(app, 'agent');
    const res = await create(agent.auth, { title: 'Global', body: 'Texto', shared: true });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CANNED_SHARED_FORBIDDEN');

    const shared = await create(supervisor.auth, {
      title: 'Global',
      body: 'Texto',
      shared: true,
    }).expect(201);
    await request(app)
      .patch(`${api}/canned-responses/${shared.body.id}`)
      .set('Authorization', agent.auth)
      .send({ title: 'Cambiada' })
      .expect(403);
    await request(app)
      .delete(`${api}/canned-responses/${shared.body.id}`)
      .set('Authorization', supervisor.auth)
      .expect(204);
  });

  it('lets only the owner edit or delete an own response, and share it with permission', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const agent = await signedIn(app, 'agent');
    const other = await signedIn(app, 'agent');
    const mine = await create(agent.auth, { title: 'Mía', body: 'Texto' }).expect(201);

    await request(app)
      .patch(`${api}/canned-responses/${mine.body.id}`)
      .set('Authorization', other.auth)
      .send({ title: 'Robada' })
      .expect(404);
    await request(app)
      .patch(`${api}/canned-responses/${mine.body.id}`)
      .set('Authorization', agent.auth)
      .send({ shared: true })
      .expect(403);
    const edited = await request(app)
      .patch(`${api}/canned-responses/${mine.body.id}`)
      .set('Authorization', agent.auth)
      .send({ title: 'Mía editada' })
      .expect(200);
    expect(edited.body.title).toBe('Mía editada');

    // A supervisor shares one of their own.
    const theirs = await create(supervisor.auth, { title: 'Del supervisor', body: 'Texto' });
    const shared = await request(app)
      .patch(`${api}/canned-responses/${theirs.body.id}`)
      .set('Authorization', supervisor.auth)
      .send({ shared: true })
      .expect(200);
    expect(shared.body).toMatchObject({ shared: true, owner: null });

    await request(app)
      .delete(`${api}/canned-responses/${mine.body.id}`)
      .set('Authorization', agent.auth)
      .expect(204);
  });

  it('is staff only and validates the body', async () => {
    const customer = await signedIn(app, 'customer');
    const agent = await signedIn(app, 'agent');
    await request(app)
      .get(`${api}/canned-responses`)
      .set('Authorization', customer.auth)
      .expect(403);
    await create(agent.auth, { title: 'x', body: '' }).expect(400);
  });
});
