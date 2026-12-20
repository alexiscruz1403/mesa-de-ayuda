import { categorySchema, tagWithCountSchema } from '@helpdesk/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createCustomer, createTicket, db, resetDb, signedIn, testApp } from './helpers';

const app = testApp();

beforeEach(resetDb);

afterAll(async () => {
  await db.$disconnect();
});

describe('categories', () => {
  it('lets the admin manage them and everyone read the active ones', async () => {
    const admin = await signedIn(app, 'admin');
    const department = await db.department.create({ data: { name: 'Facturación' } });

    const created = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', admin.auth)
      .send({ name: 'Pagos', defaultDepartmentId: department.id })
      .expect(201);
    expect(categorySchema.parse(created.body)).toMatchObject({
      name: 'Pagos',
      defaultDepartment: { id: department.id, name: 'Facturación' },
      isActive: true,
      ticketCount: 0,
    });
    await request(app)
      .post('/api/v1/categories')
      .set('Authorization', admin.auth)
      .send({ name: 'Errores', isActive: false })
      .expect(201);
    await request(app)
      .post('/api/v1/categories')
      .set('Authorization', admin.auth)
      .send({ name: 'Pagos' })
      .expect(409);

    const customer = await signedIn(app, 'customer');
    const forCustomer = await request(app)
      .get('/api/v1/categories')
      .set('Authorization', customer.auth)
      .expect(200);
    expect(forCustomer.body.map((c: { name: string }) => c.name)).toEqual(['Pagos']);

    const forAdmin = await request(app)
      .get('/api/v1/categories')
      .set('Authorization', admin.auth)
      .expect(200);
    expect(forAdmin.body).toHaveLength(2);
  });

  it('is admin only for writes', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    await request(app)
      .post('/api/v1/categories')
      .set('Authorization', supervisor.auth)
      .send({ name: 'Pagos' })
      .expect(403);
  });

  it('refuses to delete a category with tickets', async () => {
    const admin = await signedIn(app, 'admin');
    const category = await db.category.create({ data: { name: 'Pagos' } });
    const customer = await createCustomer();
    const ticket = await createTicket({ customerId: customer.id });
    await db.ticket.update({ where: { id: ticket.id }, data: { categoryId: category.id } });

    const res = await request(app)
      .delete(`/api/v1/categories/${category.id}`)
      .set('Authorization', admin.auth)
      .expect(409);
    expect(res.body.error.code).toBe('CATEGORY_IN_USE');

    const unused = await db.category.create({ data: { name: 'Otros' } });
    await request(app)
      .delete(`/api/v1/categories/${unused.id}`)
      .set('Authorization', admin.auth)
      .expect(204);
  });
});

describe('tags', () => {
  it('lets supervisors manage them, agents read them and keeps customers out', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const created = await request(app)
      .post('/api/v1/tags')
      .set('Authorization', supervisor.auth)
      .send({ name: 'vip', color: '#e5484d' })
      .expect(201);
    expect(tagWithCountSchema.parse(created.body)).toMatchObject({ name: 'vip', color: '#E5484D' });

    await request(app)
      .patch(`/api/v1/tags/${created.body.id}`)
      .set('Authorization', supervisor.auth)
      .send({ color: 'red' })
      .expect(400);

    const agent = await signedIn(app, 'agent');
    const list = await request(app)
      .get('/api/v1/tags')
      .set('Authorization', agent.auth)
      .expect(200);
    expect(list.body).toHaveLength(1);
    await request(app)
      .post('/api/v1/tags')
      .set('Authorization', agent.auth)
      .send({ name: 'urgente' })
      .expect(403);

    const customer = await signedIn(app, 'customer');
    await request(app).get('/api/v1/tags').set('Authorization', customer.auth).expect(403);

    await request(app)
      .delete(`/api/v1/tags/${created.body.id}`)
      .set('Authorization', supervisor.auth)
      .expect(204);
  });
});
