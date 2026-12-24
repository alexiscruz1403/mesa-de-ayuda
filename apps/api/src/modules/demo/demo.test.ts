import { existsSync } from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryMailer } from '../../lib/mailer';
import { HOUR, MINUTE, argentineDay, isWeekend, localHour, startOfDay } from './clock';
import { DemoMailer } from './demo-mailer';
import { DemoRunner } from './demo-runner';
import { randomId, roll, seededRandom } from './random';
import { allScenarios, linesForVisitor, nextLine, storyOf } from './scenarios';
import { ASSETS_DIR } from './seed/attachments';
import { CANNED, CATEGORY, type CategoryKey, RULES, TAG } from './seed/catalog.data';
import { COMPANIES, CUSTOMERS, DEMO_CUSTOMER } from './seed/companies.data';
import { STAFF, TEAMS } from './seed/organization.data';
import { type TimedTicket, arrivalsPerHour, lateness, lineDueAt } from './timing';

const random = seededRandom(11);
const ids = Array.from({ length: 4000 }, () => randomId(random));

describe('clock', () => {
  it('changes day at midnight in Argentina, not in UTC', () => {
    expect(argentineDay(new Date('2026-11-10T02:59:59Z'))).toBe('2026-11-09');
    expect(argentineDay(new Date('2026-11-10T03:00:00Z'))).toBe('2026-11-10');
    expect(new Date(startOfDay(new Date('2026-11-10T02:00:00Z'))).toISOString()).toBe(
      '2026-11-09T03:00:00.000Z',
    );
  });

  it('knows the local hour and the weekend', () => {
    expect(localHour(new Date('2026-11-10T12:30:00Z'))).toBe(9);
    // Monday in UTC, still Sunday in Argentina.
    expect(isWeekend(new Date('2026-11-09T01:00:00Z'))).toBe(true);
    expect(isWeekend(new Date('2026-11-09T04:00:00Z'))).toBe(false);
  });
});

describe('demo data', () => {
  it('has unique ids, emails and names', () => {
    const unique = (values: string[]) => expect(new Set(values).size).toBe(values.length);
    unique([...STAFF, ...CUSTOMERS].map((person) => person.id));
    unique([...STAFF, ...CUSTOMERS].map((person) => person.email));
    unique([...COMPANIES, ...TEAMS, ...Object.values(CATEGORY), ...RULES].map((row) => row.id));
    unique(allScenarios.map((scenario) => scenario.key));
  });

  it('only uses variables that canned responses know', () => {
    const known =
      /^(customer\.(name|firstName|email)|company\.name|ticket\.(number|subject)|agent\.(name|firstName))$/;
    for (const { title, body } of CANNED) {
      expect(title).not.toContain('{{');
      for (const [, name] of body.matchAll(/\{\{(.+?)\}\}/g)) expect(name).toMatch(known);
    }
  });
});

describe('stories', () => {
  it('leave no slot unresolved and fit the limits of a ticket', () => {
    const seen = new Set<string>();
    for (const id of ids) {
      for (const audience of ['bodegon', 'ruta', 'general'] as const) {
        const story = storyOf(id, { fullName: 'Rocío Paz', audience });
        seen.add(story.scenario.key);
        const texts = [story.subject, story.description, ...story.lines.map((line) => line.text)];
        for (const text of texts) expect(text).not.toMatch(/[{}]|undefined/);
        expect(story.subject.length).toBeGreaterThanOrEqual(5);
        expect(story.subject.length).toBeLessThanOrEqual(200);
        expect(story.description.length).toBeGreaterThanOrEqual(10);
        // The last word leaves the ticket resolved.
        expect(story.lines.at(-1)!.status).toBe('resolved');
      }
    }
    expect(seen.size).toBe(allScenarios.length);
  });

  it('start with an answer of the agent and use categories, tags and files that exist', () => {
    for (const { key, lines, category, tags, attachment } of allScenarios) {
      expect(lines[0], key).toMatchObject({ by: 'agent' });
      expect(lines[0]!.note, key).toBeFalsy();
      expect(CATEGORY[category], key).toBeDefined();
      for (const tag of tags) expect(TAG[tag], key).toBeDefined();
      if (attachment) expect(existsSync(path.join(ASSETS_DIR, attachment)), attachment).toBe(true);
    }
  });

  it('are the same every time for the same ticket', () => {
    const id = ids[0]!;
    expect(storyOf(id, DEMO_CUSTOMER)).toEqual(storyOf(id, DEMO_CUSTOMER));
  });

  it('answer the tickets of the visitors in every category', () => {
    for (const category of Object.keys(CATEGORY) as CategoryKey[]) {
      const lines = linesForVisitor(ids[1]!, category, 'Ana Gómez');
      expect(lines.map((line) => line.text).join(' ')).not.toMatch(/[{}]|undefined/);
      expect(lines[0]!.text).toContain('Ana');
    }
  });
});

describe('nextLine', () => {
  const lines = [
    { by: 'agent' as const, text: 'a1' },
    { by: 'customer' as const, text: 'c1' },
    { by: 'agent' as const, text: 'n1', note: true },
    { by: 'agent' as const, text: 'a2' },
  ];
  const say = (by: 'agent' | 'customer', body: string, internal = false) => ({
    by,
    body,
    internal,
  });

  it('follows the script', () => {
    expect(nextLine(lines, [])).toBe(0);
    expect(nextLine(lines, [say('agent', 'a1')])).toBe(1);
    expect(nextLine(lines, [say('agent', 'a1'), say('customer', 'c1')])).toBe(2);
    expect(
      nextLine(lines, [say('agent', 'a1'), say('customer', 'c1'), say('agent', 'n1', true)]),
    ).toBe(3);
  });

  it('lets a person take the place of the next line of their side', () => {
    expect(nextLine(lines, [say('agent', 'a1'), say('customer', 'otra cosa')])).toBe(2);
    expect(nextLine(lines, [say('agent', 'hola, soy una persona')])).toBe(1);
    // A second message in a row does not skip anybody's turn.
    expect(nextLine(lines, [say('agent', 'x'), say('agent', 'y')])).toBe(1);
    // Nor does a note.
    expect(nextLine(lines, [say('agent', 'mirar esto', true)])).toBe(0);
  });

  it('skips a pending note when a person already answered', () => {
    const talk = [say('agent', 'a1'), say('customer', 'c1'), say('agent', 'listo')];
    expect(nextLine(lines, talk)).toBe(lines.length);
  });
});

describe('timing', () => {
  const ticket = (id: string, over: Partial<TimedTicket> = {}): TimedTicket => ({
    id,
    priority: 'high',
    channel: 'portal',
    status: 'open',
    firstRespondedAt: null,
    firstResponseDueAt: new Date('2026-11-10T14:00:00Z'),
    resolutionDueAt: new Date('2026-11-10T21:00:00Z'),
    ...over,
  });
  const from = Date.parse('2026-11-10T13:00:00Z');
  const line = { by: 'agent' as const, text: 'x' };

  it('spreads its decisions evenly', () => {
    const share = ids.filter((id) => roll(id, 'x') < 0.3).length / ids.length;
    expect(share).toBeGreaterThan(0.26);
    expect(share).toBeLessThan(0.34);
  });

  it('answers in time, except for the tickets that miss the SLA on purpose', () => {
    let late = 0;
    for (const id of ids) {
      const due = lineDueAt(ticket(id), line, 0, from);
      if (lateness(id, 'high')?.target === 'first_response') {
        late++;
        expect(due).toBeGreaterThan(Date.parse('2026-11-10T14:00:00Z') + 5 * MINUTE);
      } else expect(due).toBeLessThan(Date.parse('2026-11-10T14:00:00Z'));
    }
    expect(late).toBeGreaterThan(0);
  });

  it('misses the SLA on about one of every eight tickets', () => {
    const mix = ['low', 'medium', 'medium', 'high'] as const;
    const late = ids.filter((id, i) => lateness(id, mix[i % mix.length]!)).length / ids.length;
    expect(late).toBeGreaterThan(0.08);
    expect(late).toBeLessThan(0.16);
  });

  it('brings more tickets in office hours and fewer on weekends', () => {
    const day = (iso: string) =>
      Array.from({ length: 24 }, (_, hour) =>
        arrivalsPerHour(Date.parse(iso) + hour * HOUR),
      ).reduce((sum, value) => sum + value, 0);
    expect(day('2026-11-10T03:00:00Z')).toBeGreaterThan(60);
    expect(day('2026-11-14T03:00:00Z')).toBeLessThan(30);
  });
});

describe('DemoMailer', () => {
  it('writes to visitors and never to the accounts of the demo', async () => {
    const inner = new MemoryMailer();
    const mailer = new DemoMailer(inner);
    const message = { subject: 's', html: 'h', text: 't' };
    expect(await mailer.send({ ...message, to: DEMO_CUSTOMER.email.toUpperCase() })).toBe(true);
    expect(await mailer.send({ ...message, to: STAFF[0]!.email })).toBe(true);
    expect(inner.sent).toHaveLength(0);
    await mailer.send({ ...message, to: 'visita@correo.com' });
    expect(inner.sent).toHaveLength(1);
  });
});

describe('DemoRunner', () => {
  afterEach(() => vi.useRealTimers());
  const silent = pino({ level: 'silent' });

  it('never overlaps and stops after the cycle in progress', async () => {
    vi.useFakeTimers();
    let finish = () => {};
    const tick = vi.fn(() => new Promise<number>((resolve) => (finish = () => resolve(0))));
    const runner = new DemoRunner({ check: async () => false }, { tick }, silent);
    runner.start();
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(tick).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(tick).toHaveBeenCalledTimes(2);

    const stopped = runner.stop();
    finish();
    await stopped;
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it('does not simulate on top of a reset that failed, and tries again', async () => {
    vi.useFakeTimers();
    const check = vi.fn().mockRejectedValueOnce(new Error('no database')).mockResolvedValue(true);
    const tick = vi.fn().mockResolvedValue(0);
    const runner = new DemoRunner({ check }, { tick }, silent);
    runner.start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(tick).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(tick).toHaveBeenCalledTimes(1);
    await runner.stop();
  });
});
