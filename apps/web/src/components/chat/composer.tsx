'use client';

import {
  ATTACHMENTS_PER_MESSAGE,
  type Message,
  type SuggestedReply,
  type TicketDetail,
  type TicketStatus,
  attachmentAccept,
} from '@helpdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Lock, Paperclip, Send, Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/field';
import { Tooltip } from '@/components/ui/tooltip';
import { apiFetch, isConnectionError } from '@/lib/api-client';
import { errorMessage } from '@/lib/errors';
import { useOffline } from '@/lib/offline/connection';
import { enqueue, hasQueuedFor } from '@/lib/offline/outbox';
import { useSendId } from '@/lib/offline/send-id';
import { queryKeys } from '@/lib/query-keys';
import { useUnsavedGuard } from '@/lib/unsaved';
import { cn } from '@/lib/utils';
import { PendingUploads } from './attachments';
import { CannedPicker } from './canned-picker';
import type { Perspective } from './conversation';
import { useSettings, useUploads } from './uploads';
import { mergeMessages, useTypingSignal } from './use-ticket-room';

type Mode = 'reply' | 'note';

/** "Al enviar": the status the ticket moves to with the reply (staff only). */
const afterSendOptions: { value: '' | TicketStatus; label: string }[] = [
  { value: '', label: 'Sin cambios' },
  { value: 'pending', label: 'Esperando al cliente' },
  { value: 'on_hold', label: 'En espera' },
  { value: 'resolved', label: 'Resuelto' },
];

/**
 * Composer (DESIGN §6.8): reply / internal note tabs, attachments, "Al enviar" status and Send.
 * `Ctrl+Enter` sends. Messages go by REST; the socket only announces them.
 */
export function MessageComposer({
  ticket,
  perspective,
}: {
  ticket: TicketDetail;
  perspective: Perspective;
}) {
  const queryClient = useQueryClient();
  const settings = useSettings();
  const offline = useOffline();
  const sendId = useSendId();
  const [mode, setMode] = useState<Mode>('reply');
  const [body, setBody] = useState('');
  const [after, setAfter] = useState<'' | TicketStatus>('');
  const uploads = useUploads(ticket.number);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const isNote = mode === 'note';
  const typing = useTypingSignal(ticket.id, isNote);
  const attachmentsEnabled = (settings.data?.attachmentsEnabled ?? false) && !offline;
  const isStaff = perspective === 'staff';

  const send = useMutation({
    /** Answers the saved message, or null when it stays in the outbox until there is a connection. */
    mutationFn: async (): Promise<Message | null> => {
      const payload = {
        body,
        isInternal: isNote,
        attachmentIds: uploads.ids,
        ...(isStaff && !isNote && after && !offline ? { status: after } : {}),
      };
      const id = sendId.idFor(payload);
      const queue = async () => {
        await enqueue({ id, kind: 'message', number: ticket.number, payload });
        return null;
      };
      if (offline || hasQueuedFor(ticket.number)) return queue();
      try {
        return await apiFetch<Message>(`/tickets/${ticket.number}/messages`, {
          method: 'POST',
          json: { ...payload, id },
        });
      } catch (error) {
        // It may have arrived: with the same id, sending it again does not duplicate it.
        if (isConnectionError(error)) return queue();
        throw error;
      }
    },
    onSuccess: (message) => {
      sendId.reset();
      if (message) {
        mergeMessages(queryClient, ticket.number, [message]);
        // The status may have moved (new → open, reopen, "Al enviar").
        void queryClient.invalidateQueries({ queryKey: queryKeys.ticket(ticket.number) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.ticketsAll });
      }
      setBody('');
      setAfter('');
      uploads.reset();
      textarea.current?.focus();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  // Saving would mean sending the message: the warning only offers to stay or to drop the draft.
  useUnsavedGuard({
    dirty: body.trim() !== '' || uploads.items.length > 0,
    onDiscard: () => {
      setBody('');
      uploads.reset();
    },
  });

  const suggest = useMutation({
    mutationFn: () =>
      apiFetch<SuggestedReply>(`/tickets/${ticket.number}/suggest-reply`, { method: 'POST' }),
    onSuccess: ({ body: draft }) => insertAtCursor(draft),
    onError: (error) => toast.error(errorMessage(error)),
  });

  const dropzone = useDropzone({
    noClick: true,
    noKeyboard: true,
    disabled: !attachmentsEnabled,
    onDrop: (files) => attach(files),
  });

  function attach(files: File[]) {
    for (const problem of uploads.add(files)) toast.error(problem);
  }

  const canSend =
    (body.trim().length > 0 || uploads.ids.length > 0) && !uploads.busy && !send.isPending;

  /** Inserts a canned response at the cursor (replacing the selection). */
  function insertAtCursor(text: string) {
    const el = textarea.current;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    setBody(body.slice(0, start) + text + body.slice(end));
    typing.touch();
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + text.length, start + text.length);
    });
  }

  function submit() {
    if (!canSend) return;
    typing.stop();
    send.mutate();
  }

  if (ticket.status === 'closed') {
    return (
      <p className="rounded-lg bg-surface-2 px-4 py-3 text-[13.5px] text-ink-2 shadow-ring">
        {ticket.mergedInto
          ? `Este ticket se unificó con #${ticket.mergedInto.number}: la conversación sigue allí.`
          : isStaff
            ? 'El ticket está cerrado: ya no admite mensajes.'
            : 'Este ticket está cerrado. Si necesitás algo más, creá un ticket nuevo.'}
      </p>
    );
  }

  return (
    <div
      {...dropzone.getRootProps()}
      className={cn(
        'relative rounded-lg shadow-control transition-[box-shadow,background-color] duration-150 ease-out focus-within:shadow-focus',
        isNote ? 'bg-note-bg' : 'bg-surface',
        dropzone.isDragActive && 'shadow-focus',
      )}
    >
      <input {...dropzone.getInputProps()} />
      {isStaff ? (
        <div role="tablist" aria-label="Tipo de mensaje" className="flex gap-1 px-2 pt-2">
          {(
            [
              ['reply', 'Responder al cliente'],
              ['note', 'Nota interna'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              onClick={() => setMode(value)}
              className={cn(
                'flex h-[28px] items-center gap-1.5 rounded-[6px] px-2.5 text-[12.5px] font-medium text-ink-2 transition-colors duration-100',
                mode === value ? 'bg-hover text-ink' : 'hover:text-ink',
              )}
            >
              {value === 'note' ? <Lock aria-hidden className="size-3" strokeWidth={2} /> : null}
              {label}
            </button>
          ))}
        </div>
      ) : null}
      <label htmlFor={`composer-${ticket.id}`} className="sr-only">
        {isNote ? 'Nota interna' : 'Mensaje'}
      </label>
      <textarea
        id={`composer-${ticket.id}`}
        ref={textarea}
        value={body}
        rows={3}
        placeholder={
          isNote
            ? 'Escribí una nota para el equipo (el cliente no la ve)…'
            : isStaff
              ? `Respondele a ${ticket.customer.fullName.split(' ')[0]}…`
              : 'Escribí tu mensaje…'
        }
        onChange={(e) => {
          setBody(e.target.value);
          if (e.target.value) typing.touch();
          else typing.stop();
        }}
        onBlur={typing.stop}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            submit();
          }
        }}
        onPaste={(e) => {
          const files = [...e.clipboardData.files];
          if (files.length && attachmentsEnabled) {
            e.preventDefault();
            attach(files);
          }
        }}
        className="block max-h-[280px] min-h-[84px] w-full resize-y bg-transparent px-3.5 py-2.5 text-[14px] leading-normal outline-none placeholder:text-ink-3"
      />
      <PendingUploads items={uploads.items} onRemove={uploads.remove} />
      <div className="flex flex-wrap items-center gap-2 border-t border-line px-2 py-2">
        <AttachButton
          enabled={attachmentsEnabled}
          offline={offline}
          full={uploads.items.length >= ATTACHMENTS_PER_MESSAGE}
          onFiles={attach}
        />
        {isStaff ? <CannedPicker ticket={ticket} onInsert={insertAtCursor} /> : null}
        {isStaff && !isNote && settings.data?.aiSuggestionsEnabled ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            loading={suggest.isPending}
            disabled={offline}
            title="Escribe un borrador con IA para que lo revises antes de enviarlo"
            onClick={() => suggest.mutate()}
          >
            {suggest.isPending ? null : <Sparkles aria-hidden />}
            {suggest.isPending ? 'Escribiendo…' : 'Sugerir respuesta'}
          </Button>
        ) : null}
        {isStaff && !isNote ? (
          <label className="flex items-center gap-2 text-[12.5px] text-ink-3">
            Al enviar:
            <Select
              aria-label="Estado al enviar"
              value={offline ? '' : after}
              disabled={offline}
              onChange={(e) => setAfter(e.target.value as '' | TicketStatus)}
              className="h-[30px] w-auto text-[12.5px]"
            >
              {afterSendOptions
                .filter((o) => o.value !== ticket.status)
                .map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
            </Select>
          </label>
        ) : null}
        {!isStaff && ticket.status === 'resolved' ? (
          <span className="text-[12.5px] text-ink-3">Si respondés, el ticket se reabre.</span>
        ) : null}
        <Button
          type="button"
          className="ml-auto"
          onClick={submit}
          disabled={!canSend}
          loading={send.isPending}
        >
          {send.isPending ? null : <Send aria-hidden />}
          {send.isPending ? 'Enviando…' : isNote ? 'Guardar nota' : 'Enviar'}
          <kbd className="ml-0.5 rounded-[4px] bg-white/15 px-1 font-sans text-[11px] max-sm:hidden">
            Ctrl ↵
          </kbd>
        </Button>
      </div>
      {dropzone.isDragActive ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center rounded-lg bg-surface/85 text-[13.5px] font-medium outline-dashed outline-[1.5px] -outline-offset-4 outline-accent">
          Soltá los archivos para adjuntarlos
        </div>
      ) : null}
    </div>
  );
}

function AttachButton({
  enabled,
  offline,
  full,
  onFiles,
}: {
  enabled: boolean;
  offline: boolean;
  full: boolean;
  onFiles: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const button = (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label="Adjuntar archivos"
      disabled={!enabled || full}
      onClick={() => input.current?.click()}
    >
      <Paperclip />
    </Button>
  );
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={attachmentAccept}
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
      <Tooltip
        side="top"
        label={
          offline
            ? 'Sin conexión no se pueden adjuntar archivos'
            : !enabled
              ? 'Los adjuntos no están disponibles'
              : full
                ? `Hasta ${ATTACHMENTS_PER_MESSAGE} archivos por mensaje`
                : 'Adjuntar (imágenes, PDF, txt o zip; hasta 10 MB)'
        }
      >
        <span>{button}</span>
      </Tooltip>
    </>
  );
}
