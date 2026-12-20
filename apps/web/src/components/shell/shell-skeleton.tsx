/** Placeholder while the session is restored, with the same layout as the shell. */
export function ShellSkeleton() {
  return (
    <div aria-busy="true" aria-label="Cargando" className="flex flex-col gap-3 p-[var(--pad)]">
      <div className="h-7 w-48 animate-pulse rounded-md bg-surface-3" />
      <div className="h-[260px] animate-pulse rounded-lg bg-surface-2" />
    </div>
  );
}
