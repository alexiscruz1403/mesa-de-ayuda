import type { Company, Page } from '@helpdesk/shared';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

/** Companies for the select of the customer forms (first 100 by name). */
export function useCompanyOptions() {
  return useQuery({
    queryKey: queryKeys.companies({ limit: 100 }),
    queryFn: () => apiFetch<Page<Company>>('/companies?limit=100'),
    select: (page) => page.data,
  });
}
