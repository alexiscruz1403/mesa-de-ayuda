'use client';

import type { AssignmentRule, RuleAction, RuleCondition } from '@helpdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, Workflow } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { NoResults, NotSaved, QueryError } from '@/components/query-state';
import { RowsSkeleton } from '@/components/skeletons';
import { Button } from '@/components/ui/button';
import { CardList, ListCard } from '@/components/ui/card-list';
import { apiFetch } from '@/lib/api-client';
import { errorMessage } from '@/lib/errors';
import { ruleActionLabels, ruleFieldLabels, ruleOpLabels } from '@/lib/labels';
import { queryKeys } from '@/lib/query-keys';
import { cn } from '@/lib/utils';
import { RuleDialog } from './rule-dialog';
import { RuleTester } from './rule-tester';
import { useRuleOptions } from './use-rule-options';

/** RF-38, RF-39: ordered assignment rules, with a simulator to try them. */
export function RulesScreen() {
  const queryClient = useQueryClient();
  const rules = useQuery({
    queryKey: queryKeys.assignmentRules,
    queryFn: () => apiFetch<AssignmentRule[]>('/assignment-rules'),
  });
  const [dialog, setDialog] = useState<{ rule: AssignmentRule | null } | null>(null);
  const [deleting, setDeleting] = useState<AssignmentRule | null>(null);
  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: queryKeys.assignmentRules });

  const reorder = useMutation({
    mutationFn: (ids: string[]) =>
      apiFetch<AssignmentRule[]>('/assignment-rules/order', { method: 'PUT', json: { ids } }),
    onMutate: async (ids) => {
      // Moves at once; the server answer confirms it.
      await queryClient.cancelQueries({ queryKey: queryKeys.assignmentRules });
      const before = queryClient.getQueryData<AssignmentRule[]>(queryKeys.assignmentRules);
      if (before) {
        const byId = new Map(before.map((r) => [r.id, r]));
        queryClient.setQueryData(
          queryKeys.assignmentRules,
          ids.map((id, i) => ({ ...byId.get(id)!, position: i + 1 })),
        );
      }
      return { before };
    },
    onError: (error, _ids, context) => {
      if (context?.before) queryClient.setQueryData(queryKeys.assignmentRules, context.before);
      toast.error(errorMessage(error));
    },
    onSettled: invalidate,
  });
  const toggle = useMutation({
    mutationFn: (rule: AssignmentRule) =>
      apiFetch<AssignmentRule>(`/assignment-rules/${rule.id}`, {
        method: 'PATCH',
        json: { isActive: !rule.isActive },
      }),
    onSuccess: (saved) => {
      toast.success(saved.isActive ? `Activaste ${saved.name}` : `Desactivaste ${saved.name}`);
      invalidate();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const remove = useMutation({
    mutationFn: (rule: AssignmentRule) =>
      apiFetch(`/assignment-rules/${rule.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Regla eliminada');
      setDeleting(null);
      invalidate();
    },
    onError: (error) => {
      setDeleting(null);
      toast.error(errorMessage(error));
    },
  });

  const move = (index: number, delta: -1 | 1) => {
    if (!rules.data) return;
    const ids = rules.data.map((r) => r.id);
    const [id] = ids.splice(index, 1);
    ids.splice(index + delta, 0, id!);
    reorder.mutate(ids);
  };

  const itemProps = (rule: AssignmentRule, i: number): RuleItemProps => ({
    rule,
    index: i,
    last: i === (rules.data?.length ?? 0) - 1,
    busy: reorder.isPending,
    toggling: toggle.isPending && toggle.variables?.id === rule.id,
    onMove: (delta) => move(i, delta),
    onToggle: () => toggle.mutate(rule),
    onEdit: () => setDialog({ rule }),
    onDelete: () => setDeleting(rule),
  });

  return (
    <>
      <PageHeader
        title="Reglas de asignación"
        refresh={[queryKeys.assignmentRules]}
        actions={
          <Button onClick={() => setDialog({ rule: null })}>
            <Plus aria-hidden />
            Nueva regla
          </Button>
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="rounded-lg bg-surface shadow-ring">
          <p className="px-4 pt-3 pb-2 text-[12.5px] text-ink-3">
            Al crear un ticket se prueban las reglas activas de arriba hacia abajo. Si nada asigna
            un agente, el equipo lo reparte según su estrategia entre los agentes conectados.
          </p>
          {rules.isPending && rules.isPaused ? (
            <NotSaved />
          ) : rules.isPending ? (
            <RowsSkeleton rows={4} columns={2} rowHeight={90} />
          ) : rules.isError ? (
            <QueryError error={rules.error} onRetry={() => void rules.refetch()} />
          ) : rules.data.length === 0 ? (
            <NoResults
              icon={Workflow}
              title="Todavía no hay reglas"
              description="Las reglas mandan cada ticket al equipo correcto según su asunto, prioridad, canal o cliente."
            />
          ) : (
            <>
              <CardList>
                {rules.data.map((rule, i) => (
                  <RuleCard key={rule.id} {...itemProps(rule, i)} />
                ))}
              </CardList>
              <ol className="max-sm:hidden">
                {rules.data.map((rule, i) => (
                  <RuleRow key={rule.id} {...itemProps(rule, i)} />
                ))}
              </ol>
            </>
          )}
        </section>
        <RuleTester />
      </div>

      <RuleDialog
        open={!!dialog}
        rule={dialog?.rule ?? null}
        onOpenChange={(open) => !open && setDialog(null)}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`¿Eliminar la regla ${deleting?.name ?? ''}?`}
        description="Los tickets ya creados no cambian. Esta acción no se puede deshacer."
        confirmLabel="Eliminar"
        pendingLabel="Eliminando…"
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting)}
      />
    </>
  );
}

type RuleItemProps = {
  rule: AssignmentRule;
  index: number;
  last: boolean;
  busy: boolean;
  toggling: boolean;
  onMove: (delta: -1 | 1) => void;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

/** «Si todas: Asunto contiene …» and «Entonces: …», shared by the row and the card. */
function useRuleSummary(rule: AssignmentRule) {
  const { names } = useRuleOptions();
  const name = (value: string) => names.get(value) ?? value;
  const condition = (c: RuleCondition) => {
    const value = Array.isArray(c.value) ? c.value.map(name).join(', ') : name(c.value);
    return `${ruleFieldLabels[c.field]} ${ruleOpLabels[c.op]} «${value}»`;
  };
  const action = (a: RuleAction) => `${ruleActionLabels[a.type]} ${name(a.value)}`;
  return (
    <>
      <p className="mt-1 text-[13px] text-ink-2">
        <span className="text-ink-3">Si {rule.matchMode === 'all' ? 'todas' : 'alguna'}: </span>
        {rule.conditions.map(condition).join(rule.matchMode === 'all' ? ' y ' : ' o ')}
      </p>
      <p className="mt-0.5 text-[13px] text-ink-2">
        <span className="text-ink-3">Entonces: </span>
        {rule.actions.map(action).join(' · ')}
      </p>
    </>
  );
}

/** `card`: on its own line, so no leading «·». */
function RuleTags({ rule, card = false }: { rule: AssignmentRule; card?: boolean }) {
  return (
    <>
      {!rule.isActive ? (
        <span className="inline-flex h-[20px] items-center rounded-full bg-surface-3 px-2 text-[11.5px] font-medium text-ink-3">
          Inactiva
        </span>
      ) : null}
      {rule.stopProcessing ? (
        <span className="text-[12px] font-normal text-ink-3">
          {card ? 'Detiene las siguientes' : '· detiene las siguientes'}
        </span>
      ) : null}
    </>
  );
}

/** Up, down and on/off: the same buttons in the row and in the card. */
function RuleButtons({ rule, index, last, busy, toggling, onMove, onToggle }: RuleItemProps) {
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Subir ${rule.name}`}
        disabled={index === 0 || busy}
        onClick={() => onMove(-1)}
      >
        <ArrowUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Bajar ${rule.name}`}
        disabled={last || busy}
        onClick={() => onMove(1)}
      >
        <ArrowDown />
      </Button>
      <Button variant="ghost" size="sm" disabled={toggling} onClick={onToggle}>
        {rule.isActive ? 'Desactivar' : 'Activar'}
      </Button>
    </>
  );
}

function RuleRow(props: RuleItemProps) {
  const { rule, index, onEdit, onDelete } = props;
  const summary = useRuleSummary(rule);
  return (
    <li
      className={cn(
        'flex gap-3 px-4 py-3 shadow-[0_-1px_0_var(--line)]',
        !rule.isActive && 'text-ink-3',
      )}
    >
      <span className="mt-0.5 w-5 shrink-0 text-right font-mono text-[12.5px] text-ink-3">
        {index + 1}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-[14px] font-medium">
          {rule.name}
          <RuleTags rule={rule} />
        </p>
        {summary}
      </div>
      <div className="flex shrink-0 items-start">
        <RuleButtons {...props} />
        <Button variant="ghost" size="icon-sm" aria-label={`Editar ${rule.name}`} onClick={onEdit}>
          <Pencil />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Eliminar ${rule.name}`}
          onClick={onDelete}
        >
          <Trash2 />
        </Button>
      </div>
    </li>
  );
}

/** Mobile: the rule as a card; tapping it opens the builder. */
function RuleCard(props: RuleItemProps) {
  const { rule, index, onEdit, onDelete } = props;
  const summary = useRuleSummary(rule);
  return (
    <ListCard
      onOpen={onEdit}
      openLabel={`Editar ${rule.name}`}
      muted={!rule.isActive}
      leading={<span className="mt-0.5 block font-mono text-[12.5px] text-ink-3">{index + 1}</span>}
      title={rule.name}
      meta={summary}
      badges={rule.isActive && !rule.stopProcessing ? null : <RuleTags rule={rule} card />}
      actions={
        <>
          <RuleButtons {...props} />
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Eliminar ${rule.name}`}
            onClick={onDelete}
          >
            <Trash2 />
          </Button>
        </>
      }
    />
  );
}
