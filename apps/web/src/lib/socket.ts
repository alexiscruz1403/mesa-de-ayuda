'use client';

import type { ClientToServerEvents, ServerToClientEvents } from '@helpdesk/shared';
import { type Socket, io } from 'socket.io-client';
import { getAccessToken, onSessionChange, refreshSession } from './api-client';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: AppSocket | null = null;
let started = false;

/**
 * Next rewrites do not proxy WebSockets, so in development the socket goes straight to the API
 * on its dev port (allowed by WEB_ORIGIN). NODE_ENV is always inlined, unlike a value set from
 * next.config, which Turbopack can lose when the config reloads.
 */
function devSocketUrl(): string | undefined {
  if (process.env.NODE_ENV !== 'development' || typeof window === 'undefined') return undefined;
  return `${window.location.protocol}//${window.location.hostname}:4002`;
}

/** Where the sockets connect; undefined is the same origin. */
export function socketUrl(): string | undefined {
  return process.env.NEXT_PUBLIC_SOCKET_URL || devSocketUrl();
}

/**
 * One socket per tab (SPEC §5.4). It authenticates with the in-memory access token and follows
 * the session: it connects on sign-in and disconnects on sign-out. Production uses the same
 * origin (Caddy sends /socket.io to the API) unless NEXT_PUBLIC_SOCKET_URL says otherwise.
 */
export function getSocket(): AppSocket {
  if (socket) return socket;
  socket = io(socketUrl() ?? '', {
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
    refreshSession().then(
      (session) => {
        if (session && socket && !socket.connected) socket.connect();
      },
      // No connection: it connects when the session comes back.
      () => undefined,
    );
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
