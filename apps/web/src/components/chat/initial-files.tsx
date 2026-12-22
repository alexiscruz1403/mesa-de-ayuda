'use client';

import { ATTACHMENTS_PER_MESSAGE, attachmentAccept, formatBytes } from '@helpdesk/shared';
import type { Message } from '@helpdesk/shared';
import { FileText, Paperclip, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api-client';
import { useOffline } from '@/lib/offline/connection';
import { fileProblem, uploadFile, useSettings } from './uploads';

/** Files picked in the new-ticket form; they upload once the ticket exists. */
export function useInitialFiles() {
  const [files, setFiles] = useState<File[]>([]);
  const settings = useSettings();

  function add(picked: File[]) {
    const problems: string[] = [];
    setFiles((list) => {
      const next = [...list];
      for (const file of picked) {
        const problem = fileProblem(file);
        if (problem) problems.push(problem);
        else if (next.length >= ATTACHMENTS_PER_MESSAGE) {
          problems.push(`Podés adjuntar hasta ${ATTACHMENTS_PER_MESSAGE} archivos`);
          break;
        } else next.push(file);
      }
      return next;
    });
    for (const problem of problems) toast.error(problem);
  }

  /**
   * Uploads the files and sends them as the first message of the ticket. A failure does not undo
   * the ticket: it is reported and the person can attach them again from the conversation.
   */
  async function send(number: number): Promise<void> {
    if (files.length === 0) return;
    const results = await Promise.allSettled(files.map((file) => uploadFile(number, file)));
    const ids = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value.id] : []));
    const failed = results.length - ids.length;
    if (ids.length > 0) {
      try {
        await apiFetch<Message>(`/tickets/${number}/messages`, {
          method: 'POST',
          json: { attachmentIds: ids },
        });
      } catch {
        toast.error(
          'Creamos el ticket, pero no pudimos adjuntar los archivos. Adjuntalos desde la conversación.',
        );
        return;
      }
    }
    if (failed > 0) {
      toast.error(
        `Creamos el ticket, pero ${failed === 1 ? 'un archivo no se subió' : `${failed} archivos no se subieron`}. Adjuntalos desde la conversación.`,
      );
    }
  }

  return {
    files,
    enabled: settings.data?.attachmentsEnabled ?? false,
    add,
    remove: (index: number) => setFiles((list) => list.filter((_, i) => i !== index)),
    send,
  };
}

/** Picker and list for the new-ticket form (hidden when attachments are off). */
export function InitialFilesField({ state }: { state: ReturnType<typeof useInitialFiles> }) {
  const input = useRef<HTMLInputElement>(null);
  const offline = useOffline();
  if (!state.enabled) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-[550]">
        Archivos <span className="font-normal text-ink-3">(opcional)</span>
      </span>
      {state.files.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {state.files.map((file, index) => (
            <li
              key={`${file.name}-${index}`}
              className="flex items-center gap-2 rounded-md bg-surface-2 px-2.5 py-1.5 text-[13px] shadow-ring"
            >
              <FileText aria-hidden className="size-4 shrink-0 text-ink-3" strokeWidth={1.75} />
              <span className="min-w-0 flex-1 truncate">{file.name}</span>
              <span className="text-[12px] text-ink-3 tabular-nums">{formatBytes(file.size)}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Quitar ${file.name}`}
                onClick={() => state.remove(index)}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={offline || state.files.length >= ATTACHMENTS_PER_MESSAGE}
          onClick={() => input.current?.click()}
        >
          <Paperclip aria-hidden />
          Adjuntar archivos
        </Button>
        <span className="text-[12.5px] text-ink-3">
          {offline
            ? 'Sin conexión no se pueden adjuntar archivos.'
            : `Hasta ${ATTACHMENTS_PER_MESSAGE} archivos de 10 MB: imágenes, PDF, txt o zip.`}
        </span>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={attachmentAccept}
        onChange={(event) => {
          state.add(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
    </div>
  );
}
