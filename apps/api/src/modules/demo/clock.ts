export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
/** Argentina is UTC-3 all year (no daylight saving). */
export const LOCAL_OFFSET = 3 * HOUR;

/** The same instant with the Argentine wall time in its UTC fields. */
const local = (at: number | Date) => new Date(new Date(at).getTime() - LOCAL_OFFSET);

/** `YYYY-MM-DD` in Argentina: the demo starts over when it changes. */
export const argentineDay = (at: number | Date): string => local(at).toISOString().slice(0, 10);
export const localHour = (at: number | Date): number => local(at).getUTCHours();
export const isWeekend = (at: number | Date): boolean => [0, 6].includes(local(at).getUTCDay());
/** Midnight in Argentina of the day of `at`. */
export const startOfDay = (at: number | Date): number =>
  Date.parse(`${argentineDay(at)}T00:00:00Z`) + LOCAL_OFFSET;
