'use client';

import type { CannedResponse } from '@helpdesk/shared';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

/** Shared responses first, then the caller's own (RF-23). */
export function useCannedResponses(enabled = true) {
  return useQuery({
    queryKey: queryKeys.cannedResponses,
    queryFn: () => apiFetch<CannedResponse[]>('/canned-responses'),
    staleTime: 60_000,
    enabled,
  });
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
