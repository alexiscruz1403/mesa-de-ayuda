import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../src/lib/event-bus';
import { AutomationService } from '../src/modules/automation/automation.service';
import { runSlaCheck } from '../src/modules/sla/sla.job';
import {
  createStaff,
  createTeam,
  createTicket,
  createCustomer,
  db,
  resetDb,
  testApp,
} from './helpers';

const bus = new EventBus();
testApp({ bus });
const MIN = 60_000;

beforeEach(resetDb);
afterAll(async () => {
  await db.$disconnect();
});

async function setup(strategy: 'round_robin' | 'least_loaded' | 'manual' = 'round_robin') {
  const current = await createStaff('agent', { fullName: 'Ana Actual' });
  const backup = await createStaff('agent', { fullName: 'Bruno Backup' });
  await db.user.updateMany({
    where: { id: { in: [current.id, backup.id] } },
    data: { presence: 'online' },
  });
  const team = await createTeam([current.id, backup.id]);
  await db.team.update({ where: { id: team.id }, data: { assignStrategy: strategy } });
  const customer = await createCustomer();
  return { current, backup, team, customer };
}

/** An urgent ticket whose resolution was due a minute ago. */
async function breachedUrgent(teamId: string, customerId: string, assigneeId: string) {
  const ticket = await createTicket({
    customerId,
    teamId,
    assigneeId,
    status: 'open',
    priority: 'urgent',
  });
  await db.ticket.update({
    where: { id: ticket.id },
    data: {
      firstRespondedAt: new Date(),
      resolutionWarnAt: new Date(Date.now() - 10 * MIN),
      resolutionDueAt: new Date(Date.now() - MIN),
    },
  });
  return ticket;
}

describe('Automatic escalation of urgent tickets (RF-42)', () => {
  it('moves the ticket to another available agent once, and tells both', async () => {
    const { current, backup, team, customer } = await setup();
    const ticket = await breachedUrgent(team.id, customer.id, current.id);

    await runSlaCheck(db, bus);
    const after = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(after.assigneeId).toBe(backup.id);
    const event = await db.ticketEvent.findFirst({
      where: { ticketId: ticket.id, type: 'escalated' },
    });
    expect(event?.data).toMatchObject({
      from: { id: current.id, name: 'Ana Actual' },
      to: { id: backup.id, name: 'Bruno Backup' },
      target: 'resolution',
    });
    const notes = await db.notification.findMany({ where: { ticketId: ticket.id } });
    expect(notes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: current.id, type: 'ticket_escalated' }),
        expect.objectContaining({ userId: backup.id, type: 'ticket_assigned' }),
      ]),
    );

    // A later breach of the same ticket does not move it again.
    const again = await new AutomationService(db, bus).escalate(ticket.id, 'first_response');
    expect(again).toBe(false);
  });

  it('leaves it alone when nobody else is available, the team is manual or it is off', async () => {
    const alone = await setup();
    await db.user.update({ where: { id: alone.backup.id }, data: { presence: 'offline' } });
    const t1 = await breachedUrgent(alone.team.id, alone.customer.id, alone.current.id);

    const manual = await setup('manual');
    const t2 = await breachedUrgent(manual.team.id, manual.customer.id, manual.current.id);

    await runSlaCheck(db, bus);
    expect((await db.ticket.findUniqueOrThrow({ where: { id: t1.id } })).assigneeId).toBe(
      alone.current.id,
    );
    expect((await db.ticket.findUniqueOrThrow({ where: { id: t2.id } })).assigneeId).toBe(
      manual.current.id,
    );

    const off = await setup();
    await db.setting.create({ data: { key: 'auto_escalate_urgent', value: false } });
    const t3 = await breachedUrgent(off.team.id, off.customer.id, off.current.id);
    await runSlaCheck(db, bus);
    expect((await db.ticket.findUniqueOrThrow({ where: { id: t3.id } })).assigneeId).toBe(
      off.current.id,
    );
  });

  it('only escalates urgent tickets', async () => {
    const { current, team, customer } = await setup();
    const ticket = await breachedUrgent(team.id, customer.id, current.id);
    await db.ticket.update({ where: { id: ticket.id }, data: { priority: 'high' } });
    await runSlaCheck(db, bus);
    expect((await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).assigneeId).toBe(
      current.id,
    );
  });
});
