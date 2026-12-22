import 'fake-indexeddb/auto';
import { act, renderHook } from '@testing-library/react';
import { clear } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSession } from '@/lib/api-client';
import { resetConnection, startConnection } from './connection';
import {
  type Sent,
  closeOutbox,
  discardItem,
  enqueue,
  flushOutbox,
  hasQueuedFor,
  openOutbox,
  retryItem,
  useOutbox,
} from './outbox';
import { deviceStore } from './store';

const USER = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const sent = vi.fn<(s: Sent) => void>();
let stop: () => void;
/** What the API answers to each message, by its text. */
let answers: Record<string, () => Response | Promise<Response>>;
let received: { id: string; body: string }[];

const apiError = (status: number, code: string) =>
  Response.json({ error: { code, message: `Motivo ${code}`, details: [] } }, { status });

const message = (body: string, number = 7) =>
  enqueue({
    id: crypto.randomUUID(),
    kind: 'message',
    number,
    payload: { body, isInternal: false },
  } as Parameters<typeof enqueue>[0]);

const items = () => renderHook(() => useOutbox()).result.current.items;
const goOffline = () => act(() => void window.dispatchEvent(new Event('offline')));
const goOnline = () => act(() => resetConnection());

beforeEach(async () => {
  await clear(deviceStore());
  answers = {};
  received = [];
  sent.mockReset();
  setSession(null);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/health')) return Response.json({ status: 'ok' });
      if (url.endsWith('/auth/refresh')) return apiError(401, 'REFRESH_INVALID');
      const json = JSON.parse(init!.body as string) as { id: string; body: string };
      received.push(json);
      return (await answers[json.body]?.()) ?? Response.json({ id: json.id }, { status: 201 });
    }),
  );
  stop = startConnection(async () => {});
  await openOutbox(USER, sent);
});

afterEach(() => {
  stop();
  closeOutbox();
  resetConnection();
  vi.unstubAllGlobals();
});

describe('outbox', () => {
  it('keeps what is written offline and sends it in order when it is back', async () => {
    goOffline();
    await message('uno');
    await message('dos');
    await message('tres');
    expect(received).toEqual([]);
    expect(hasQueuedFor(7)).toBe(true);
    expect(hasQueuedFor(8)).toBe(false);

    goOnline();
    await flushOutbox();
    expect(received.map((r) => r.body)).toEqual(['uno', 'dos', 'tres']);
    expect(sent).toHaveBeenCalledTimes(3);
    expect(items()).toEqual([]);
  });

  it('survives closing the app, only for the same person', async () => {
    goOffline();
    await message('uno');
    closeOutbox();
    await openOutbox(OTHER, sent);
    expect(items()).toEqual([]);
    closeOutbox();
    await openOutbox(USER, sent);
    expect(items()).toMatchObject([{ status: 'pending', payload: { body: 'uno' } }]);
  });

  it('sends each one once, even when it is asked to several times at once', async () => {
    goOffline();
    await message('uno');
    await message('dos');
    goOnline();
    await Promise.all([flushOutbox(), flushOutbox(), flushOutbox()]);
    expect(received.map((r) => r.body)).toEqual(['uno', 'dos']);
  });

  it('keeps a rejected one with the reason and goes on with the rest', async () => {
    answers.uno = () => apiError(409, 'TICKET_CLOSED');
    goOffline();
    await message('uno');
    await message('dos');
    goOnline();
    await flushOutbox();
    expect(received.map((r) => r.body)).toEqual(['uno', 'dos']);
    const [failed] = items();
    expect(failed).toMatchObject({ status: 'failed', error: 'Motivo TICKET_CLOSED' });

    // Trying again uses the same id.
    delete answers.uno;
    await retryItem(failed!);
    expect(received.at(-1)!.id).toBe(received[0]!.id);
    expect(items()).toEqual([]);
  });

  it('waits when the server fails, and gives up after five times', async () => {
    answers.uno = () => apiError(500, 'INTERNAL');
    goOffline();
    await message('uno');
    await message('dos');
    goOnline();
    for (let i = 0; i < 4; i += 1) {
      await flushOutbox();
      expect(items()[0]).toMatchObject({ status: 'pending', attempts: i + 1 });
    }
    // Nothing overtakes it meanwhile.
    expect(received.every((r) => r.body === 'uno')).toBe(true);
    await flushOutbox();
    expect(items()).toMatchObject([{ status: 'failed' }]);
    expect(received.at(-1)!.body).toBe('dos');
  });

  it('keeps everything as pending when the network drops or the session ended', async () => {
    answers.uno = () => Promise.reject(new TypeError('Failed to fetch'));
    goOffline();
    await message('uno');
    goOnline();
    await flushOutbox();
    expect(items()).toMatchObject([{ status: 'pending', attempts: 0 }]);

    goOnline();
    answers.uno = () => apiError(401, 'UNAUTHENTICATED');
    await flushOutbox();
    expect(items()).toMatchObject([{ status: 'pending', attempts: 0 }]);
  });

  it('only forgets one when the person discards it', async () => {
    goOffline();
    await message('uno');
    await discardItem(items()[0]!);
    expect(items()).toEqual([]);
  });
});
