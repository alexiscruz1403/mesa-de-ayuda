'use client';

import type { Category, Team, TagWithCount } from '@helpdesk/shared';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

/** Catalog lists used by filters and forms. They change rarely: cache them for a while. */
const staleTime = 5 * 60 * 1000;

export const categoriesQuery = queryOptions({
  queryKey: queryKeys.categories,
  queryFn: () => apiFetch<Category[]>('/categories'),
  staleTime,
});
export const tagsQuery = queryOptions({
  queryKey: queryKeys.tags,
  queryFn: () => apiFetch<TagWithCount[]>('/tags'),
  staleTime,
});
export const teamsQuery = queryOptions({
  queryKey: queryKeys.teams,
  queryFn: () => apiFetch<Team[]>('/teams'),
  staleTime,
});

export function useCategories(enabled = true) {
  return useQuery({ ...categoriesQuery, enabled });
}

export function useTags(enabled = true) {
  return useQuery({ ...tagsQuery, enabled });
}

/** Teams with their members: also the source of assignee options. */
export function useTeams(enabled = true) {
  return useQuery({ ...teamsQuery, enabled });
}
