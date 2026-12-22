import 'fake-indexeddb/auto';
import { QueryClient } from '@tanstack/react-query';
import { clear, keys, set } from 'idb-keyval';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearOtherPeople, clearSavedData, isSaved, queriesToSave, startPersist } from './persist';
import { deviceStore } from './store';

const deletePages = vi.fn(async () => true);

beforeEach(async () => {
  await clear(deviceStore());
  deletePages.mockClear();
  vi.stubGlobal('caches', { delete: deletePages });
});

describe('isSaved', () => {
  it.each([
    [['tickets', {}]],
    [['ticket', 7, 'timeline']],
    [['categories']],
    [['settings']],
    [['users', 'me']],
  ])('keeps %j', (key) => expect(isSaved(key)).toBe(true));

  it.each([[['reports', 'overview']], [['users', {}]], [['settings', 'admin']], [['attachment']]])(
    'never keeps %j',
    (key) => expect(isSaved(key)).toBe(false),
  );
});

describe('queriesToSave', () => {
  it('keeps the 50 latest tickets with all their parts', () => {
    const client = new QueryClient();
    for (let n = 1; n <= 60; n += 1) {
      client.setQueryData(['ticket', n], { n }, { updatedAt: n });
      client.setQueryData(['ticket', n, 'timeline'], [], { updatedAt: n });
    }
    const chosen = [...queriesToSave(client.getQueryCache().getAll())];
    const numbers = new Set(chosen.map((q) => q.queryKey[1]));
    expect(numbers.size).toBe(50);
    expect(numbers.has(10)).toBe(false);
    expect(numbers.has(11)).toBe(true);
    expect(chosen).toHaveLength(100);
  });
});

describe('startPersist', () => {
  it('brings back what was on the device, without the reports', async () => {
    const before = new QueryClient();
    const stop = await startPersist(before, 'ana');
    before.setQueryData(['ticket', 7], { subject: 'Hola' });
    before.setQueryData(['reports', 'overview'], { created: 3 });
    // Closing the tab saves without waiting.
    window.dispatchEvent(new Event('pagehide'));
    await vi.waitFor(async () => expect(await keys(deviceStore())).toEqual(['cache:ana']));
    stop();

    const after = new QueryClient();
    (await startPersist(after, 'ana'))();
    expect(after.getQueryData(['ticket', 7])).toEqual({ subject: 'Hola' });
    // It may be old: the screen that shows it asks for it again.
    expect(after.getQueryState(['ticket', 7])?.isInvalidated).toBe(true);
    expect(after.getQueryData(['reports', 'overview'])).toBeUndefined();

    const someoneElse = new QueryClient();
    (await startPersist(someoneElse, 'beto'))();
    expect(someoneElse.getQueryData(['ticket', 7])).toBeUndefined();
  });
});

describe('clearing', () => {
  it('deletes the data of the previous person and keeps what they did not send', async () => {
    await set('cache:ana', {}, deviceStore());
    await set('cache:beto', {}, deviceStore());
    await set('outbox:ana:1', {}, deviceStore());
    await clearOtherPeople('beto');
    expect(await keys(deviceStore())).toEqual(['cache:beto', 'outbox:ana:1']);
    expect(deletePages).toHaveBeenCalledWith('helpdesk-pages');
  });

  it('deletes the data and the pages on sign-out', async () => {
    await set('cache:ana', {}, deviceStore());
    await clearSavedData('ana');
    expect(await keys(deviceStore())).toEqual([]);
    expect(deletePages).toHaveBeenCalledOnce();
  });
});
