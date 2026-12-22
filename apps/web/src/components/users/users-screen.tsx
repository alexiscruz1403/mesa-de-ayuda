'use client';

import { type Page, type StaffRole, type User, staffRoles } from '@helpdesk/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { NoResults, NotSaved, QueryError } from '@/components/query-state';
import { RowsSkeleton } from '@/components/skeletons';
import { FilterSelect, SearchInput } from '@/components/search-input';
import { initials } from '@/components/shell/account-menu';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardList, ListCard } from '@/components/ui/card-list';
import { Table, TableFooter, Td, Th, Tr } from '@/components/ui/table';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth/auth-provider';
import { errorMessage } from '@/lib/errors';
import { roleLabels } from '@/lib/labels';
import { qs } from '@/lib/query-string';
import { queryKeys } from '@/lib/query-keys';
import { useDebounced } from '@/lib/use-debounced';
import { EditUserDialog } from './edit-user-dialog';
import { InviteUserDialog } from './invite-user-dialog';

type StatusFilter = 'true' | 'false' | '';

/** RF-51: staff users. Admins manage them; supervisors only read. */
export function UsersScreen() {
  const { can, user: me } = useSession();
  const canManage = can('users:manage');
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<StaffRole | ''>('');
  const [status, setStatus] = useState<StatusFilter>('true');
  const q = useDebounced(search.trim());
  const filters = { q, role, isActive: status };

  const query = useInfiniteQuery({
    queryKey: queryKeys.users(filters),
    queryFn: ({ pageParam }) =>
      apiFetch<Page<User>>(`/users${qs({ ...filters, limit: 25, cursor: pageParam })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const users = query.data?.pages.flatMap((p) => p.data) ?? [];

  const [inviteOpen, setInviteOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [toggling, setToggling] = useState<User | null>(null);

  const toggleActive = useMutation({
    mutationFn: (target: User) =>
      target.isActive
        ? apiFetch<User>(`/users/${target.id}`, { method: 'DELETE' })
        : apiFetch<User>(`/users/${target.id}`, { method: 'PATCH', json: { isActive: true } }),
    onSuccess: (updated) => {
      toast.success(
        updated.isActive
          ? `${updated.fullName} está activo de nuevo`
          : `${updated.fullName} quedó desactivado`,
      );
      setToggling(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.usersAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.teams });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const filtered = Boolean(q || role || status !== 'true');

  return (
    <>
      <PageHeader
        title="Usuarios"
        refresh={[queryKeys.usersAll]}
        actions={
          canManage ? (
            <Button onClick={() => setInviteOpen(true)}>
              <UserPlus aria-hidden />
              Invitar usuario
            </Button>
          ) : null
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput
          placeholder="Buscar por nombre o email"
          aria-label="Buscar usuarios"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <FilterSelect
          aria-label="Rol"
          value={role}
          active={role !== ''}
          onChange={(e) => setRole(e.target.value as StaffRole | '')}
        >
          <option value="">Todos los roles</option>
          {staffRoles.map((r) => (
            <option key={r} value={r}>
              {roleLabels[r]}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          aria-label="Estado"
          value={status}
          active={status !== 'true'}
          onChange={(e) => setStatus(e.target.value as StatusFilter)}
        >
          <option value="true">Activos</option>
          <option value="false">Desactivados</option>
          <option value="">Todos</option>
        </FilterSelect>
      </div>

      <section className="overflow-hidden rounded-lg bg-surface shadow-ring">
        {query.isPending && query.isPaused ? (
          <NotSaved />
        ) : query.isPending ? (
          <RowsSkeleton />
        ) : query.isError ? (
          <QueryError error={query.error} onRetry={() => void query.refetch()} />
        ) : users.length === 0 ? (
          <NoResults
            icon={Users}
            title={filtered ? 'Ningún usuario coincide con los filtros' : 'Todavía no hay usuarios'}
            description={filtered ? 'Probá con otra búsqueda o quitá los filtros.' : undefined}
          />
        ) : (
          <>
            <CardList>
              {users.map((user) => (
                <ListCard
                  key={user.id}
                  onOpen={canManage ? () => setEditing(user) : undefined}
                  openLabel={`Editar a ${user.fullName}`}
                  leading={
                    <span
                      aria-hidden
                      className="grid size-8 place-items-center rounded-full bg-surface-3 text-[11px] font-semibold text-ink-2"
                    >
                      {initials(user.fullName)}
                    </span>
                  }
                  title={
                    <>
                      {user.fullName}
                      {user.id === me?.id ? (
                        <span className="font-normal text-ink-3"> (vos)</span>
                      ) : null}
                    </>
                  }
                  meta={
                    <>
                      <span className="block truncate">{user.email}</span>
                      <span className="block">
                        {user.teams.length === 0
                          ? 'Sin equipo'
                          : user.teams
                              .map((t) => (t.isLead ? `${t.name} (líder)` : t.name))
                              .join(', ')}
                      </span>
                    </>
                  }
                  badges={
                    <>
                      <span className="text-[12.5px] text-ink-2">{roleLabels[user.role]}</span>
                      <Badge tone={user.isActive ? 'ok' : 'neutral'}>
                        {user.isActive ? 'Activo' : 'Desactivado'}
                      </Badge>
                    </>
                  }
                  actions={
                    canManage && user.id !== me?.id ? (
                      <Button variant="ghost" size="sm" onClick={() => setToggling(user)}>
                        {user.isActive ? 'Desactivar' : 'Reactivar'}
                      </Button>
                    ) : null
                  }
                />
              ))}
            </CardList>
            <Table hideOnMobile>
              <thead>
                <tr>
                  <Th>Nombre</Th>
                  <Th>Rol</Th>
                  <Th className="max-md:hidden">Equipos</Th>
                  <Th className="max-sm:hidden">Límite</Th>
                  <Th>Estado</Th>
                  {canManage ? (
                    <Th className="w-0">
                      <span className="sr-only">Acciones</span>
                    </Th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <Tr key={user.id} className="hover:bg-hover">
                    <Td>
                      <div className="flex items-center gap-2.5">
                        <span
                          aria-hidden
                          className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-3 text-[11px] font-semibold text-ink-2"
                        >
                          {initials(user.fullName)}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-medium">
                            {user.fullName}
                            {user.id === me?.id ? (
                              <span className="font-normal text-ink-3"> (vos)</span>
                            ) : null}
                          </span>
                          <span className="block truncate text-[12.5px] text-ink-3">
                            {user.email}
                          </span>
                        </span>
                      </div>
                    </Td>
                    <Td className="text-ink-2">{roleLabels[user.role]}</Td>
                    <Td className="max-md:hidden">
                      {user.teams.length === 0 ? (
                        <span className="text-ink-3">Sin equipo</span>
                      ) : (
                        <span className="text-ink-2">
                          {user.teams
                            .map((t) => (t.isLead ? `${t.name} (líder)` : t.name))
                            .join(', ')}
                        </span>
                      )}
                    </Td>
                    <Td className="text-ink-2 max-sm:hidden">{user.maxActiveTickets}</Td>
                    <Td>
                      <Badge tone={user.isActive ? 'ok' : 'neutral'}>
                        {user.isActive ? 'Activo' : 'Desactivado'}
                      </Badge>
                    </Td>
                    {canManage ? (
                      <Td>
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Editar a ${user.fullName}`}
                            onClick={() => setEditing(user)}
                          >
                            <Pencil />
                          </Button>
                          {user.id !== me?.id ? (
                            <Button variant="ghost" size="sm" onClick={() => setToggling(user)}>
                              {user.isActive ? 'Desactivar' : 'Reactivar'}
                            </Button>
                          ) : null}
                        </div>
                      </Td>
                    ) : null}
                  </Tr>
                ))}
              </tbody>
            </Table>
            <TableFooter>
              <span>
                {users.length} {users.length === 1 ? 'usuario' : 'usuarios'} · ordenados por nombre
              </span>
              {query.hasNextPage ? (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={query.isFetchingNextPage}
                  onClick={() => void query.fetchNextPage()}
                >
                  {query.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
                </Button>
              ) : null}
            </TableFooter>
          </>
        )}
      </section>

      {canManage ? (
        <>
          <InviteUserDialog open={inviteOpen} onOpenChange={setInviteOpen} />
          <EditUserDialog user={editing} onClose={() => setEditing(null)} />
          <ConfirmDialog
            open={toggling !== null}
            onOpenChange={(open) => !open && setToggling(null)}
            title={
              toggling?.isActive
                ? `¿Desactivar a ${toggling.fullName}?`
                : `¿Reactivar a ${toggling?.fullName ?? ''}?`
            }
            description={
              toggling?.isActive
                ? 'No va a poder iniciar sesión y se cierran sus sesiones abiertas. Podés reactivarlo cuando quieras.'
                : 'Va a poder iniciar sesión de nuevo con su contraseña.'
            }
            confirmLabel={toggling?.isActive ? 'Desactivar' : 'Reactivar'}
            pendingLabel={toggling?.isActive ? 'Desactivando…' : 'Reactivando…'}
            danger={toggling?.isActive ?? true}
            pending={toggleActive.isPending}
            onConfirm={() => toggling && toggleActive.mutate(toggling)}
          />
        </>
      ) : null}
    </>
  );
}
