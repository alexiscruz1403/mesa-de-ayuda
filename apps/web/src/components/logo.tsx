import { cn } from '@/lib/utils';

/** Product mark: ink square with the initial (DESIGN §4.3 `.logo`). */
export function Logo({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-8 place-items-center rounded-md bg-ink text-[15px] font-semibold text-bg shadow-[inset_0_1px_0_rgb(255_255_255/.2)]',
        className,
      )}
    >
      H
    </span>
  );
}
