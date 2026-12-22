import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/*
 * Loading shapes (DESIGN §8): each one copies the measures of the content it stands for, so
 * nothing jumps when the data arrives.
 */

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const widths = ['w-3/4', 'w-1/2', 'w-2/3', 'w-3/5'];
const widthOf = (i: number) => widths[i % widths.length];
const card = 'rounded-lg bg-surface shadow-ring';

/** A table: header and 46 px rows; under 640 px, the cards that replace it. */
export function RowsSkeleton({
  rows = 6,
  columns = 4,
  rowHeight = 46,
}: {
  rows?: number;
  columns?: number;
  rowHeight?: number;
}) {
  const cells = (row: number, height: string) =>
    range(columns).map((column) => (
      <div
        key={column}
        className={cn('min-w-0 flex-1', column === 0 && 'flex-[2]', column > 2 && 'max-nav:hidden')}
      >
        <Skeleton className={cn(height, widthOf(row + column))} />
      </div>
    ));
  return (
    <SkeletonGroup>
      <div className="flex flex-col gap-2 p-2 sm:hidden">
        {range(rows).map((row) => (
          <div key={row} className={cn(card, 'flex flex-col gap-2 px-3.5 py-3')}>
            <Skeleton className={cn('h-3.5', widthOf(row))} />
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
        ))}
      </div>
      <div className="max-sm:hidden">
        <div className="flex h-9 items-center gap-6 px-4">{cells(1, 'h-2.5')}</div>
        {range(rows).map((row) => (
          <div
            key={row}
            style={{ height: rowHeight }}
            className="flex items-center gap-6 px-4 shadow-[0_-1px_0_var(--line)]"
          >
            {cells(row, 'h-3')}
          </div>
        ))}
      </div>
    </SkeletonGroup>
  );
}

/** Two-line items: notifications and the customer's tickets. */
export function ListSkeleton({ rows = 4, icon = false }: { rows?: number; icon?: boolean }) {
  return (
    <SkeletonGroup className="divide-y divide-line">
      {range(rows).map((row) => (
        <div key={row} className="flex h-[66px] items-center gap-3 px-4">
          {icon ? <Skeleton className="size-4 shrink-0 rounded-full" /> : null}
          <div className="flex flex-1 flex-col gap-2.5">
            <Skeleton className={cn('h-3.5', widthOf(row))} />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </SkeletonGroup>
  );
}

/** One-line options: side lists and pickers. */
export function OptionsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <SkeletonGroup className="flex flex-col gap-0.5">
      {range(rows).map((row) => (
        <div key={row} className="flex h-9 items-center px-3">
          <Skeleton className={cn('h-3', widthOf(row))} />
        </div>
      ))}
    </SkeletonGroup>
  );
}

function Bubbles() {
  return (
    <>
      <Skeleton className="h-14 w-3/5 rounded-xl" />
      <Skeleton className="h-10 w-2/5 self-end rounded-xl" />
      <Skeleton className="h-16 w-1/2 rounded-xl" />
    </>
  );
}

/** Message bubbles on both sides. */
export function MessagesSkeleton() {
  return (
    <SkeletonGroup className="flex flex-col gap-3 py-3">
      <Bubbles />
    </SkeletonGroup>
  );
}

/** Ticket detail: header, description and conversation; `panel` adds the properties column. */
export function TicketSkeleton({ panel = false }: { panel?: boolean }) {
  return (
    <SkeletonGroup
      className={
        panel
          ? 'grid grid-cols-[minmax(0,1fr)] items-start gap-4 nav:grid-cols-[minmax(0,1fr)_var(--side-w)]'
          : 'mx-auto max-w-[760px]'
      }
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-2.5">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-5 w-3/5" />
          <Skeleton className="h-5 w-40" />
        </div>
        <div className={cn(card, 'flex flex-col gap-3 p-5')}>
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-4/5" />
        </div>
        <div className={cn(card, 'flex flex-col gap-3 px-5 py-4')}>
          <Skeleton className="h-4 w-28" />
          <Bubbles />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
      {panel ? (
        <div className={cn(card, 'flex flex-col gap-4 p-5')}>
          {range(7).map((row) => (
            <div key={row} className="grid grid-cols-[92px_minmax(0,1fr)] items-center gap-2">
              <Skeleton className="h-3 w-14" />
              <Skeleton className="h-6 w-full" />
            </div>
          ))}
        </div>
      ) : null}
    </SkeletonGroup>
  );
}

/** Cards of labelled fields: settings, new ticket and the customer card. */
export function FormSkeleton({
  sections = [4],
  title = false,
  className,
}: {
  /** Number of fields of each card. */
  sections?: number[];
  /** A page title above the cards. */
  title?: boolean;
  className?: string;
}) {
  return (
    <SkeletonGroup className={cn('flex flex-col gap-4', className)}>
      {title ? (
        <div className="flex h-[54px] flex-col justify-center gap-2.5">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-3.5 w-64" />
        </div>
      ) : null}
      {sections.map((fields, section) => (
        <div key={section} className={cn(card, 'flex flex-col gap-4 p-5')}>
          <Skeleton className="h-4 w-36" />
          {range(fields).map((field) => (
            <div key={field} className="flex flex-col gap-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-[38px] w-full" />
            </div>
          ))}
        </div>
      ))}
    </SkeletonGroup>
  );
}

/** Team cards: name, strategy and members. */
export function TeamsSkeleton({ teams = 2 }: { teams?: number }) {
  return (
    <SkeletonGroup className="flex flex-col gap-4">
      {range(teams).map((team) => (
        <div key={team} className={card}>
          <div className="flex h-[62px] items-center justify-between px-4">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-[30px] w-40" />
          </div>
          {range(3).map((member) => (
            <div
              key={member}
              className="flex h-[46px] items-center gap-3 px-4 shadow-[0_-1px_0_var(--line)]"
            >
              <Skeleton className="size-2 rounded-full" />
              <Skeleton className={cn('h-3', member % 2 ? 'w-40' : 'w-32')} />
            </div>
          ))}
        </div>
      ))}
    </SkeletonGroup>
  );
}
