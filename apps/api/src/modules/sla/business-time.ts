/**
 * Business time (RF-33, SPEC §5.5). Pure functions: no database, no clock. A calendar is a set of
 * weekly slots in local time of an IANA zone; `null` means the clock runs 24/7.
 */

export interface CalendarSlot {
  /** 0 = Sunday … 6 = Saturday. */
  dayOfWeek: number;
  /** Minutes from local midnight; the end is excluded. */
  startMinute: number;
  endMinute: number;
}

export interface Calendar {
  timezone: string;
  slots: readonly CalendarSlot[];
  /** Local dates (`YYYY-MM-DD`) with no business time at all (stage 6). */
  holidays?: ReadonlySet<string>;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Safety net: 20 years of days. A calendar with slots never gets near it. */
const MAX_DAYS = 366 * 20;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timezone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timezone, formatter);
  }
  return formatter;
}

interface LocalDate {
  year: number;
  month: number;
  day: number;
}

/** Wall-clock parts of an instant in the zone. */
function localParts(instant: number, timezone: string) {
  const parts: Record<string, number> = {};
  for (const part of formatterFor(timezone).formatToParts(new Date(instant))) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return parts as Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', number>;
}

/** Offset of the zone at an instant, in ms (local - UTC). */
function offsetAt(instant: number, timezone: string): number {
  const p = localParts(instant, timezone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/**
 * The instant of a local wall time. Two passes settle the offset around DST changes; a wall time
 * that does not exist (spring forward) lands just after the gap.
 */
function zonedToInstant(date: LocalDate, minuteOfDay: number, timezone: string): number {
  const wall = Date.UTC(date.year, date.month - 1, date.day) + minuteOfDay * MINUTE;
  let instant = wall - offsetAt(wall, timezone);
  instant = wall - offsetAt(instant, timezone);
  return instant;
}

function localDateOf(instant: number, timezone: string): LocalDate {
  const p = localParts(instant, timezone);
  return { year: p.year, month: p.month, day: p.day };
}

function addDays(date: LocalDate, days: number): LocalDate {
  const d = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

const weekDay = (date: LocalDate) =>
  new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();

const pad = (n: number) => String(n).padStart(2, '0');
const isoDate = (date: LocalDate) => `${date.year}-${pad(date.month)}-${pad(date.day)}`;

/** Asking for the same days over and over is the slow part, so each calendar remembers them. */
const knownIntervals = new WeakMap<Calendar, Map<string, [number, number][]>>();

/** The working intervals of a local date, as instants, in order. Holidays have none. */
function intervalsOn(date: LocalDate, calendar: Calendar): [number, number][] {
  let known = knownIntervals.get(calendar);
  if (!known) knownIntervals.set(calendar, (known = new Map()));
  const key = isoDate(date);
  let intervals = known.get(key);
  if (!intervals) known.set(key, (intervals = computeIntervals(date, calendar)));
  return intervals;
}

function computeIntervals(date: LocalDate, calendar: Calendar): [number, number][] {
  if (calendar.holidays?.has(isoDate(date))) return [];
  const day = weekDay(date);
  return calendar.slots
    .filter((slot) => slot.dayOfWeek === day)
    .sort((a, b) => a.startMinute - b.startMinute)
    .map((slot) => [
      zonedToInstant(date, slot.startMinute, calendar.timezone),
      zonedToInstant(date, slot.endMinute, calendar.timezone),
    ]);
}

const hasSlots = (calendar: Calendar | null): calendar is Calendar =>
  calendar !== null && calendar.slots.length > 0;

/**
 * The instant at which `minutes` of business time have passed since `start`. Starting outside the
 * calendar waits for the next slot. A calendar without slots behaves like 24/7.
 */
export function addBusinessMinutes(start: Date, minutes: number, calendar: Calendar | null): Date {
  if (minutes <= 0) return new Date(start);
  if (!hasSlots(calendar)) return new Date(start.getTime() + minutes * MINUTE);

  let remaining = minutes * MINUTE;
  const from = start.getTime();
  // A slot of the previous local day never reaches into today (slots end at midnight at most).
  let date = localDateOf(from, calendar.timezone);
  for (let i = 0; i < MAX_DAYS; i++, date = addDays(date, 1)) {
    for (const [open, close] of intervalsOn(date, calendar)) {
      const begin = Math.max(open, from);
      if (begin >= close) continue;
      const available = close - begin;
      if (remaining <= available) return new Date(begin + remaining);
      remaining -= available;
    }
  }
  throw new Error('addBusinessMinutes: the calendar has no reachable slots');
}

/** Business minutes between two instants (0 if `end` is not after `start`). */
export function businessMinutesBetween(start: Date, end: Date, calendar: Calendar | null): number {
  const from = start.getTime();
  const to = end.getTime();
  if (to <= from) return 0;
  if (!hasSlots(calendar)) return (to - from) / MINUTE;

  let total = 0;
  let date = localDateOf(from, calendar.timezone);
  const last = localDateOf(to, calendar.timezone);
  const lastKey = Date.UTC(last.year, last.month - 1, last.day);
  for (let i = 0; i < MAX_DAYS; i++, date = addDays(date, 1)) {
    if (Date.UTC(date.year, date.month - 1, date.day) > lastKey) break;
    for (const [open, close] of intervalsOn(date, calendar)) {
      const overlap = Math.min(close, to) - Math.max(open, from);
      if (overlap > 0) total += overlap;
    }
  }
  return total / MINUTE;
}

/** Exported for tests: whole days are handy to build expectations. */
export const _internal = { DAY, zonedToInstant };
