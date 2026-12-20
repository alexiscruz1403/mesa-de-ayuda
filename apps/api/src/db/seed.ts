import 'dotenv/config';
import { fakerES as faker } from '@faker-js/faker';
import { parseEnv } from '../config/env';
import { hashPassword } from '../lib/password';
import { createPrisma } from './prisma';

/**
 * Demo data (SPEC §8 stage 1, §9): 1 admin, 1 supervisor, 4 agents, 2 departments, 3 teams,
 * 20 customers and a few companies. Idempotent: empties the stage tables and loads them again.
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
        'TRUNCATE refresh_tokens, password_reset_tokens, team_members, teams, departments, customers, companies, users CASCADE',
      );

      await tx.setting.upsert({
        where: { key: 'company_name' },
        create: { key: 'company_name', value: 'HelpDesk Demo' },
        update: {},
      });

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

      await tx.customer.create({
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
    });

    console.log('Seed loaded. Demo password for every account:', DEMO_PASSWORD);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
