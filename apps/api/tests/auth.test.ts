import { authSessionSchema, meResponseSchema } from '@helpdesk/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/lib/tokens';
import {
  PASSWORD,
  cookieValue,
  createCustomer,
  createStaff,
  db,
  login,
  resetDb,
  testApp,
} from './helpers';

const app = testApp();

beforeEach(async () => {
  await resetDb();
  app.mailer.sent.length = 0;
});

afterAll(async () => {
  await db.$disconnect();
});

/** Cookie header (name=value pairs) from a Set-Cookie list, for the next request. */
const cookieHeader = (cookies: string[]) => cookies.map((c) => c.split(';')[0]).join('; ');

describe('POST /auth/register', () => {
  it('creates a customer, signs them in and sends the welcome email', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Ana Pérez', email: 'Ana@Example.com', password: 'secreta123' })
      .expect(201);
    const session = authSessionSchema.parse(res.body);
    expect(session.user).toMatchObject({
      kind: 'customer',
      role: 'customer',
      email: 'ana@example.com',
    });
    expect(session.permissions).toEqual(['tickets:create', 'tickets:read:own']);

    const cookies = res.headers['set-cookie'] as unknown as string[];
    expect(cookies.find((c) => c.startsWith('refresh_token='))).toMatch(/HttpOnly/);
    expect(cookies.find((c) => c.startsWith('refresh_token='))).toMatch(/Path=\/api\/v1\/auth/);
    expect(cookieValue(cookies, 'hd_session')).toBe('customer');

    await new Promise((resolve) => setImmediate(resolve));
    expect(app.mailer.lastTo('ana@example.com')?.subject).toContain('Tu cuenta está lista');
  });

  it('rejects an email that already has a customer', async () => {
    await createCustomer({ email: 'taken@example.com', withPassword: false });
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Otra', email: 'taken@example.com', password: 'secreta123' })
      .expect(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('validates the body', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'A', email: 'no', password: '123' })
      .expect(400);
    expect(res.body.error.details.map((d: { path: string }) => d.path).sort()).toEqual([
      'email',
      'fullName',
      'password',
    ]);
  });
});

describe('POST /auth/login', () => {
  it('signs in staff with their role and permissions', async () => {
    const user = await createStaff('supervisor');
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: user.email.toUpperCase(), password: PASSWORD, type: 'staff' })
      .expect(200);
    expect(res.body.user).toMatchObject({ id: user.id, kind: 'staff', role: 'supervisor' });
    expect(res.body.permissions).toContain('teams:members:manage');
  });

  it('does not mix staff and customer accounts', async () => {
    const customer = await createCustomer();
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: customer.email, password: PASSWORD, type: 'staff' })
      .expect(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('answers the same for a wrong password and an unknown email', async () => {
    const user = await createStaff('agent');
    const wrong = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'nope', type: 'staff' })
      .expect(401);
    const unknown = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ghost@test.helpdesk', password: 'nope', type: 'staff' })
      .expect(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('rejects customers created by an agent until they choose a password', async () => {
    const customer = await createCustomer({ withPassword: false });
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: customer.email, password: PASSWORD, type: 'customer' })
      .expect(401);
  });

  it('blocks deactivated staff', async () => {
    const user = await createStaff('agent', { isActive: false });
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: PASSWORD, type: 'staff' })
      .expect(403);
    expect(res.body.error.code).toBe('ACCOUNT_DISABLED');
  });
});

describe('GET /auth/me', () => {
  it('returns the profile with a valid access token', async () => {
    const user = await createStaff('agent');
    const { token } = await login(app, user.email, 'staff');
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(meResponseSchema.parse(res.body).user.id).toBe(user.id);
  });

  it('requires a bearer token', async () => {
    const res = await request(app).get('/api/v1/auth/me').expect(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
    await request(app).get('/api/v1/auth/me').set('Authorization', 'Bearer nope').expect(401);
  });
});

describe('POST /auth/refresh', () => {
  it('rotates the refresh token', async () => {
    const user = await createStaff('agent');
    const { cookies } = await login(app, user.email, 'staff');
    const first = cookieValue(cookies, 'refresh_token')!;

    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader(cookies))
      .expect(200);
    const second = cookieValue(res.headers['set-cookie'] as unknown as string[], 'refresh_token');
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
    expect(res.body.accessToken).toBeTruthy();

    const old = await db.refreshToken.findUnique({ where: { tokenHash: hashToken(first) } });
    expect(old?.revokedAt).not.toBeNull();
  });

  it('treats an immediate second use as a race between tabs', async () => {
    const user = await createStaff('agent');
    const { cookies } = await login(app, user.email, 'staff');
    await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader(cookies))
      .expect(200);
    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader(cookies))
      .expect(401);
    expect(res.body.error.code).toBe('REFRESH_RACE');
    expect(await db.refreshToken.count({ where: { userId: user.id, revokedAt: null } })).toBe(1);
  });

  it('revokes every session when an old token is reused', async () => {
    const user = await createStaff('agent');
    const { cookies } = await login(app, user.email, 'staff');
    await login(app, user.email, 'staff'); // a second device
    const raw = cookieValue(cookies, 'refresh_token')!;
    await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader(cookies))
      .expect(200);
    // Pretend the rotation happened long ago: this is a stolen token, not a race.
    await db.refreshToken.update({
      where: { tokenHash: hashToken(raw) },
      data: { revokedAt: new Date(Date.now() - 60_000) },
    });

    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader(cookies))
      .expect(401);
    expect(res.body.error.code).toBe('SESSION_REVOKED');
    expect(await db.refreshToken.count({ where: { userId: user.id, revokedAt: null } })).toBe(0);
  });

  it('rejects expired tokens and missing cookies', async () => {
    const user = await createStaff('agent');
    const { cookies } = await login(app, user.email, 'staff');
    await db.refreshToken.updateMany({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader(cookies))
      .expect(401);
    expect(expired.body.error.code).toBe('SESSION_EXPIRED');
    const missing = await request(app).post('/api/v1/auth/refresh').expect(401);
    expect(missing.body.error.code).toBe('NO_SESSION');
  });

  it('does not refresh a user deactivated after signing in', async () => {
    const user = await createStaff('agent');
    const { cookies } = await login(app, user.email, 'staff');
    await db.user.update({ where: { id: user.id }, data: { isActive: false } });
    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader(cookies))
      .expect(401);
    expect(res.body.error.code).toBe('ACCOUNT_DISABLED');
  });
});

describe('POST /auth/logout', () => {
  it('revokes the session and clears the cookies', async () => {
    const customer = await createCustomer();
    const { cookies } = await login(app, customer.email, 'customer');
    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', cookieHeader(cookies))
      .expect(204);
    expect(cookieValue(res.headers['set-cookie'] as unknown as string[], 'refresh_token')).toBe('');
    await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader(cookies))
      .expect(401);
  });
});

describe('password recovery', () => {
  const resetLink = (to: string) => {
    const text = app.mailer.lastTo(to)?.text ?? '';
    const url = /http\S+reset-password\S+/.exec(text)?.[0];
    return new URL(url!);
  };

  it('emails a single-use link that sets a new password and closes the sessions', async () => {
    const customer = await createCustomer({ email: 'olvido@example.com' });
    const { cookies } = await login(app, customer.email, 'customer');

    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'olvido@example.com', type: 'customer' })
      .expect(204);
    const link = resetLink('olvido@example.com');
    expect(link.origin).toBe('http://localhost:3002');
    const token = link.searchParams.get('token')!;

    await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'nueva-clave-1' })
      .expect(204);
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: customer.email, password: 'nueva-clave-1', type: 'customer' })
      .expect(200);
    // Old sessions are gone and the link does not work twice.
    await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader(cookies))
      .expect(401);
    await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'otra-clave-2' })
      .expect(400);
  });

  it('lets a customer created by an agent choose a password', async () => {
    const customer = await createCustomer({ email: 'sin-cuenta@example.com', withPassword: false });
    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: customer.email, type: 'customer' })
      .expect(204);
    const token = resetLink(customer.email).searchParams.get('token')!;
    await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'primera-1' })
      .expect(204);
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: customer.email, password: 'primera-1', type: 'customer' })
      .expect(200);
  });

  it('answers 204 without sending anything for unknown emails', async () => {
    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'nadie@example.com', type: 'staff' })
      .expect(204);
    expect(app.mailer.sent).toHaveLength(0);
  });

  it('rejects expired tokens', async () => {
    const user = await createStaff('agent');
    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: user.email, type: 'staff' })
      .expect(204);
    const token = resetLink(user.email).searchParams.get('token')!;
    await db.passwordResetToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'nueva-clave-1' })
      .expect(400);
  });
});
