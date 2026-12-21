import type {
  ClientToServerEvents,
  ServerToClientEvents,
  WidgetConversation,
} from '@helpdesk/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type Socket, io } from 'socket.io-client';
import { TypingSender } from '@/components/chat/typing-sender';
import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { socketUrl } from '@/lib/socket';

/** The agent's typing signal is a heartbeat: without a new one it goes away. */
const TYPING_TTL_MS = 6000;
/** Without a socket the conversation is asked for this often. */
const POLL_MS = 15_000;

export const widgetHeaders = (token: string) => ({ Authorization: `Bearer ${token}` });

/** The live conversation of a token: REST for the content, the socket only says when to look. */
export function useWidgetConversation(token: string) {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(true);
  const [agentTyping, setAgentTyping] = useState(false);
  const sender = useRef<TypingSender | null>(null);

  const conversation = useQuery({
    queryKey: queryKeys.widget(token),
    queryFn: () =>
      apiRequest<WidgetConversation>('/widget/messages', { headers: widgetHeaders(token) }),
    refetchInterval: connected ? false : POLL_MS,
  });

  useEffect(() => {
    const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(socketUrl() ?? '', {
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      auth: { widgetToken: token },
      forceNew: true,
    });
    const typing = new TypingSender((event) => socket.emit(event, { ticketId: '' }));
    sender.current = typing;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.widget(token) });
    };
    socket.on('connect', () => {
      setConnected(true);
      // Whatever arrived while it was down.
      refresh();
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', () => setConnected(false));
    socket.on('widget:updated', refresh);
    socket.on('widget:typing', ({ isTyping }) => {
      clearTimeout(timer);
      setAgentTyping(isTyping);
      if (isTyping) timer = setTimeout(() => setAgentTyping(false), TYPING_TTL_MS);
    });
    return () => {
      clearTimeout(timer);
      typing.stop();
      sender.current = null;
      socket.disconnect();
    };
  }, [token, queryClient]);

  const typingTouch = useCallback(() => sender.current?.touch(), []);
  const typingStop = useCallback(() => sender.current?.stop(), []);
  return { conversation, connected, agentTyping, typingTouch, typingStop };
}
