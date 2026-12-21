import { type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Dashboard block: a ring-shadow panel with a 14 px title and optional note (DESIGN §6.9). */
export function Panel({
  title,
  note,
  className,
  children,
}: {
  title: string;
  note?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn('min-w-0 rounded-lg bg-surface shadow-ring', className)}>
      <header className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4 pb-3">
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">{title}</h2>
        {note ? <p className="text-[12px] text-ink-3">{note}</p> : null}
      </header>
      {children}
    </section>
  );
}

/** Grey block with the shape of what is loading (DESIGN §8). */
export function Shimmer({ className }: { className?: string }) {
  return <div aria-hidden className={cn('animate-pulse rounded-md bg-surface-3', className)} />;
}
