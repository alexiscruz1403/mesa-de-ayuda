import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    // Demo data (SPEC §9). Wipes and reloads the stage tables: never run it on real data.
    seed: 'tsx src/db/seed.ts',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
