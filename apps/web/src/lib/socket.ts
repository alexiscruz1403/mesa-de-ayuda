'use client';

import type { ClientToServerEvents, ServerToClientEvents } from '@helpdesk/shared';
import { type Socket, io } from 'socket.io-client';
import { getAccessToken, onSessionChange, refreshSession } from './api-client';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: AppSocket | null = null;
let started = false;

/**
 * One socket per tab (SPEC §5.4). It authenticates with the in-memory access token and follows
 * the session: it connects on sign-in and disconnects on sign-out. `NEXT_PUBLIC_SOCKET_URL` comes
 * from next.config: the API in development, empty (same origin) in production.
 */
export function getSocket(): AppSocket {
  if (socket) return socket;
  const url = process.env.NEXT_PUBLIC_SOCKET_URL || undefined;
  socket = io(url ?? '', {
    autoConnect: false,
    transports: ['websocket', 'polling'],
    // Behind a proxy that blocks WebSockets, fall back to long polling.
    tryAllTransports: true,
    auth: (cb) => cb({ token: getAccessToken() ?? '' }),
  });

  // The access token lasts 15 minutes: on a rejected handshake refresh it and try again.
  socket.on('connect_error', (error) => {
    const code = (error as Error & { data?: { code?: string } }).data?.code ?? error.message;
    if (code !== 'TOKEN_EXPIRED' && code !== 'UNAUTHORIZED') return;
    void refreshSession().then((session) => {
      if (session && socket && !socket.connected) socket.connect();
    });
  });
  return socket;
}

/** Ties the socket to the session. Called once by the realtime provider. */
export function startSocket(): () => void {
  const s = getSocket();
  if (started) return () => undefined;
  started = true;
  if (getAccessToken()) s.connect();
  const off = onSessionChange((session) => {
    if (session && !s.connected) s.connect();
    if (!session) s.disconnect();
  });
  return () => {
    off();
    started = false;
    s.disconnect();
  };
}
