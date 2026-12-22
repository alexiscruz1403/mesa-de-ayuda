import { afterEach, describe, expect, it, vi } from 'vitest';
import { Cache } from './cache';

describe('Cache without Redis', () => {
  let cache: Cache;
  afterEach(() => cache.close());

  it('always reads from the source without a URL', async () => {
    cache = new Cache();
    const load = vi.fn().mockResolvedValue([1]);
    expect(await cache.wrap('catalog', 'k', load)).toEqual([1]);
    expect(await cache.wrap('catalog', 'k', load)).toEqual([1]);
    expect(load).toHaveBeenCalledTimes(2);
    expect(await cache.status()).toBe('off');
  });

  it('answers the same, without delays, when Redis is down', async () => {
    cache = new Cache('redis://127.0.0.1:1');
    const load = vi.fn().mockResolvedValue({ ok: true });
    const start = Date.now();
    expect(await cache.wrap('catalog', 'k', load)).toEqual({ ok: true });
    await expect(cache.invalidate('catalog')).resolves.toBeUndefined();
    expect(await cache.status()).toBe('down');
    expect(load).toHaveBeenCalledTimes(1);
    expect(Date.now() - start).toBeLessThan(1_000);
  });

  it('passes on the errors of the source without retrying', async () => {
    cache = new Cache();
    const load = vi.fn().mockRejectedValue(new Error('database down'));
    await expect(cache.wrap('catalog', 'k', load)).rejects.toThrow('database down');
    expect(load).toHaveBeenCalledTimes(1);
  });
});
