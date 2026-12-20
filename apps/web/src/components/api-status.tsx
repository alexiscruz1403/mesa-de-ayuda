'use client';

import type { HealthResponse } from '@helpdesk/shared';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, LoaderCircle, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetch } from '@/lib/api-client';

/** 503 still carries a health body (database down), so read it instead of failing. */
async function fetchHealth(): Promise<HealthResponse> {
  try {
    return await apiFetch<HealthResponse>('/health');
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 503) {
      return { status: 'degraded', db: 'down', uptime: 0, version: '', timestamp: '' };
    }
    throw error;
  }
}

/** API and database status, from GET /api/v1/health. */
export function ApiStatus() {
  const { data, isPending, isError, refetch, isFetching } = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    retry: false,
  });

  const row = 'flex items-center gap-2.5 text-[13.5px]';
  if (isPending) {
    return (
      <p className={`${row} text-ink-3`} aria-live="polite">
        <LoaderCircle aria-hidden className="size-4 animate-spin" strokeWidth={1.75} />
        Consultando el estado de la API…
      </p>
    );
  }
  if (isError) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3" aria-live="polite">
        <p className={`${row} text-bad-ink`}>
          <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          No pudimos conectar con la API. Revisá que esté corriendo en el puerto 4002.
        </p>
        <Button variant="secondary" size="sm" loading={isFetching} onClick={() => void refetch()}>
          {isFetching ? 'Reintentando…' : 'Reintentar'}
        </Button>
      </div>
    );
  }
  if (data.db === 'down') {
    return (
      <p className={`${row} text-warn-ink`} aria-live="polite">
        <TriangleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
        La API responde, pero no llega a la base de datos. Levantala con pnpm db:up.
      </p>
    );
  }
  return (
    <p className={`${row} text-ok-ink`} aria-live="polite">
      <CircleCheck aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
      API en línea y base de datos conectada
      <span className="font-mono text-[11.5px] text-ink-3">v{data.version}</span>
    </p>
  );
}
