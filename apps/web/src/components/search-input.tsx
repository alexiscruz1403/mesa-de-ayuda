import { Search } from 'lucide-react';
import { type ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** 32 px pill search of the view (DESIGN §6.4). */
export function SearchInput({ className, ...props }: ComponentProps<'input'>) {
  return (
    <label className={cn('relative flex h-8 w-full max-w-[280px] items-center', className)}>
      <Search
        aria-hidden
        className="pointer-events-none absolute left-2.5 size-4 text-ink-3"
        strokeWidth={1.75}
      />
      <input
        type="search"
        className="h-8 w-full rounded-full bg-surface pr-3 pl-8 text-[13px] shadow-control outline-none transition-[box-shadow] duration-100 placeholder:text-ink-3 hover:shadow-control-hover focus-visible:shadow-focus"
        {...props}
      />
    </label>
  );
}

/** 32 px filter pill with a native select (DESIGN §6.4). */
export function FilterSelect({
  className,
  active,
  ...props
}: ComponentProps<'select'> & { active?: boolean }) {
  return (
    <select
      className={cn(
        'h-8 cursor-pointer rounded-full bg-surface pr-7 pl-3 text-[13px] outline-none transition-[box-shadow] duration-100 focus-visible:shadow-focus',
        active
          ? 'shadow-[inset_0_0_0_1px_var(--accent-line)] text-ink'
          : 'shadow-[inset_0_0_0_1px_var(--line-2)] text-ink-2',
        className,
      )}
      {...props}
    />
  );
}
