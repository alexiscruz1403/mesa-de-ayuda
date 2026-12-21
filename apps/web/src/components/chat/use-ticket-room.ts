'use client';

import type {
  Message,
  ReadReceipt,
  TicketReads,
  TimelineItem,
  TypingSignal,
} from '@helpdesk/shared';
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSocketEvent, useSocketStatus } from '@/hooks/use-socket';
import { apiFetch } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { getSocket } from '@/lib/socket';

/** Adds or replaces messages in the cached timeline, keeping the order. */
export function mergeMessages(queryClient: QueryClient, number: number, messages: Message[]) {
  if (messages.length === 0) return;
  queryClient.setQueryData<TimelineItem[]>(queryKeys.ticketTimeline(number), (items) => {
    if (!items) return items;
    const next = [...items];
    for (const message of messages) {
      const index = next.findIndex((i) => i.kind === 'message' && i.id === message.id);
      const item = { ...message, kind: 'message' as const };
      if (index >= 0) next[index] = item;
      else next.push(item);
    }
    return next.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  });
}

export function useReads(number: number) {
  return useQuery({
    queryKey: queryKeys.ticketReads(number),
    queryFn: () => apiFetch<TicketReads>(`/tickets/${number}/reads`),
  });
}

export interface Typist {
  id: string;
  name: string;
  isInternal: boolean;
}

/** A typist that stops sending signals disappears after this long. */
const TYPING_TTL_MS = 6000;

/**
 * Live side of a ticket detail (SPEC §5.4): joins `ticket:{id}`, merges `message:new`, tracks
 * "escribiendo…" and read receipts, and on reconnect asks the API for what it missed.
 */
export function useTicketRoom(ticket: { id: string; number: number }, selfId: string | undefined) {
  const queryClient = useQueryClient();
  const { id, number } = ticket;
  const [typists, setTypists] = useState<Typist[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const join = useCallback(() => {
    getSocket().emit('ticket:join', { ticketId: id });
  }, [id]);

  useEffect(() => {
    const socket = getSocket();
    if (socket.connected) join();
    const map = timers.current;
    return () => {
      socket.emit('ticket:leave', { ticketId: id });
      for (const timer of map.values()) clearTimeout(timer);
      map.clear();
    };
  }, [id, join]);

  /** Messages missed while disconnected: everything after the last one we have. */
  const recover = useCallback(async () => {
    const items = queryClient.getQueryData<TimelineItem[]>(queryKeys.ticketTimeline(number));
    const last = items?.filter((i) => i.kind === 'message').at(-1);
    if (!last) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.ticket(number) });
      return;
    }
    const missed = await apiFetch<Message[]>(`/tickets/${number}/messages?after=${last.id}`);
    mergeMessages(queryClient, number, missed);
    void queryClient.invalidateQueries({ queryKey: queryKeys.ticket(number), exact: true });
    void queryClient.invalidateQueries({ queryKey: queryKeys.ticketReads(number) });
  }, [number, queryClient]);

  const connected = useSocketStatus(() => {
    join();
    void recover().catch(() => undefined);
  });
  // First connection after the page loaded (the socket may open after this hook mounts).
  const wasConnected = useRef(connected);
  useEffect(() => {
    if (connected && !wasConnected.current) join();
    wasConnected.current = connected;
  }, [connected, join]);

  const dropTypist = useCallback((typistId: string) => {
    setTypists((list) => list.filter((t) => t.id !== typistId));
    const timer = timers.current.get(typistId);
    if (timer) clearTimeout(timer);
    timers.current.delete(typistId);
  }, []);

  useSocketEvent('message:new', ({ ticketId, message }) => {
    if (ticketId !== id) return;
    if (message.author.id) dropTypist(message.author.id);
    mergeMessages(queryClient, number, [message]);
  });
  useSocketEvent('message:updated', ({ ticketId, message }) => {
    if (ticketId === id) mergeMessages(queryClient, number, [message]);
  });
  useSocketEvent('message:read', (signal) => {
    if (signal.ticketId !== id) return;
    const receipt: ReadReceipt = {
      side: signal.side,
      messageId: signal.messageId,
      readAt: signal.readAt,
      reader: signal.reader,
    };
    queryClient.setQueryData<TicketReads>(queryKeys.ticketReads(number), (reads) => ({
      staff: reads?.staff ?? null,
      customer: reads?.customer ?? null,
      [signal.side]: receipt,
    }));
  });
  useSocketEvent('typing', (signal: TypingSignal) => {
    if (signal.ticketId !== id || signal.id === selfId) return;
    if (!signal.isTyping) return dropTypist(signal.id);
    setTypists((list) => [
      ...list.filter((t) => t.id !== signal.id),
      { id: signal.id, name: signal.name, isInternal: signal.isInternal },
    ]);
    const previous = timers.current.get(signal.id);
    if (previous) clearTimeout(previous);
    timers.current.set(
      signal.id,
      setTimeout(() => dropTypist(signal.id), TYPING_TTL_MS),
    );
  });

  return { typists, connected };
}

/** Sends typing:start while the person writes and typing:stop after a pause or on send. */
export function useTypingSignal(ticketId: string, isInternal: boolean) {
  const typing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!typing.current) return;
    typing.current = false;
    getSocket().emit('typing:stop', { ticketId, isInternal });
  }, [ticketId, isInternal]);

  const touch = useCallback(() => {
    if (!typing.current) {
      typing.current = true;
      getSocket().emit('typing:start', { ticketId, isInternal });
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(stop, 3000);
  }, [ticketId, isInternal, stop]);

  // Switching between reply and note, or leaving, ends the current signal.
  useEffect(() => stop, [stop]);
  return { touch, stop };
}

/** Marks the newest message of the other side as read while the tab is visible (RF-21). */
export function useMarkRead(
  ticket: { id: string; number: number },
  lastFromOthers: Message | undefined,
) {
  const marked = useRef<string | null>(null);
  useEffect(() => {
    if (!lastFromOthers) return;
    const mark = () => {
      if (document.visibilityState !== 'visible' || marked.current === lastFromOthers.id) return;
      marked.current = lastFromOthers.id;
      const socket = getSocket();
      if (socket.connected) {
        socket.emit('message:read', { ticketId: ticket.id, messageId: lastFromOthers.id });
      } else {
        void apiFetch(`/tickets/${ticket.number}/read`, {
          method: 'POST',
          json: { messageId: lastFromOthers.id },
        }).catch(() => {
          marked.current = null;
        });
      }
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [lastFromOthers, ticket.id, ticket.number]);
}
