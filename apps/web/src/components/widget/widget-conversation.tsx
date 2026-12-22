'use client';

import type { WidgetConversation, WidgetMessage } from '@helpdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Paperclip, Send, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { FormError } from '@/components/auth/form-error';
import { MessageBody } from '@/components/chat/message-body';
import { QueryError } from '@/components/query-state';
import { MessagesSkeleton } from '@/components/skeletons';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiRequest } from '@/lib/api-client';
import { errorMessage } from '@/lib/errors';
import { formatTime } from '@/lib/labels';
import { queryKeys } from '@/lib/query-keys';
import { cn } from '@/lib/utils';
import { useWidgetConversation, widgetHeaders } from './use-widget-conversation';
import { tellHost } from './widget-chat';

const isExpired = (error: unknown) => error instanceof ApiRequestError && error.status === 401;

export function WidgetConversationView({ token, onReset }: { token: string; onReset: () => void }) {
  const queryClient = useQueryClient();
  const { conversation, connected, agentTyping, typingTouch, typingStop } =
    useWidgetConversation(token);
  const [body, setBody] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const { data, error } = conversation;
  const last = data?.messages.at(-1);
  const lastAgentId = data?.messages.findLast((m) => m.author === 'agent')?.id;

  const send = useMutation({
    mutationFn: () =>
      apiRequest<WidgetMessage>('/widget/messages', {
        method: 'POST',
        json: { body },
        headers: widgetHeaders(token),
      }),
    onSuccess: (message) => {
      queryClient.setQueryData<WidgetConversation>(queryKeys.widget(token), (current) =>
        current && !current.messages.some((m) => m.id === message.id)
          ? { ...current, messages: [...current.messages, message] }
          : current,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.widget(token) });
      setBody('');
    },
  });

  // The conversation expired or no longer exists: back to the form.
  const expired = isExpired(error) || isExpired(send.error);
  useEffect(() => {
    if (expired) onReset();
  }, [expired, onReset]);

  // The latest message stays in view.
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [last?.id, agentTyping]);

  // The button of the site shows a dot when an agent answers while the chat is closed.
  const seen = useRef<string | undefined>(undefined);
  const loaded = !!data;
  useEffect(() => {
    if (!loaded) return;
    if (seen.current !== undefined && lastAgentId && lastAgentId !== seen.current) {
      tellHost('helpdesk:message');
    }
    seen.current = lastAgentId ?? '';
  }, [loaded, lastAgentId]);

  function submit() {
    if (!body.trim() || send.isPending) return;
    typingStop();
    send.mutate();
  }

  if (!data) {
    return (
      <div className="flex-1 p-4">
        {error && !expired ? (
          <QueryError error={error} onRetry={() => void conversation.refetch()} />
        ) : (
          <MessagesSkeleton />
        )}
      </div>
    );
  }

  const finished = data.status === 'closed';
  return (
    <>
      <div ref={list} className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">
        <p className="mb-3 text-center text-[12px] text-ink-3">
          Consulta #{data.number}. Si cerrás esta ventana, la conversación te espera acá.
        </p>
        <ul role="log" aria-label="Conversación" className="flex flex-col gap-2.5">
          {data.messages.map((message) => (
            <Bubble key={message.id} message={message} />
          ))}
        </ul>
        <p role="status" className="mt-2 flex h-6 items-center gap-2 text-[12.5px] text-ink-3">
          {agentTyping ? (
            <>
              <span aria-hidden className="typing-dots inline-flex gap-[3px]">
                <span />
                <span />
                <span />
              </span>
              Te están respondiendo…
            </>
          ) : null}
        </p>
      </div>

      <footer className="shrink-0 bg-surface p-3 shadow-[0_-1px_0_var(--line)]">
        {!connected ? (
          <p role="status" className="mb-2 flex items-center gap-1.5 text-[12px] text-ink-3">
            <WifiOff aria-hidden className="size-3.5" strokeWidth={1.75} />
            Reconectando…
          </p>
        ) : null}
        {finished || data.status === 'resolved' ? (
          <div className="mb-2 flex items-center gap-3 text-[12.5px] text-ink-2">
            <p className="flex-1">
              {finished
                ? 'Esta conversación terminó.'
                : 'Marcamos la consulta como resuelta. Si respondés, la reabrimos.'}
            </p>
            <Button type="button" variant="secondary" size="sm" onClick={onReset}>
              Nueva conversación
            </Button>
          </div>
        ) : null}
        {send.isError && !expired ? <FormError message={errorMessage(send.error)} /> : null}
        {finished ? null : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
            className="flex items-end gap-2"
          >
            <label htmlFor="widget-message" className="sr-only">
              Mensaje
            </label>
            <textarea
              id="widget-message"
              value={body}
              rows={1}
              maxLength={5000}
              placeholder="Escribí tu mensaje…"
              onChange={(event) => {
                setBody(event.target.value);
                if (event.target.value) typingTouch();
                else typingStop();
              }}
              onBlur={typingStop}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  submit();
                }
              }}
              className="field-sizing-content max-h-[140px] min-h-[38px] flex-1 resize-none rounded-md bg-surface px-3 py-2 text-[14px] leading-normal shadow-control outline-none placeholder:text-ink-3 focus-visible:shadow-focus pointer-coarse:text-[16px]"
            />
            <Button
              type="submit"
              size="icon"
              aria-label="Enviar"
              loading={send.isPending}
              disabled={!body.trim()}
              className="size-[38px]"
            >
              {send.isPending ? null : <Send aria-hidden />}
            </Button>
          </form>
        )}
      </footer>
    </>
  );
}

function Bubble({ message }: { message: WidgetMessage }) {
  const mine = message.author === 'visitor';
  const count = message.attachmentCount;
  return (
    <li className={cn('message-in flex max-w-[85%] flex-col', mine ? 'items-end self-end' : '')}>
      <p className="mb-1 text-[12px] text-ink-3">
        {mine ? 'Vos' : (message.agentName ?? 'Soporte')}{' '}
        <time dateTime={message.createdAt} className="font-mono text-[11px]">
          {formatTime(message.createdAt)}
        </time>
      </p>
      <div
        className={cn(
          'max-w-full rounded-[14px] bg-surface px-3.5 py-2.5',
          mine ? 'shadow-[0_0_0_1px_var(--accent-line)]' : 'shadow-ring',
        )}
      >
        {mine ? (
          <p className="text-[14px] leading-relaxed break-words whitespace-pre-wrap">
            {message.body}
          </p>
        ) : (
          <MessageBody body={message.body} />
        )}
        {count > 0 ? (
          <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-ink-2">
            <Paperclip aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
            {count === 1 ? '1 archivo adjunto' : `${count} archivos adjuntos`}: lo ves en el portal.
          </p>
        ) : null}
      </div>
    </li>
  );
}
