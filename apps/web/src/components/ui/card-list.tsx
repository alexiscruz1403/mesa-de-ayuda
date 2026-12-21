'use client';

import Link from 'next/link';
import { type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Mobile replacement of a table (DESIGN §6.3): under 640 px each row is a card. Render it next to
 * the `<Table hideOnMobile>` with the same rows; CSS picks one, so there is no layout jump.
 */
export function CardList({ className, children }: { className?: string; children: ReactNode }) {
  return <ul className={cn('flex flex-col gap-2 p-2 sm:hidden', className)}>{children}</ul>;
}

interface ListCardProps {
  /** Opens the detail page. */
  href?: string;
  /** Opens the detail dialog (for things without a page). */
  onOpen?: () => void;
  /** Accessible name of the open action, e.g. «Editar Facturación». */
  openLabel?: string;
  title: ReactNode;
  /** Leading element: avatar, number, priority. */
  leading?: ReactNode;
  /** Secondary lines in --ink-3. */
  meta?: ReactNode;
  /** Status pills, one line that wraps. */
  badges?: ReactNode;
  /** Buttons at the bottom; they do not open the card. */
  actions?: ReactNode;
  muted?: boolean;
}

/**
 * One row as a card: minimum information and its actions. The whole card opens the detail through
 * a stretched link or button, so the actions keep working on their own.
 */
export function ListCard({
  href,
  onOpen,
  openLabel,
  title,
  leading,
  meta,
  badges,
  actions,
  muted,
}: ListCardProps) {
  const interactive = !!href || !!onOpen;
  const stretch =
    'outline-none after:absolute after:inset-0 after:rounded-lg after:content-[""] focus-visible:after:shadow-focus';
  const heading = href ? (
    <Link href={href} aria-label={openLabel} className={stretch}>
      {title}
    </Link>
  ) : onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      aria-label={openLabel}
      className={cn(stretch, 'cursor-pointer text-left')}
    >
      {title}
    </button>
  ) : (
    title
  );
  return (
    <li
      className={cn(
        'relative rounded-lg bg-surface px-3.5 py-3 shadow-ring transition-colors duration-100',
        interactive && 'active:bg-hover',
        muted && 'text-ink-3',
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        {leading ? <div className="shrink-0">{leading}</div> : null}
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-medium break-words">{heading}</div>
          {meta ? <div className="mt-0.5 text-[12.5px] break-words text-ink-3">{meta}</div> : null}
          {badges ? <div className="mt-2 flex flex-wrap items-center gap-2">{badges}</div> : null}
        </div>
      </div>
      {actions ? (
        // Above the stretched link so the buttons stay clickable.
        <div className="relative z-10 mt-2 -mb-1 flex flex-wrap justify-end gap-1 [&_button]:min-h-10 [&_button]:min-w-10">
          {actions}
        </div>
      ) : null}
    </li>
  );
}
