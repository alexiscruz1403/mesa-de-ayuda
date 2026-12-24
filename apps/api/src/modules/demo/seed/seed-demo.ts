import type { Db } from '../../../db/prisma';
import type { Prisma } from '../../../generated/prisma/client';
import { hashPassword } from '../../../lib/password';
import type { ObjectStorage } from '../../../lib/storage';
import { DAY } from '../clock';
import { type Random, rollBetween } from '../random';
import { uploadAttachments } from './attachments';
import { HOLIDAYS, OFFICE_HOURS, POLICIES } from './calendar.data';
import { CANNED, CATEGORIES, RULES, TAGS } from './catalog.data';
import { COMPANIES, CUSTOMERS } from './companies.data';
import { FULL_DAYS, LIGHT_DAYS, buildHistory } from './history';
import { DEPARTMENTS, MAX_ACTIVE_TICKETS, STAFF, TEAMS } from './organization.data';

export const DEMO_PASSWORD = 'Demo1234!';
/** When the demo was last loaded. The daily reset compares its day with today. */
export const SEEDED_AT_KEY = 'demo_seeded_at';
/** Arbitrary, but always the same: two loads at once wait for each other. */
const SEED_LOCK = 742_001;

export interface SeedOptions {
  storage?: ObjectStorage | null;
  now?: Date;
  random?: Random;
  days?: { full: number; light: number };
  /** Checked once nobody else is loading: true leaves everything as it is. */
  skipIf?: (tx: Prisma.TransactionClient) => Promise<boolean>;
}

export interface SeedResult {
  tickets: number;
  events: number;
  messages: number;
  attachments: number;
  /** How long the tables were locked. */
  lockedMs: number;
}

const snakeCase = (name: string) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
const BATCH = 5000;

interface Insert {
  sql: string;
  rows: string;
}

/**
 * Inserts that send their rows as one JSON parameter. With tens of thousands of rows it is several
 * times faster than `createMany`, and they are built before the tables are locked. Table and
 * column names come from the code.
 */
function bulkInserts(table: string, rows: readonly object[]): Insert[] {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const columns = keys.map(snakeCase).join(', ');
  const sql = `INSERT INTO ${table} (${columns})
    SELECT ${columns} FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)`;
  const inserts: Insert[] = [];
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH).map((row) => {
      const values = row as Record<string, unknown>;
      return Object.fromEntries(keys.map((key) => [snakeCase(key), values[key] ?? null]));
    });
    inserts.push({ sql, rows: JSON.stringify(batch) });
  }
  return inserts;
}

/**
 * Empties the database and loads the demo again (SPEC §8, §9). `pnpm db:seed` and the daily reset
 * share it. Everything slow (passwords, history, uploads) happens before the transaction, which
 * holds the tables only while it writes. Returns null when `skipIf` says so.
 */
export async function seedDemo(db: Db, options: SeedOptions = {}): Promise<SeedResult | null> {
  const now = options.now ?? new Date();
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const history = await buildHistory(
    now.getTime(),
    options.random,
    options.days ?? { full: FULL_DAYS, light: LIGHT_DAYS },
  );
  const attachments = await uploadAttachments(history.attachments, options.storage ?? null);

  const inserts = [
    ...bulkInserts('tickets', history.tickets),
    ...bulkInserts('ticket_tags', history.tags),
    ...bulkInserts('ticket_events', history.events),
    ...bulkInserts('messages', history.messages),
    ...bulkInserts('ticket_reads', history.reads),
    ...bulkInserts('csat_ratings', history.ratings),
    ...bulkInserts('notifications', history.notifications),
  ];

  let lockedMs = 0;
  const done = await db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SEED_LOCK})`;
      if (await options.skipIf?.(tx)) return false;
      const start = Date.now();
      await emptyTables(tx);
      await loadSettings(tx, now);
      await loadOrganization(tx, passwordHash, now);
      await loadCatalog(tx);

      await tx.$executeRawUnsafe(
        `ALTER SEQUENCE tickets_number_seq RESTART WITH ${history.nextNumber}`,
      );
      for (const { sql, rows } of inserts) await tx.$executeRawUnsafe(sql, rows);
      if (attachments.length) await tx.attachment.createMany({ data: attachments });
      lockedMs = Date.now() - start;
      return true;
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
  if (!done) return null;
  // The planner has no idea of the new volume until the statistics are refreshed.
  await db.$executeRawUnsafe('ANALYZE');
  return {
    tickets: history.tickets.length,
    events: history.events.length,
    messages: history.messages.length,
    attachments: attachments.length,
    lockedMs,
  };
}

async function emptyTables(tx: Prisma.TransactionClient): Promise<void> {
  const tables = await tx.$queryRaw<{ name: string }[]>`
    SELECT quote_ident(tablename) AS name FROM pg_tables
     WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'`;
  await tx.$executeRawUnsafe(`TRUNCATE ${tables.map((table) => table.name).join(', ')} CASCADE`);
}

async function loadSettings(tx: Prisma.TransactionClient, now: Date): Promise<void> {
  await tx.setting.createMany({
    data: [
      { key: 'company_name', value: 'Mesa de ayuda Demo' },
      { key: 'reopen_window_days', value: 7 },
      { key: 'auto_close_days', value: 7 },
      { key: 'auto_escalate_urgent', value: true },
      { key: SEEDED_AT_KEY, value: now.toISOString() },
    ],
  });
}

async function loadOrganization(
  tx: Prisma.TransactionClient,
  passwordHash: string,
  now: Date,
): Promise<void> {
  /** Everyone joined at some point before the history starts. */
  const joined = (id: string) =>
    new Date(now.getTime() - rollBetween(id, 'joined', 100, 420) * DAY);

  await tx.user.createMany({
    data: STAFF.map((person) => ({
      ...person,
      passwordHash,
      maxActiveTickets: MAX_ACTIVE_TICKETS,
      createdAt: joined(person.id),
    })),
  });
  await tx.department.createMany({ data: DEPARTMENTS });
  await tx.team.createMany({
    data: TEAMS.map(({ id, name, departmentId, strategy }) => ({
      id,
      name,
      departmentId,
      assignStrategy: strategy,
    })),
  });
  await tx.teamMember.createMany({
    data: TEAMS.flatMap((team) => [
      { teamId: team.id, userId: team.lead.id, isLead: true },
      ...team.members.map((member) => ({ teamId: team.id, userId: member.id })),
    ]),
  });
  await tx.company.createMany({
    data: COMPANIES.map(({ id, name, domain, notes }) => ({
      id,
      name,
      domain,
      notes,
      createdAt: new Date(now.getTime() - 430 * DAY),
    })),
  });
  await tx.customer.createMany({
    data: CUSTOMERS.map(({ id, email, fullName, phone, notes, companyId, hasPassword }) => ({
      id,
      email,
      fullName,
      phone,
      notes,
      companyId,
      passwordHash: hasPassword ? passwordHash : null,
      createdAt: joined(id),
    })),
  });
}

async function loadCatalog(tx: Prisma.TransactionClient): Promise<void> {
  const { slots, ...hours } = OFFICE_HOURS;
  await tx.businessHours.create({ data: hours });
  await tx.businessHourSlot.createMany({
    data: slots.map((slot) => ({ ...slot, businessHoursId: hours.id })),
  });
  await tx.holiday.createMany({
    data: HOLIDAYS.map(([date, name]) => ({
      businessHoursId: hours.id,
      date: new Date(`${date}T00:00:00Z`),
      name,
    })),
  });
  await tx.slaPolicy.createMany({
    data: Object.values(POLICIES).map(({ calendar, ...policy }) => ({
      ...policy,
      businessHoursId: calendar && hours.id,
    })),
  });
  await tx.category.createMany({
    data: CATEGORIES.map(({ id, name, team }) => ({
      id,
      name,
      defaultDepartmentId: team.departmentId,
    })),
  });
  await tx.tag.createMany({ data: TAGS });
  await tx.assignmentRule.createMany({
    data: RULES.map((rule, index) => ({
      ...rule,
      position: index + 1,
      conditions: rule.conditions as unknown as Prisma.InputJsonValue,
      actions: rule.actions as unknown as Prisma.InputJsonValue,
    })),
  });
  await tx.cannedResponse.createMany({ data: CANNED });
}
