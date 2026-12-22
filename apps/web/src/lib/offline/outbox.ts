'use client';

import type { Message, SendMessageInput, TicketDetail } from '@helpdesk/shared';
import { del, delMany, entries, set, update } from 'idb-keyval';
import { useSyncExternalStore } from 'react';
import { ApiRequestError, apiFetch, isConnectionError } from '@/lib/api-client';
import { isOffline } from './connection';
import { deviceStore } from './store';

interface OutboxBase {
  /** Also the id of the message or ticket, so the API saves it once however often it arrives. */
  id: string;
  userId: string;
  createdAt: string;
  status: 'pending' | 'failed';
  /** Why the API rejected it. */
  error?: string;
  /** Times the server failed with it. */
  attempts: number;
}
export interface OutboxMessage extends OutboxBase {
  kind: 'message';
  number: number;
  payload: SendMessageInput;
}
export interface OutboxTicket extends OutboxBase {
  kind: 'ticket';
  payload: { id?: string; subject: string; description: string };
  customerName?: string;
}
export type OutboxItem = OutboxMessage | OutboxTicket;
export type NewOutboxItem =
  | Pick<OutboxMessage, 'id' | 'kind' | 'number' | 'payload'>
  | Pick<OutboxTicket, 'id' | 'kind' | 'payload' | 'customerName'>;

export type Sent =
  | { kind: 'message'; item: OutboxMessage; result: Message }
  /** `null`: it was created, but it moved to a team this person does not see. */
  | { kind: 'ticket'; item: OutboxTicket; result: TicketDetail | null };

interface OutboxState {
  items: readonly OutboxItem[];
  /** The one on its way. */
  sendingId: string | null;
}

const PREFIX = 'outbox:';
const RETRY_MS = 30_000;
const MAX_ATTEMPTS = 5;
const empty: OutboxState = { items: [], sendingId: null };

let state = empty;
let userId: string | null = null;
let onSent: (sent: Sent) => void = () => {};
let channel: BroadcastChannel | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let flushing: Promise<void> | null = null;
let flushAgain = false;
const listeners = new Set<() => void>();

function setState(patch: Partial<OutboxState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const keyOf = (item: OutboxItem) => `${PREFIX}${item.userId}:${item.id}`;

async function reload(): Promise<readonly OutboxItem[]> {
  const owner = userId;
  if (!owner) return [];
  const all = await entries<string, OutboxItem>(deviceStore());
  if (userId !== owner) return [];
  const items = all
    .filter(([key]) => key.startsWith(`${PREFIX}${owner}:`))
    .map(([, item]) => item)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  setState({ items });
  return items;
}

async function changed() {
  channel?.postMessage('changed');
  await reload();
}

/** Shows this person's queue and sends it from now on. */
export async function openOutbox(id: string, handler: (sent: Sent) => void): Promise<void> {
  userId = id;
  onSent = handler;
  if (typeof BroadcastChannel !== 'undefined') {
    channel?.close();
    channel = new BroadcastChannel('helpdesk-outbox');
    channel.onmessage = () => void reload();
  }
  await reload();
}

export function closeOutbox() {
  userId = null;
  channel?.close();
  channel = null;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  setState(empty);
}

/** Rejects when the device cannot save it: the caller keeps the text. */
export async function enqueue(item: NewOutboxItem): Promise<void> {
  if (!userId) throw new Error('No hay una sesión para guardar el envío.');
  // Always after the last one, even within the same millisecond.
  const last = state.items.at(-1)?.createdAt;
  const now = Math.max(Date.now(), last ? new Date(last).getTime() + 1 : 0);
  const saved = {
    ...item,
    userId,
    createdAt: new Date(now).toISOString(),
    status: 'pending',
    attempts: 0,
  } as OutboxItem;
  await set(keyOf(saved), saved, deviceStore());
  // Asks the browser not to delete it when it needs space.
  void navigator.storage?.persist?.().catch(() => undefined);
  await changed();
  void flushOutbox();
}

async function patchItem(item: OutboxItem, patch: Partial<OutboxBase>) {
  await update<OutboxItem | undefined>(
    keyOf(item),
    (current) => ({ ...(current ?? item), ...patch }) as OutboxItem,
    deviceStore(),
  );
}

async function send(item: OutboxItem): Promise<Sent> {
  if (item.kind === 'message') {
    const result = await apiFetch<Message>(`/tickets/${item.number}/messages`, {
      method: 'POST',
      json: { ...item.payload, id: item.id },
    });
    return { kind: 'message', item, result };
  }
  try {
    const result = await apiFetch<TicketDetail>('/tickets', {
      method: 'POST',
      json: { ...item.payload, id: item.id },
    });
    return { kind: 'ticket', item, result };
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'TICKET_ALREADY_CREATED') {
      return { kind: 'ticket', item, result: null };
    }
    throw error;
  }
}

function retryLater() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => void flushOutbox(), RETRY_MS);
}

/** Sends in order until the queue is empty, or until something says to wait. */
async function sendAll(owner: string) {
  while (userId === owner && !isOffline()) {
    const item = (await reload()).find((i) => i.status === 'pending');
    if (!item) return;
    setState({ sendingId: item.id });
    let sent: Sent;
    try {
      sent = await send(item);
    } catch (error) {
      const status = error instanceof ApiRequestError ? error.status : 0;
      // Signed out: it stays for when the same person signs in again.
      if (status === 401) return;
      if (isConnectionError(error) || status === 429) return retryLater();
      const attempts = item.attempts + 1;
      if (status >= 500 && attempts < MAX_ATTEMPTS) {
        await patchItem(item, { attempts });
        await changed();
        return retryLater();
      }
      const reason = error instanceof ApiRequestError ? error.message : 'Ocurrió un error.';
      await patchItem(item, { status: 'failed', error: reason, attempts });
      await changed();
      continue;
    }
    // First on screen and then out of the queue, so the message does not blink.
    onSent(sent);
    await del(keyOf(item), deviceStore());
    await changed();
  }
}

/** One tab sends at a time. Resolves when this run ends, whatever is left. */
export function flushOutbox(): Promise<void> {
  if (flushing) {
    flushAgain = true;
    return flushing;
  }
  const owner = userId;
  if (!owner || isOffline()) return Promise.resolve();
  const run = () => sendAll(owner);
  flushing = (navigator.locks ? navigator.locks.request('helpdesk-outbox', run) : run())
    .catch(() => retryLater())
    .finally(() => {
      flushing = null;
      setState({ sendingId: null });
      if (flushAgain) {
        flushAgain = false;
        // Something was added as the run was ending.
        if (!retryTimer && state.items.some((i) => i.status === 'pending')) void flushOutbox();
      }
    });
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  return flushing;
}

export async function retryItem(item: OutboxItem) {
  await patchItem(item, { status: 'pending', error: undefined, attempts: 0 });
  await changed();
  await flushOutbox();
}

export async function discardItem(item: OutboxItem) {
  await del(keyOf(item), deviceStore());
  await changed();
}

export async function clearOutbox(id: string) {
  const mine = (await entries<string, unknown>(deviceStore()))
    .map(([key]) => key)
    .filter((key) => key.startsWith(`${PREFIX}${id}:`));
  await delMany(mine, deviceStore());
}

export function useOutbox(): OutboxState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => empty,
  );
}

/** Something for this ticket is waiting: the next message has to go behind it. */
export const hasQueuedFor = (number: number) =>
  state.items.some((i) => i.kind === 'message' && i.number === number && i.status === 'pending');
