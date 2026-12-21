import { assignmentRuleSchema, testRulesResultSchema } from '@helpdesk/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../src/lib/event-bus';
import { AutomationService } from '../src/modules/automation/automation.service';
import { createTeam, createTicket, db, resetDb, signedIn, testApp } from './helpers';

const bus = new EventBus();
const app = testApp({ bus });
const api = '/api/v1';

beforeEach(resetDb);
afterAll(async () => {
  await db.$disconnect();
});

const online = (ids: string[]) =>
  db.user.updateMany({ where: { id: { in: ids } }, data: { presence: 'online' } });

async function openTicket(auth: string, subject = 'No puedo entrar a mi cuenta') {
  const res = await request(app)
    .post(`${api}/tickets`)
    .set('Authorization', auth)
    .send({ subject, description: 'Me dice que la contraseña es incorrecta' })
    .expect(201);
  return res.body as { id: string; number: number; assignee: { id: string } | null };
}

async function rule(auth: string, body: Record<string, unknown>) {
  const res = await request(app)
    .post(`${api}/assignment-rules`)
    .set('Authorization', auth)
    .send(body)
    .expect(201);
  return assignmentRuleSchema.parse(res.body);
}

describe('assignment rules on new tickets (RF-38, RF-39)', () => {
  it('routes by subject, sets priority and tags, then assigns with the team strategy', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const customer = await signedIn(app, 'customer');
    const agent = await signedIn(app, 'agent');
    const team = await createTeam([agent.id], 'Facturación');
    await online([agent.id]);
    const tag = await db.tag.create({ data: { name: 'facturación' } });
    await rule(supervisor.auth, {
      name: 'Facturas al equipo de facturación',
      conditions: [{ field: 'subject', op: 'contains', value: 'factura, cobro' }],
      actions: [
        { type: 'set_team', value: team.id },
        { type: 'set_priority', value: 'high' },
        { type: 'add_tag', value: tag.id },
      ],
    });

    const ticket = await openTicket(customer.auth, 'Me llegó mal la FACTURA');
    expect(ticket).toMatchObject({
      status: 'open',
      priority: 'high',
      team: { id: team.id },
      assignee: { id: agent.id },
      tags: [{ id: tag.id }],
    });
    const events = await db.ticketEvent.findMany({
      where: { ticketId: ticket.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(events.map((e) => e.type)).toEqual([
      'created',
      'rule_applied',
      'team_changed',
      'priority_changed',
      'tag_added',
      'auto_assigned',
      'status_changed',
    ]);
    // The agent hears about it once, from the creation.
    const notes = await db.notification.findMany({ where: { userId: agent.id } });
    expect(notes.map((n) => n.type)).toEqual(['ticket_assigned']);
  });

  it('credits each change to the rule that made it', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const customer = await signedIn(app, 'customer');
    const agent = await signedIn(app, 'agent');
    const team = await createTeam([agent.id], 'Nivel 2');
    await online([agent.id]);
    const vip = await db.tag.create({ data: { name: 'vip' } });
    const first = await rule(supervisor.auth, {
      name: 'Todo es VIP',
      conditions: [{ field: 'channel', op: 'eq', value: 'portal' }],
      actions: [{ type: 'add_tag', value: vip.id }],
      stopProcessing: false,
    });
    const second = await rule(supervisor.auth, {
      name: 'Caídas a Nivel 2',
      conditions: [{ field: 'subject', op: 'contains', value: 'caído' }],
      actions: [
        { type: 'set_team', value: team.id },
        { type: 'set_priority', value: 'urgent' },
      ],
    });

    const ticket = await openTicket(customer.auth, 'El panel está caído');
    const events = await db.ticketEvent.findMany({
      where: { ticketId: ticket.id, type: { not: 'rule_applied' } },
      orderBy: { createdAt: 'asc' },
    });
    const ruleOf = (type: string) =>
      (events.find((e) => e.type === type)?.data as { rule?: { id: string } | null }).rule?.id;
    expect(ruleOf('tag_added')).toBe(first.id);
    expect(ruleOf('team_changed')).toBe(second.id);
    expect(ruleOf('priority_changed')).toBe(second.id);
    expect(ruleOf('auto_assigned')).toBe(second.id);
  });

  it('does not replace the team or agent that staff chose', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const customer = await signedIn(app, 'customer');
    const mine = await createTeam([supervisor.id], 'Nivel 1');
    const other = await createTeam([], 'Nivel 2');
    await rule(supervisor.auth, {
      name: 'Todo a nivel 2',
      conditions: [{ field: 'channel', op: 'in', value: ['phone', 'email'] }],
      actions: [{ type: 'set_team', value: other.id }],
    });
    const res = await request(app)
      .post(`${api}/tickets`)
      .set('Authorization', supervisor.auth)
      .send({
        subject: 'Llamado por teléfono',
        description: 'El cliente llamó para avisar',
        customerId: customer.id,
        teamId: mine.id,
        assigneeId: supervisor.id,
      })
      .expect(201);
    expect(res.body).toMatchObject({ team: { id: mine.id }, assignee: { id: supervisor.id } });
  });

  it('leaves the ticket in the queue when nobody is online and assigns it on connect (RF-41)', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const customer = await signedIn(app, 'customer');
    const agent = await signedIn(app, 'agent');
    const team = await createTeam([agent.id]);
    await rule(supervisor.auth, {
      name: 'Todo a soporte',
      conditions: [{ field: 'channel', op: 'eq', value: 'portal' }],
      actions: [{ type: 'set_team', value: team.id }],
    });
    const ticket = await openTicket(customer.auth);
    expect(ticket.assignee).toBeNull();

    await request(app)
      .patch(`${api}/users/me/presence`)
      .set('Authorization', agent.auth)
      .send({ presence: 'online' })
      .expect(200);
    const after = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(after).toMatchObject({ assigneeId: agent.id, status: 'open' });
  });

  it('respects the limit of active tickets and manual teams', async () => {
    const customer = await signedIn(app, 'customer');
    const agent = await signedIn(app, 'agent');
    await db.user.update({ where: { id: agent.id }, data: { maxActiveTickets: 1 } });
    await online([agent.id]);
    const team = await createTeam([agent.id]);
    const automation = new AutomationService(db, bus);

    const first = await createTicket({ customerId: customer.id, teamId: team.id });
    const second = await createTicket({ customerId: customer.id, teamId: team.id });
    expect(await automation.drainQueue()).toBe(1);
    const assigned = await db.ticket.count({ where: { assigneeId: agent.id } });
    expect(assigned).toBe(1);

    await db.ticket.updateMany({
      where: { id: { in: [first.id, second.id] } },
      data: { assigneeId: null },
    });
    await db.team.update({ where: { id: team.id }, data: { assignStrategy: 'manual' } });
    expect(await automation.drainQueue()).toBe(0);
  });
});

describe('strategies under concurrency (RF-40, RNF-10)', () => {
  async function teamOfFour(strategy: 'round_robin' | 'least_loaded') {
    const agents = await Promise.all([1, 2, 3, 4].map(() => signedIn(app, 'agent')));
    const ids = agents.map((a) => a.id);
    await online(ids);
    const team = await createTeam(ids);
    await db.team.update({ where: { id: team.id }, data: { assignStrategy: strategy } });
    return { team, ids };
  }

  const loads = async (ids: string[]) =>
    Promise.all(ids.map((id) => db.ticket.count({ where: { assigneeId: id } })));

  it('round-robin spreads 12 parallel tickets 3 and 3', async () => {
    const customer = await signedIn(app, 'customer');
    const { team, ids } = await teamOfFour('round_robin');
    const automation = new AutomationService(db, bus);
    const tickets = await Promise.all(
      Array.from({ length: 12 }, () => createTicket({ customerId: customer.id, teamId: team.id })),
    );
    await Promise.all(tickets.map((t) => automation.onTicketCreated(t.id)));
    expect(await loads(ids)).toEqual([3, 3, 3, 3]);
  });

  it('least-loaded fills the agents with less work first', async () => {
    const customer = await signedIn(app, 'customer');
    const { team, ids } = await teamOfFour('least_loaded');
    // Previous load: 3, 2, 0, 0.
    for (const [index, count] of [3, 2, 0, 0].entries()) {
      for (let i = 0; i < count; i++) {
        await createTicket({
          customerId: customer.id,
          teamId: team.id,
          assigneeId: ids[index]!,
          status: 'open',
        });
      }
    }
    const automation = new AutomationService(db, bus);
    const tickets = await Promise.all(
      Array.from({ length: 7 }, () => createTicket({ customerId: customer.id, teamId: team.id })),
    );
    await Promise.all(tickets.map((t) => automation.onTicketCreated(t.id)));
    // 5 + 7 = 12 tickets over 4 agents → 3 each.
    expect(await loads(ids)).toEqual([3, 3, 3, 3]);
  });
});

describe('rules API (SPEC §6 "Automatización")', () => {
  it('creates, reorders, updates and deletes rules; agents are kept out', async () => {
    const admin = await signedIn(app, 'admin');
    const agent = await signedIn(app, 'agent');
    const team = await createTeam();
    const base = {
      conditions: [{ field: 'priority', op: 'eq', value: 'urgent' }],
      actions: [{ type: 'set_team', value: team.id }],
    };
    const a = await rule(admin.auth, { name: 'Primera', ...base });
    const b = await rule(admin.auth, { name: 'Segunda', ...base });
    expect([a.position, b.position]).toEqual([1, 2]);

    const reordered = await request(app)
      .put(`${api}/assignment-rules/order`)
      .set('Authorization', admin.auth)
      .send({ ids: [b.id, a.id] })
      .expect(200);
    expect(reordered.body.map((r: { name: string }) => r.name)).toEqual(['Segunda', 'Primera']);
    await request(app)
      .put(`${api}/assignment-rules/order`)
      .set('Authorization', admin.auth)
      .send({ ids: [a.id] })
      .expect(400);

    await request(app)
      .patch(`${api}/assignment-rules/${a.id}`)
      .set('Authorization', admin.auth)
      .send({ isActive: false })
      .expect(200);
    await request(app)
      .patch(`${api}/assignment-rules/${a.id}`)
      .set('Authorization', admin.auth)
      .send({ actions: [{ type: 'set_team', value: '3f2504e0-4f89-41d3-9a0c-0305e82c3301' }] })
      .expect(400);
    await request(app)
      .delete(`${api}/assignment-rules/${a.id}`)
      .set('Authorization', admin.auth)
      .expect(204);

    await request(app).get(`${api}/assignment-rules`).set('Authorization', agent.auth).expect(403);
  });

  it('simulates which rule matches and who would get the ticket', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const agent = await signedIn(app, 'agent');
    const team = await createTeam([agent.id], 'Urgencias');
    await rule(supervisor.auth, {
      name: 'Urgentes',
      conditions: [{ field: 'priority', op: 'eq', value: 'urgent' }],
      actions: [{ type: 'set_team', value: team.id }],
    });
    const simulate = (body: Record<string, unknown>) =>
      request(app)
        .post(`${api}/assignment-rules/test`)
        .set('Authorization', supervisor.auth)
        .send(body)
        .expect(200)
        .then((res) => testRulesResultSchema.parse(res.body));

    expect(await simulate({ subject: 'Se cayó todo', priority: 'urgent' })).toMatchObject({
      matched: [{ name: 'Urgentes' }],
      team: { id: team.id },
      assignee: null,
      reason: 'no_candidates',
    });
    await online([agent.id]);
    expect(await simulate({ subject: 'Se cayó todo', priority: 'urgent' })).toMatchObject({
      assignee: { id: agent.id },
      strategy: 'round_robin',
      reason: null,
    });
    expect(await simulate({ subject: 'Duda', priority: 'low' })).toMatchObject({
      matched: [],
      team: null,
      reason: 'no_team',
    });
    // The simulation writes nothing.
    expect(await db.ticket.count()).toBe(0);
  });
});
