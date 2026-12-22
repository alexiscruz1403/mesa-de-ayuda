'use client';

import { API_PREFIX } from '@helpdesk/shared';
import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

/** Wait before each check while offline; the last one repeats. */
const CHECK_DELAYS_MS = [2_000, 4_000, 8_000, 15_000, 30_000];
const CHECK_TIMEOUT_MS = 8_000;

let offline = false;
let started = false;
let checking = false;
let failedChecks = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let restore: () => Promise<void> = async () => {};
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function setOffline(next: boolean) {
  if (offline === next) return;
  offline = next;
  failedChecks = 0;
  for (const listener of listeners) listener();
}

/** `navigator.onLine` only knows about the network card: ask the API (and its database). */
async function reachesServer(): Promise<boolean> {
  try {
    const response = await fetch(`${API_PREFIX}/health`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function schedule() {
  if (timer) clearTimeout(timer);
  const delay = CHECK_DELAYS_MS[Math.min(failedChecks, CHECK_DELAYS_MS.length - 1)];
  timer = setTimeout(() => void check(), delay);
}

async function check() {
  if (checking || !started) return;
  checking = true;
  if (timer) clearTimeout(timer);
  timer = null;
  let reached = await reachesServer();
  if (reached && offline) {
    // Back, once the session is too: the reads that resume need a token.
    reached = await restore().then(
      () => true,
      () => false,
    );
  }
  checking = false;
  if (!started) return;
  setOffline(!reached);
  if (reached) return;
  schedule();
  failedChecks += 1;
}

/** A request failed without an answer from the API: find out whether the connection is down. */
export function reportFailure() {
  if (started && !offline) void check();
}

const onOffline = () => {
  setOffline(true);
  schedule();
};
const onMaybeBack = () => {
  if (!offline || document.visibilityState !== 'visible') return;
  // `online` fires once and a bit before the network answers: if this check fails, the next ones
  // come soon again.
  failedChecks = 0;
  void check();
};

/**
 * Starts watching the connection; the chat widget never does. `onRestore` runs when the server
 * answers again and before the app counts as online; if it rejects, the app stays offline.
 */
export function startConnection(onRestore: () => Promise<void>): () => void {
  started = true;
  restore = onRestore;
  // Reads pause while offline and keep what is on screen.
  onlineManager.setEventListener((setOnline) => subscribe(() => setOnline(!offline)));
  window.addEventListener('offline', onOffline);
  window.addEventListener('online', onMaybeBack);
  document.addEventListener('visibilitychange', onMaybeBack);
  if (!navigator.onLine) onOffline();
  return () => {
    started = false;
    if (timer) clearTimeout(timer);
    timer = null;
    window.removeEventListener('offline', onOffline);
    window.removeEventListener('online', onMaybeBack);
    document.removeEventListener('visibilitychange', onMaybeBack);
  };
}

export const isOffline = () => offline;

export function useOffline(): boolean {
  return useSyncExternalStore(subscribe, isOffline, () => false);
}

export function onConnectionChange(listener: (offline: boolean) => void): () => void {
  return subscribe(() => listener(offline));
}

/** For tests. */
export function resetConnection() {
  setOffline(false);
  checking = false;
  onlineManager.setOnline(true);
}
