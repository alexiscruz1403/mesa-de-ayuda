import { type UseStore, createStore } from 'idb-keyval';

let store: UseStore | null = null;

/** One IndexedDB store for everything kept on the device, with a prefix for each kind of data. */
export function deviceStore(): UseStore {
  store ??= createStore('helpdesk-offline', 'data');
  return store;
}

/** How long the saved data and the saved session are good for (same as REFRESH_TOKEN_TTL). */
export const SAVED_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
