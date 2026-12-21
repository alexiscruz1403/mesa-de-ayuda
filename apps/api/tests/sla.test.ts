import { slaPolicySchema, ticketDetailSchema } from '@helpdesk/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../src/lib/event-bus';
import { runSlaCheck } from '../src/modules/sla/sla.job';
import { createTeam, db, resetDb, signedIn, testApp } from './helpers';

const bus = new EventBus();
const app = testApp({ bus });
const api = '/api/v1';
const MIN = 60_000;

beforeEach(resetDb);
afterAll(async () => {
  await db.$disconnect();
});

/** 24/7 policies keep the arithmetic readable: minutes are wall minutes. */
async function policy(
  priority: 'low' | 'medium' | 'high' | 'urgent',
  first: number,
  resolution: number,
) {
  return db.slaPolicy.create({
    data: {
      name: `SLA ${priority}`,
      priority,
      firstResponseMinutes: first,
      resolutionMinutes: resolution,
    },
  });
}

async function setup() {
  const agent = await signedIn(app, 'agent');
  const customer = await signedIn(app, 'customer');
  const team = await createTeam([agent.id]);
  await policy('medium', 60, 240);
  await policy('urgent', 30, 120);
  return { agent, customer, team };
}

async function openTicket(auth: string, body: Record<string, unknown> = {}) {
  const res = await request(app)
    .post(`${api}/tickets`)
    .set('Authorization', auth)
    .send({
      subject: 'No funciona el login',
      description: 'Me dice contraseña incorrecta',
      ...body,
    })
    .expect(201);
  return ticketDetailSchema.parse(res.body);
}

const minutesBetween = (a: string | null, b: string | null) =>
  (new Date(b!).getTime() - new Date(a!).getTime()) / MIN;

/** Moves the ticket back in time, as if it had been created `minutes` ago. */
async function age(id: string, minutes: number) {
  const ticket = await db.ticket.findUniqueOrThrow({ where: { id } });
  const shift = (date: Date | null) => (date ? new Date(date.getTime() - minutes * MIN) : null);
  await db.ticket.update({
    where: { id },
    data: {
      createdAt: shift(ticket.createdAt)!,
      firstResponseDueAt: shift(ticket.firstResponseDueAt),
      firstResponseWarnAt: shift(ticket.firstResponseWarnAt),
      resolutionDueAt: shift(ticket.resolutionDueAt),
      resolutionWarnAt: shift(ticket.resolutionWarnAt),
    },
  });
}

describe('SLA due dates (SPEC §5.5)', () => {
  it('sets both due dates from the policy of the priority', async () => {
    const { customer } = await setup();
    const ticket = await openTicket(customer.auth);
    expect(minutesBetween(ticket.createdAt, ticket.firstResponseDueAt)).toBe(60);
    expect(minutesBetween(ticket.createdAt, ticket.firstResponseWarnAt)).toBe(48);
    expect(minutesBetween(ticket.createdAt, ticket.resolutionDueAt)).toBe(240);
    expect(minutesBetween(ticket.createdAt, ticket.resolutionWarnAt)).toBe(192);
    expect(ticket.slaResolutionState).toBe('ok');
  });

  it('leaves tickets without SLA when no policy applies', async () => {
    const { agent, customer, team } = await setup();
    const res = await request(app)
      .post(`${api}/tickets`)
      .set('Authorization', agent.auth)
      .send({
        subject: 'Consulta general',
        description: 'Una pregunta sin apuro',
        customerId: customer.id,
        teamId: team.id,
        priority: 'low',
      })
      .expect(201);
    expect(res.body).toMatchObject({ resolutionDueAt: null, firstResponseDueAt: null });
  });

  it('recomputes the due dates when the priority changes (RF-35)', async () => {
    const { agent, customer, team } = await setup();
    const ticket = await openTicket(customer.auth);
    await db.ticket.update({ where: { id: ticket.id }, data: { teamId: team.id } });
    const res = await request(app)
      .patch(`${api}/tickets/${ticket.number}`)
      .set('Authorization', agent.auth)
      .send({ priority: 'urgent' })
      .expect(200);
    expect(minutesBetween(res.body.createdAt, res.body.resolutionDueAt)).toBe(120);
    expect(minutesBetween(res.body.createdAt, res.body.firstResponseDueAt)).toBe(30);
  });

  it('pauses in pending and pushes the due date when it resumes (RF-34)', async () => {
    const { agent, customer, team } = await setup();
    const ticket = await openTicket(customer.auth);
    await db.ticket.update({
      where: { id: ticket.id },
      data: { teamId: team.id, assigneeId: agent.id, status: 'open' },
    });
    const status = (to: string) =>
      request(app)
        .post(`${api}/tickets/${ticket.number}/status`)
        .set('Authorization', agent.auth)
        .send({ status: to })
        .expect(200);

    const paused = await status('pending');
    expect(paused.body.slaPausedAt).not.toBeNull();
    // 30 minutes waiting for the customer.
    await db.ticket.update({
      where: { id: ticket.id },
      data: { slaPausedAt: new Date(Date.now() - 30 * MIN) },
    });
    // The customer answers: the ticket goes back to open and the clock resumes.
    await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', customer.auth)
      .send({ body: 'Listo, ya probé' })
      .expect(201);
    const after = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(after.status).toBe('open');
    expect(after.slaPausedAt).toBeNull();
    expect(after.slaPausedMinutes).toBe(30);
    expect(minutesBetween(ticket.resolutionDueAt, after.resolutionDueAt!.toISOString())).toBe(30);
  });

  it('marks the first response and the resolution met, with their events', async () => {
    const { agent, customer, team } = await setup();
    const ticket = await openTicket(customer.auth);
    await db.ticket.update({
      where: { id: ticket.id },
      data: { teamId: team.id, assigneeId: agent.id },
    });
    await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', agent.auth)
      .send({ body: 'Hola, ya lo miro', status: 'resolved' })
      .expect(201);
    const after = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(after).toMatchObject({ slaFirstResponseState: 'met', slaResolutionState: 'met' });
    expect(after.firstRespondedAt).not.toBeNull();
    const events = await db.ticketEvent.findMany({
      where: { ticketId: ticket.id, type: 'sla_met' },
    });
    expect(events.map((e) => (e.data as { target: string }).target).sort()).toEqual([
      'first_response',
      'resolution',
    ]);
  });

  it('does not count internal notes as a first response', async () => {
    const { agent, customer, team } = await setup();
    const ticket = await openTicket(customer.auth);
    await db.ticket.update({ where: { id: ticket.id }, data: { teamId: team.id } });
    await request(app)
      .post(`${api}/tickets/${ticket.number}/messages`)
      .set('Authorization', agent.auth)
      .send({ body: 'Nota interna', isInternal: true })
      .expect(201);
    const after = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(after.firstRespondedAt).toBeNull();
    expect(after.slaFirstResponseState).toBe('ok');
  });
});

describe('SLA job (RNF-11)', () => {
  it('warns at 80 %, breaches at the due date and alerts once', async () => {
    const { agent, customer, team } = await setup();
    const supervisor = await signedIn(app, 'supervisor');
    await db.teamMember.create({ data: { teamId: team.id, userId: supervisor.id, isLead: true } });
    const ticket = await openTicket(customer.auth);
    await db.ticket.update({
      where: { id: ticket.id },
      data: {
        teamId: team.id,
        assigneeId: agent.id,
        status: 'open',
        firstRespondedAt: new Date(),
        slaFirstResponseState: 'met',
      },
    });

    await age(ticket.id, 200);
    expect(await runSlaCheck(db, bus)).toEqual({ warning: 1, breached: 0 });
    expect(await runSlaCheck(db, bus)).toEqual({ warning: 0, breached: 0 });

    await age(ticket.id, 60);
    expect(await runSlaCheck(db, bus)).toEqual({ warning: 0, breached: 1 });
    expect(await runSlaCheck(db, bus)).toEqual({ warning: 0, breached: 0 });

    const after = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(after.slaResolutionState).toBe('breached');
    const events = await db.ticketEvent.findMany({
      where: { ticketId: ticket.id, type: { in: ['sla_warning', 'sla_breached'] } },
      orderBy: { createdAt: 'asc' },
    });
    expect(events.map((e) => e.type)).toEqual(['sla_warning', 'sla_breached']);
    expect(events[0]).toMatchObject({ actorType: 'system' });

    const agentNotes = await db.notification.findMany({ where: { userId: agent.id } });
    expect(agentNotes.map((n) => n.type).sort()).toEqual(['sla_breached', 'sla_warning']);
    const leadNotes = await db.notification.findMany({
      where: { userId: supervisor.id, type: { startsWith: 'sla_' } },
    });
    expect(leadNotes.map((n) => n.type)).toEqual(['sla_breached']);
  });

  it('breaches the first response of an unanswered ticket and skips paused ones', async () => {
    const { customer, team } = await setup();
    const waiting = await openTicket(customer.auth);
    const paused = await openTicket(customer.auth, { subject: 'Otro problema con el login' });
    await db.ticket.updateMany({
      where: { id: { in: [waiting.id, paused.id] } },
      data: { teamId: team.id },
    });
    await db.ticket.update({
      where: { id: paused.id },
      data: { status: 'pending', slaPausedAt: new Date() },
    });
    await age(waiting.id, 70);
    await age(paused.id, 500);

    // 70 minutes: past the first response (60) but below 80 % of the resolution (192 of 240).
    expect(await runSlaCheck(db, bus)).toEqual({ warning: 0, breached: 1 });
    const after = await db.ticket.findUniqueOrThrow({ where: { id: waiting.id } });
    expect(after).toMatchObject({ slaFirstResponseState: 'breached', slaResolutionState: 'ok' });
    const untouched = await db.ticket.findUniqueOrThrow({ where: { id: paused.id } });
    expect(untouched).toMatchObject({ slaFirstResponseState: 'ok', slaResolutionState: 'ok' });
  });
});

describe('SLA policies and business hours (SPEC §6)', () => {
  it('lets admins and supervisors manage policies, and staff read them', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const agent = await signedIn(app, 'agent');
    const customer = await signedIn(app, 'customer');

    const hours = await request(app)
      .post(`${api}/business-hours`)
      .set('Authorization', supervisor.auth)
      .send({
        name: 'Oficina',
        timezone: 'America/Argentina/Buenos_Aires',
        slots: [1, 2, 3, 4, 5].map((dayOfWeek) => ({
          dayOfWeek,
          startMinute: 540,
          endMinute: 1080,
        })),
      })
      .expect(201);
    expect(hours.body.slots).toHaveLength(5);

    const created = await request(app)
      .post(`${api}/sla-policies`)
      .set('Authorization', supervisor.auth)
      .send({
        name: 'Urgente',
        priority: 'urgent',
        firstResponseMinutes: 30,
        resolutionMinutes: 240,
        businessHoursId: hours.body.id,
      })
      .expect(201);
    expect(slaPolicySchema.parse(created.body)).toMatchObject({
      businessHours: { id: hours.body.id, name: 'Oficina' },
      isActive: true,
    });

    // One active policy per priority.
    await request(app)
      .post(`${api}/sla-policies`)
      .set('Authorization', supervisor.auth)
      .send({ name: 'Otra', priority: 'urgent', firstResponseMinutes: 10, resolutionMinutes: 60 })
      .expect(409);
    // A second inactive one is fine.
    await request(app)
      .post(`${api}/sla-policies`)
      .set('Authorization', supervisor.auth)
      .send({
        name: 'Borrador',
        priority: 'urgent',
        firstResponseMinutes: 10,
        resolutionMinutes: 60,
        isActive: false,
      })
      .expect(201);

    await request(app)
      .patch(`${api}/sla-policies/${created.body.id}`)
      .set('Authorization', supervisor.auth)
      .send({ firstResponseMinutes: 500 })
      .expect(400);

    const list = await request(app)
      .get(`${api}/sla-policies`)
      .set('Authorization', agent.auth)
      .expect(200);
    expect(list.body).toHaveLength(2);
    await request(app).get(`${api}/sla-policies`).set('Authorization', customer.auth).expect(403);
    await request(app)
      .post(`${api}/sla-policies`)
      .set('Authorization', agent.auth)
      .send({ name: 'X', priority: 'low', firstResponseMinutes: 1, resolutionMinutes: 2 })
      .expect(403);

    // A calendar in use cannot be deleted.
    await request(app)
      .delete(`${api}/business-hours/${hours.body.id}`)
      .set('Authorization', supervisor.auth)
      .expect(409);
  });

  it('replaces the slots of a calendar and rejects overlaps', async () => {
    const admin = await signedIn(app, 'admin');
    const hours = await request(app)
      .post(`${api}/business-hours`)
      .set('Authorization', admin.auth)
      .send({
        name: 'Oficina',
        timezone: 'America/Argentina/Buenos_Aires',
        slots: [{ dayOfWeek: 1, startMinute: 540, endMinute: 1080 }],
      })
      .expect(201);
    const replaced = await request(app)
      .put(`${api}/business-hours/${hours.body.id}`)
      .set('Authorization', admin.auth)
      .send({
        name: 'Guardia',
        timezone: 'UTC',
        slots: [
          { dayOfWeek: 6, startMinute: 0, endMinute: 720 },
          { dayOfWeek: 0, startMinute: 0, endMinute: 720 },
        ],
      })
      .expect(200);
    expect(replaced.body).toMatchObject({ name: 'Guardia', timezone: 'UTC' });
    expect(replaced.body.slots.map((s: { dayOfWeek: number }) => s.dayOfWeek)).toEqual([0, 6]);

    await request(app)
      .put(`${api}/business-hours/${hours.body.id}`)
      .set('Authorization', admin.auth)
      .send({
        name: 'Guardia',
        timezone: 'UTC',
        slots: [
          { dayOfWeek: 1, startMinute: 0, endMinute: 600 },
          { dayOfWeek: 1, startMinute: 500, endMinute: 700 },
        ],
      })
      .expect(400);
  });
});

describe('Holidays (stage 6)', () => {
  it('saves holidays with the calendar and keeps the SLA clock still on them', async () => {
    const admin = await signedIn(app, 'admin');
    const customer = await signedIn(app, 'customer');
    // Every day of the week, all day: only the holiday stops the clock.
    const allDay = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
      dayOfWeek,
      startMinute: 0,
      endMinute: 1440,
    }));
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 24 * 60 * MIN).toISOString().slice(0, 10);
    const hours = await request(app)
      .post(`${api}/business-hours`)
      .set('Authorization', admin.auth)
      .send({
        name: 'Todo el día',
        timezone: 'UTC',
        slots: allDay,
        holidays: [
          { date: tomorrow, name: 'Feriado de prueba' },
          { date: today, name: 'Hoy también' },
        ],
      })
      .expect(201);
    expect(hours.body.holidays).toEqual([
      { date: today, name: 'Hoy también' },
      { date: tomorrow, name: 'Feriado de prueba' },
    ]);
    await request(app)
      .post(`${api}/sla-policies`)
      .set('Authorization', admin.auth)
      .send({
        name: 'Media',
        priority: 'medium',
        firstResponseMinutes: 60,
        resolutionMinutes: 120,
        businessHoursId: hours.body.id,
      })
      .expect(201);

    // Created on a holiday followed by another one: the clock starts the day after tomorrow.
    const ticket = await openTicket(customer.auth);
    const start = new Date(`${tomorrow}T00:00:00Z`).getTime() + 24 * 60 * MIN;
    expect(new Date(ticket.firstResponseDueAt!).getTime()).toBe(start + 60 * MIN);

    // Duplicated dates are refused; the PUT replaces them all.
    await request(app)
      .put(`${api}/business-hours/${hours.body.id}`)
      .set('Authorization', admin.auth)
      .send({
        name: 'Todo el día',
        timezone: 'UTC',
        slots: allDay,
        holidays: [
          { date: today, name: 'A' },
          { date: today, name: 'B' },
        ],
      })
      .expect(400);
    const replaced = await request(app)
      .put(`${api}/business-hours/${hours.body.id}`)
      .set('Authorization', admin.auth)
      .send({ name: 'Todo el día', timezone: 'UTC', slots: allDay })
      .expect(200);
    expect(replaced.body.holidays).toEqual([]);
  });
});
