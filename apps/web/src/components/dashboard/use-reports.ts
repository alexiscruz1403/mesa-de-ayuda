'use client';

import type {
  AgentReportRow,
  ReportOverview,
  ReportQueryInput,
  SlaReport,
  TicketsOverTimePoint,
} from '@helpdesk/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import { qs } from '@/lib/query-string';

function useReport<T>(name: string, query: ReportQueryInput, enabled = true) {
  return useQuery({
    queryKey: queryKeys.report(name, query),
    queryFn: () => apiFetch<T>(`/reports/${name}${qs({ ...query })}`),
    // Changing the range keeps the old numbers on screen instead of flashing skeletons.
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    enabled,
  });
}

export const useOverview = (query: ReportQueryInput) =>
  useReport<ReportOverview>('overview', query);
export const useTicketsOverTime = (query: ReportQueryInput, enabled: boolean) =>
  useReport<TicketsOverTimePoint[]>('tickets-over-time', query, enabled);
export const useAgentsReport = (query: ReportQueryInput, enabled: boolean) =>
  useReport<AgentReportRow[]>('agents', query, enabled);
export const useSlaReport = (query: ReportQueryInput, enabled: boolean) =>
  useReport<SlaReport>('sla', query, enabled);
