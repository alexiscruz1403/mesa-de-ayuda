import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import type { Delta } from './format';

const toneClass = {
  good: 'text-ok-ink',
  bad: 'text-bad-ink',
  neutral: 'text-ink-2',
} as const;

const arrows = { up: ArrowUpRight, down: ArrowDownRight, flat: ArrowRight } as const;

/** KPI tile (DESIGN §6.9): label, 26 px value and the change against the previous period. */
export function KpiCard({
  label,
  value,
  delta,
  days,
  hint,
}: {
  label: string;
  value: string;
  delta: Delta | null;
  days: number;
  /** Extra context next to the label, e.g. how many answers a score averages. */
  hint?: string;
}) {
  const Arrow = delta ? arrows[delta.direction] : null;
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-lg bg-surface p-4 shadow-ring">
      <p className="truncate text-[12.5px] font-medium text-ink-2">
        {label}
        {hint ? <span className="font-normal text-ink-3"> · {hint}</span> : null}
      </p>
      <p className="text-[26px] leading-[1.15] font-semibold tracking-[-0.035em] tabular-nums">
        {value}
      </p>
      <p className="flex min-h-[18px] flex-wrap items-center gap-x-1 text-[12px] text-ink-3">
        {delta && Arrow ? (
          <>
            <span
              className={cn('inline-flex items-center gap-0.5 font-medium', toneClass[delta.tone])}
            >
              <Arrow aria-hidden className="size-3.5" />
              {delta.text}
            </span>
            <span>vs. {days} días previos</span>
          </>
        ) : (
          <span>Sin datos del período previo</span>
        )}
      </p>
    </div>
  );
}

export function KpiSkeleton() {
  return (
    <SkeletonGroup className="flex h-[108px] flex-col gap-3 rounded-lg bg-surface p-4 shadow-ring">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-7 w-20" />
      <Skeleton className="h-3 w-32 max-w-full" />
    </SkeletonGroup>
  );
}
