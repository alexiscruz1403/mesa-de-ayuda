import {
  agentReportRowSchema,
  reportOverviewSchema,
  slaReportSchema,
  ticketsOverTimePointSchema,
} from '@helpdesk/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createCustomer,
  createTeam,
  createTicket,
  db,
  resetDb,
  signedIn,
  testApp,
} from './helpers';

const app = testApp();
const api = '/api/v1';
const MIN = 60_000;
const range = 'from=2026-03-01&to=2026-03-03&tz=UTC';

beforeEach(resetDb);
afterAll(async () => {
  await db.$disconnect();
});

const at = (iso: string) => new Date(`${iso}Z`);

/**
 * A fixed month: 3 tickets created in the range (1–3 March, UTC), one created before it and
 * resolved inside it, and one outside both periods.
 */
async function setup() {
  const supervisor = await signedIn(app, 'supervisor');
  const agent = await signedIn(app, 'agent');
  const other = await signedIn(app, 'agent');
  const teamA = await createTeam([agent.id], 'Nivel 1');
  const teamB = await createTeam([other.id], 'Nivel 2');
  const customer = await createCustomer();

  const ticket = async (
    data: Parameters<typeof createTicket>[0],
    extra: {
      firstRespondedAt?: Date;
      first?: 'ok' | 'met' | 'breached';
      resolution?: 'ok' | 'met' | 'breached';
    } = {},
  ) => {
    const created = await createTicket(data);
    await db.ticket.update({
      where: { id: created.id },
      data: {
        firstRespondedAt: extra.firstRespondedAt,
        slaFirstResponseState: extra.first ?? 'ok',
        slaResolutionState: extra.resolution ?? 'ok',
      },
    });
    return created;
  };

  const t1 = at('2026-03-01T10:00:00');
  await ticket(
    {
      customerId: customer.id,
      teamId: teamA.id,
      assigneeId: agent.id,
      status: 'resolved',
      priority: 'high',
      createdAt: t1,
      resolvedAt: new Date(t1.getTime() + 120 * MIN),
    },
    { firstRespondedAt: new Date(t1.getTime() + 30 * MIN), first: 'met', resolution: 'met' },
  );
  const t2 = at('2026-03-02T09:00:00');
  await ticket(
    {
      customerId: customer.id,
      teamId: teamA.id,
      assigneeId: agent.id,
      status: 'open',
      priority: 'urgent',
      createdAt: t2,
    },
    {
      firstRespondedAt: new Date(t2.getTime() + 90 * MIN),
      first: 'breached',
      resolution: 'breached',
    },
  );
  await ticket({
    customerId: customer.id,
    teamId: teamB.id,
    assigneeId: other.id,
    status: 'new',
    priority: 'medium',
    createdAt: at('2026-03-03T08:00:00'),
  });
  // Previous period (26–28 February), resolved on 2 March after 3 days.
  await ticket(
    {
      customerId: customer.id,
      teamId: teamB.id,
      assigneeId: other.id,
      status: 'resolved',
      createdAt: at('2026-02-27T10:00:00'),
      resolvedAt: at('2026-03-02T10:00:00'),
    },
    { resolution: 'breached' },
  );
  // Outside both periods: only counts as backlog and load.
  await ticket({
    customerId: customer.id,
    teamId: teamB.id,
    assigneeId: other.id,
    status: 'pending',
    createdAt: at('2026-03-05T10:00:00'),
  });

  return { supervisor, agent, other, teamA, teamB };
}

describe('GET /reports/overview', () => {
  it('aggregates the range, the previous period and the current backlog', async () => {
    const { supervisor } = await setup();
    const res = await request(app)
      .get(`${api}/reports/overview?${range}`)
      .set('Authorization', supervisor.auth)
      .expect(200);
    const overview = reportOverviewSchema.parse(res.body);

    expect(overview).toMatchObject({ days: 3, ownOnly: false });
    expect(overview.current).toEqual({
      created: 3,
      resolved: 2,
      avgFirstResponseMinutes: 60,
      avgResolutionMinutes: (120 + 3 * 1440) / 2,
      slaCompliance: 0.5,
      csatAverage: null,
      csatResponses: 0,
    });
    expect(overview.previous).toEqual({
      created: 1,
      resolved: 0,
      avgFirstResponseMinutes: null,
      avgResolutionMinutes: null,
      slaCompliance: 0,
      csatAverage: null,
      csatResponses: 0,
    });
    expect(overview.backlog).toEqual([
      { status: 'new', count: 1 },
      { status: 'open', count: 1 },
      { status: 'pending', count: 1 },
      { status: 'on_hold', count: 0 },
    ]);
  });

  it('narrows to a team', async () => {
    const { supervisor, teamB } = await setup();
    const res = await request(app)
      .get(`${api}/reports/overview?${range}&teamId=${teamB.id}`)
      .set('Authorization', supervisor.auth)
      .expect(200);
    expect(res.body.current).toMatchObject({ created: 1, resolved: 1, slaCompliance: null });
  });

  it('gives an agent only their own tickets, whatever team they ask for', async () => {
    const { agent, teamB } = await setup();
    const res = await request(app)
      .get(`${api}/reports/overview?${range}&teamId=${teamB.id}`)
      .set('Authorization', agent.auth)
      .expect(200);
    expect(res.body.ownOnly).toBe(true);
    expect(res.body.current).toEqual({
      created: 2,
      resolved: 1,
      avgFirstResponseMinutes: 60,
      avgResolutionMinutes: 120,
      slaCompliance: 0.5,
      csatAverage: null,
      csatResponses: 0,
    });
    expect(res.body.backlog.find((b: { status: string }) => b.status === 'open').count).toBe(1);
    expect(res.body.backlog.find((b: { status: string }) => b.status === 'new').count).toBe(0);
  });

  it('rejects customers and bad ranges', async () => {
    const customer = await signedIn(app, 'customer');
    await request(app)
      .get(`${api}/reports/overview?${range}`)
      .set('Authorization', customer.auth)
      .expect(403);

    const supervisor = await signedIn(app, 'supervisor');
    for (const query of [
      'from=2026-03-05&to=2026-03-01',
      'from=2024-01-01&to=2026-03-01',
      'from=2026-03-01&to=2026-03-02&tz=Mars/Olympus',
      'from=marzo&to=2026-03-02',
    ]) {
      const res = await request(app)
        .get(`${api}/reports/overview?${query}`)
        .set('Authorization', supervisor.auth)
        .expect(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });
});

describe('GET /reports/tickets-over-time', () => {
  it('returns every day of the range, empty ones included', async () => {
    const { supervisor } = await setup();
    const res = await request(app)
      .get(`${api}/reports/tickets-over-time?from=2026-03-01&to=2026-03-04&tz=UTC`)
      .set('Authorization', supervisor.auth)
      .expect(200);
    const points = res.body.map((p: unknown) => ticketsOverTimePointSchema.parse(p));
    expect(points).toEqual([
      { date: '2026-03-01', created: 1, resolved: 1, slaMet: 1, slaBreached: 0, slaCompliance: 1 },
      { date: '2026-03-02', created: 1, resolved: 1, slaMet: 0, slaBreached: 1, slaCompliance: 0 },
      {
        date: '2026-03-03',
        created: 1,
        resolved: 0,
        slaMet: 0,
        slaBreached: 0,
        slaCompliance: null,
      },
      {
        date: '2026-03-04',
        created: 0,
        resolved: 0,
        slaMet: 0,
        slaBreached: 0,
        slaCompliance: null,
      },
    ]);
  });

  it('counts days in the requested time zone', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    const customer = await createCustomer();
    // 02:00 UTC on 4 March is still 3 March in Buenos Aires (UTC-3).
    await createTicket({ customerId: customer.id, createdAt: at('2026-03-04T02:00:00') });
    const get = async (tz: string) =>
      (
        await request(app)
          .get(`${api}/reports/tickets-over-time?from=2026-03-03&to=2026-03-04&tz=${tz}`)
          .set('Authorization', supervisor.auth)
          .expect(200)
      ).body.map((p: { created: number }) => p.created);
    expect(await get('UTC')).toEqual([0, 1]);
    expect(await get('America/Argentina/Buenos_Aires')).toEqual([1, 0]);
  });

  it('falls back to the default zone for legacy names the database does not know', async () => {
    const supervisor = await signedIn(app, 'supervisor');
    // Chrome reports Buenos Aires with its legacy name; Intl accepts it, tzdata may not.
    await request(app)
      .get(`${api}/reports/tickets-over-time?from=2026-03-01&to=2026-03-02&tz=America/Buenos_Aires`)
      .set('Authorization', supervisor.auth)
      .expect(200);
  });

  it('is only for supervisors and admins', async () => {
    const agent = await signedIn(app, 'agent');
    for (const path of ['tickets-over-time', 'agents', 'sla']) {
      await request(app)
        .get(`${api}/reports/${path}?${range}`)
        .set('Authorization', agent.auth)
        .expect(403);
    }
  });
});

describe('GET /reports/agents', () => {
  it('ranks agents with their metrics and current load', async () => {
    const { supervisor, agent, other } = await setup();
    const res = await request(app)
      .get(`${api}/reports/agents?${range}`)
      .set('Authorization', supervisor.auth)
      .expect(200);
    const rows = res.body.map((r: unknown) => agentReportRowSchema.parse(r));
    expect(rows.map((r: { userId: string }) => r.userId)).toEqual([agent.id, other.id]);
    expect(rows[0]).toMatchObject({
      assigned: 2,
      resolved: 1,
      avgFirstResponseMinutes: 60,
      avgResolutionMinutes: 120,
      slaCompliance: 0.5,
      openLoad: 1,
    });
    expect(rows[1]).toMatchObject({ assigned: 1, resolved: 1, slaCompliance: null, openLoad: 2 });
  });

  it('keeps only the members of the team', async () => {
    const { supervisor, teamA, agent } = await setup();
    const res = await request(app)
      .get(`${api}/reports/agents?${range}&teamId=${teamA.id}`)
      .set('Authorization', supervisor.auth)
      .expect(200);
    expect(res.body.map((r: { userId: string }) => r.userId)).toEqual([agent.id]);
  });
});

describe('GET /reports/sla', () => {
  it('breaks compliance down by priority and team', async () => {
    const { supervisor, teamA, teamB } = await setup();
    const res = await request(app)
      .get(`${api}/reports/sla?${range}`)
      .set('Authorization', supervisor.auth)
      .expect(200);
    const report = slaReportSchema.parse(res.body);

    expect(report.byPriority.map((p) => p.priority)).toEqual(['low', 'medium', 'high', 'urgent']);
    expect(report.byPriority[2]).toEqual({
      priority: 'high',
      firstResponse: { met: 1, breached: 0, rate: 1 },
      resolution: { met: 1, breached: 0, rate: 1 },
    });
    expect(report.byPriority[3]!.resolution).toEqual({ met: 0, breached: 1, rate: 0 });
    expect(report.byPriority[0]!.resolution.rate).toBeNull();

    expect(report.byTeam).toEqual([
      {
        teamId: teamA.id,
        teamName: 'Nivel 1',
        firstResponse: { met: 1, breached: 1, rate: 0.5 },
        resolution: { met: 1, breached: 1, rate: 0.5 },
      },
      {
        teamId: teamB.id,
        teamName: 'Nivel 2',
        firstResponse: { met: 0, breached: 0, rate: null },
        resolution: { met: 0, breached: 0, rate: null },
      },
    ]);
  });
});

/** Ratings of the two resolved tickets: 5 for the agent's (in range), 2 for the other's. */
async function rate() {
  const resolved = await db.ticket.findMany({
    where: { status: 'resolved' },
    orderBy: { createdAt: 'desc' },
  });
  await db.csatRating.createMany({
    data: [
      { ticketId: resolved[0]!.id, rating: 5, createdAt: at('2026-03-01T15:00:00') },
      { ticketId: resolved[1]!.id, rating: 2, createdAt: at('2026-03-02T12:00:00') },
    ],
  });
}

describe('CSAT in the reports (RF-47)', () => {
  it('averages the ratings given in the range, overall and per agent', async () => {
    const { supervisor, agent, other } = await setup();
    await rate();
    const overview = await request(app)
      .get(`${api}/reports/overview?${range}`)
      .set('Authorization', supervisor.auth)
      .expect(200);
    expect(overview.body.current).toMatchObject({ csatAverage: 3.5, csatResponses: 2 });
    expect(overview.body.previous).toMatchObject({ csatAverage: null, csatResponses: 0 });

    const agents = await request(app)
      .get(`${api}/reports/agents?${range}`)
      .set('Authorization', supervisor.auth)
      .expect(200);
    const byId = new Map(agents.body.map((r: { userId: string }) => [r.userId, r]));
    expect(byId.get(agent.id)).toMatchObject({ csatAverage: 5 });
    expect(byId.get(other.id)).toMatchObject({ csatAverage: 2 });

    // An agent only sees the ratings of their own tickets.
    const own = await request(app)
      .get(`${api}/reports/overview?${range}`)
      .set('Authorization', agent.auth)
      .expect(200);
    expect(own.body.current).toMatchObject({ csatAverage: 5, csatResponses: 1 });
  });
});

describe('GET /reports/export.csv (RF-48)', () => {
  it('downloads one row per ticket created in the range', async () => {
    const { supervisor } = await setup();
    await rate();
    await db.ticket.updateMany({
      where: { priority: 'urgent' },
      data: { subject: '=cmd|calc, "urgente"' },
    });
    const res = await request(app)
      .get(`${api}/reports/export.csv?${range}`)
      .set('Authorization', supervisor.auth)
      .buffer(true)
      .parse((response, done) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => (text += chunk));
        response.on('end', () => done(null, text));
      })
      .expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toMatch(
      /^attachment; filename="?tickets_2026-03-01_2026-03-03\.csv"?$/,
    );
    const body = res.body as string;
    expect(body.startsWith('\uFEFFNúmero,Asunto,Estado')).toBe(true);
    const lines = body.trim().split('\r\n');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain(',Resuelto,Alta,');
    expect(lines[1]).toContain('2026-03-01 10:00');
    expect(lines[1]).toMatch(/,30,120,Cumplido,Cumplido,5,$/);
    // Formula-looking text is neutralized and quoted.
    expect(lines[2]).toContain('"\'=cmd|calc, ""urgente"""');
  });

  it('is for supervisors and admins only', async () => {
    const { agent } = await setup();
    await request(app)
      .get(`${api}/reports/export.csv?${range}`)
      .set('Authorization', agent.auth)
      .expect(403);
  });
});
