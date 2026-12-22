import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { HealthResponse } from '@helpdesk/shared';

export type CacheStatus = HealthResponse['cache'];
/** What is cached. Each scope is dropped as a whole (see the table in SPEC §5.3.1). */
export const cacheScopes = ['settings', 'catalog', 'organization', 'canned', 'reports'] as const;
export type CacheScope = (typeof cacheScopes)[number];

const PREFIX = 'soporte';
/** Safety net: if an invalidation is lost, the old data lasts this long at most. */
const DEFAULT_TTL_SECONDS = 5 * 60;
/** Redis is on the same machine: when it takes longer than this, PostgreSQL is the better option. */
const COMMAND_TIMEOUT_MS = 250;

export interface WrapOptions {
  ttlSeconds?: number;
  /** Skips what is stored and replaces it (the "Actualizar" button). */
  fresh?: boolean;
}

/** `Cache-Control: no-cache` on a request asks for data straight from the database. */
export function wantsFresh(req: Request): boolean {
  return /\bno-cache\b/i.test(req.get('cache-control') ?? '');
}

/**
 * Read cache in Redis. Optional: without a URL, or when Redis does not answer, everything is read
 * from PostgreSQL.
 *
 * Every scope has a version that is part of its keys. A write changes it, which orphans everything
 * stored before. The version is read before the data, so a read that overlaps a write is stored
 * under the old version and never served again. It is random instead of a counter so it cannot
 * repeat if Redis evicts it.
 */
export class Cache {
  private readonly redis: Redis | null;
  /** Scopes whose invalidation failed: they are not served until it goes through. */
  private readonly stale = new Set<CacheScope>();
  private warned = false;

  constructor(
    url?: string,
    private readonly logger?: Logger,
  ) {
    if (!url) {
      this.redis = null;
      return;
    }
    this.redis = new Redis(url, {
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
      connectTimeout: 2_000,
      commandTimeout: COMMAND_TIMEOUT_MS,
      retryStrategy: (times) => Math.min(times * 500, 10_000),
    });
    this.redis.on('ready', () => {
      this.warned = false;
      this.logger?.info('Cache connected');
    });
    this.redis.on('error', (error) => this.warn(error));
  }

  /** Returns what is stored, or runs `load` and stores it. The value must be plain JSON. */
  async wrap<T>(
    scope: CacheScope,
    key: string,
    load: () => Promise<T>,
    { ttlSeconds = DEFAULT_TTL_SECONDS, fresh = false }: WrapOptions = {},
  ): Promise<T> {
    if (!this.redis) return load();

    let fullKey: string;
    try {
      if (this.stale.has(scope)) await this.renew(this.redis, scope);
      fullKey = `${PREFIX}:${scope}:${await this.version(this.redis, scope)}:${key}`;
      const hit = fresh ? null : await this.redis.get(fullKey);
      if (hit !== null) return JSON.parse(hit) as T;
    } catch (error) {
      this.warn(error);
      return load();
    }

    const value = await load();
    try {
      await this.redis.set(fullKey, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (error) {
      this.warn(error);
    }
    return value;
  }

  /** Waits for the connection (scripts and tests; the API does not need to). */
  async connected(timeoutMs = 2_000): Promise<boolean> {
    const redis = this.redis;
    if (!redis) return false;
    if (redis.status === 'ready') return true;
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), timeoutMs);
      redis.once('ready', () => {
        clearTimeout(timer);
        resolve(true);
      });
    });
  }

  /** Drops everything stored in the scopes. Call it after the write is committed. */
  async invalidate(...scopes: CacheScope[]): Promise<void> {
    const redis = this.redis;
    if (!redis) return;
    await Promise.all(
      scopes.map(async (scope) => {
        this.stale.add(scope);
        try {
          await this.renew(redis, scope);
        } catch (error) {
          this.warn(error);
        }
      }),
    );
  }

  async status(): Promise<CacheStatus> {
    if (!this.redis) return 'off';
    try {
      await this.redis.ping();
      return 'ok';
    } catch {
      return 'down';
    }
  }

  close(): void {
    this.redis?.disconnect();
  }

  private versionKey(scope: CacheScope): string {
    return `${PREFIX}:${scope}:version`;
  }

  private async renew(redis: Redis, scope: CacheScope): Promise<void> {
    await redis.set(this.versionKey(scope), randomUUID());
    this.stale.delete(scope);
  }

  private async version(redis: Redis, scope: CacheScope): Promise<string> {
    const key = this.versionKey(scope);
    const current = await redis.get(key);
    if (current) return current;
    const created = randomUUID();
    // If another read created it in the meantime, the stored one wins.
    return (await redis.set(key, created, 'NX')) ? created : ((await redis.get(key)) ?? created);
  }

  /** One warning per outage, not one per request. */
  private warn(error: unknown): void {
    if (this.warned) return;
    this.warned = true;
    this.logger?.warn({ err: error }, 'Cache unavailable: reading from the database');
  }
}
