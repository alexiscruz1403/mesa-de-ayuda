'use client';

import type { Category, Tag, TagWithCount } from '@helpdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FolderTree, Pencil, Plus, Tag as TagIcon, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { NoResults, QueryError, RowsSkeleton } from '@/components/query-state';
import { TagPill } from '@/components/tickets/indicators';
import { useCategories, useTags } from '@/components/tickets/use-catalog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardList, ListCard } from '@/components/ui/card-list';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { cn } from '@/lib/utils';
import { CategoryDialog, TagDialog } from './catalog-dialogs';

type TabId = 'categories' | 'tags';

const ticketCount = (n: number) => (n === 1 ? '1 ticket' : `${n} tickets`);

/** RF-52: categories (admins) and tags (admins and supervisors). */
export function CatalogScreen() {
  const [tab, setTab] = useState<TabId>('categories');
  const [dialog, setDialog] = useState<
    { kind: 'category'; item: Category | null } | { kind: 'tag'; item: Tag | null } | null
  >(null);
  const { can } = useSession();

  return (
    <>
      <PageHeader
        title="Categorías y etiquetas"
        actions={
          tab === 'categories' ? (
            can('categories:manage') ? (
              <Button onClick={() => setDialog({ kind: 'category', item: null })}>
                <Plus aria-hidden />
                Nueva categoría
              </Button>
            ) : null
          ) : can('catalog:manage') ? (
            <Button onClick={() => setDialog({ kind: 'tag', item: null })}>
              <Plus aria-hidden />
              Nueva etiqueta
            </Button>
          ) : null
        }
      />
      <div
        role="tablist"
        aria-label="Catálogo"
        className="mb-3 flex gap-1 shadow-[0_1px_0_var(--line)]"
      >
        {(
          [
            ['categories', 'Categorías'],
            ['tags', 'Etiquetas'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            onClick={() => setTab(id)}
            className={cn(
              '-mb-px h-9 border-b-2 border-transparent px-3 text-[13.5px] font-medium text-ink-2 hover:text-ink',
              tab === id && 'border-ink text-ink',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <section
        role="tabpanel"
        id={`panel-${tab}`}
        aria-labelledby={`tab-${tab}`}
        className="rounded-lg bg-surface shadow-ring"
      >
        {tab === 'categories' ? (
          <CategoriesPanel onEdit={(item) => setDialog({ kind: 'category', item })} />
        ) : (
          <TagsPanel onEdit={(item) => setDialog({ kind: 'tag', item })} />
        )}
      </section>

      <CategoryDialog
        open={dialog?.kind === 'category'}
        category={dialog?.kind === 'category' ? dialog.item : null}
        onOpenChange={(open) => !open && setDialog(null)}
      />
      <TagDialog
        open={dialog?.kind === 'tag'}
        tag={dialog?.kind === 'tag' ? dialog.item : null}
        onOpenChange={(open) => !open && setDialog(null)}
      />
    </>
  );
}

function CategoriesPanel({ onEdit }: { onEdit: (category: Category) => void }) {
  const { can } = useSession();
  const canManage = can('categories:manage');
  const queryClient = useQueryClient();
  const categories = useCategories();
  const [deleting, setDeleting] = useState<Category | null>(null);
  const inUse = !!deleting && deleting.ticketCount > 0 && deleting.isActive;
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: queryKeys.categories });

  const toggle = useMutation({
    mutationFn: (category: Category) =>
      apiFetch<Category>(`/categories/${category.id}`, {
        method: 'PATCH',
        json: { isActive: !category.isActive },
      }),
    onSuccess: (saved) => {
      toast.success(saved.isActive ? `Activaste ${saved.name}` : `Desactivaste ${saved.name}`);
      invalidate();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const remove = useMutation({
    mutationFn: (category: Category) =>
      apiFetch(`/categories/${category.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Categoría eliminada');
      setDeleting(null);
      invalidate();
    },
    onError: (error) => {
      setDeleting(null);
      toast.error(errorMessage(error));
    },
  });

  if (categories.isPending) return <RowsSkeleton rows={5} />;
  if (categories.isError) {
    return <QueryError error={categories.error} onRetry={() => void categories.refetch()} />;
  }
  if (categories.data.length === 0) {
    return (
      <NoResults
        icon={FolderTree}
        title="Todavía no hay categorías"
        description="Las categorías ordenan los tickets por tema y definen su departamento inicial."
      />
    );
  }

  return (
    <>
      {!canManage ? (
        <p className="px-4 pt-3 text-[12.5px] text-ink-3">
          Solo un administrador puede editar las categorías.
        </p>
      ) : null}
      <CardList>
        {categories.data.map((category) => (
          <ListCard
            key={category.id}
            onOpen={canManage ? () => onEdit(category) : undefined}
            openLabel={`Editar ${category.name}`}
            muted={!category.isActive}
            title={category.name}
            meta={[category.defaultDepartment?.name, ticketCount(category.ticketCount)]
              .filter(Boolean)
              .join(' · ')}
            badges={
              <Badge tone={category.isActive ? 'ok' : 'neutral'}>
                {category.isActive ? 'Activa' : 'Inactiva'}
              </Badge>
            }
            actions={
              canManage ? (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={toggle.isPending && toggle.variables?.id === category.id}
                    onClick={() => toggle.mutate(category)}
                  >
                    {category.isActive ? 'Desactivar' : 'Activar'}
                  </Button>
                  {category.isActive || category.ticketCount === 0 ? (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Eliminar ${category.name}`}
                      onClick={() => setDeleting(category)}
                    >
                      <Trash2 />
                    </Button>
                  ) : null}
                </>
              ) : null
            }
          />
        ))}
      </CardList>
      <Table hideOnMobile>
        <thead>
          <tr>
            <Th>Nombre</Th>
            <Th>Departamento por defecto</Th>
            <Th>Uso</Th>
            <Th>Estado</Th>
            {canManage ? (
              <Th>
                <span className="sr-only">Acciones</span>
              </Th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {categories.data.map((category) => (
            <Tr key={category.id}>
              <Td className="font-medium">{category.name}</Td>
              <Td className="text-ink-2">{category.defaultDepartment?.name ?? '—'}</Td>
              <Td className="text-ink-2">{ticketCount(category.ticketCount)}</Td>
              <Td>
                <span
                  className={cn(
                    'inline-flex h-[22px] items-center rounded-full px-2 text-[12px] font-medium',
                    category.isActive ? 'bg-ok-soft text-ok-ink' : 'bg-surface-3 text-ink-3',
                  )}
                >
                  {category.isActive ? 'Activa' : 'Inactiva'}
                </span>
              </Td>
              {canManage ? (
                <Td className="text-right whitespace-nowrap">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={toggle.isPending && toggle.variables?.id === category.id}
                    onClick={() => toggle.mutate(category)}
                  >
                    {category.isActive ? 'Desactivar' : 'Activar'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Editar ${category.name}`}
                    onClick={() => onEdit(category)}
                  >
                    <Pencil />
                  </Button>
                  {category.isActive || category.ticketCount === 0 ? (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Eliminar ${category.name}`}
                      onClick={() => setDeleting(category)}
                    >
                      <Trash2 />
                    </Button>
                  ) : (
                    <span aria-hidden className="inline-block size-[30px] align-middle" />
                  )}
                </Td>
              ) : null}
            </Tr>
          ))}
        </tbody>
      </Table>
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`¿Eliminar ${deleting?.name ?? 'la categoría'}?`}
        description={
          inUse
            ? `Tiene ${ticketCount(deleting.ticketCount)}, así que no se puede eliminar. Podés desactivarla para que no se use en tickets nuevos.`
            : 'No se usa en ningún ticket. Esta acción no se puede deshacer.'
        }
        confirmLabel={inUse ? 'Desactivar' : 'Eliminar'}
        pendingLabel={inUse ? 'Desactivando…' : 'Eliminando…'}
        danger={!inUse}
        pending={remove.isPending || toggle.isPending}
        onConfirm={() => {
          if (!deleting) return;
          if (inUse) toggle.mutate(deleting, { onSuccess: () => setDeleting(null) });
          else remove.mutate(deleting);
        }}
      />
    </>
  );
}

function TagsPanel({ onEdit }: { onEdit: (tag: Tag) => void }) {
  const { can } = useSession();
  const canManage = can('catalog:manage');
  const queryClient = useQueryClient();
  const tags = useTags();
  const [deleting, setDeleting] = useState<TagWithCount | null>(null);

  const remove = useMutation({
    mutationFn: (tag: Tag) => apiFetch(`/tags/${tag.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Etiqueta eliminada');
      setDeleting(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.tags });
      void queryClient.invalidateQueries({ queryKey: queryKeys.ticketsAll });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  if (tags.isPending) return <RowsSkeleton rows={5} />;
  if (tags.isError) return <QueryError error={tags.error} onRetry={() => void tags.refetch()} />;
  if (tags.data.length === 0) {
    return (
      <NoResults
        icon={TagIcon}
        title="Todavía no hay etiquetas"
        description="Las etiquetas marcan tickets para encontrarlos rápido, por ejemplo «Urgente» o «VIP»."
      />
    );
  }

  return (
    <>
      <CardList>
        {tags.data.map((tag) => (
          <ListCard
            key={tag.id}
            onOpen={canManage ? () => onEdit(tag) : undefined}
            openLabel={`Editar ${tag.name}`}
            title={<TagPill tag={tag} />}
            meta={ticketCount(tag.ticketCount)}
            actions={
              canManage ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Eliminar ${tag.name}`}
                  onClick={() => setDeleting(tag)}
                >
                  <Trash2 />
                </Button>
              ) : null
            }
          />
        ))}
      </CardList>
      <Table hideOnMobile>
        <thead>
          <tr>
            <Th>Etiqueta</Th>
            <Th>Color</Th>
            <Th>Uso</Th>
            {canManage ? (
              <Th>
                <span className="sr-only">Acciones</span>
              </Th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {tags.data.map((tag) => (
            <Tr key={tag.id}>
              <Td>
                <TagPill tag={tag} />
              </Td>
              <Td className="font-mono text-[12.5px] text-ink-3">{tag.color}</Td>
              <Td className="text-ink-2">{ticketCount(tag.ticketCount)}</Td>
              {canManage ? (
                <Td className="text-right whitespace-nowrap">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Editar ${tag.name}`}
                    onClick={() => onEdit(tag)}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Eliminar ${tag.name}`}
                    onClick={() => setDeleting(tag)}
                  >
                    <Trash2 />
                  </Button>
                </Td>
              ) : null}
            </Tr>
          ))}
        </tbody>
      </Table>
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`¿Eliminar la etiqueta ${deleting?.name ?? ''}?`}
        description={
          deleting && deleting.ticketCount > 0
            ? `Se quita de ${ticketCount(deleting.ticketCount)}. Esta acción no se puede deshacer.`
            : 'Esta acción no se puede deshacer.'
        }
        confirmLabel="Eliminar"
        pendingLabel="Eliminando…"
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting)}
      />
    </>
  );
}
