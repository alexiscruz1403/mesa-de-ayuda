import { useRef } from 'react';

/** `crypto.randomUUID` only exists on https and localhost. */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/**
 * The id to send something with: the same one while the content does not change, so trying again
 * after a lost answer does not duplicate it. `reset` once it was sent.
 */
export function useSendId() {
  const last = useRef<{ content: string; id: string } | null>(null);
  return {
    idFor(payload: unknown): string {
      const content = JSON.stringify(payload);
      if (last.current?.content !== content) last.current = { content, id: newId() };
      return last.current.id;
    },
    reset() {
      last.current = null;
    },
  };
}
