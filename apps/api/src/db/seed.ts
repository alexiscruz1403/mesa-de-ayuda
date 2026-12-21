import 'dotenv/config';
import { fakerES as faker } from '@faker-js/faker';
import { parseEnv } from '../config/env';
import { hashPassword } from '../lib/password';
import type { Calendar } from '../modules/sla/business-time';
import { type PolicyLike, onCreate, stateAt } from '../modules/sla/sla.calc';
import { createPrisma } from './prisma';

/**
 * Demo data (SPEC §8 stages 1 to 4, §9): 1 admin, 1 supervisor, 4 agents, 2 departments, 3 teams,
 * 20 customers, a few companies, categories, tags, business hours, SLA policies, assignment rules
 * and ~60 tickets with their activity history and SLA. Idempotent: empties the stage tables and
 * loads them again.
 * Run with `pnpm db:seed` (or `prisma db seed`).
 */
const DEMO_PASSWORD = 'Demo1234!';

async function main(): Promise<void> {
  const env = parseEnv(process.env);
  const db = createPrisma(env.DATABASE_URL);
  faker.seed(1042);
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  try {
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        'TRUNCATE assignment_rules, sla_policies, business_hour_slots, business_hours, ticket_events, ticket_tags, tickets, tags, categories, refresh_tokens, password_reset_tokens, team_members, teams, departments, customers, companies, users CASCADE',
      );

      await tx.setting.upsert({
        where: { key: 'company_name' },
        create: { key: 'company_name', value: 'HelpDesk Demo' },
        update: {},
      });
      await tx.setting.upsert({
        where: { key: 'reopen_window_days' },
        create: { key: 'reopen_window_days', value: 7 },
        update: {},
      });
      // Numbers start again at #1001 on every reload of the demo.
      await tx.$executeRawUnsafe('ALTER SEQUENCE tickets_number_seq RESTART WITH 1001');

      const staff = async (
        email: string,
        fullName: string,
        role: 'admin' | 'supervisor' | 'agent',
      ) => tx.user.create({ data: { email, fullName, role, passwordHash, maxActiveTickets: 10 } });

      await staff('admin@demo.helpdesk', 'Valeria Admin', 'admin');
      const supervisor = await staff('supervisor@demo.helpdesk', 'Martín Supervisor', 'supervisor');
      const agents = [
        await staff('agente@demo.helpdesk', 'Lucía Fernández', 'agent'),
        await staff('agente2@demo.helpdesk', 'Diego Romero', 'agent'),
        await staff('agente3@demo.helpdesk', 'Sofía Herrera', 'agent'),
        await staff('agente4@demo.helpdesk', 'Tomás Medina', 'agent'),
      ] as const;

      const support = await tx.department.create({
        data: { name: 'Soporte técnico', description: 'Problemas de uso, errores y configuración' },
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
          email: 'cliente@demo.helpdesk',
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
    });

    console.log('Seed loaded. Demo password for every account:', DEMO_PASSWORD);
  } finally {
    await db.$disconnect();
  }
}

// ─── Tickets (stage 2) ────────────────────────────────────────────────────────

type Tx = Parameters<Parameters<ReturnType<typeof createPrisma>['$transaction']>[0]>[0];
type Named = { id: string; name: string };
type Person = { id: string; fullName: string };

// ─── SLA and rules (stage 4) ──────────────────────────────────────────────────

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
    },
  });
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

const HOUR = 60 * 60 * 1000;

/**
 * ~60 tickets over the last 30 days with coherent activity: created → team and assignee →
 * status changes. The demo customer gets a handful and the demo agent has work in Nivel 1 and
 * Cobranzas.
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
  const statuses = [
    'new',
    'open',
    'open',
    'pending',
    'on_hold',
    'resolved',
    'resolved',
    'closed',
  ] as const;
  const priorities = ['low', 'medium', 'medium', 'medium', 'high', 'high', 'urgent'] as const;
  const staffActor = (id: string) => ({ actorType: 'user' as const, actorUserId: id });

  for (let i = 0; i < 60; i++) {
    const category = categories[i % categories.length]!;
    const department = category.defaultDepartmentId === billing.id ? billing : support;
    const customerId = i % 12 === 0 ? ctx.demoCustomerId : faker.helpers.arrayElement(others).id;
    const createdAt = new Date(now - faker.number.int({ min: 1, max: 30 * 24 }) * HOUR);
    // Recent ones are still waiting for triage.
    const recent = now - createdAt.getTime() < 6 * HOUR;
    const status = recent && i % 2 === 0 ? 'new' : faker.helpers.arrayElement(statuses);
    const team =
      status === 'new' && i % 4 === 0
        ? null
        : faker.helpers.arrayElement(teamsByDepartment[department.id]!);
    const assignee =
      team && status !== 'new' ? faker.helpers.arrayElement(members[team.id]!) : null;
    const byStaff = i % 5 === 0;
    const channel = byStaff ? faker.helpers.arrayElement(['phone', 'email'] as const) : 'portal';
    const ticketTags = faker.helpers.arrayElements(tags, { min: 0, max: 2 });

    let at = createdAt.getTime();
    const step = () => (at += faker.number.int({ min: 10, max: 180 }) * 60 * 1000);
    const events: {
      type: string;
      data: object;
      createdAt: Date;
      actorType: 'user' | 'customer' | 'system';
      actorUserId?: string;
      actorCustomerId?: string;
    }[] = [
      {
        type: 'created',
        data: { channel, priority: 'medium' },
        createdAt,
        ...(byStaff
          ? staffActor(assignee?.id ?? ctx.supervisorId)
          : { actorType: 'customer' as const, actorCustomerId: customerId }),
      },
    ];
    if (team) {
      events.push({
        type: 'team_changed',
        data: { from: null, to: { id: team.id, name: team.name }, reason: null },
        createdAt: new Date(step()),
        ...staffActor(ctx.supervisorId),
      });
    }
    // The agent answers when they take the ticket: that is its first response.
    let respondedAt: Date | null = null;
    if (assignee) {
      events.push({
        type: 'assigned',
        data: { from: null, to: { id: assignee.id, name: assignee.fullName }, reason: null },
        createdAt: new Date(step()),
        ...staffActor(ctx.supervisorId),
      });
      respondedAt = new Date(step());
      events.push({
        type: 'status_changed',
        data: { from: 'new', to: 'open', reason: null },
        createdAt: respondedAt,
        ...staffActor(assignee.id),
      });
    }
    const priority = faker.helpers.arrayElement(priorities);
    if (priority !== 'medium' && assignee) {
      events.push({
        type: 'priority_changed',
        data: { from: 'medium', to: priority },
        createdAt: new Date(step()),
        ...staffActor(assignee.id),
      });
    }
    for (const tag of ticketTags) {
      events.push({
        type: 'tag_added',
        data: { tag: { id: tag.id, name: tag.name, color: tag.color } },
        createdAt: new Date(step()),
        ...staffActor(assignee?.id ?? ctx.supervisorId),
      });
    }
    let resolvedAt: Date | null = null;
    let closedAt: Date | null = null;
    let pausedAt: Date | null = null;
    const path: Record<string, string[]> = {
      new: [],
      open: [],
      pending: ['pending'],
      on_hold: ['on_hold'],
      resolved: ['resolved'],
      closed: ['resolved', 'closed'],
    };
    let from = assignee ? 'open' : 'new';
    for (const to of path[status]!) {
      const when = new Date(Math.min(step(), now - 5 * 60 * 1000));
      if (to === 'resolved') resolvedAt = when;
      if (to === 'closed') closedAt = when;
      if (to === 'pending' || to === 'on_hold') pausedAt = when;
      events.push({
        type: 'status_changed',
        data: { from, to, reason: null },
        createdAt: when,
        ...staffActor(assignee?.id ?? ctx.supervisorId),
      });
      from = to;
    }
    const finalStatus = assignee || status === 'new' ? status : 'new';
    const lastEvent = events.at(-1)!.createdAt;
    const finalPriority = assignee ? priority : 'medium';
    const sla = slaColumns(ctx.policies[finalPriority], {
      createdAt,
      respondedAt,
      resolvedAt: finalStatus === status ? resolvedAt : null,
      pausedAt: finalStatus === status ? pausedAt : null,
      now: new Date(now),
    });

    await tx.ticket.create({
      data: {
        subject: faker.helpers.arrayElement(subjects[category.name]!),
        description: faker.helpers.arrayElement(descriptions),
        status: finalStatus,
        priority: finalPriority,
        ...sla,
        channel,
        customerId,
        categoryId: category.id,
        departmentId: department.id,
        teamId: team?.id ?? null,
        assigneeId: assignee?.id ?? null,
        createdByUserId: byStaff ? (assignee?.id ?? ctx.supervisorId) : null,
        resolvedAt: finalStatus === status ? resolvedAt : null,
        closedAt: finalStatus === status ? closedAt : null,
        createdAt,
        updatedAt: lastEvent,
        tags: { createMany: { data: ticketTags.map((tag) => ({ tagId: tag.id })) } },
        events: {
          createMany: {
            // Without an assignee only the creation, team and tags are kept.
            data: (finalStatus === status
              ? events
              : events.filter((e) => e.type !== 'status_changed')
            ).map(({ data, ...event }) => ({ ...event, data })),
          },
        },
      },
    });
  }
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

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
