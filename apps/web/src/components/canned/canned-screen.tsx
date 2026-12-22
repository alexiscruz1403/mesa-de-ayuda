'use client';

import type { CannedResponse } from '@helpdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MessagesSquare, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { NoResults, NotSaved, QueryError } from '@/components/query-state';
import { RowsSkeleton } from '@/components/skeletons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardList, ListCard } from '@/components/ui/card-list';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { CannedDialog } from './canned-dialog';
import { useCannedResponses } from './use-canned';

const excerpt = (body: string) => body.replace(/\s+/g, ' ').trim();

/** RF-23: shared responses (supervisors and admins edit them) and each agent's own. */
export function CannedScreen() {
  const { can } = useSession();
  const canShare = can('canned:manage:shared');
  const queryClient = useQueryClient();
  const responses = useCannedResponses();
  const [editing, setEditing] = useState<{ item: CannedResponse | null } | null>(null);
  const [deleting, setDeleting] = useState<CannedResponse | null>(null);

  const remove = useMutation({
    mutationFn: (item: CannedResponse) =>
      apiFetch(`/canned-responses/${item.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Respuesta eliminada');
      setDeleting(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.cannedResponses });
    },
    onError: (error) => {
      setDeleting(null);
      toast.error(errorMessage(error));
    },
  });

  const editable = (item: CannedResponse) => !item.shared || canShare;
  const groups = responses.data
    ? ([
        ['Compartidas', responses.data.filter((r) => r.shared)],
        ['Mías', responses.data.filter((r) => !r.shared)],
      ] as const)
    : [];

  return (
    <>
      <PageHeader
        title="Respuestas predefinidas"
        refresh={[queryKeys.cannedResponses]}
        actions={
          <Button onClick={() => setEditing({ item: null })}>
            <Plus aria-hidden />
            Nueva respuesta
          </Button>
        }
      />
      {responses.isPending && responses.isPaused ? (
        <NotSaved />
      ) : responses.isPending ? (
        <section className="rounded-lg bg-surface shadow-ring">
          <RowsSkeleton rows={5} />
        </section>
      ) : responses.isError ? (
        <QueryError error={responses.error} onRetry={() => void responses.refetch()} />
      ) : responses.data.length === 0 ? (
        <NoResults
          icon={MessagesSquare}
          title="Todavía no hay respuestas"
          description="Guardá los textos que escribís seguido y insertalos desde el editor con «Respuestas»."
          action={<Button onClick={() => setEditing({ item: null })}>Nueva respuesta</Button>}
        />
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map(([label, items]) => (
            <section key={label} aria-labelledby={`canned-${label}`}>
              <h2
                id={`canned-${label}`}
                className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-ink-2"
              >
                {label}
                <span className="font-normal text-ink-3 tabular-nums">{items.length}</span>
              </h2>
              {items.length === 0 ? (
                <p className="rounded-lg bg-surface px-4 py-3 text-[13px] text-ink-3 shadow-ring">
                  {label === 'Mías'
                    ? 'No tenés respuestas propias. Creá una para tus textos frecuentes.'
                    : 'No hay respuestas compartidas todavía.'}
                </p>
              ) : (
                <>
                  <CardList className="p-0">
                    {items.map((item) => (
                      <ListCard
                        key={item.id}
                        onOpen={editable(item) ? () => setEditing({ item }) : undefined}
                        openLabel={`Editar ${item.title}`}
                        title={item.title}
                        meta={<span className="line-clamp-2">{excerpt(item.body)}</span>}
                        actions={
                          editable(item) ? (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Eliminar ${item.title}`}
                              onClick={() => setDeleting(item)}
                            >
                              <Trash2 />
                            </Button>
                          ) : null
                        }
                      />
                    ))}
                  </CardList>
                  <div className="rounded-lg bg-surface shadow-ring max-sm:hidden">
                    <Table>
                      <thead>
                        <tr>
                          <Th className="w-[28%]">Título</Th>
                          <Th>Texto</Th>
                          <Th className="w-[160px]">Autor</Th>
                          <Th className="w-[96px]">
                            <span className="sr-only">Acciones</span>
                          </Th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((item) => (
                          <Tr key={item.id}>
                            <Td className="font-medium">{item.title}</Td>
                            <Td className="max-w-0 text-ink-2">
                              <span className="block truncate">{excerpt(item.body)}</span>
                            </Td>
                            <Td className="text-ink-2">
                              {item.shared ? (
                                <Badge tone="info">Equipo</Badge>
                              ) : (
                                (item.owner?.fullName ?? '—')
                              )}
                            </Td>
                            <Td className="text-right">
                              {editable(item) ? (
                                <div className="flex justify-end gap-1">
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={`Editar ${item.title}`}
                                    onClick={() => setEditing({ item })}
                                  >
                                    <Pencil />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={`Eliminar ${item.title}`}
                                    onClick={() => setDeleting(item)}
                                  >
                                    <Trash2 />
                                  </Button>
                                </div>
                              ) : null}
                            </Td>
                          </Tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                </>
              )}
            </section>
          ))}
          {!canShare ? (
            <p className="text-[12.5px] text-ink-3">
              Las respuestas compartidas las edita un supervisor o un administrador.
            </p>
          ) : null}
        </div>
      )}
      <CannedDialog
        open={!!editing}
        response={editing?.item ?? null}
        onOpenChange={(open) => !open && setEditing(null)}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Eliminar respuesta"
        description={
          deleting ? (
            <>
              «{deleting.title}» deja de estar disponible
              {deleting.shared ? ' para todo el equipo' : ''}. No se puede deshacer.
            </>
          ) : null
        }
        confirmLabel="Eliminar"
        pendingLabel="Eliminando…"
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting)}
      />
    </>
  );
}
