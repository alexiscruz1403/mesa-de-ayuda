import { customerSchema } from '@helpdesk/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createCustomer, db, login, resetDb, signedIn, testApp } from './helpers';

const app = testApp();

beforeEach(resetDb);

afterAll(async () => {
  await db.$disconnect();
});

describe('customers', () => {
  it('lets an agent create, search, read and edit customers', async () => {
    const agent = await signedIn(app, 'agent');
    const company = await db.company.create({ data: { name: 'Acme SA', domain: 'acme.com' } });

    const created = await request(app)
      .post('/api/v1/customers')
      .set('Authorization', agent.auth)
      .send({ email: 'Lucia@Acme.com', fullName: 'Lucía Gómez', phone: '', companyId: company.id })
      .expect(201);
    expect(customerSchema.parse(created.body)).toMatchObject({
      email: 'lucia@acme.com',
      phone: null,
      hasAccount: false,
      company: { id: company.id, name: 'Acme SA' },
    });

    const search = await request(app)
      .get('/api/v1/customers?q=acme')
      .set('Authorization', agent.auth)
      .expect(200);
    expect(search.body.data).toHaveLength(1);

    const edited = await request(app)
      .patch(`/api/v1/customers/${created.body.id}`)
      .set('Authorization', agent.auth)
      .send({ notes: 'Prefiere WhatsApp', companyId: null })
      .expect(200);
    expect(edited.body).toMatchObject({ notes: 'Prefiere WhatsApp', company: null });
  });

  it('paginates by name', async () => {
    const agent = await signedIn(app, 'agent');
    for (const name of ['Ana', 'Beto', 'Ciro']) await createCustomer({ fullName: name });
    const first = await request(app)
      .get('/api/v1/customers?limit=2')
      .set('Authorization', agent.auth)
      .expect(200);
    const second = await request(app)
      .get(`/api/v1/customers?limit=2&cursor=${first.body.nextCursor}`)
      .set('Authorization', agent.auth)
      .expect(200);
    expect(
      [...first.body.data, ...second.body.data].map((c: { fullName: string }) => c.fullName),
    ).toEqual(['Ana', 'Beto', 'Ciro']);
  });

  it('rejects duplicated emails and unknown companies', async () => {
    const agent = await signedIn(app, 'agent');
    const existing = await createCustomer();
    await request(app)
      .post('/api/v1/customers')
      .set('Authorization', agent.auth)
      .send({ email: existing.email, fullName: 'Copia Cliente' })
      .expect(409);
    await request(app)
      .post('/api/v1/customers')
      .set('Authorization', agent.auth)
      .send({
        email: 'nuevo@x.com',
        fullName: 'Nuevo Cliente',
        companyId: '00000000-0000-4000-8000-000000000000',
      })
      .expect(400);
  });

  it('soft deletes for supervisors only and blocks the customer login', async () => {
    const agent = await signedIn(app, 'agent');
    const supervisor = await signedIn(app, 'supervisor');
    const customer = await createCustomer();
    await login(app, customer.email, 'customer');

    await request(app)
      .delete(`/api/v1/customers/${customer.id}`)
      .set('Authorization', agent.auth)
      .expect(403);
    await request(app)
      .delete(`/api/v1/customers/${customer.id}`)
      .set('Authorization', supervisor.auth)
      .expect(204);
    await request(app)
      .get(`/api/v1/customers/${customer.id}`)
      .set('Authorization', agent.auth)
      .expect(404);
    expect(
      await db.refreshToken.count({ where: { customerId: customer.id, revokedAt: null } }),
    ).toBe(0);
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: customer.email, password: 'Demo1234!', type: 'customer' })
      .expect(403);
  });

  it('is closed to customers', async () => {
    const customer = await signedIn(app, 'customer');
    await request(app).get('/api/v1/customers').set('Authorization', customer.auth).expect(403);
    await request(app).get('/api/v1/companies').set('Authorization', customer.auth).expect(403);
  });
});

describe('companies', () => {
  it('creates, lists with customer count and soft deletes', async () => {
    const agent = await signedIn(app, 'agent');
    const admin = await signedIn(app, 'admin');
    const created = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', agent.auth)
      .send({ name: 'Globex', domain: 'Globex.com', notes: '' })
      .expect(201);
    expect(created.body).toMatchObject({ domain: 'globex.com', notes: null, customerCount: 0 });
    await db.customer.create({
      data: { email: 'h@globex.com', fullName: 'Homero', companyId: created.body.id },
    });

    const list = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', agent.auth)
      .expect(200);
    expect(list.body.data[0]).toMatchObject({ name: 'Globex', customerCount: 1 });

    await request(app)
      .delete(`/api/v1/companies/${created.body.id}`)
      .set('Authorization', agent.auth)
      .expect(403);
    await request(app)
      .delete(`/api/v1/companies/${created.body.id}`)
      .set('Authorization', admin.auth)
      .expect(204);
    const customer = await db.customer.findUniqueOrThrow({ where: { email: 'h@globex.com' } });
    expect(customer.companyId).toBeNull();
  });

  it('validates the domain', async () => {
    const agent = await signedIn(app, 'agent');
    await request(app)
      .post('/api/v1/companies')
      .set('Authorization', agent.auth)
      .send({ name: 'Mala', domain: 'no es dominio' })
      .expect(400);
  });
});
