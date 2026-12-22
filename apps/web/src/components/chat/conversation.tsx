'use client';

import {
  MESSAGE_EDIT_WINDOW_MS,
  type Message,
  type TicketReads,
  type TimelineItem,
} from '@helpdesk/shared';
import { useMutation } from '@tanstack/react-query';
import { CheckCheck, Lock } from 'lucide-react';
import { Fragment, useState } from 'react';
import { toast } from 'sonner';
import { describeEvent } from '@/components/tickets/describe-event';
import { Avatar } from '@/components/tickets/indicators';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/field';
import { apiFetch } from '@/lib/api-client';
import { errorMessage } from '@/lib/errors';
import { formatDay, formatTime } from '@/lib/labels';
import { useOffline } from '@/lib/offline/connection';
import { useNow } from '@/lib/use-now';
import { useUnsavedGuard } from '@/lib/unsaved';
import { cn } from '@/lib/utils';
import { AttachmentList } from './attachments';
import { MessageBody } from './message-body';
import type { Typist } from './use-ticket-room';

export type Perspective = 'staff' | 'customer';

/** Who wrote it, from the reader's point of view: the customer side or the support side. */
const sideOf = (message: Message): Perspective =>
  message.author.type === 'customer' ? 'customer' : 'staff';

/**
 * Messages and events in one thread (DESIGN §6.8): bubbles for messages, one-line events, day
 * separators, internal notes in amber with a lock and "Leído 10:11" under the last own message.
 */
export function Conversation({
  items,
  perspective,
  reads,
  selfId,
  onEdited,
}: {
  items: TimelineItem[];
  perspective: Perspective;
  reads: TicketReads | undefined;
  selfId: string | undefined;
  onEdited: (message: Message) => void;
}) {
  // Messages present on the first render do not animate; the ones that arrive later do.
  const [initial] = useState(() => new Set(items.map((i) => i.id)));
  const now = useNow(30_000);
  const offline = useOffline();

  const lastOwn = items.findLast(
    (i): i is Extract<TimelineItem, { kind: 'message' }> =>
      i.kind === 'message' && !i.isInternal && sideOf(i) === perspective,
  );
  const otherSide = perspective === 'staff' ? reads?.customer : reads?.staff;
  const readAt =
    lastOwn && otherSide && otherSide.readAt >= lastOwn.createdAt ? otherSide.readAt : null;

  return (
    <ol className="flex flex-col" aria-label="Conversación del ticket">
      {items.map((item, index) => {
        const day = formatDay(item.createdAt);
        const previous = items[index - 1];
        const showDay = !previous || formatDay(previous.createdAt) !== day;
        return (
          <Fragment key={`${item.kind}-${item.id}`}>
            {showDay ? (
              <li
                aria-hidden
                className="my-3 flex items-center gap-3 text-[12px] font-medium text-ink-3 before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line"
              >
                {day}
              </li>
            ) : null}
            {item.kind === 'event' ? (
              <EventLine item={item} perspective={perspective} />
            ) : (
              <MessageItem
                message={item}
                perspective={perspective}
                mine={!!selfId && item.author.id === selfId}
                animate={!initial.has(item.id)}
                editable={
                  !offline &&
                  !!selfId &&
                  item.author.id === selfId &&
                  now - new Date(item.createdAt).getTime() < MESSAGE_EDIT_WINDOW_MS
                }
                readAt={item.id === lastOwn?.id ? readAt : null}
                onEdited={onEdited}
              />
            )}
          </Fragment>
        );
      })}
    </ol>
  );
}

function EventLine({
  item,
  perspective,
}: {
  item: Extract<TimelineItem, { kind: 'event' }>;
  perspective: Perspective;
}) {
  const { icon: Icon, text } = describeEvent(item, perspective);
  const reason = typeof item.data.reason === 'string' ? item.data.reason : null;
  return (
    <li className="flex items-start gap-2.5 py-1.5 pl-1 text-[13px] text-ink-2">
      <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-ink-3" strokeWidth={1.75} />
      <span className="min-w-0 flex-1">
        {text}
        {reason ? <span className="block text-ink-3">Motivo: {reason}</span> : null}
      </span>
      <time dateTime={item.createdAt} className="shrink-0 font-mono text-[11.5px] text-ink-3">
        {formatTime(item.createdAt)}
      </time>
    </li>
  );
}

function roleOf(message: Message, perspective: Perspective, mine: boolean) {
  if (mine) return 'Vos';
  if (message.author.type === 'customer') return 'Cliente';
  return perspective === 'customer' ? 'Soporte' : 'Equipo';
}

function MessageItem({
  message,
  perspective,
  mine,
  animate,
  editable,
  readAt,
  onEdited,
}: {
  message: Message;
  perspective: Perspective;
  mine: boolean;
  animate: boolean;
  editable: boolean;
  readAt: string | null;
  onEdited: (message: Message) => void;
}) {
  const [editing, setEditing] = useState(false);
  const own = sideOf(message) === perspective;
  const name = message.author.name ?? (message.author.type === 'customer' ? 'Cliente' : 'Soporte');
  return (
    <li className={cn('group flex gap-2.5 py-2', animate && 'message-in')}>
      <Avatar name={name} size="md" className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
          <b className="font-semibold">{name}</b>
          <span className="text-ink-3">{roleOf(message, perspective, mine)}</span>
          <time dateTime={message.createdAt} className="font-mono text-[11.5px] text-ink-3">
            {formatTime(message.createdAt)}
          </time>
          {message.editedAt ? <span className="text-[12px] text-ink-3">(editado)</span> : null}
          {editable && !editing ? (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="ml-auto rounded-sm px-1.5 text-[12px] text-ink-3 opacity-0 transition-opacity duration-100 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100"
            >
              Editar
            </button>
          ) : null}
        </p>
        <div
          className={cn(
            'mt-1.5 rounded-[14px] px-3.5 py-2.5',
            message.isInternal
              ? 'bg-note-bg shadow-[0_0_0_1px_color-mix(in_srgb,var(--warn)_38%,transparent)]'
              : own
                ? 'bg-surface shadow-[0_0_0_1px_var(--accent-line)]'
                : 'bg-surface shadow-ring',
          )}
        >
          {message.isInternal ? (
            <p className="mb-1 flex items-center gap-1.5 text-[11.5px] font-semibold text-warn-ink">
              <Lock aria-hidden className="size-3" strokeWidth={2} />
              Nota interna
            </p>
          ) : null}
          {editing ? (
            <EditForm message={message} onDone={() => setEditing(false)} onEdited={onEdited} />
          ) : (
            <MessageBody body={message.body} />
          )}
          <AttachmentList attachments={message.attachments} />
        </div>
        {readAt ? (
          <p className="mt-1 flex items-center gap-1 text-[11.5px] text-ink-3">
            <CheckCheck aria-hidden className="size-3.5" strokeWidth={1.75} />
            Leído {formatTime(readAt)}
          </p>
        ) : null}
      </div>
    </li>
  );
}

function EditForm({
  message,
  onDone,
  onEdited,
}: {
  message: Message;
  onDone: () => void;
  onEdited: (message: Message) => void;
}) {
  const [body, setBody] = useState(message.body);
  useUnsavedGuard({ dirty: body !== message.body, onDiscard: onDone });
  const save = useMutation({
    mutationFn: () =>
      apiFetch<Message>(`/messages/${message.id}`, { method: 'PATCH', json: { body } }),
    onSuccess: (updated) => {
      onEdited(updated);
      onDone();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (body.trim()) save.mutate();
      }}
      className="flex flex-col gap-2"
    >
      <Textarea
        aria-label="Editar mensaje"
        value={body}
        autoFocus
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onDone();
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit();
        }}
        className="min-h-[72px]"
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" size="sm" loading={save.isPending} disabled={!body.trim()}>
          {save.isPending ? 'Guardando…' : 'Guardar'}
        </Button>
      </div>
    </form>
  );
}

/** «Lucía está escribiendo…» with three dots (DESIGN §6.8). */
export function TypingIndicator({ typists }: { typists: Typist[] }) {
  if (typists.length === 0) return <div aria-hidden className="h-6" />;
  const names = typists.map((t) => t.name.split(' ')[0]);
  const text =
    names.length === 1
      ? `${names[0]} está escribiendo`
      : `${names.slice(0, -1).join(', ')} y ${names.at(-1)} están escribiendo`;
  const internal = typists.every((t) => t.isInternal);
  return (
    <p role="status" className="flex h-6 items-center gap-2 text-[12.5px] text-ink-3">
      <span aria-hidden className="typing-dots inline-flex gap-[3px]">
        <span />
        <span />
        <span />
      </span>
      {text}
      {internal ? ' una nota interna' : ''}…
    </p>
  );
}
