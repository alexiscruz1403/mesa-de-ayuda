import type { ReportOverview, TicketStatus } from '@helpdesk/shared';
import { statusLabels } from '@/lib/labels';
import { formatCount } from './format';

/** Status colors of DESIGN §7.1 (the dot color of each badge). */
const statusColor: Partial<Record<TicketStatus, string>> = {
  new: 'var(--info)',
  open: 'var(--accent)',
  pending: 'var(--warn)',
  on_hold: 'var(--hold)',
};

/** Backlog by status as one stacked bar with a legend of counts and shares (DESIGN §6.9). */
export function BacklogBar({ backlog }: { backlog: ReportOverview['backlog'] }) {
  const total = backlog.reduce((sum, row) => sum + row.count, 0);
  return (
    <div className="flex flex-col gap-4 px-4 pb-4">
      <p className="text-[26px] leading-none font-semibold tracking-[-0.035em] tabular-nums">
        {formatCount(total)}
        <span className="ml-1.5 text-[13px] font-normal tracking-normal text-ink-3">
          tickets activos
        </span>
      </p>
      <div
        role="img"
        aria-label={backlog.map((row) => `${statusLabels[row.status]}: ${row.count}`).join(', ')}
        className="flex h-2.5 overflow-hidden rounded-full bg-surface-3"
      >
        {total > 0 &&
          backlog.map((row) =>
            row.count ? (
              <div
                key={row.status}
                className="h-full shadow-[1px_0_0_var(--surface)] last:shadow-none"
                style={{
                  width: `${(row.count / total) * 100}%`,
                  background: statusColor[row.status],
                }}
              />
            ) : null,
          )}
      </div>
      <ul className="flex flex-col gap-2">
        {backlog.map((row) => (
          <li key={row.status} className="flex items-center gap-2 text-[13px]">
            <span
              aria-hidden
              className="size-2 shrink-0 rounded-full"
              style={{ background: statusColor[row.status] }}
            />
            <span className="flex-1 text-ink-2">{statusLabels[row.status]}</span>
            <span className="font-medium tabular-nums">{formatCount(row.count)}</span>
            <span className="w-12 text-right text-ink-3 tabular-nums">
              {total ? `${Math.round((row.count / total) * 100)} %` : '—'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
