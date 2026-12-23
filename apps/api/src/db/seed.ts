import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { fakerES as faker } from '@faker-js/faker';
import { parseEnv } from '../config/env';
import type { Prisma } from '../generated/prisma/client';
import { Cache, cacheScopes } from '../lib/cache';
import { hashPassword } from '../lib/password';
import type { Calendar } from '../modules/sla/business-time';
import { type PolicyLike, onCreate, stateAt } from '../modules/sla/sla.calc';
import { createPrisma } from './prisma';

/**
 * Demo data (SPEC §8, §9): 1 admin, 1 supervisor, 4 agents, 2 departments, 3 teams, 20 customers,
 * a few companies, categories, tags, business hours, SLA policies, assignment rules and ~800
 * tickets over the last 90 days with their activity history, conversation and SLA, so the
 * dashboard has real-looking numbers. Idempotent: empties the tables and loads them again.
 * Run with `pnpm db:seed` (or `prisma db seed`).
 */
const DEMO_PASSWORD = 'Demo1234!';

async function main(): Promise<void> {
  const env = parseEnv(process.env);
  const db = createPrisma(env.DATABASE_URL);
  faker.seed(1042);
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  try {
    await db.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(
          'TRUNCATE inbound_emails, assignment_rules, sla_policies, business_hour_slots, business_hours, ticket_events, ticket_tags, tickets, tags, categories, refresh_tokens, password_reset_tokens, team_members, teams, departments, customers, companies, users CASCADE',
        );

        await tx.setting.upsert({
          where: { key: 'company_name' },
          create: { key: 'company_name', value: 'Mesa de ayuda Demo' },
          update: {},
        });
        // Databases seeded before the rebranding keep their row: rename it unless someone edited it.
        await tx.setting.updateMany({
          where: { key: 'company_name', value: { equals: 'HelpDesk Demo' } },
          data: { value: 'Mesa de ayuda Demo' },
        });
        for (const [key, value] of [
          ['reopen_window_days', 7],
          ['auto_close_days', 7],
          ['auto_escalate_urgent', true],
        ] as const) {
          await tx.setting.upsert({ where: { key }, create: { key, value }, update: {} });
        }
        // Numbers start again at #1001 on every reload of the demo.
        await tx.$executeRawUnsafe('ALTER SEQUENCE tickets_number_seq RESTART WITH 1001');

        const staff = async (
          email: string,
          fullName: string,
          role: 'admin' | 'supervisor' | 'agent',
        ) =>
          tx.user.create({ data: { email, fullName, role, passwordHash, maxActiveTickets: 10 } });

        await staff('admin@demo.mesadeayuda', 'Valeria Admin', 'admin');
        const supervisor = await staff(
          'supervisor@demo.mesadeayuda',
          'Martín Supervisor',
          'supervisor',
        );
        const agents = [
          await staff('agente@demo.mesadeayuda', 'Lucía Fernández', 'agent'),
          await staff('agente2@demo.mesadeayuda', 'Diego Romero', 'agent'),
          await staff('agente3@demo.mesadeayuda', 'Sofía Herrera', 'agent'),
          await staff('agente4@demo.mesadeayuda', 'Tomás Medina', 'agent'),
        ] as const;

        const support = await tx.department.create({
          data: {
            name: 'Soporte técnico',
            description: 'Problemas de uso, errores y configuración',
          },
        });
        const billing = await tx.department.create({
          data: { name: 'Facturación', description: 'Pagos, facturas y planes' },
        });

        const team = (
          departmentId: string,
          name: string,
          assignStrategy: 'round_robin' | 'least_loaded',
        ) => tx.team.create({ data: { departmentId, name, assignStrategy } });
        const level1 = await team(support.id, 'Nivel 1', 'round_robin');
        const level2 = await team(support.id, 'Nivel 2', 'least_loaded');
        const payments = await team(billing.id, 'Cobranzas', 'round_robin');

        // The supervisor leads the three teams; the demo agent works in Nivel 1 and Cobranzas.
        await tx.teamMember.createMany({
          data: [
            ...[level1, level2, payments].map((t) => ({
              teamId: t.id,
              userId: supervisor.id,
              isLead: true,
            })),
            { teamId: level1.id, userId: agents[0].id },
            { teamId: level1.id, userId: agents[1].id },
            { teamId: level2.id, userId: agents[2].id },
            { teamId: level2.id, userId: agents[1].id },
            { teamId: payments.id, userId: agents[3].id },
            { teamId: payments.id, userId: agents[0].id },
          ],
        });

        const companies = await Promise.all(
          [
            ['Acme Logística', 'acmelogistica.com'],
            ['Panadería La Espiga', 'laespiga.com.ar'],
            ['Estudio Contable Ríos', 'estudiorios.com'],
            ['Tienda Nube Sur', 'nubesur.com'],
          ].map(([name, domain]) => tx.company.create({ data: { name: name!, domain: domain! } })),
        );

        const demoCustomer = await tx.customer.create({
          data: {
            email: 'cliente@demo.mesadeayuda',
            fullName: 'Carolina Cliente',
            phone: '+54 11 5555-0101',
            passwordHash,
            companyId: companies[0]!.id,
            notes: 'Cliente de demostración: prefiere respuestas por la tarde.',
          },
        });

        for (let i = 0; i < 19; i++) {
          const firstName = faker.person.firstName();
          const lastName = faker.person.lastName();
          const company = i % 3 === 0 ? undefined : companies[i % companies.length];
          const email = faker.internet
            .email({ firstName, lastName, provider: company?.domain ?? 'correo.example' })
            .toLowerCase();
          await tx.customer.create({
            data: {
              email,
              fullName: `${firstName} ${lastName}`,
              phone: faker.helpers.maybe(() => faker.phone.number({ style: 'international' }), {
                probability: 0.7,
              }),
              companyId: company?.id,
              // About half registered in the portal; the rest were created by an agent.
              passwordHash: i % 2 === 0 ? passwordHash : null,
            },
          });
        }

        const policies = await seedSla(tx);

        await seedTickets(tx, {
          policies,
          demoCustomerId: demoCustomer.id,
          supervisorId: supervisor.id,
          agents: agents.map((a) => ({ id: a.id, fullName: a.fullName })),
          departments: { support, billing },
          teams: { level1, level2, payments },
        });

        await seedRules(tx, {
          companyId: companies[0]!.id,
          billingId: billing.id,
          teams: { level1, level2, payments },
        });

        await seedCannedResponses(tx, [supervisor, ...agents]);
        await seedCsat(tx);
        await seedMerges(tx, supervisor.id);
      },
      // ~800 tickets with their history take a few seconds more than Prisma's default 5 s.
      { timeout: 120_000, maxWait: 10_000 },
    );

    await dropCache(env.REDIS_URL);
    console.log('Seed loaded. Demo password for every account:', DEMO_PASSWORD);
  } finally {
    await db.$disconnect();
  }
}

/** Every row has a new id: what a running API cached is no longer valid. */
async function dropCache(url: string | undefined): Promise<void> {
  if (!url) return;
  const cache = new Cache(url);
  if (await cache.connected()) await cache.invalidate(...cacheScopes);
  else console.warn('Redis did not answer: restart it if the API shows old data.');
  cache.close();
}

// ─── Tickets (stage 2) ────────────────────────────────────────────────────────

type Tx = Parameters<Parameters<ReturnType<typeof createPrisma>['$transaction']>[0]>[0];
type Named = { id: string; name: string };
type Person = { id: string; fullName: string };

// ─── SLA and rules (stage 4) ──────────────────────────────────────────────────

/** National holidays of Argentina (stage 6): the office calendar does not run on them. */
const holidays: [string, string][] = [
  ['2026-01-01', 'Año Nuevo'],
  ['2026-02-16', 'Carnaval'],
  ['2026-02-17', 'Carnaval'],
  ['2026-03-24', 'Día de la Memoria'],
  ['2026-04-02', 'Día del Veterano y de los Caídos en Malvinas'],
  ['2026-04-03', 'Viernes Santo'],
  ['2026-05-01', 'Día del Trabajador'],
  ['2026-05-25', 'Revolución de Mayo'],
  ['2026-06-15', 'Paso a la Inmortalidad de Güemes'],
  ['2026-06-20', 'Paso a la Inmortalidad de Belgrano'],
  ['2026-07-09', 'Día de la Independencia'],
  ['2026-08-17', 'Paso a la Inmortalidad de San Martín'],
  ['2026-10-12', 'Día del Respeto a la Diversidad Cultural'],
  ['2026-11-23', 'Día de la Soberanía Nacional'],
  ['2026-12-08', 'Inmaculada Concepción de María'],
  ['2026-12-25', 'Navidad'],
  ['2027-01-01', 'Año Nuevo'],
  ['2027-02-08', 'Carnaval'],
  ['2027-02-09', 'Carnaval'],
  ['2027-03-24', 'Día de la Memoria'],
  ['2027-03-26', 'Viernes Santo'],
  ['2027-04-02', 'Día del Veterano y de los Caídos en Malvinas'],
  ['2027-05-01', 'Día del Trabajador'],
  ['2027-05-25', 'Revolución de Mayo'],
  ['2027-06-17', 'Paso a la Inmortalidad de Güemes'],
  ['2027-06-20', 'Paso a la Inmortalidad de Belgrano'],
  ['2027-07-09', 'Día de la Independencia'],
  ['2027-08-16', 'Paso a la Inmortalidad de San Martín'],
  ['2027-10-11', 'Día del Respeto a la Diversidad Cultural'],
  ['2027-11-22', 'Día de la Soberanía Nacional'],
  ['2027-12-08', 'Inmaculada Concepción de María'],
  ['2027-12-25', 'Navidad'],
];

type Policies = Record<'low' | 'medium' | 'high' | 'urgent', PolicyLike>;

/**
 * Monday to Friday, 9 to 18 in Buenos Aires, and the policies suggested in SPEC §4.3. Urgent
 * tickets run 24/7: an outage does not wait for Monday (and the demo shows its countdown any day).
 */
async function seedSla(tx: Tx): Promise<Policies> {
  const calendar: Calendar = {
    timezone: 'America/Argentina/Buenos_Aires',
    slots: [1, 2, 3, 4, 5].map((dayOfWeek) => ({
      dayOfWeek,
      startMinute: 9 * 60,
      endMinute: 18 * 60,
    })),
  };
  const hours = await tx.businessHours.create({
    data: {
      name: 'Lunes a viernes de 9 a 18',
      timezone: calendar.timezone,
      slots: { createMany: { data: [...calendar.slots] } },
      holidays: {
        createMany: {
          data: holidays.map(([date, name]) => ({ date: new Date(`${date}T00:00:00Z`), name })),
        },
      },
    },
  });
  calendar.holidays = new Set(holidays.map(([date]) => date));
  const specs = [
    ['urgent', 'Urgente', 30, 4 * 60, false],
    ['high', 'Alta', 60, 8 * 60, true],
    ['medium', 'Media', 4 * 60, 24 * 60, true],
    ['low', 'Baja', 8 * 60, 48 * 60, true],
  ] as const;
  const policies = {} as Policies;
  for (const [priority, label, first, resolution, inOfficeHours] of specs) {
    const row = await tx.slaPolicy.create({
      data: {
        name: `Prioridad ${label.toLowerCase()}`,
        priority,
        firstResponseMinutes: first,
        resolutionMinutes: resolution,
        businessHoursId: inOfficeHours ? hours.id : null,
      },
    });
    policies[priority] = {
      id: row.id,
      firstResponseMinutes: first,
      resolutionMinutes: resolution,
      calendar: inOfficeHours ? calendar : null,
    };
  }
  return policies;
}

/** A few rules that show the engine: VIP company, billing words, outages and a catch-all. */
async function seedRules(
  tx: Tx,
  ctx: {
    companyId: string;
    billingId: string;
    teams: { level1: Named; level2: Named; payments: Named };
  },
): Promise<void> {
  const tags = await tx.tag.findMany();
  const tag = (name: string) => tags.find((t) => t.name === name)!.id;
  const rules = [
    {
      name: 'Clientes de Acme son VIP',
      conditions: [{ field: 'company', op: 'eq', value: ctx.companyId }],
      actions: [{ type: 'add_tag', value: tag('vip') }],
      stopProcessing: false,
    },
    {
      name: 'Caídas y errores graves a Nivel 2',
      matchMode: 'any',
      conditions: [
        { field: 'subject', op: 'contains', value: 'error 500, caído, caída, no anda nada' },
      ],
      actions: [
        { type: 'set_team', value: ctx.teams.level2.id },
        { type: 'set_priority', value: 'urgent' },
        { type: 'add_tag', value: tag('bug') },
      ],
    },
    {
      name: 'Pagos y facturas a Cobranzas',
      matchMode: 'any',
      conditions: [
        { field: 'subject', op: 'contains', value: 'factura, cobro, cobraron, débito, pago' },
        { field: 'department', op: 'eq', value: ctx.billingId },
      ],
      actions: [
        { type: 'set_team', value: ctx.teams.payments.id },
        { type: 'add_tag', value: tag('facturación') },
      ],
    },
    {
      name: 'El resto del portal a Nivel 1',
      conditions: [{ field: 'channel', op: 'eq', value: 'portal' }],
      actions: [{ type: 'set_team', value: ctx.teams.level1.id }],
    },
  ];
  for (const [index, rule] of rules.entries()) {
    await tx.assignmentRule.create({
      data: {
        name: rule.name,
        position: index + 1,
        matchMode: rule.matchMode ?? 'all',
        conditions: rule.conditions,
        actions: rule.actions,
        stopProcessing: rule.stopProcessing ?? true,
      },
    });
  }
}

interface TicketSeedContext {
  policies: Policies;
  demoCustomerId: string;
  supervisorId: string;
  agents: Person[];
  departments: { support: Named; billing: Named };
  teams: { level1: Named; level2: Named; payments: Named };
}

const subjects: Record<string, string[]> = {
  'Acceso y cuenta': [
    'No puedo iniciar sesión',
    'No me llega el email para recuperar la contraseña',
    'Quiero cambiar el email de la cuenta',
    'Me bloquearon la cuenta por intentos fallidos',
  ],
  'Errores de la plataforma': [
    'Error 500 al exportar el reporte',
    'La pantalla de pedidos queda en blanco',
    'No se guardan los cambios del perfil',
    'Las notificaciones llegan duplicadas',
  ],
  Integraciones: [
    'La integración con Mercado Pago no sincroniza',
    'El webhook devuelve timeout',
    'No puedo conectar mi tienda',
  ],
  'Pagos y facturas': [
    'Me cobraron dos veces este mes',
    'Necesito la factura A de noviembre',
    'El débito automático fue rechazado',
    'No encuentro el comprobante de pago',
  ],
  'Planes y suscripción': [
    'Quiero pasar al plan anual',
    '¿Cómo cancelo la suscripción?',
    'Consulta por el precio del plan Pro',
  ],
  'Consultas generales': [
    '¿Tienen soporte los fines de semana?',
    'Sugerencia para el panel de reportes',
    'Consulta sobre el uso de datos personales',
  ],
};

const descriptions = [
  'Desde ayer me pasa lo mismo cada vez que lo intento. Probé desde otro navegador y sigue igual.',
  'Les escribo porque necesito resolverlo antes del cierre de mes. Adjunto más detalles si hace falta.',
  'Pasó después de la última actualización. Antes funcionaba sin problemas.',
  'Somos varios en la empresa con el mismo inconveniente. ¿Pueden revisarlo?',
  '¿Me pueden indicar los pasos? No encuentro la opción en la configuración.',
];

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Days of history: enough for the 90-day view of the dashboard. */
const HISTORY_DAYS = 90;
/** Buenos Aires is UTC-3 all year (no daylight saving). */
const LOCAL_OFFSET = 3 * HOUR;

const firstReplies = [
  'Hola, gracias por escribirnos. Ya estamos revisando el caso y te escribimos en cuanto tengamos novedades.',
  'Hola, ¿nos podés indicar desde qué dispositivo y navegador lo estás intentando?',
  'Gracias por el detalle. Pudimos reproducir el problema y lo estamos analizando con el equipo.',
  'Hola, lo vemos enseguida. ¿Te pasa también desde la app o solo desde la web?',
];
const customerFollowUps = [
  'Desde Chrome en la computadora del trabajo. Probé también en el celular y pasa lo mismo.',
  'Gracias. Les dejo el número de operación por si sirve.',
  'Sigue pasando, ¿hay alguna novedad?',
  'Perfecto, quedo atento.',
];
const closingReplies = [
  'Listo, ya quedó corregido. Probá de nuevo y avisanos si vuelve a pasar.',
  'Te generamos el comprobante nuevamente y ya está disponible en tu cuenta.',
  'Aplicamos el cambio que pediste. Cualquier otra consulta, quedamos a disposición.',
  'Era un problema de configuración y ya lo ajustamos. ¡Gracias por avisarnos!',
];
const waitingReplies = [
  '¿Nos podrías mandar una captura de pantalla del error para seguir revisando?',
  'Lo escalamos al proveedor de pagos y estamos esperando su respuesta.',
  '¿Podés confirmarnos el CUIT con el que querés la factura?',
];

type Status = 'new' | 'open' | 'pending' | 'on_hold' | 'resolved' | 'closed';
type Priority = 'low' | 'medium' | 'high' | 'urgent';
type EventRow = {
  ticketId: string;
  type: string;
  data: object;
  createdAt: Date;
  actorType: 'user' | 'customer' | 'system';
  actorUserId?: string;
  actorCustomerId?: string;
};
type MessageRow = {
  ticketId: string;
  authorType: 'user' | 'customer';
  authorUserId?: string;
  authorCustomerId?: string;
  body: string;
  createdAt: Date;
};

/** The status a ticket of this age most likely has today: old work is done, new work is not. */
function statusForAge(ageHours: number): Status {
  const pick = (weights: [Status, number][]) =>
    faker.helpers.weightedArrayElement(weights.map(([value, weight]) => ({ value, weight })));
  if (ageHours < 24) {
    return pick([
      ['new', 30],
      ['open', 45],
      ['pending', 15],
      ['resolved', 10],
    ]);
  }
  if (ageHours < 72) {
    return pick([
      ['new', 6],
      ['open', 34],
      ['pending', 20],
      ['on_hold', 8],
      ['resolved', 32],
    ]);
  }
  if (ageHours < 14 * 24) {
    return pick([
      ['open', 8],
      ['pending', 8],
      ['on_hold', 4],
      ['resolved', 45],
      ['closed', 35],
    ]);
  }
  return pick([
    ['open', 1],
    ['on_hold', 1],
    ['resolved', 8],
    ['closed', 90],
  ]);
}

/** Tickets per day: fewer on weekends, a slow upward trend and some noise. */
function ticketsOnDay(weekday: number, daysAgo: number): number {
  const trend = 0.8 + 0.4 * (1 - daysAgo / HISTORY_DAYS);
  const base = weekday === 0 || weekday === 6 ? 3 : 12;
  return Math.max(0, Math.round(base * trend + faker.number.float({ min: -2, max: 2 })));
}

/** Local hour of creation: office hours on weekdays, the afternoon on weekends. */
function hourOfDay(weekday: number): number {
  if (weekday === 0 || weekday === 6) return faker.number.float({ min: 10, max: 20 });
  return faker.datatype.boolean(0.8)
    ? faker.number.float({ min: 9, max: 19 })
    : faker.number.float({ min: 7, max: 23 });
}

/** A moment between two dates (`share` from 0 to 1). */
const between = (from: number, to: number, min = 0.05, max = 0.95) =>
  from + (to - from) * faker.number.float({ min, max });

async function insertInBatches<T>(rows: T[], insert: (batch: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += 500) await insert(rows.slice(i, i + 500));
}

/**
 * ~800 tickets over the last 90 days (SPEC §8 stage 5) so the dashboard looks real: weekday
 * volume, a slow trend, first responses and resolutions that mostly meet the SLA (~88 %), and a
 * short conversation per ticket. Recent tickets are still open; old ones are resolved or closed.
 * The demo customer gets a handful and the demo agent has open work in Nivel 1 and Cobranzas.
 */
async function seedTickets(tx: Tx, ctx: TicketSeedContext): Promise<void> {
  const { support, billing } = ctx.departments;
  const { level1, level2, payments } = ctx.teams;
  const categorySpecs: [string, Named][] = [
    ['Acceso y cuenta', support],
    ['Errores de la plataforma', support],
    ['Integraciones', support],
    ['Pagos y facturas', billing],
    ['Planes y suscripción', billing],
    ['Consultas generales', support],
  ];
  const categories = [];
  for (const [name, department] of categorySpecs) {
    categories.push(
      await tx.category.create({ data: { name, defaultDepartmentId: department.id } }),
    );
  }
  const tags = [];
  for (const [name, color] of [
    ['vip', '#E5484D'],
    ['bug', '#8E4EC6'],
    ['facturación', '#0090FF'],
    ['primer contacto', '#18A058'],
    ['seguimiento', '#E8A317'],
    ['mobile', '#71717A'],
  ] as const) {
    tags.push(await tx.tag.create({ data: { name, color } }));
  }

  const members: Record<string, Person[]> = {
    [level1.id]: [ctx.agents[0]!, ctx.agents[1]!],
    [level2.id]: [ctx.agents[2]!, ctx.agents[1]!],
    [payments.id]: [ctx.agents[3]!, ctx.agents[0]!],
  };
  const teamsByDepartment: Record<string, Named[]> = {
    [support.id]: [level1, level1, level2],
    [billing.id]: [payments],
  };

  const customers = await tx.customer.findMany({ select: { id: true }, orderBy: { email: 'asc' } });
  const others = customers.filter((c) => c.id !== ctx.demoCustomerId);
  const now = Date.now();
  const latest = now - 5 * MINUTE;
  const priorities: Priority[] = ['low', 'medium', 'medium', 'medium', 'high', 'high', 'urgent'];
  const staffActor = (id: string) => ({ actorType: 'user' as const, actorUserId: id });

  // Creation times, oldest first, so the ticket numbers follow the calendar.
  const local = new Date(now - LOCAL_OFFSET);
  const times: number[] = [];
  for (let daysAgo = HISTORY_DAYS - 1; daysAgo >= 0; daysAgo--) {
    const day = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - daysAgo);
    const weekday = new Date(day).getUTCDay();
    for (let n = ticketsOnDay(weekday, daysAgo); n > 0; n--) {
      const at = day + LOCAL_OFFSET + hourOfDay(weekday) * HOUR;
      if (at < now - 10 * MINUTE) times.push(at);
    }
  }
  times.sort((a, b) => a - b);

  const tickets: Prisma.TicketCreateManyInput[] = [];
  const ticketTags: { ticketId: string; tagId: string }[] = [];
  const events: EventRow[] = [];
  const messages: MessageRow[] = [];

  for (const [i, createdMs] of times.entries()) {
    const id = randomUUID();
    const createdAt = new Date(createdMs);
    const category = faker.helpers.arrayElement(categories);
    const department = category.defaultDepartmentId === billing.id ? billing : support;
    const customerId = i % 40 === 7 ? ctx.demoCustomerId : faker.helpers.arrayElement(others).id;
    // The latest few always wait for triage, so the inbox has «Sin asignar» work at any hour.
    const status = i >= times.length - 4 ? 'new' : statusForAge((now - createdMs) / HOUR);
    const team =
      status === 'new' && faker.datatype.boolean(0.4)
        ? null
        : faker.helpers.arrayElement(teamsByDepartment[department.id]!);
    const assignee =
      team && status !== 'new' ? faker.helpers.arrayElement(members[team.id]!) : null;
    const byStaff = faker.datatype.boolean(0.2);
    const channel = byStaff ? faker.helpers.arrayElement(['phone', 'email'] as const) : 'portal';
    const chosenTags = faker.helpers.arrayElements(tags, { min: 0, max: 2 });
    const priority = assignee ? faker.helpers.arrayElement(priorities) : 'medium';
    const policy = ctx.policies[priority];
    const due = onCreate(createdAt, policy);
    const firstDue = due.firstResponseDueAt!.getTime();
    const resolutionDue = due.resolutionDueAt!.getTime();
    const ticketEvents: Omit<EventRow, 'ticketId'>[] = [];
    const push = (event: Omit<EventRow, 'ticketId'>) => ticketEvents.push(event);
    const say = (message: Omit<MessageRow, 'ticketId'>) =>
      messages.push({ ticketId: id, ...message });

    push({
      type: 'created',
      data: { channel, priority: 'medium' },
      createdAt,
      ...(byStaff
        ? staffActor(assignee?.id ?? ctx.supervisorId)
        : { actorType: 'customer' as const, actorCustomerId: customerId }),
    });

    // First response: most of them before the due date, the rest some time after it.
    let respondedAt: number | null = null;
    if (assignee) {
      const onTime = faker.datatype.boolean(priority === 'urgent' ? 0.9 : 0.96);
      respondedAt = onTime
        ? between(createdMs, firstDue, 0.1, 0.9)
        : firstDue + faker.number.int({ min: 10, max: 240 }) * MINUTE;
      if (respondedAt > latest) respondedAt = between(createdMs, latest, 0.2, 0.6);
    }
    const triageAt = respondedAt ? between(createdMs, respondedAt, 0.1, 0.5) : createdMs + MINUTE;
    if (team) {
      push({
        type: 'team_changed',
        data: { from: null, to: { id: team.id, name: team.name }, reason: null },
        createdAt: new Date(triageAt),
        ...staffActor(ctx.supervisorId),
      });
    }

    let resolvedAt: number | null = null;
    let closedAt: number | null = null;
    let pausedAt: number | null = null;
    let lastAgent: number | null = null;
    let lastCustomer: number | null = null;
    let final: Status = status;

    if (assignee && respondedAt) {
      push({
        type: 'assigned',
        data: { from: null, to: { id: assignee.id, name: assignee.fullName }, reason: null },
        createdAt: new Date(triageAt + MINUTE),
        ...staffActor(ctx.supervisorId),
      });
      push({
        type: 'status_changed',
        data: { from: 'new', to: 'open', reason: null },
        createdAt: new Date(respondedAt),
        ...staffActor(assignee.id),
      });
      say({
        authorType: 'user',
        authorUserId: assignee.id,
        body: faker.helpers.arrayElement(firstReplies),
        createdAt: new Date(respondedAt),
      });
      lastAgent = respondedAt;
      const afterReply = respondedAt + MINUTE;
      if (priority !== 'medium') {
        push({
          type: 'priority_changed',
          data: { from: 'medium', to: priority },
          createdAt: new Date(afterReply),
          ...staffActor(assignee.id),
        });
      }
      for (const tag of chosenTags) {
        push({
          type: 'tag_added',
          data: { tag: { id: tag.id, name: tag.name, color: tag.color } },
          createdAt: new Date(afterReply),
          ...staffActor(assignee.id),
        });
      }

      if (status === 'resolved' || status === 'closed') {
        const onTime = faker.datatype.boolean(0.95);
        resolvedAt =
          onTime && resolutionDue > respondedAt
            ? between(respondedAt, resolutionDue, 0.2, 0.95)
            : Math.max(resolutionDue, respondedAt) +
              faker.number.int({ min: 30, max: 1440 }) * MINUTE;
        resolvedAt = Math.min(resolvedAt, latest);
        if (resolvedAt <= afterReply) resolvedAt = afterReply + MINUTE;
        if (faker.datatype.boolean(0.5)) {
          lastCustomer = between(respondedAt, resolvedAt, 0.2, 0.6);
          say({
            authorType: 'customer',
            authorCustomerId: customerId,
            body: faker.helpers.arrayElement(customerFollowUps),
            createdAt: new Date(lastCustomer),
          });
        }
        say({
          authorType: 'user',
          authorUserId: assignee.id,
          body: faker.helpers.arrayElement(closingReplies),
          createdAt: new Date(resolvedAt),
        });
        lastAgent = resolvedAt;
        push({
          type: 'status_changed',
          data: { from: 'open', to: 'resolved', reason: null },
          createdAt: new Date(resolvedAt),
          ...staffActor(assignee.id),
        });
        if (status === 'closed') {
          closedAt = Math.min(
            resolvedAt + faker.number.int({ min: 1, max: 6 }) * DAY,
            now - MINUTE,
          );
          if (closedAt <= resolvedAt) final = 'resolved';
          else {
            push({
              type: 'status_changed',
              data: { from: 'resolved', to: 'closed', reason: null },
              createdAt: new Date(closedAt),
              actorType: 'system',
            });
          }
        }
      } else if (status === 'pending' || status === 'on_hold') {
        pausedAt = Math.min(afterReply + faker.number.int({ min: 10, max: 300 }) * MINUTE, latest);
        if (pausedAt <= afterReply) pausedAt = afterReply + MINUTE;
        say({
          authorType: 'user',
          authorUserId: assignee.id,
          body: faker.helpers.arrayElement(waitingReplies),
          createdAt: new Date(pausedAt),
        });
        lastAgent = pausedAt;
        push({
          type: 'status_changed',
          data: { from: 'open', to: status, reason: null },
          createdAt: new Date(pausedAt),
          ...staffActor(assignee.id),
        });
      }
    } else {
      final = 'new';
      for (const tag of chosenTags) {
        push({
          type: 'tag_added',
          data: { tag: { id: tag.id, name: tag.name, color: tag.color } },
          createdAt: new Date(createdMs + 2 * MINUTE),
          ...staffActor(ctx.supervisorId),
        });
      }
    }

    const sla = slaColumns(policy, {
      createdAt,
      respondedAt: respondedAt ? new Date(respondedAt) : null,
      resolvedAt: resolvedAt ? new Date(resolvedAt) : null,
      pausedAt: pausedAt ? new Date(pausedAt) : null,
      now: new Date(now),
    });
    tickets.push({
      id,
      subject: faker.helpers.arrayElement(subjects[category.name]!),
      description: faker.helpers.arrayElement(descriptions),
      status: final,
      priority,
      ...sla,
      channel,
      customerId,
      categoryId: category.id,
      departmentId: department.id,
      teamId: team?.id ?? null,
      assigneeId: assignee?.id ?? null,
      createdByUserId: byStaff ? (assignee?.id ?? ctx.supervisorId) : null,
      resolvedAt: resolvedAt ? new Date(resolvedAt) : null,
      closedAt: final === 'closed' && closedAt ? new Date(closedAt) : null,
      lastAgentMessageAt: lastAgent ? new Date(lastAgent) : null,
      lastCustomerMessageAt: lastCustomer ? new Date(lastCustomer) : null,
      createdAt,
      updatedAt: new Date(Math.max(...ticketEvents.map((e) => e.createdAt.getTime()))),
    });
    ticketTags.push(...chosenTags.map((tag) => ({ ticketId: id, tagId: tag.id })));
    events.push(...ticketEvents.map((event) => ({ ticketId: id, ...event })));
  }

  await insertInBatches(tickets, (data) => tx.ticket.createMany({ data }));
  await insertInBatches(ticketTags, (data) => tx.ticketTag.createMany({ data }));
  await insertInBatches(events, (data) => tx.ticketEvent.createMany({ data }));
  await insertInBatches(messages, (data) => tx.message.createMany({ data }));
  console.log(
    `Seeded ${tickets.length} tickets, ${events.length} events and ${messages.length} messages.`,
  );
}

/**
 * SLA columns of a seeded ticket, as if the app had followed it: due dates from its creation, the
 * first response when the agent took it, met or breached when resolved, and the state at the
 * moment the clock stopped (or now, if it still runs).
 */
function slaColumns(
  policy: PolicyLike,
  at: {
    createdAt: Date;
    respondedAt: Date | null;
    resolvedAt: Date | null;
    pausedAt: Date | null;
    now: Date;
  },
) {
  const dates = onCreate(at.createdAt, policy);
  const firstDue = dates.firstResponseDueAt!;
  const resolutionDue = dates.resolutionDueAt!;
  const stoppedAt = at.resolvedAt ?? at.pausedAt;
  const evaluatedAt = stoppedAt ?? at.now;
  const settled = (when: Date, due: Date) =>
    when <= due ? ('met' as const) : ('breached' as const);
  return {
    ...dates,
    firstRespondedAt: at.respondedAt,
    slaPausedAt: stoppedAt,
    slaFirstResponseState: at.respondedAt
      ? settled(at.respondedAt, firstDue)
      : stateAt(evaluatedAt, dates.firstResponseWarnAt!, firstDue),
    slaResolutionState: at.resolvedAt
      ? settled(at.resolvedAt, resolutionDue)
      : stateAt(evaluatedAt, dates.resolutionWarnAt!, resolutionDue),
  };
}

// ─── Improvements (stage 6) ───────────────────────────────────────────────────

/** Four shared canned responses and one or two of each agent's own (RF-23). */
async function seedCannedResponses(tx: Tx, staff: Person[]): Promise<void> {
  const shared: [string, string][] = [
    [
      'Saludo inicial',
      'Hola {{customer.firstName}}, gracias por escribirnos. Soy {{agent.firstName}} y voy a ' +
        'ocuparme de tu consulta {{ticket.number}}. En un rato te cuento cómo seguimos.',
    ],
    [
      'Pedir más detalles',
      'Hola {{customer.firstName}}, para avanzar con «{{ticket.subject}}» necesitamos un poco más ' +
        'de información:\n\n- ¿Qué pasos seguiste antes del error?\n- ¿Desde qué navegador o ' +
        'dispositivo?\n- Si podés, adjuntá una captura de pantalla.',
    ],
    [
      'Restablecer contraseña',
      'Hola {{customer.firstName}}, podés restablecer tu contraseña desde «¿Olvidaste tu ' +
        'contraseña?» en la pantalla de ingreso. Te llega un enlace a {{customer.email}} que vale ' +
        'por una hora.',
    ],
    [
      'Cierre',
      '¡Listo, {{customer.firstName}}! Damos por resuelta la consulta {{ticket.number}}. Si algo ' +
        'sigue sin funcionar, respondé este mensaje y la retomamos.\n\nSaludos,\n{{agent.name}}',
    ],
  ];
  await tx.cannedResponse.createMany({
    data: shared.map(([title, body]) => ({ title, body, ownerUserId: null })),
  });
  const own = [
    ['Seguimiento', 'Hola {{customer.firstName}}, ¿pudiste probar lo que te sugerimos?'],
    [
      'Derivación a facturación',
      'Hola {{customer.firstName}}, derivé tu consulta al equipo de facturación de ' +
        '{{company.name}}: te responden en este mismo ticket.',
    ],
  ] as const;
  await tx.cannedResponse.createMany({
    data: staff.flatMap((person, i) =>
      own.slice(0, i % 2 === 0 ? 2 : 1).map(([title, body]) => ({
        title,
        body,
        ownerUserId: person.id,
      })),
    ),
  });
}

const csatComments: Record<number, string[]> = {
  1: ['Tardaron demasiado y el problema sigue.', 'No me resolvieron nada.'],
  2: ['La respuesta fue confusa.', 'Tuve que explicar todo dos veces.'],
  3: ['Se resolvió, pero tardó bastante.', 'Bien, aunque esperaba algo más rápido.'],
  4: ['Buena atención, gracias.', 'Resolvieron rápido.'],
  5: ['¡Excelente atención!', 'Súper claros y rápidos, gracias.', 'Muy amables.'],
};

/** About 60 % of the resolved tickets were rated, mostly 4 and 5 (RF-47). */
async function seedCsat(tx: Tx): Promise<void> {
  const resolved = await tx.ticket.findMany({
    where: { resolvedAt: { not: null } },
    select: { id: true, customerId: true, resolvedAt: true },
  });
  const now = Date.now();
  const ratings: Prisma.CsatRatingCreateManyInput[] = [];
  const events: Prisma.TicketEventCreateManyInput[] = [];
  for (const ticket of resolved) {
    if (!faker.datatype.boolean({ probability: 0.6 })) continue;
    const rating = faker.helpers.weightedArrayElement([
      { value: 5, weight: 52 },
      { value: 4, weight: 28 },
      { value: 3, weight: 11 },
      { value: 2, weight: 5 },
      { value: 1, weight: 4 },
    ]);
    const createdAt = new Date(
      Math.min(
        ticket.resolvedAt!.getTime() + faker.number.int({ min: 5, max: 36 * 60 }) * MINUTE,
        now - MINUTE,
      ),
    );
    const comment = faker.helpers.maybe(() => faker.helpers.arrayElement(csatComments[rating]!), {
      probability: 0.4,
    });
    ratings.push({ ticketId: ticket.id, rating, comment: comment ?? null, createdAt });
    events.push({
      ticketId: ticket.id,
      actorType: 'customer',
      actorCustomerId: ticket.customerId,
      type: 'csat_rated',
      data: { rating },
      createdAt,
    });
  }
  await insertInBatches(ratings, (data) => tx.csatRating.createMany({ data }));
  await insertInBatches(events, (data) => tx.ticketEvent.createMany({ data }));
  console.log(`Seeded ${ratings.length} CSAT ratings.`);
}

/** Two customers wrote twice about the same thing: the supervisor merged the duplicates (RF-18). */
async function seedMerges(tx: Tx, supervisorId: string): Promise<void> {
  const open = await tx.ticket.findMany({
    where: { status: { in: ['open', 'pending'] }, csat: null },
    select: { id: true, number: true, subject: true, customerId: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  const byCustomer = new Map<string, typeof open>();
  for (const ticket of open) {
    byCustomer.set(ticket.customerId, [...(byCustomer.get(ticket.customerId) ?? []), ticket]);
  }
  const pairs = [...byCustomer.values()].filter((list) => list.length >= 2).slice(0, 2);
  for (const [target, source] of pairs as [(typeof open)[number], (typeof open)[number]][]) {
    const at = new Date(Math.max(source.createdAt.getTime() + HOUR, Date.now() - 2 * HOUR));
    const ref = (t: typeof target) => ({ id: t.id, number: Number(t.number), subject: t.subject });
    await tx.ticket.update({
      where: { id: source.id },
      data: { status: 'closed', closedAt: at, mergedIntoId: target.id, updatedAt: at },
    });
    await tx.ticketEvent.createMany({
      data: [
        {
          ticketId: source.id,
          actorType: 'user',
          actorUserId: supervisorId,
          type: 'merged_into',
          data: { to: ref(target) },
          createdAt: at,
        },
        {
          ticketId: target.id,
          actorType: 'user',
          actorUserId: supervisorId,
          type: 'merged_from',
          data: { from: ref(source) },
          createdAt: at,
        },
      ],
    });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
