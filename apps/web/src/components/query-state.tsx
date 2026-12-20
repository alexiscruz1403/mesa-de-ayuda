import { CircleAlert, type LucideIcon } from 'lucide-react';
import { type ReactNode } from 'react';
import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';
import { ApiRequestError } from '@/lib/api-client';

/** Loading rows (DESIGN §8): the same height as the real ones, so nothing jumps. */
export function RowsSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Cargando" className="flex flex-col">
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="flex h-[46px] items-center gap-3 px-4 shadow-[0_-1px_0_var(--line)]"
        >
          <div className="h-3 w-40 animate-pulse rounded bg-surface-3" />
          <div className="h-3 w-24 animate-pulse rounded bg-surface-3" />
        </div>
      ))}
    </div>
  );
}

export function QueryError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const message = error instanceof ApiRequestError ? error.message : 'Ocurrió un error inesperado.';
  return (
    <EmptyState
      icon={CircleAlert}
      title="No pudimos cargar los datos"
      description={message}
      action={
        <Button variant="secondary" onClick={onRetry}>
          Reintentar
        </Button>
      }
    />
  );
}

export function NoResults({
  icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return <EmptyState icon={icon} title={title} description={description} action={action} />;
}
