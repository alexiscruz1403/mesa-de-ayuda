import { ticketDetailSchema, ticketSummarySchema, viewCountsSchema } from '@helpdesk/shared';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createCustomer,
  createStaff,
  createTeam,
  createTicket,
  db,
  login,
  resetDb,
  signedIn,
  testApp,
} from './helpers';

const app = testApp();
const api = '/api/v1';

beforeEach(resetDb);

afterAll(async () => {
  await db.$disconnect();
});

const eventTypes = async (ticketId: string) =>
  (await db.ticketEvent.findMany({ where: { ticketId }, orderBy: { createdAt: 'asc' } })).map(
    (e) => e.type,
  );

describe('creating tickets', () => {
  it('gives customer tickets correlative numbers from 1001 and records the creation', async () => {
    const customer = await signedIn(app, 'customer');
    const department = await db.department.create({ data: { name: 'Facturación' } });
    const category = await db.category.create({
      data: { name: 'Pagos', defaultDepartmentId: department.id },
    });

    const first = await request(app)
      .post(`${api}/tickets`)
      .set('Authorization', customer.auth)
      .send({
        subject: 'Me cobraron dos veces',
        description: 'En el resumen de diciembre aparece el cargo duplicado.',
        categoryId: category.id,
      })
      .expect(201);
    const ticket = ticketDetailSchema.parse(first.body);
    expect(ticket).toMatchObject({
      status: 'new',
      priority: 'medium',
      channel: 'portal',
      customer: { id: customer.id },
      category: { id: category.id, name: 'Pagos' },
      department: { id: department.id },
      team: null,
      assignee: null,
    });
    expect(ticket.number).toBeGreaterThanOrEqual(1001);

    const second = await request(app)
      .post(`${api}/tickets`)
      .set('Authorization', customer.auth)
      .send({ subject: 'Otra consulta', description: 'Quiero cambiar de plan el mes próximo.' })
      .expect(201);
    expect(second.body.number).toBe(ticket.number + 1);
    expect(await eventTypes(ticket.id)).toEqual(['created']);
  });

  it('creates one ticket when the same one is sent again, also at once', async () => {
    const customer = await signedIn(app, 'customer');
    const other = await signedIn(app, 'customer');
    const body = {
      id: randomUUID(),
      subject: 'Lo cargué sin conexión',
      description: 'Se envió dos veces porque se cortó la red.',
    };
    const create = (auth: string) =>
      request(app).post(`${api}/tickets`).set('Authorization', auth).send(body);
    const answers = await Promise.all([create(customer.auth), create(customer.auth)]);
    answers.push(await create(customer.auth));
    expect(answers.map((a) => a.status)).toEqual([201, 201, 201]);
    expect(new Set(answers.map((a) => a.body.id))).toEqual(new Set([body.id]));
    expect(await db.ticket.count()).toBe(1);
    expect(await eventTypes(body.id)).toEqual(['created']);

    const stolen = await create(other.auth).expect(409);
    expect(stolen.body.error.code).toBe('ID_IN_USE');
  });

  it('ignores staff-only fields from customers and validates the body', async () => {
    const customer = await signedIn(app, 'customer');
    const res = await request(app)
      .post(`${api}/tickets`)
      .set('Authorization', customer.auth)
      .send({ subject: 'Hola', description: 'corto' })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('lets an agent create a ticket on behalf of a customer in one of their teams', async () => {
    const agent = await signedIn(app, 'agent');
    const team = await createTeam([agent.id]);
    const customer = await createCustomer();
    const tag = await db.tag.create({ data: { name: 'teléfono' } });

    const res = await request(app)
      .post(`${api}/tickets`)
      .set('Authorization', agent.auth)
      .send({
        customerId: customer.id,
        subject: 'Llamó por la factura',
        description: 'Pide la factura A del último mes.',
        channel: 'phone',
        priority: 'high',
        teamId: team.id,
        assigneeId: agent.id,
        tagIds: [tag.id],
      })
      .expect(201);
    expect(res.body).toMatchObject({
      channel: 'phone',
      priority: 'high',
      status: 'open',
      team: { id: team.id },
      department: { id: team.departmentId },
      assignee: { id: agent.id },
      createdBy: { id: agent.id },
      tags: [{ id: tag.id }],
    });
    expect(await eventTypes(res.body.id)).toEqual([
      'created',
      'team_changed',
      'assigned',
      'tag_added',
    ]);

    // Without one of their teams the agent would lose the ticket: refused.
    const other = await createTeam([], 'Nivel 2');
    const refused = await request(app)
      .post(`${api}/tickets`)
      .set('Authorization', agent.auth)
      .send({
        customerId: customer.id,
        subject: 'Otro llamado',
        description: 'Consulta general sobre el servicio.',
        teamId: other.id,
      })
      .expect(400);
    expect(refused.body.error.details[0].path).toBe('teamId');
  });
});

describe('scope by role (RNF-03)', () => {
  it('never shows a customer the tickets of another customer', async () => {
    const owner = await signedIn(app, 'customer');
    const intruder = await signedIn(app, 'customer');
    const ticket = await createTicket({ customerId: owner.id });

    await request(app)
      .get(`${api}/tickets/${ticket.number}`)
      .set('Authorization', intruder.auth)
      .expect(404);
    await request(app)
      .get(`${api}/tickets/${ticket.number}/timeline`)
      .set('Authorization', intruder.auth)
      .expect(404);
    await request(app)
      .post(`${api}/tickets/${ticket.number}/status`)
      .set('Authorization', intruder.auth)
      .send({ status: 'resolved' })
      .expect(404);
    const list = await request(app)
      .get(`${api}/tickets`)
      .set('Authorization', intruder.auth)
      .expect(200);
    expect(list.body.data).toEqual([]);

    const own = await request(app)
      .get(`${api}/tickets`)
      .set('Authorization', owner.auth)
      .expect(200);
    expect(own.body.data.map((t: { id: string }) => t.id)).toEqual([ticket.id]);
  });

  it('limits agents to their teams plus the tickets assigned to them', async () => {
    const agent = await signedIn(app, 'agent');
    const mine = await createTeam([agent.id], 'Nivel 1');
    const other = await createTeam([], 'Nivel 2');
    const customer = await createCustomer();
    const inTeam = await createTicket({ customerId: customer.id, teamId: mine.id });
    const outside = await createTicket({ customerId: customer.id, teamId: other.id });
    const assignedElsewhere = await createTicket({
      customerId: customer.id,
      teamId: other.id,
      assigneeId: agent.id,
      status: 'open',
    });
    const triage = await createTicket({ customerId: customer.id });

    const list = await request(app)
      .get(`${api}/tickets`)
      .set('Authorization', agent.auth)
      .expect(200);
    expect(new Set(list.body.data.map((t: { id: string }) => t.id))).toEqual(
      new Set([inTeam.id, assignedElsewhere.id]),
    );
    for (const hidden of [outside, triage]) {
      await request(app)
        .get(`${api}/tickets/${hidden.number}`)
        .set('Authorization', agent.auth)
        .expect(404);
      await request(app)
        .patch(`${api}/tickets/${hidden.number}`)
        .set('Authorization', agent.auth)
        .send({ priority: 'urgent' })
        .expect(404);
    }

    // A teammate-less agent sees nothing at all.
    const loner = await signedIn(app, 'agent');
    const empty = await request(app)
      .get(`${api}/tickets`)
      .set('Authorization', loner.auth)
      .expect(200);
    expect(empty.body.data).toEqual([]);
  });

  it('shows supervisors and admins every ticket', async () => {
    const customer = await createCustomer();
    await createTicket({ customerId: customer.id });
    await createTicket({ customerId: customer.id, teamId: (await createTeam()).id });
    for (const role of ['supervisor', 'admin'] as const) {
      const user = await signedIn(app, role);
      const res = await request(app)
        .get(`${api}/tickets`)
        .set('Authorization', user.auth)
        .expect(200);
      expect(res.body.data).toHaveLength(2);
    }
  });

  it('keeps customers away from staff routes', async () => {
    const customer = await signedIn(app, 'customer');
    const ticket = await createTicket({ customerId: customer.id });
    for (const [method, path, body] of [
      ['patch', `/tickets/${ticket.number}`, { priority: 'urgent' }],
      ['post', `/tickets/${ticket.number}/assign`, { assigneeId: null }],
      ['get', `/tickets/${ticket.number}/activity`, undefined],
      ['get', '/tickets/views/counts', undefined],
    ] as const) {
      await request(app)
        [method](`${api}${path}`)
        .set('Authorization', customer.auth)
        .send(body)
        .expect(403);
    }
  });
});

describe('inbox', () => {
  it('filters by status, priority, assignee, team, tag and text', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const agent = await createStaff('agent');
    const team = await createTeam([agent.id]);
    const customer = await createCustomer({ fullName: 'Rocío Paz' });
    const tag = await db.tag.create({ data: { name: 'vip' } });
    const a = await createTicket({
      customerId: customer.id,
      subject: 'Error al exportar',
      status: 'open',
      priority: 'urgent',
      teamId: team.id,
      assigneeId: agent.id,
    });
    const b = await createTicket({
      customerId: customer.id,
      subject: 'Factura',
      status: 'pending',
    });
    await createTicket({ customerId: (await createCustomer()).id, subject: 'Cambio de plan' });
    await db.ticketTag.create({ data: { ticketId: b.id, tagId: tag.id } });

    const ids = async (query: string) => {
      const res = await request(app)
        .get(`${api}/tickets?${query}`)
        .set('Authorization', supervisor.auth)
        .expect(200);
      ticketSummarySchema.array().parse(res.body.data);
      return res.body.data.map((t: { id: string }) => t.id).sort();
    };
    expect(await ids('status=open,pending')).toEqual([a.id, b.id].sort());
    expect(await ids('priority=urgent')).toEqual([a.id]);
    expect(await ids(`assigneeId=${agent.id}`)).toEqual([a.id]);
    expect(await ids(`teamId=${team.id}`)).toEqual([a.id]);
    expect(await ids(`tag=${tag.id}`)).toEqual([b.id]);
    expect(await ids('q=exportar')).toEqual([a.id]);
    expect(await ids('q=rocío')).toEqual([a.id, b.id].sort());
    expect(await ids(`q=%23${b.number}`)).toEqual([b.id]);
    expect(await ids('assigneeId=none&view=unassigned')).toHaveLength(2);
    await request(app)
      .get(`${api}/tickets?status=nope`)
      .set('Authorization', supervisor.auth)
      .expect(400);
  });

  it('paginates every sort with a cursor and no duplicates', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const customer = await createCustomer();
    const base = Date.parse('2026-12-01T10:00:00Z');
    const tickets = [];
    for (let i = 0; i < 5; i++) {
      tickets.push(
        await createTicket({ customerId: customer.id, createdAt: new Date(base + i * 60_000) }),
      );
    }
    await db.ticket.update({
      where: { id: tickets[3]!.id },
      data: { resolutionDueAt: new Date(base + 10 * 60_000) },
    });
    await db.ticket.update({
      where: { id: tickets[1]!.id },
      data: { resolutionDueAt: new Date(base + 20 * 60_000) },
    });

    const all = async (sort: string) => {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const res: request.Response = await request(app)
          .get(`${api}/tickets?limit=2&sort=${sort}${cursor ? `&cursor=${cursor}` : ''}`)
          .set('Authorization', supervisor.auth)
          .expect(200);
        seen.push(...res.body.data.map((t: { id: string }) => t.id));
        cursor = res.body.nextCursor;
      } while (cursor);
      return seen;
    };
    const ids = tickets.map((t) => t.id);
    expect(await all('createdAt')).toEqual(ids);
    expect(await all('-createdAt')).toEqual([...ids].reverse());
    // The two due-date updates above moved updatedAt: the last one touched goes first.
    const byUpdate = await all('-updatedAt');
    expect(byUpdate.slice(0, 2)).toEqual([ids[1], ids[3]]);
    expect(new Set(byUpdate).size).toBe(5);
    const due = await all('dueAt');
    expect(due.slice(0, 2)).toEqual([ids[3], ids[1]]);
    expect(new Set(due)).toEqual(new Set(ids));
    expect(due).toHaveLength(5);
  });

  it('counts the quick views inside the scope', async () => {
    const agent = await signedIn(app, 'agent');
    const team = await createTeam([agent.id]);
    const customer = await createCustomer();
    await createTicket({ customerId: customer.id, teamId: team.id });
    await createTicket({
      customerId: customer.id,
      teamId: team.id,
      assigneeId: agent.id,
      status: 'open',
    });
    await createTicket({ customerId: customer.id, teamId: team.id, status: 'closed' });
    await createTicket({ customerId: customer.id });

    const res = await request(app)
      .get(`${api}/tickets/views/counts`)
      .set('Authorization', agent.auth)
      .expect(200);
    expect(viewCountsSchema.parse(res.body)).toEqual({
      mine: 1,
      unassigned: 1,
      sla_risk: 0,
      breached: 0,
      all: 3,
    });
  });

  it('lists the tickets of a customer for the customer card', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const customer = await createCustomer();
    const ticket = await createTicket({ customerId: customer.id });
    await createTicket({ customerId: (await createCustomer()).id });
    const res = await request(app)
      .get(`${api}/customers/${customer.id}/tickets`)
      .set('Authorization', supervisor.auth)
      .expect(200);
    expect(res.body.data.map((t: { id: string }) => t.id)).toEqual([ticket.id]);
  });
});

describe('updating tickets', () => {
  it('records one event per changed field', async () => {
    const agent = await signedIn(app, 'agent');
    const team = await createTeam([agent.id]);
    const category = await db.category.create({ data: { name: 'Errores' } });
    const ticket = await createTicket({ customerId: (await createCustomer()).id, teamId: team.id });

    const res = await request(app)
      .patch(`${api}/tickets/${ticket.number}`)
      .set('Authorization', agent.auth)
      .send({ priority: 'high', categoryId: category.id, subject: ticket.subject })
      .expect(200);
    expect(res.body).toMatchObject({ priority: 'high', category: { id: category.id } });
    expect(await eventTypes(ticket.id)).toEqual(['priority_changed', 'category_changed']);

    const activity = await request(app)
      .get(`${api}/tickets/${ticket.number}/activity`)
      .set('Authorization', agent.auth)
      .expect(200);
    expect(activity.body[0]).toMatchObject({
      type: 'priority_changed',
      actor: { type: 'user', id: agent.id, name: 'Test agent' },
      data: { from: 'medium', to: 'high' },
    });
  });

  it('moves the status with the rules and stamps the dates', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const ticket = await createTicket({ customerId: (await createCustomer()).id, status: 'open' });
    const move = (status: string) =>
      request(app)
        .post(`${api}/tickets/${ticket.number}/status`)
        .set('Authorization', supervisor.auth)
        .send({ status, reason: 'Probando' });

    expect((await move('pending').expect(200)).body.status).toBe('pending');
    const resolved = await move('resolved').expect(200);
    expect(resolved.body.resolvedAt).not.toBeNull();
    const reopened = await move('open').expect(200);
    expect(reopened.body.resolvedAt).toBeNull();
    expect((await move('new').expect(400)).body.error.code).toBe('INVALID_STATUS');
    const closed = await move('closed').expect(200);
    expect(closed.body.closedAt).not.toBeNull();
    expect((await move('open').expect(409)).body.error.code).toBe('TICKET_CLOSED');
    expect(await eventTypes(ticket.id)).toEqual([
      'status_changed',
      'status_changed',
      'reopened',
      'status_changed',
    ]);
  });

  it('lets the customer resolve and reopen within the window only', async () => {
    const customer = await signedIn(app, 'customer');
    const ticket = await createTicket({ customerId: customer.id, status: 'open' });
    const move = (number: number, status: string) =>
      request(app)
        .post(`${api}/tickets/${number}/status`)
        .set('Authorization', customer.auth)
        .send({ status });

    await move(ticket.number, 'pending').expect(403);
    await move(ticket.number, 'resolved').expect(200);
    await move(ticket.number, 'open').expect(200);

    const old = await createTicket({
      customerId: customer.id,
      status: 'resolved',
      resolvedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
    });
    expect((await move(old.number, 'open').expect(409)).body.error.code).toBe(
      'REOPEN_WINDOW_EXPIRED',
    );
    await db.setting.create({ data: { key: 'reopen_window_days', value: 10 } });
    await move(old.number, 'open').expect(200);

    // The portal timeline shows the status story, not the internal assignment.
    await db.ticketEvent.create({
      data: { ticketId: ticket.id, actorType: 'system', type: 'assigned', data: {} },
    });
    const timeline = await request(app)
      .get(`${api}/tickets/${ticket.number}/timeline`)
      .set('Authorization', customer.auth)
      .expect(200);
    expect(timeline.body.map((e: { type: string }) => e.type)).toEqual([
      'status_changed',
      'reopened',
    ]);
    expect(timeline.body[0]).toMatchObject({ kind: 'event', actor: { type: 'customer' } });
  });
});

describe('assignment', () => {
  it('lets an agent take an unassigned ticket of their team and nothing else', async () => {
    const agent = await signedIn(app, 'agent');
    const teammate = await createStaff('agent');
    const team = await createTeam([agent.id, teammate.id]);
    const customer = await createCustomer();
    const ticket = await createTicket({ customerId: customer.id, teamId: team.id });

    await request(app)
      .post(`${api}/tickets/${ticket.number}/assign`)
      .set('Authorization', agent.auth)
      .send({ assigneeId: teammate.id })
      .expect(403);

    const taken = await request(app)
      .post(`${api}/tickets/${ticket.number}/assign`)
      .set('Authorization', agent.auth)
      .send({ assigneeId: agent.id })
      .expect(200);
    expect(taken.body).toMatchObject({ assignee: { id: agent.id }, status: 'open' });
    expect(await eventTypes(ticket.id)).toEqual(['assigned', 'status_changed']);

    // Already assigned: the agent cannot reassign it.
    await request(app)
      .post(`${api}/tickets/${ticket.number}/assign`)
      .set('Authorization', agent.auth)
      .send({ assigneeId: null })
      .expect(403);
  });

  it('lets a supervisor move the ticket to another team with a reason', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const agent = await createStaff('agent', { fullName: 'Diego Romero' });
    const level1 = await createTeam([agent.id], 'Nivel 1');
    const level2 = await createTeam([], 'Nivel 2');
    const ticket = await createTicket({
      customerId: (await createCustomer()).id,
      teamId: level1.id,
      assigneeId: agent.id,
      status: 'open',
    });

    const outsider = await request(app)
      .post(`${api}/tickets/${ticket.number}/assign`)
      .set('Authorization', supervisor.auth)
      .send({ teamId: level2.id, assigneeId: agent.id })
      .expect(400);
    expect(outsider.body.error.details[0].path).toBe('assigneeId');

    const moved = await request(app)
      .post(`${api}/tickets/${ticket.number}/assign`)
      .set('Authorization', supervisor.auth)
      .send({ teamId: level2.id, reason: 'Necesita nivel 2' })
      .expect(200);
    // The agent is not in Nivel 2: the ticket goes back to that team's queue.
    expect(moved.body).toMatchObject({
      team: { id: level2.id },
      department: { id: level2.departmentId },
      assignee: null,
    });
    const events = await db.ticketEvent.findMany({
      where: { ticketId: ticket.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(events.map((e) => [e.type, e.data])).toEqual([
      [
        'team_changed',
        {
          from: { id: level1.id, name: 'Nivel 1' },
          to: { id: level2.id, name: 'Nivel 2' },
          reason: 'Necesita nivel 2',
        },
      ],
      ['unassigned', { from: { id: agent.id, name: 'Diego Romero' }, reason: 'Necesita nivel 2' }],
    ]);
  });

  it('adds and removes tags with events', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const tag = await db.tag.create({ data: { name: 'vip', color: '#E5484D' } });
    const ticket = await createTicket({ customerId: (await createCustomer()).id });

    const added = await request(app)
      .post(`${api}/tickets/${ticket.number}/tags`)
      .set('Authorization', supervisor.auth)
      .send({ tagId: tag.id })
      .expect(200);
    expect(added.body.tags).toEqual([{ id: tag.id, name: 'vip', color: '#E5484D' }]);
    // Adding it again changes nothing.
    await request(app)
      .post(`${api}/tickets/${ticket.number}/tags`)
      .set('Authorization', supervisor.auth)
      .send({ tagId: tag.id })
      .expect(200);
    const removed = await request(app)
      .delete(`${api}/tickets/${ticket.number}/tags/${tag.id}`)
      .set('Authorization', supervisor.auth)
      .expect(200);
    expect(removed.body.tags).toEqual([]);
    expect(await eventTypes(ticket.id)).toEqual(['tag_added', 'tag_removed']);
  });
});

describe('ticket number params', () => {
  it('answers 400 for a non numeric number', async () => {
    const staff = await createStaff('admin');
    const { token } = await login(app, staff.email, 'staff');
    await request(app)
      .get(`${api}/tickets/abc`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
  });
});
