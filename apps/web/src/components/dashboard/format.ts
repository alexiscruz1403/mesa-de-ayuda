/** Number formatting and period comparison for the dashboard (DESIGN §6.9). */

const integer = new Intl.NumberFormat('es-AR');
const oneDecimal = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
const scoreFormat = new Intl.NumberFormat('es-AR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export const formatCount = (value: number) => integer.format(value);

/** 0.912 → «91,2 %»; null → «—». */
export function formatRate(value: number | null): string {
  return value === null ? '—' : `${oneDecimal.format(value * 100)} %`;
}

/** Mean durations: «42 min», «3 h 20 min», «2 d 5 h»; null → «—». */
export function formatDuration(minutes: number | null): string {
  if (minutes === null) return '—';
  const total = Math.round(minutes);
  if (total < 60) return `${total} min`;
  if (total < 24 * 60) {
    const hours = Math.floor(total / 60);
    const rest = total % 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  }
  const days = Math.floor(total / 1440);
  const hours = Math.round((total % 1440) / 60);
  return hours ? `${days} d ${hours} h` : `${days} d`;
}

/** CSAT average: 4.26 → «4,3 / 5»; null → «—». */
export function formatScore(value: number | null): string {
  return value === null ? '—' : `${scoreFormat.format(value)} / 5`;
}

export type MetricKind = 'count' | 'duration' | 'rate' | 'score';

/** Which way is good news for a metric. */
export type Better = 'up' | 'down' | 'neutral';
export type Tone = 'good' | 'bad' | 'neutral';

export interface Delta {
  direction: 'up' | 'down' | 'flat';
  /** «+12 %», «−3,5 pp». */
  text: string;
  tone: Tone;
}

/**
 * Change against the previous period. Rates compare in percentage points, scores in points and
 * counts and durations in percent. Null when either side has no data (or the previous count was 0).
 */
export function compare(
  current: number | null,
  previous: number | null,
  kind: MetricKind,
  better: Better,
): Delta | null {
  if (current === null || previous === null) return null;
  let change: number;
  let unit: string;
  if (kind === 'score') {
    change = current - previous;
    unit = 'pts';
  } else if (kind === 'rate') {
    change = (current - previous) * 100;
    unit = 'pp';
  } else {
    if (previous === 0) return null;
    change = ((current - previous) / previous) * 100;
    unit = '%';
  }
  const rounded = Math.round(change * 10) / 10;
  const direction = rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'flat';
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
  const tone: Tone =
    better === 'neutral' || direction === 'flat'
      ? 'neutral'
      : direction === better
        ? 'good'
        : 'bad';
  return { direction, text: `${sign}${oneDecimal.format(Math.abs(rounded))} ${unit}`, tone };
}

/** «2026-12-21» → «21 dic». */
export function formatDay(day: string): string {
  return new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(`${day}T00:00:00Z`))
    .replace('.', '');
}

/** Today in the browser's zone as `YYYY-MM-DD`. */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** SLA target, drawn dashed on the chart (DESIGN §6.9). */
export const SLA_GOAL = 0.9;

/** At or above the goal is good, up to 10 points below is a warning, lower is bad. */
export function rateTone(rate: number | null): 'ok' | 'warn' | 'bad' | null {
  if (rate === null) return null;
  if (rate >= SLA_GOAL) return 'ok';
  return rate >= SLA_GOAL - 0.1 ? 'warn' : 'bad';
}

/**
 * SLA rate of each day over the `window` days ending on it (met / met + breached of the whole
 * window), so long ranges show a trend instead of single-ticket spikes.
 */
export function rollingRate(
  points: readonly { slaMet: number; slaBreached: number }[],
  window: number,
): (number | null)[] {
  return points.map((_, i) => {
    let met = 0;
    let breached = 0;
    for (let j = Math.max(0, i - window + 1); j <= i; j++) {
      met += points[j]!.slaMet;
      breached += points[j]!.slaBreached;
    }
    return met + breached === 0 ? null : met / (met + breached);
  });
}
