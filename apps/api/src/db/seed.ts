import 'dotenv/config';
import { parseEnv } from '../config/env';
import { Cache, cacheScopes } from '../lib/cache';
import { createStorage } from '../lib/storage';
import { DEMO_PASSWORD, seedDemo } from '../modules/demo/seed/seed-demo';
import { createPrisma } from './prisma';

/**
 * Loads the demo data (SPEC §8, §9). It empties every table first, so it can run as many times as
 * needed. Run with `pnpm db:seed` (or `prisma db seed`).
 */
async function main(): Promise<void> {
  const env = parseEnv(process.env);
  const db = createPrisma(env.DATABASE_URL);
  try {
    const result = await seedDemo(db, { storage: createStorage(env) });
    await dropCache(env.REDIS_URL);
    console.log('Seed loaded.', result);
    console.log('Demo password for every account:', DEMO_PASSWORD);
  } finally {
    await db.$disconnect();
  }
}

/** What a running API cached is no longer valid. */
async function dropCache(url: string | undefined): Promise<void> {
  if (!url) return;
  const cache = new Cache(url);
  if (await cache.connected()) await cache.invalidate(...cacheScopes);
  else console.warn('Redis did not answer: restart it if the API shows old data.');
  cache.close();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
