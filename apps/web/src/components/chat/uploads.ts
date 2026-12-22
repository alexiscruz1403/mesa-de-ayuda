'use client';

import {
  ATTACHMENTS_PER_MESSAGE,
  ATTACHMENT_MAX_BYTES,
  type Attachment,
  type PresignResponse,
  type PublicSettings,
  isAllowedAttachmentType,
} from '@helpdesk/shared';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';

/** `GET /settings`: whether R2 is configured (attachments on or off). */
export const settingsQuery = queryOptions({
  queryKey: queryKeys.settings,
  queryFn: () => apiFetch<PublicSettings>('/settings'),
  staleTime: Infinity,
});
export const useSettings = () => useQuery(settingsQuery);

const byExtension: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain',
  zip: 'application/zip',
};

/** Some systems send no type (or a vendor one) for zip and txt files: fall back to the extension. */
export function mimeOf(file: File): string {
  if (file.type && isAllowedAttachmentType(file.type)) return file.type.toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return byExtension[ext] ?? file.type;
}

/** Why a file cannot be attached, or null when it can (same rules as the API). */
export function fileProblem(file: File): string | null {
  if (!isAllowedAttachmentType(mimeOf(file))) {
    return `«${file.name}» no es un tipo permitido (imágenes, PDF, txt o zip)`;
  }
  if (file.size > ATTACHMENT_MAX_BYTES) return `«${file.name}» supera los 10 MB`;
  if (file.size === 0) return `«${file.name}» está vacío`;
  return null;
}

/** PUT straight to R2 with the signed URL, reporting progress (the API never sees the bytes). */
function put(
  url: string,
  file: File,
  headers: Record<string, string>,
  onProgress: (fraction: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error('No pudimos subir el archivo. Probá de nuevo.'));
    xhr.onerror = () => reject(new Error('No pudimos subir el archivo. Revisá tu conexión.'));
    xhr.send(file);
  });
}

/** presign → PUT → complete (SPEC §6 "Adjuntos"). */
export async function uploadFile(
  number: number,
  file: File,
  onProgress: (fraction: number) => void = () => undefined,
): Promise<Attachment> {
  const presigned = await apiFetch<PresignResponse>(`/tickets/${number}/attachments/presign`, {
    method: 'POST',
    json: { fileName: file.name, mimeType: mimeOf(file), size: file.size },
  });
  await put(presigned.uploadUrl, file, presigned.headers, onProgress);
  return apiFetch<Attachment>(`/attachments/${presigned.attachment.id}/complete`, {
    method: 'POST',
  });
}

export interface UploadItem {
  key: string;
  file: File;
  progress: number;
  status: 'uploading' | 'done' | 'error';
  attachment?: Attachment;
  error?: string;
}

/** Files being attached to the next message of a ticket. */
export function useUploads(number: number) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const counter = useRef(0);

  const patch = useCallback((key: string, change: Partial<UploadItem>) => {
    setItems((list) => list.map((item) => (item.key === key ? { ...item, ...change } : item)));
  }, []);

  /** Starts uploading; answers the problems of the files it skipped. */
  const add = useCallback(
    (files: File[], current: number): string[] => {
      const problems: string[] = [];
      const room = ATTACHMENTS_PER_MESSAGE - current;
      const accepted: UploadItem[] = [];
      for (const file of files) {
        const problem = fileProblem(file);
        if (problem) problems.push(problem);
        else if (accepted.length >= room) {
          problems.push(`Podés adjuntar hasta ${ATTACHMENTS_PER_MESSAGE} archivos por mensaje`);
          break;
        } else {
          accepted.push({ key: `u${++counter.current}`, file, progress: 0, status: 'uploading' });
        }
      }
      setItems((list) => [...list, ...accepted]);
      for (const item of accepted) {
        uploadFile(number, item.file, (progress) => patch(item.key, { progress }))
          .then((attachment) => patch(item.key, { status: 'done', progress: 1, attachment }))
          .catch((error: unknown) =>
            patch(item.key, {
              status: 'error',
              error: error instanceof Error ? error.message : errorMessage(error),
            }),
          );
      }
      return problems;
    },
    [number, patch],
  );

  const remove = useCallback((key: string) => {
    setItems((list) => {
      const item = list.find((i) => i.key === key);
      if (item?.attachment) {
        void apiFetch(`/attachments/${item.attachment.id}`, { method: 'DELETE' }).catch(
          () => undefined,
        );
      }
      return list.filter((i) => i.key !== key);
    });
  }, []);

  const reset = useCallback(() => setItems([]), []);

  return {
    items,
    add: (files: File[]) => add(files, items.length),
    remove,
    reset,
    ids: items.flatMap((i) => (i.status === 'done' && i.attachment ? [i.attachment.id] : [])),
    busy: items.some((i) => i.status === 'uploading'),
    failed: items.some((i) => i.status === 'error'),
  };
}
