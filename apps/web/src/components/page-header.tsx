import { type ReactNode } from 'react';

/** Page title (20 px / 600) with optional actions on the right (DESIGN §3). */
export function PageHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex min-h-[34px] flex-wrap items-center justify-between gap-3">
      <h1 className="text-[20px] font-semibold tracking-[-0.025em]">{title}</h1>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </div>
  );
}
