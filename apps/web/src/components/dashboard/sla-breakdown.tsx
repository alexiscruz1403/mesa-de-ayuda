import type { SlaCounts, SlaReport } from '@helpdesk/shared';
import { PriorityIndicator } from '@/components/tickets/indicators';
import { cn } from '@/lib/utils';
import { formatRate, rateTone } from './format';

export const toneText = {
  ok: 'text-ok-ink',
  warn: 'text-warn-ink',
  bad: 'text-bad-ink',
  none: 'text-ink-3',
} as const;
const toneBar = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad' } as const;

function Meter({ label, counts }: { label: string; counts: SlaCounts }) {
  const rate = counts.rate;
  const tone = rateTone(rate);
  const total = counts.met + counts.breached;
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2 text-[12px]">
        <span className="text-ink-3">{label}</span>
        <span
          className={cn('font-medium tabular-nums', toneText[tone ?? 'none'])}
          title={`${counts.met} cumplidos, ${counts.breached} vencidos`}
        >
          {formatRate(rate)}
        </span>
      </div>
      <div
        role="img"
        aria-label={`${label}: ${formatRate(rate)} (${counts.met} de ${total})`}
        className="h-1.5 overflow-hidden rounded-full bg-surface-3"
      >
        {rate !== null && tone && (
          <div
            className={cn('h-full rounded-full', toneBar[tone])}
            style={{ width: `${rate * 100}%` }}
          />
        )}
      </div>
    </div>
  );
}

/** SLA compliance by priority and by team: first response and resolution side by side. */
export function SlaBreakdown({ report }: { report: SlaReport }) {
  const byPriority = [...report.byPriority].reverse();
  return (
    <div className="flex flex-col gap-5 px-4 pb-4">
      <ul className="flex flex-col gap-3.5">
        {byPriority.map((row) => (
          <li key={row.priority} className="flex flex-col gap-2">
            <PriorityIndicator priority={row.priority} />
            <div className="flex gap-4">
              <Meter label="1.ª respuesta" counts={row.firstResponse} />
              <Meter label="Resolución" counts={row.resolution} />
            </div>
          </li>
        ))}
      </ul>
      {report.byTeam.length > 0 && (
        <div className="flex flex-col gap-3.5 pt-4 shadow-[0_-1px_0_var(--line)]">
          <h3 className="text-[12.5px] font-medium text-ink-2">Por equipo</h3>
          <ul className="flex flex-col gap-3.5">
            {report.byTeam.map((row) => (
              <li key={row.teamId ?? 'none'} className="flex flex-col gap-2">
                <span className="text-[13px]">{row.teamName ?? 'Sin equipo'}</span>
                <div className="flex gap-4">
                  <Meter label="1.ª respuesta" counts={row.firstResponse} />
                  <Meter label="Resolución" counts={row.resolution} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
