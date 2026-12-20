import type { LucideIcon } from 'lucide-react';
import { type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  icon: LucideIcon;
  /** Says what is happening: «No tenés tickets asignados». */
  title: string;
  description?: ReactNode;
  /** Next step, when there is one. */
  action?: ReactNode;
  className?: string;
}

/** Empty, no results, error and permission states share this template (DESIGN §8). */
export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn('flex flex-col items-center justify-center px-6 py-16 text-center', className)}
    >
      <div className="mb-4 grid size-14 place-items-center rounded-xl bg-surface text-ink-2 shadow-ring">
        <Icon aria-hidden className="size-[22px]" strokeWidth={1.75} />
      </div>
      <h2 className="text-[15px] font-semibold tracking-[-0.005em]">{title}</h2>
      {description ? (
        <p className="mt-1 max-w-[380px] text-[13.5px] text-ink-2">{description}</p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
