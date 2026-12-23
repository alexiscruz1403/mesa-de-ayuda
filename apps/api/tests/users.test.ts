import { createUserResponseSchema, userSchema } from '@helpdesk/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createStaff, db, resetDb, signedIn, testApp } from './helpers';

const app = testApp();

beforeEach(async () => {
  await resetDb();
  app.mailer.sent.length = 0;
  app.mailer.fail = false;
});

afterAll(async () => {
  await db.$disconnect();
});

describe('POST /users', () => {
  it('creates a staff user with a one-time temporary password and an invitation', async () => {
    const admin = await signedIn(app, 'admin');
    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', admin.auth)
      .send({ email: 'Nuevo@Demo.mesadeayuda', fullName: 'Nuevo Agente', role: 'agent' })
      .expect(201);
    const body = createUserResponseSchema.parse(res.body);
    expect(body.user).toMatchObject({
      email: 'nuevo@demo.mesadeayuda',
      role: 'agent',
      maxActiveTickets: 10,
    });
    expect(body.invitationSent).toBe(true);

    const email = app.mailer.lastTo('nuevo@demo.mesadeayuda');
    expect(email?.text).toContain('/reset-password?token=');
    expect(email?.text).not.toContain(body.temporaryPassword);

    // The temporary password works.
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'nuevo@demo.mesadeayuda', password: body.temporaryPassword, type: 'staff' })
      .expect(200);
  });

  it('still creates the user when the email fails', async () => {
    const admin = await signedIn(app, 'admin');
    app.mailer.fail = true;
    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', admin.auth)
      .send({ email: 'sin-mail@demo.mesadeayuda', fullName: 'Sin Mail', role: 'supervisor' })
      .expect(201);
    expect(res.body.invitationSent).toBe(false);
  });

  it('rejects a duplicated email', async () => {
    const admin = await signedIn(app, 'admin');
    const existing = await createStaff('agent');
    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', admin.auth)
      .send({ email: existing.email, fullName: 'Copia', role: 'agent' })
      .expect(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it.each(['supervisor', 'agent', 'customer'] as const)('is forbidden for %s', async (role) => {
    const actor = await signedIn(app, role);
    await request(app)
      .post('/api/v1/users')
      .set('Authorization', actor.auth)
      .send({ email: 'x@demo.mesadeayuda', fullName: 'X Y', role: 'agent' })
      .expect(403);
  });
});

describe('GET /users', () => {
  it('lists with filters and cursor pagination for supervisors', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    for (const name of ['Ana', 'Bruno', 'Carla']) await createStaff('agent', { fullName: name });
    await createStaff('admin', { fullName: 'Zoe' });

    const first = await request(app)
      .get('/api/v1/users?role=agent&limit=2')
      .set('Authorization', supervisor.auth)
      .expect(200);
    expect(first.body.data.map((u: { fullName: string }) => u.fullName)).toEqual(['Ana', 'Bruno']);
    expect(first.body.nextCursor).toBeTruthy();
    userSchema.parse(first.body.data[0]);

    const second = await request(app)
      .get(`/api/v1/users?role=agent&limit=2&cursor=${first.body.nextCursor}`)
      .set('Authorization', supervisor.auth)
      .expect(200);
    expect(second.body.data.map((u: { fullName: string }) => u.fullName)).toEqual(['Carla']);
    expect(second.body.nextCursor).toBeNull();

    const search = await request(app)
      .get('/api/v1/users?q=zo')
      .set('Authorization', supervisor.auth)
      .expect(200);
    expect(search.body.data).toHaveLength(1);
  });

  it('rejects a malformed cursor', async () => {
    const admin = await signedIn(app, 'admin');
    const res = await request(app)
      .get('/api/v1/users?cursor=zzz')
      .set('Authorization', admin.auth)
      .expect(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('is forbidden for agents and customers', async () => {
    for (const role of ['agent', 'customer'] as const) {
      const actor = await signedIn(app, role);
      await request(app).get('/api/v1/users').set('Authorization', actor.auth).expect(403);
    }
  });
});

describe('PATCH and DELETE /users/:id', () => {
  it('edits role and limit', async () => {
    const admin = await signedIn(app, 'admin');
    const agent = await createStaff('agent');
    const res = await request(app)
      .patch(`/api/v1/users/${agent.id}`)
      .set('Authorization', admin.auth)
      .send({ role: 'supervisor', maxActiveTickets: 25 })
      .expect(200);
    expect(res.body).toMatchObject({ role: 'supervisor', maxActiveTickets: 25 });
  });

  it('deactivates a user and closes their sessions', async () => {
    const admin = await signedIn(app, 'admin');
    const agent = await signedIn(app, 'agent');
    const res = await request(app)
      .delete(`/api/v1/users/${agent.id}`)
      .set('Authorization', admin.auth)
      .expect(200);
    expect(res.body).toMatchObject({ isActive: false, presence: 'offline' });
    expect(await db.refreshToken.count({ where: { userId: agent.id, revokedAt: null } })).toBe(0);
  });

  it('does not let an admin deactivate or demote themselves', async () => {
    const admin = await signedIn(app, 'admin');
    await request(app)
      .delete(`/api/v1/users/${admin.id}`)
      .set('Authorization', admin.auth)
      .expect(400);
    await request(app)
      .patch(`/api/v1/users/${admin.id}`)
      .set('Authorization', admin.auth)
      .send({ role: 'agent' })
      .expect(400);
  });

  it('answers 404 for unknown ids and 400 for malformed ones', async () => {
    const admin = await signedIn(app, 'admin');
    const missing = await request(app)
      .get('/api/v1/users/00000000-0000-4000-8000-000000000000')
      .set('Authorization', admin.auth)
      .expect(404);
    expect(missing.body.error.code).toBe('USER_NOT_FOUND');
    await request(app).get('/api/v1/users/abc').set('Authorization', admin.auth).expect(400);
  });
});

describe('PATCH /users/me/presence', () => {
  it('lets any staff member change their presence', async () => {
    const agent = await signedIn(app, 'agent');
    const res = await request(app)
      .patch('/api/v1/users/me/presence')
      .set('Authorization', agent.auth)
      .send({ presence: 'online' })
      .expect(200);
    expect(res.body.presence).toBe('online');
    expect(res.body.lastSeenAt).toBeTruthy();
  });

  it('is forbidden for customers', async () => {
    const customer = await signedIn(app, 'customer');
    await request(app)
      .patch('/api/v1/users/me/presence')
      .set('Authorization', customer.auth)
      .send({ presence: 'online' })
      .expect(403);
  });
});
