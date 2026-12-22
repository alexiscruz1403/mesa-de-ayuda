import { CircleAlert, CloudOff, type LucideIcon } from 'lucide-react';
import { type ReactNode } from 'react';
import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';
import { ApiRequestError } from '@/lib/api-client';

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

/** Without a connection and never loaded on this device: `isPending && isPaused` in the query. */
export function NotSaved() {
  return (
    <EmptyState
      icon={CloudOff}
      title="No está guardado en este dispositivo"
      description="Se carga solo cuando vuelva la conexión."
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
