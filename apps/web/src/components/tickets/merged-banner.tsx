import { GitMerge } from 'lucide-react';
import Link from 'next/link';

/** Shown on a ticket that was merged into another one (RF-18). */
export function MergedBanner({
  target,
  href,
}: {
  target: { number: number; subject: string };
  href: string;
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2 rounded-lg bg-info-soft px-4 py-3 text-[13.5px] text-info-ink"
    >
      <GitMerge aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
      <span className="min-w-0 flex-1">
        Este ticket se unificó con{' '}
        <Link href={href} className="font-semibold underline underline-offset-2">
          #{target.number} {target.subject}
        </Link>
        . La conversación continúa allí.
      </span>
    </div>
  );
}
