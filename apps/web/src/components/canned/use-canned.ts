'use client';

import type { CannedResponse } from '@helpdesk/shared';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

export const cannedQuery = queryOptions({
  queryKey: queryKeys.cannedResponses,
  queryFn: () => apiFetch<CannedResponse[]>('/canned-responses'),
  staleTime: 60_000,
});

/** Shared responses first, then the caller's own (RF-23). */
export function useCannedResponses(enabled = true) {
  return useQuery({ ...cannedQuery, enabled });
}

/** Sample values for the editor preview. */
export const previewContext = (agentName: string) => ({
  customer: {
    fullName: 'María González',
    email: 'maria.gonzalez@example.com',
    company: { name: 'Acme S.A.' },
  },
  ticket: { number: 1042, subject: 'No puedo descargar la factura de marzo' },
  agent: { fullName: agentName },
});
