import { teamSchema } from '@helpdesk/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createStaff, db, resetDb, signedIn, testApp } from './helpers';

const app = testApp();

beforeEach(resetDb);

afterAll(async () => {
  await db.$disconnect();
});

async function department(name = 'Soporte tÃ©cnico') {
  return db.department.create({ data: { name } });
}

async function team(departmentId: string, name = 'Nivel 1') {
  return db.team.create({ data: { departmentId, name } });
}

describe('departments', () => {
  it('lets the admin create, rename and delete, and staff read', async () => {
    const admin = await signedIn(app, 'admin');
    const agent = await signedIn(app, 'agent');

    const created = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', admin.auth)
      .send({ name: 'FacturaciÃ³n', description: 'Cobros' })
      .expect(201);
    expect(created.body).toMatchObject({ name: 'FacturaciÃ³n', teamCount: 0 });

    const list = await request(app)
      .get('/api/v1/departments')
      .set('Authorization', agent.auth)
      .expect(200);
    expect(list.body).toHaveLength(1);

    await request(app)
      .patch(`/api/v1/departments/${created.body.id}`)
      .set('Authorization', admin.auth)
      .send({ name: 'Cobranzas' })
      .expect(200);
    await request(app)
      .delete(`/api/v1/departments/${created.body.id}`)
      .set('Authorization', admin.auth)
      .expect(204);
  });

  it('rejects duplicated names and deleting a department with teams', async () => {
    const admin = await signedIn(app, 'admin');
    const dep = await department();
    await team(dep.id);
    const dup = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', admin.auth)
      .send({ name: 'Soporte tÃ©cnico' })
      .expect(409);
    expect(dup.body.error.code).toBe('DEPARTMENT_NAME_TAKEN');
    const del = await request(app)
      .delete(`/api/v1/departments/${dep.id}`)
      .set('Authorization', admin.auth)
      .expect(409);
    expect(del.body.error.code).toBe('DEPARTMENT_HAS_TEAMS');
  });

  it('is read only for supervisors and closed to customers', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const customer = await signedIn(app, 'customer');
    await request(app)
      .post('/api/v1/departments')
      .set('Authorization', supervisor.auth)
      .send({ name: 'Ventas' })
      .expect(403);
    await request(app).get('/api/v1/departments').set('Authorization', customer.auth).expect(403);
  });
});

describe('teams', () => {
  it('lets the admin create a team and manage its members', async () => {
    const admin = await signedIn(app, 'admin');
    const dep = await department();
    const agent = await createStaff('agent', { fullName: 'Agente Uno' });

    const created = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', admin.auth)
      .send({ departmentId: dep.id, name: 'Nivel 1' })
      .expect(201);
    expect(teamSchema.parse(created.body)).toMatchObject({
      assignStrategy: 'round_robin',
      members: [],
    });

    const withMember = await request(app)
      .post(`/api/v1/teams/${created.body.id}/members`)
      .set('Authorization', admin.auth)
      .send({ userId: agent.id })
      .expect(200);
    expect(withMember.body.members).toEqual([
      expect.objectContaining({ userId: agent.id, fullName: 'Agente Uno', isLead: false }),
    ]);

    const filtered = await request(app)
      .get(`/api/v1/teams?departmentId=${dep.id}`)
      .set('Authorization', admin.auth)
      .expect(200);
    expect(filtered.body).toHaveLength(1);

    const without = await request(app)
      .delete(`/api/v1/teams/${created.body.id}/members/${agent.id}`)
      .set('Authorization', admin.auth)
      .expect(200);
    expect(without.body.members).toEqual([]);
  });

  it('rejects duplicated names inside a department and unknown departments', async () => {
    const admin = await signedIn(app, 'admin');
    const dep = await department();
    await team(dep.id, 'Nivel 1');
    await request(app)
      .post('/api/v1/teams')
      .set('Authorization', admin.auth)
      .send({ departmentId: dep.id, name: 'Nivel 1' })
      .expect(409);
    const res = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', admin.auth)
      .send({ departmentId: '00000000-0000-4000-8000-000000000000', name: 'Equipo X' })
      .expect(404);
    expect(res.body.error.code).toBe('DEPARTMENT_NOT_FOUND');
  });

  it('lets a supervisor manage only the teams they lead', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const dep = await department();
    const led = await team(dep.id, 'Liderado');
    const other = await team(dep.id, 'Ajeno');
    await db.teamMember.create({ data: { teamId: led.id, userId: supervisor.id, isLead: true } });
    const agent = await createStaff('agent');

    await request(app)
      .post(`/api/v1/teams/${led.id}/members`)
      .set('Authorization', supervisor.auth)
      .send({ userId: agent.id })
      .expect(200);
    await request(app)
      .patch(`/api/v1/teams/${led.id}`)
      .set('Authorization', supervisor.auth)
      .send({ assignStrategy: 'least_loaded' })
      .expect(200);

    const forbidden = await request(app)
      .post(`/api/v1/teams/${other.id}/members`)
      .set('Authorization', supervisor.auth)
      .send({ userId: agent.id })
      .expect(403);
    expect(forbidden.body.error.code).toBe('NOT_TEAM_LEAD');
    await request(app)
      .post('/api/v1/teams')
      .set('Authorization', supervisor.auth)
      .send({ departmentId: dep.id, name: 'Nuevo' })
      .expect(403);
  });

  it('does not let agents change teams', async () => {
    const agent = await signedIn(app, 'agent');
    const dep = await department();
    const t = await team(dep.id);
    await request(app).get('/api/v1/teams').set('Authorization', agent.auth).expect(200);
    await request(app)
      .post(`/api/v1/teams/${t.id}/members`)
      .set('Authorization', agent.auth)
      .send({ userId: agent.id })
      .expect(403);
  });

  it('rejects adding a deactivated user', async () => {
    const admin = await signedIn(app, 'admin');
    const dep = await department();
    const t = await team(dep.id);
    const inactive = await createStaff('agent', { isActive: false });
    await request(app)
      .post(`/api/v1/teams/${t.id}/members`)
      .set('Authorization', admin.auth)
      .send({ userId: inactive.id })
      .expect(400);
  });
});
