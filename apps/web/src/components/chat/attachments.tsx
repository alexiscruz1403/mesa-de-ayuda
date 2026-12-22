'use client';

import { type Attachment, type DownloadResponse, formatBytes } from '@helpdesk/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileArchive, FileText, ImageOff, X } from 'lucide-react';
import { toast } from 'sonner';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api-client';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { cn } from '@/lib/utils';
import type { UploadItem } from './uploads';

/** Signed URLs last 10 minutes: reuse one for 8. */
const URL_STALE_MS = 8 * 60_000;

const fetchUrl = (id: string, inline: boolean) =>
  apiFetch<DownloadResponse>(`/attachments/${id}/download${inline ? '?inline=1' : ''}`).then(
    (res) => res.url,
  );

function FileIcon({ mimeType }: { mimeType: string }) {
  const props = { 'aria-hidden': true, className: 'size-4 shrink-0 text-ink-3', strokeWidth: 1.75 };
  return mimeType.includes('zip') ? <FileArchive {...props} /> : <FileText {...props} />;
}

/** RF-26: images preview inline, the rest download through a short-lived signed URL. */
export function AttachmentList({ attachments }: { attachments: Attachment[] }) {
  if (attachments.length === 0) return null;
  const images = attachments.filter((a) => a.isImage);
  const files = attachments.filter((a) => !a.isImage);
  return (
    <div className="mt-2 flex flex-col gap-2">
      {images.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {images.map((a) => (
            <ImagePreview key={a.id} attachment={a} />
          ))}
        </div>
      ) : null}
      {files.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {files.map((a) => (
            <FileChip key={a.id} attachment={a} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ImagePreview({ attachment }: { attachment: Attachment }) {
  const url = useQuery({
    queryKey: queryKeys.attachmentUrl(attachment.id, true),
    queryFn: () => fetchUrl(attachment.id, true),
    staleTime: URL_STALE_MS,
    gcTime: URL_STALE_MS,
  });
  return (
    <a
      href={url.data}
      target="_blank"
      rel="noreferrer"
      title={`${attachment.fileName} · ${formatBytes(attachment.sizeBytes)}`}
      className="group relative grid h-[120px] w-[160px] place-items-center overflow-hidden rounded-md bg-surface-3 shadow-ring"
    >
      {url.data ? (
        // Signed R2 URL on another origin: a plain img, no Next image optimization.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url.data}
          alt={attachment.fileName}
          className="size-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.02]"
        />
      ) : url.isError ? (
        <ImageOff aria-hidden className="size-5 text-ink-3" strokeWidth={1.75} />
      ) : (
        <Skeleton className="size-full rounded-none" />
      )}
      <span className="sr-only">Abrir {attachment.fileName}</span>
    </a>
  );
}

function FileChip({ attachment }: { attachment: Attachment }) {
  const queryClient = useQueryClient();
  async function download() {
    try {
      const url = await queryClient.fetchQuery({
        queryKey: queryKeys.attachmentUrl(attachment.id, false),
        queryFn: () => fetchUrl(attachment.id, false),
        staleTime: URL_STALE_MS,
      });
      window.location.assign(url);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }
  return (
    <button
      type="button"
      onClick={() => void download()}
      className="flex h-[40px] max-w-[280px] items-center gap-2 rounded-md bg-surface px-3 text-left shadow-control transition-[box-shadow,background-color] duration-100 hover:bg-surface-2 hover:shadow-control-hover active:scale-[.97]"
    >
      <FileIcon mimeType={attachment.mimeType} />
      <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{attachment.fileName}</span>
      <span className="shrink-0 font-mono text-[11.5px] text-ink-3">
        {formatBytes(attachment.sizeBytes)}
      </span>
    </button>
  );
}

/** Files waiting in the composer: name, size and a progress bar (DESIGN §6.2). */
export function PendingUploads({
  items,
  onRemove,
}: {
  items: UploadItem[];
  onRemove: (key: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2 px-3 pb-2" aria-label="Archivos adjuntos">
      {items.map((item) => (
        <li
          key={item.key}
          className={cn(
            'relative flex h-[36px] max-w-[260px] items-center gap-2 overflow-hidden rounded-md bg-surface pr-1 pl-3 shadow-control',
            item.status === 'error' && 'shadow-[0_0_0_1px_var(--bad)]',
          )}
        >
          <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">
            {item.file.name}
          </span>
          <span className="shrink-0 font-mono text-[11px] text-ink-3">
            {item.status === 'error' ? 'Error' : formatBytes(item.file.size)}
          </span>
          <button
            type="button"
            aria-label={`Quitar ${item.file.name}`}
            title={item.error}
            onClick={() => onRemove(item.key)}
            className="grid size-6 place-items-center rounded-sm text-ink-3 hover:bg-hover hover:text-ink"
          >
            <X aria-hidden className="size-3.5" strokeWidth={1.75} />
          </button>
          {item.status === 'uploading' ? (
            <span
              aria-hidden
              className="absolute bottom-0 left-0 h-[2px] bg-accent transition-[width] duration-150 ease-out"
              style={{ width: `${Math.max(4, item.progress * 100)}%` }}
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}
