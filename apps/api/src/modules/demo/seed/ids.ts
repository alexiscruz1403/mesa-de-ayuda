import { createHash } from 'node:crypto';

/**
 * Fixed ids of the demo rows: they come from the name, so they survive every reload. That keeps
 * open screens working and tells the accounts of the seed from the ones visitors create.
 */
export function demoId(...parts: string[]): string {
  const bytes = createHash('sha256')
    .update(['mesa-de-ayuda', ...parts].join('/'))
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}
