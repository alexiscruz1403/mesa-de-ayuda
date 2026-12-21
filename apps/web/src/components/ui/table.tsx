import { type ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * Tables of DESIGN §6.3: header without background, 46 px rows separated by --line.
 * `hideOnMobile`: under 640 px the screen shows a `CardList` instead (no tables on mobile).
 */
export function Table({
  className,
  hideOnMobile = false,
  ...props
}: ComponentProps<'table'> & { hideOnMobile?: boolean }) {
  return (
    <div className={cn('overflow-x-auto', hideOnMobile && 'max-sm:hidden')}>
      <table
        className={cn('w-full border-collapse text-left text-[13.5px]', className)}
        {...props}
      />
    </div>
  );
}

export function Th({ className, ...props }: ComponentProps<'th'>) {
  return (
    <th
      scope="col"
      className={cn(
        'h-9 px-3 text-[12px] font-medium whitespace-nowrap text-ink-3 first:pl-4 last:pr-4',
        className,
      )}
      {...props}
    />
  );
}

export function Tr({ className, ...props }: ComponentProps<'tr'>) {
  return (
    <tr
      className={cn('shadow-[0_-1px_0_var(--line)] transition-colors duration-100', className)}
      {...props}
    />
  );
}

export function Td({ className, ...props }: ComponentProps<'td'>) {
  return (
    <td className={cn('h-[46px] px-3 align-middle first:pl-4 last:pr-4', className)} {...props} />
  );
}

/** Table footer with a summary and the "load more" button. */
export function TableFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'flex min-h-11 items-center justify-between gap-3 px-4 py-2 text-[12.5px] text-ink-3 shadow-[0_-1px_0_var(--line)]',
        className,
      )}
      {...props}
    />
  );
}
