'use client';

import type { ServerToClientEvents } from '@helpdesk/shared';
import { useEffect, useRef, useState } from 'react';
import { type AppSocket, getSocket } from '@/lib/socket';

/** Subscribes to a server event for the life of the component (the latest handler always runs). */
export function useSocketEvent<E extends keyof ServerToClientEvents>(
  event: E,
  handler: ServerToClientEvents[E],
) {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    const socket = getSocket();
    const listener = ((...args: Parameters<ServerToClientEvents[E]>) =>
      (ref.current as (...a: unknown[]) => void)(...args)) as never;
    socket.on(event, listener);
    return () => {
      socket.off(event, listener);
    };
  }, [event]);
}

/** True while the socket is connected; `onReconnect` runs on every connect after the first. */
export function useSocketStatus(onReconnect?: (socket: AppSocket) => void) {
  const [connected, setConnected] = useState(() => getSocket().connected);
  const ref = useRef(onReconnect);
  useEffect(() => {
    ref.current = onReconnect;
  });
  useEffect(() => {
    const socket = getSocket();
    let seen = socket.connected;
    const onConnect = () => {
      setConnected(true);
      if (seen) ref.current?.(socket);
      seen = true;
    };
    const onDisconnect = () => setConnected(false);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, []);
  return connected;
}
