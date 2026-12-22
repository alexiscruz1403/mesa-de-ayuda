import { onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isOffline,
  onConnectionChange,
  reportFailure,
  resetConnection,
  startConnection,
} from './connection';

let stop: () => void;
let up: boolean;
const restore = vi.fn<() => Promise<void>>();

beforeEach(() => {
  vi.useFakeTimers();
  up = true;
  restore.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (!up) throw new TypeError('Failed to fetch');
      return Response.json({ status: 'ok' });
    }),
  );
  stop = startConnection(restore);
});

afterEach(() => {
  stop();
  resetConnection();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('connection', () => {
  it('goes offline with the browser event and pauses the reads', () => {
    const off = onlineManager.subscribe(() => {});
    window.dispatchEvent(new Event('offline'));
    expect(isOffline()).toBe(true);
    expect(onlineManager.isOnline()).toBe(false);
    off();
  });

  it('checks the server before believing a failed request', async () => {
    reportFailure();
    await vi.advanceTimersByTimeAsync(0);
    expect(isOffline()).toBe(false);

    up = false;
    reportFailure();
    await vi.advanceTimersByTimeAsync(0);
    expect(isOffline()).toBe(true);
  });

  it('comes back on its own, once the session is renewed', async () => {
    up = false;
    window.dispatchEvent(new Event('offline'));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(isOffline()).toBe(true);

    up = true;
    const seen: boolean[] = [];
    const off = onConnectionChange((offline) => seen.push(offline));
    restore.mockImplementation(async () => {
      expect(isOffline()).toBe(true);
    });
    await vi.advanceTimersByTimeAsync(4_000);
    expect(restore).toHaveBeenCalledOnce();
    expect(seen).toEqual([false]);
    off();
  });

  it('stays offline when the session cannot be renewed yet', async () => {
    restore.mockRejectedValueOnce(new Error('down'));
    window.dispatchEvent(new Event('offline'));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(isOffline()).toBe(true);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(isOffline()).toBe(false);
  });

  it('checks again soon when the network says it is back but does not answer yet', async () => {
    up = false;
    window.dispatchEvent(new Event('offline'));
    await vi.advanceTimersByTimeAsync(120_000);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(isOffline()).toBe(true);

    up = true;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(isOffline()).toBe(false);
  });

  it('waits longer between checks, up to 30 seconds', async () => {
    up = false;
    window.dispatchEvent(new Event('offline'));
    await vi.advanceTimersByTimeAsync(2_000 + 4_000 + 8_000 + 15_000 + 30_000 + 30_000);
    const calls = vi.mocked(fetch).mock.calls.length;
    expect(calls).toBeGreaterThanOrEqual(5);
    expect(calls).toBeLessThanOrEqual(7);
  });
});
