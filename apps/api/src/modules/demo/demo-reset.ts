import type { Logger } from 'pino';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';
import { type Cache, cacheScopes } from '../../lib/cache';
import type { ObjectStorage } from '../../lib/storage';
import type { LiveSockets } from '../../realtime/socket';
import { MINUTE, argentineDay } from './clock';
import { SEEDED_AT_KEY, type SeedOptions, seedDemo } from './seed/seed-demo';

export interface DemoResetDeps {
  db: Db;
  storage: ObjectStorage | null;
  cache: Cache;
  live: Pick<LiveSockets, 'reconnectAll'>;
  logger: Logger;
  seed?: Pick<SeedOptions, 'days' | 'random'>;
}

/** A file this new may belong to a row that is still being written. */
const FILE_GRACE = 2 * MINUTE;

/**
 * Starts the demo over once a day: at midnight in Argentina, or as soon as the API is up if it was
 * down by then. The day of the last load is in the database, so restarting changes nothing.
 */
export class DemoReset {
  /** Files without a row are looked for on start and after each reset, until none is left. */
  private purgePending = true;

  constructor(private readonly deps: DemoResetDeps) {}

  /** Returns whether the demo was loaded again. */
  async check(now = new Date()): Promise<boolean> {
    const { db, storage, cache, live, logger, seed } = this.deps;
    let loaded = false;
    if (await this.isStale(db, now)) {
      const result = await seedDemo(db, {
        ...seed,
        storage,
        now,
        // Another process may have done it while this one waited for its turn.
        skipIf: async (tx) => !(await this.isStale(tx, now)),
      });
      loaded = result !== null;
      await cache.invalidate(...cacheScopes);
      if (result) {
        live.reconnectAll();
        logger.info(result, 'Demo data reloaded');
      }
      this.purgePending = true;
    }
    if (this.purgePending) await this.purgeFiles(now);
    return loaded;
  }

  private async isStale(client: Db | Prisma.TransactionClient, now: Date): Promise<boolean> {
    const row = await client.setting.findUnique({ where: { key: SEEDED_AT_KEY } });
    const at = typeof row?.value === 'string' ? Date.parse(row.value) : NaN;
    return Number.isNaN(at) || argentineDay(at) !== argentineDay(now);
  }

  /** Deletes from R2 what no attachment points to. If it fails, the next cycle tries again. */
  private async purgeFiles(now: Date): Promise<void> {
    const { db, storage, logger } = this.deps;
    if (!storage) {
      this.purgePending = false;
      return;
    }
    try {
      // The bucket first and the database later: whatever is uploaded in between is not listed.
      const objects = await storage.list();
      const rows = await db.attachment.findMany({ select: { storageKey: true } });
      const known = new Set(rows.map((row) => row.storageKey));
      const orphans = objects.filter((object) => !known.has(object.key));
      const old = orphans.filter((o) => now.getTime() - o.modifiedAt.getTime() > FILE_GRACE);
      await storage.deleteMany(old.map((object) => object.key));
      if (old.length) logger.info({ files: old.length }, 'Files without a ticket deleted');
      this.purgePending = old.length < orphans.length;
    } catch (error) {
      logger.warn({ err: error }, 'Files could not be cleaned up: trying again in the next cycle');
    }
  }
}
