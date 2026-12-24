/** Stable 53-bit string hash (cyrb53): fast, and good enough to spread demo decisions. */
function hash(text: string): number {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

/**
 * A number in [0, 1) that only depends on the id and the step. The demo decides everything this
 * way: asking again (another cycle, or after a restart) gives the same answer, so nothing is stored.
 */
export const roll = (id: string, step: string): number => hash(`${id}/${step}`) / 2 ** 53;

export const rollBetween = (id: string, step: string, min: number, max: number): number =>
  min + roll(id, step) * (max - min);

export const rollPick = <T>(id: string, step: string, list: readonly T[]): T =>
  list[Math.floor(roll(id, step) * list.length)]!;

export function rollWeighted<T>(
  id: string,
  step: string,
  list: readonly (readonly [T, number])[],
): T {
  let left = roll(id, step) * list.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [value, weight] of list) {
    left -= weight;
    if (left < 0) return value;
  }
  return list.at(-1)![0];
}

export type Random = () => number;

/** The same sequence for the same seed (mulberry32), to repeat a whole demo in tests. */
export function seededRandom(seed: number): Random {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const pickOne = <T>(random: Random, list: readonly T[]): T =>
  list[Math.floor(random() * list.length)]!;

/** A version 4 UUID from the given source, so tests can repeat a whole seed. */
export function randomId(random: Random): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16));
  hex[12] = '4';
  hex[16] = (8 + Math.floor(random() * 4)).toString(16);
  const text = hex.join('');
  return [
    text.slice(0, 8),
    text.slice(8, 12),
    text.slice(12, 16),
    text.slice(16, 20),
    text.slice(20),
  ].join('-');
}
