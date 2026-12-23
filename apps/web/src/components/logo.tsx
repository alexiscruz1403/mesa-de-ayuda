import { cn } from '@/lib/utils';

/**
 * Product mark: a chat bubble with a table cut out of it, on an ink square (DESIGN §4.3 `.logo`).
 * `app/icon.svg` and the PNG icons use the same drawing.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'block size-8 shrink-0 rounded-md bg-ink text-bg shadow-[inset_0_1px_0_rgb(255_255_255/.2)]',
        className,
      )}
    >
      <svg viewBox="0 0 64 64" fill="currentColor" className="size-full">
        <path
          fillRule="evenodd"
          d="M20 12h24a9 9 0 0 1 9 9v15a9 9 0 0 1-9 9H30.7L19 54v-9.06A9 9 0 0 1 11 36V21a9 9 0 0 1 9-9zm1 9a2 2 0 0 0-2 2v1a2 2 0 0 0 2 2h1v9.5a1.5 1.5 0 0 0 1.5 1.5h2a1.5 1.5 0 0 0 1.5-1.5V26h10v9.5a1.5 1.5 0 0 0 1.5 1.5h2a1.5 1.5 0 0 0 1.5-1.5V26h1a2 2 0 0 0 2-2v-1a2 2 0 0 0-2-2z"
        />
      </svg>
    </span>
  );
}
