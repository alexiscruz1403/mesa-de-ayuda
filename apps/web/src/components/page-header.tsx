import type { QueryKey } from '@tanstack/react-query';
import { type ReactNode } from 'react';
import { RefreshButton } from '@/components/ui/refresh-button';
import { cn } from '@/lib/utils';

/**
 * Page title (20 px / 600) with optional actions on the right (DESIGN §3). `refresh`: the queries
 * the refresh button next to the title asks for again (DESIGN §8).
 */
export function PageHeader({
  title,
  refresh,
  actions,
  actionsClassName,
}: {
  title: string;
  refresh?: readonly QueryKey[];
  actions?: ReactNode;
  actionsClassName?: string;
}) {
  return (
    <div className="mb-4 flex min-h-[34px] flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-1">
        <h1 className="text-[20px] font-semibold tracking-[-0.025em]">{title}</h1>
        {refresh ? <RefreshButton keys={refresh} /> : null}
      </div>
      {actions ? (
        <div className={cn('flex items-center gap-2', actionsClassName)}>{actions}</div>
      ) : null}
    </div>
  );
}
