import {
  type Persister,
  persistQueryClientRestore,
  persistQueryClientSave,
} from '@tanstack/react-query-persist-client';
import type { Query, QueryClient } from '@tanstack/react-query';
import { del, delMany, get, keys, set } from 'idb-keyval';
import { SAVED_MAX_AGE_MS, deviceStore } from './store';

/** Raise it when the shape of the saved data changes: the old copy is dropped. */
const BUSTER = 'v1';
const SAVE_DELAY_MS = 1_000;
const PREFIX = 'cache:';
const PAGES_CACHE = 'helpdesk-pages';

/** Saved lists and tickets, the most recent ones. */
const MAX_TICKETS = 50;
const MAX_LISTS = 20;

/** What may stay on the device. Reports, administration and signed file URLs never do. */
const savedRoots = [
  'tickets',
  'ticket',
  'customers',
  'customer',
  'categories',
  'tags',
  'teams',
  'canned-responses',
  'notifications',
];

export function isSaved(queryKey: readonly unknown[]): boolean {
  const [root, second] = queryKey;
  if (root === 'settings') return queryKey.length === 1;
  if (root === 'users') return second === 'me';
  return savedRoots.includes(root as string);
}

const newestFirst = (a: Query, b: Query) => b.state.dataUpdatedAt - a.state.dataUpdatedAt;

/** The queries to save, within the limits. */
export function queriesToSave(all: Query[]): Set<Query> {
  const saved = all.filter((q) => q.state.status === 'success' && isSaved(q.queryKey));
  const latest = (root: string, max: number) =>
    saved
      .filter((q) => q.queryKey[0] === root && typeof q.queryKey[1] === 'object')
      .sort(newestFirst)
      .slice(max);
  const dropped = new Set([...latest('tickets', MAX_LISTS), ...latest('customers', MAX_LISTS)]);
  // A ticket is its detail, its timeline and its reads: they stay or go together.
  const tickets = new Set(
    saved
      .filter((q) => q.queryKey[0] === 'ticket')
      .sort(newestFirst)
      .map((q) => q.queryKey[1]),
  );
  const kept = new Set([...tickets].slice(0, MAX_TICKETS));
  return new Set(
    saved.filter((q) => !dropped.has(q) && (q.queryKey[0] !== 'ticket' || kept.has(q.queryKey[1]))),
  );
}

function persisterFor(userId: string): Persister {
  const key = PREFIX + userId;
  return {
    persistClient: (client) => set(key, client, deviceStore()),
    restoreClient: () => get(key, deviceStore()),
    removeClient: () => del(key, deviceStore()),
  };
}

/** Loads what this person had on the device and keeps saving from now on. */
export async function startPersist(queryClient: QueryClient, userId: string): Promise<() => void> {
  const persister = persisterFor(userId);
  // Otherwise a ticket left five minutes ago would be gone from memory, and from the copy.
  for (const root of [...savedRoots, 'settings']) {
    queryClient.setQueryDefaults([root], { gcTime: SAVED_MAX_AGE_MS });
  }
  await persistQueryClientRestore({
    queryClient,
    persister,
    buster: BUSTER,
    maxAge: SAVED_MAX_AGE_MS,
  });
  // The copy is to show something at once: with a connection, every screen asks for it again.
  await queryClient.invalidateQueries({
    predicate: (query) => isSaved(query.queryKey),
    refetchType: 'none',
  });

  let timer: ReturnType<typeof setTimeout> | null = null;
  const save = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const chosen = queriesToSave(queryClient.getQueryCache().getAll());
    persistQueryClientSave({
      queryClient,
      persister,
      buster: BUSTER,
      dehydrateOptions: {
        shouldDehydrateMutation: () => false,
        shouldDehydrateQuery: (query) => chosen.has(query),
      },
    }).catch(() => undefined);
  };
  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' && event.type !== 'removed') return;
    if (!isSaved(event.query.queryKey)) return;
    timer ??= setTimeout(save, SAVE_DELAY_MS);
  });
  // The tab may close before the delay ends.
  const onHide = () => {
    if (timer) save();
  };
  window.addEventListener('pagehide', onHide);
  return () => {
    unsubscribe();
    window.removeEventListener('pagehide', onHide);
    if (timer) clearTimeout(timer);
  };
}

async function clearPages() {
  // The service worker may be saving some right now: it has to stop.
  navigator.serviceWorker?.controller?.postMessage({ type: 'clear-pages' });
  if ('caches' in window) await caches.delete(PAGES_CACHE);
}

/** Someone else used this browser before: their tickets go; what they did not send stays. */
export async function clearOtherPeople(userId: string) {
  const others = (await keys<string>(deviceStore())).filter(
    (key) => key.startsWith(PREFIX) && key !== PREFIX + userId,
  );
  if (others.length === 0) return;
  await delMany(others, deviceStore());
  await clearPages();
}

export async function clearSavedData(userId: string) {
  await Promise.allSettled([del(PREFIX + userId, deviceStore()), clearPages()]);
}
