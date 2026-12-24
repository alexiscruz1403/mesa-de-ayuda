import type { Role, StaffRole } from '@helpdesk/shared';
import pino from 'pino';
import request from 'supertest';
import { createApp, type AppDeps } from '../src/app';
import { parseEnv } from '../src/config/env';
import { createPrisma, type Db } from '../src/db/prisma';
import { MemoryMailer } from '../src/lib/mailer';
import { hashPassword } from '../src/lib/password';
import { type ObjectStorage, type StoredObject, assertOwnKey, buildKey } from '../src/lib/storage';

const env = parseEnv(process.env);

/** One client for the whole test file, against helpdesk_test (see setup-env.ts). */
export const db: Db = createPrisma(env.DATABASE_URL);

export const PASSWORD = 'Demo1234!';

/** App with silent logs, the test database and an in-memory mailer unless overridden. */
export function testApp(overrides: Partial<AppDeps> = {}) {
  const mailer = (overrides.mailer as MemoryMailer | undefined) ?? new MemoryMailer();
  const app = createApp({
    env: {
      NODE_ENV: 'test',
      WEB_ORIGIN: 'http://localhost:3002',
      APP_URL: 'http://localhost:3002',
      JWT_ACCESS_SECRET: env.JWT_ACCESS_SECRET,
      ACCESS_TOKEN_TTL: '15m',
      REFRESH_TOKEN_TTL: '7d',
      MAIL_FROM: 'soporte@demo.mesadeayuda',
      INBOUND_EMAIL_ADDRESS: 'ayuda@inbound.test',
    },
    logger: pino({ level: 'silent' }),
    db,
    mailer,
    checkDb: async () => true,
    storage: null,
    ai: null,
    inboundMail: null,
    version: '0.0.0-test',
    ...overrides,
  });
  return Object.assign(app, { mailer });
}

/** Empties every table of the stage (the files run one after another, see vitest.config). */
export async function resetDb(): Promise<void> {
  await db.$executeRawUnsafe(
    'TRUNCATE inbound_emails, csat_ratings, canned_responses, holidays, assignment_rules, sla_policies, business_hour_slots, business_hours, notifications, ticket_reads, attachments, messages, ticket_events, ticket_tags, tickets, tags, categories, refresh_tokens, password_reset_tokens, team_members, teams, departments, customers, companies, users, settings CASCADE',
  );
}

let counter = 0;
const unique = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${++counter}@test.helpdesk`;

/** Hashing is slow on purpose: hash the shared password once. */
let passwordHash: Promise<string> | undefined;
const sharedHash = () => (passwordHash ??= hashPassword(PASSWORD));

export async function createStaff(
  role: StaffRole,
  overrides: { email?: string; fullName?: string; isActive?: boolean } = {},
) {
  return db.user.create({
    data: {
      email: overrides.email ?? unique(role),
      fullName: overrides.fullName ?? `Test ${role}`,
      role,
      isActive: overrides.isActive ?? true,
      passwordHash: await sharedHash(),
    },
  });
}

export async function createCustomer(
  overrides: { email?: string; fullName?: string; withPassword?: boolean } = {},
) {
  return db.customer.create({
    data: {
      email: overrides.email ?? unique('customer'),
      fullName: overrides.fullName ?? 'Test Customer',
      passwordHash: overrides.withPassword === false ? null : await sharedHash(),
    },
  });
}

/** Signs in and returns the access token plus the Set-Cookie headers. */
export async function login(
  app: ReturnType<typeof testApp>,
  email: string,
  type: 'staff' | 'customer',
) {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: PASSWORD, type })
    .expect(200);
  return {
    token: res.body.accessToken as string,
    cookies: res.headers['set-cookie'] as unknown as string[],
  };
}

/** Creates a principal of the role and returns its id and a bearer header. */
export async function signedIn(app: ReturnType<typeof testApp>, role: Role) {
  if (role === 'customer') {
    const customer = await createCustomer();
    const { token } = await login(app, customer.email, 'customer');
    return { id: customer.id, auth: `Bearer ${token}` };
  }
  const user = await createStaff(role);
  const { token } = await login(app, user.email, 'staff');
  return { id: user.id, auth: `Bearer ${token}` };
}

/** Value of a cookie from a Set-Cookie list ("" when it was cleared). */
export function cookieValue(cookies: string[] | undefined, name: string): string | undefined {
  const line = cookies?.find((c) => c.startsWith(`${name}=`));
  return line ? decodeURIComponent(line.slice(name.length + 1).split(';')[0]!) : undefined;
}

/** A department with one team and the given members. */
export async function createTeam(memberIds: string[] = [], name = 'Nivel 1') {
  const department = await db.department.create({
    data: { name: `Soporte ${Date.now().toString(36)}-${++counter}` },
  });
  return db.team.create({
    data: {
      departmentId: department.id,
      name,
      members: { createMany: { data: memberIds.map((userId) => ({ userId })) } },
    },
  });
}

/** Inserts a ticket straight into the database (no events), for read and scope tests. */
export async function createTicket(data: {
  customerId: string;
  subject?: string;
  teamId?: string | null;
  assigneeId?: string | null;
  status?: 'new' | 'open' | 'pending' | 'on_hold' | 'resolved' | 'closed';
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  resolvedAt?: Date | null;
  createdAt?: Date;
}) {
  const ticket = await db.ticket.create({
    data: {
      subject: data.subject ?? 'No puedo iniciar sesión',
      description: 'Desde ayer me dice que la contraseña es incorrecta.',
      customerId: data.customerId,
      teamId: data.teamId ?? null,
      assigneeId: data.assigneeId ?? null,
      status: data.status ?? 'new',
      priority: data.priority ?? 'medium',
      resolvedAt: data.resolvedAt ?? null,
      createdAt: data.createdAt,
      updatedAt: data.createdAt,
    },
  });
  return { ...ticket, number: Number(ticket.number) };
}

/** In-memory stand-in for R2: tests decide what "reached the bucket" with `put()`. */
export class FakeStorage implements ObjectStorage {
  readonly root = 'soporte/dev';
  readonly objects = new Map<string, StoredObject & { modifiedAt?: Date }>();
  readonly deleted: string[] = [];

  key(...segments: string[]) {
    return buildKey(this.root, ...segments);
  }

  async presignUpload({ key, contentType }: { key: string; contentType: string }) {
    assertOwnKey(this.root, key);
    return {
      url: `https://r2.test/${key}?signed=upload`,
      headers: { 'Content-Type': contentType },
    };
  }

  async presignDownload(key: string, _fileName?: string, options: { inline?: boolean } = {}) {
    assertOwnKey(this.root, key);
    return `https://r2.test/${key}?signed=download&inline=${options.inline ? 1 : 0}`;
  }

  async head(key: string) {
    return this.objects.get(key) ?? null;
  }

  async upload(key: string, body: Uint8Array, contentType: string) {
    assertOwnKey(this.root, key);
    this.objects.set(key, { size: body.byteLength, contentType });
  }

  async delete(key: string) {
    this.objects.delete(key);
    this.deleted.push(key);
  }

  async list() {
    return [...this.objects].map(([key, { modifiedAt }]) => ({
      key,
      modifiedAt: modifiedAt ?? new Date(0),
    }));
  }

  async deleteMany(keys: readonly string[]) {
    for (const key of keys) assertOwnKey(this.root, key);
    for (const key of keys) await this.delete(key);
  }

  /** Simulates the browser's PUT to the signed URL. */
  put(key: string, size: number, contentType: string) {
    this.objects.set(key, { size, contentType });
  }
}
