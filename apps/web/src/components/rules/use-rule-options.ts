'use client';

import {
  type Department,
  type RuleActionType,
  type RuleField,
  ticketChannels,
  ticketPriorities,
} from '@helpdesk/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useCompanyOptions } from '@/components/customers/use-companies';
import { useCategories, useTags, useTeams } from '@/components/tickets/use-catalog';
import { apiFetch } from '@/lib/api-client';
import { channelLabels, priorityLabels } from '@/lib/labels';
import { queryKeys } from '@/lib/query-keys';

export type Option = { value: string; label: string };

/** Values a rule can point to, keyed by condition field and by action type. */
export function useRuleOptions() {
  const categories = useCategories();
  const tags = useTags();
  const teams = useTeams();
  const companies = useCompanyOptions();
  const departments = useQuery({
    queryKey: queryKeys.departments,
    queryFn: () => apiFetch<Department[]>('/departments'),
  });

  return useMemo(() => {
    const priorities = [...ticketPriorities]
      .reverse()
      .map((p) => ({ value: p, label: priorityLabels[p] }));
    const agents = new Map<string, Option>();
    for (const team of teams.data ?? []) {
      for (const m of team.members) {
        if (m.isActive) agents.set(m.userId, { value: m.userId, label: m.fullName });
      }
    }
    const field: Record<Exclude<RuleField, 'subject'>, Option[]> = {
      priority: priorities,
      channel: ticketChannels.map((c) => ({ value: c, label: channelLabels[c] })),
      category: (categories.data ?? []).map((c) => ({ value: c.id, label: c.name })),
      department: (departments.data ?? []).map((d) => ({ value: d.id, label: d.name })),
      company: (companies.data ?? []).map((c) => ({ value: c.id, label: c.name })),
    };
    const action: Record<RuleActionType, Option[]> = {
      set_team: (teams.data ?? []).map((t) => ({
        value: t.id,
        label: `${t.name} (${t.departmentName})`,
      })),
      set_assignee: [...agents.values()].sort((a, b) => a.label.localeCompare(b.label)),
      set_priority: priorities,
      add_tag: (tags.data ?? []).map((t) => ({ value: t.id, label: t.name })),
    };
    /** Name of any id or value, for summaries. */
    const names = new Map<string, string>();
    for (const list of [...Object.values(field), ...Object.values(action)]) {
      for (const o of list) names.set(o.value, o.label);
    }
    for (const team of teams.data ?? []) names.set(team.id, team.name);
    return { field, action, names };
  }, [categories.data, tags.data, teams.data, companies.data, departments.data]);
}
