import { type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Page title (20 px / 600) with optional actions on the right (DESIGN §3). */
export function PageHeader({
  title,
  actions,
  actionsClassName,
}: {
  title: string;
  actions?: ReactNode;
  actionsClassName?: string;
}) {
  return (
    <div className="mb-4 flex min-h-[34px] flex-wrap items-center justify-between gap-3">
      <h1 className="text-[20px] font-semibold tracking-[-0.025em]">{title}</h1>
      {actions ? (
        <div className={cn('flex items-center gap-2', actionsClassName)}>{actions}</div>
      ) : null}
    </div>
  );
}
