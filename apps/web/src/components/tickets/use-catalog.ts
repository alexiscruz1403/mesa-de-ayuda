'use client';

import type { Category, Team, TagWithCount } from '@helpdesk/shared';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

/** Catalog lists used by filters and forms. They change rarely: cache them for a while. */
const staleTime = 5 * 60 * 1000;

export function useCategories(enabled = true) {
  return useQuery({
    queryKey: queryKeys.categories,
    queryFn: () => apiFetch<Category[]>('/categories'),
    staleTime,
    enabled,
  });
}

export function useTags(enabled = true) {
  return useQuery({
    queryKey: queryKeys.tags,
    queryFn: () => apiFetch<TagWithCount[]>('/tags'),
    staleTime,
    enabled,
  });
}

/** Teams with their members: also the source of assignee options. */
export function useTeams(enabled = true) {
  return useQuery({
    queryKey: queryKeys.teams,
    queryFn: () => apiFetch<Team[]>('/teams'),
    staleTime,
    enabled,
  });
}
