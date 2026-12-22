'use client';

import { type ReportMetrics, type ReportQueryInput, shiftDay } from '@helpdesk/shared';
import { useState } from 'react';
import { Segmented } from '@/components/auth/segmented';
import { PageHeader } from '@/components/page-header';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { queryKeys } from '@/lib/query-keys';
import { NotSaved, QueryError } from '@/components/query-state';
import { FilterSelect } from '@/components/search-input';
import { useTeams } from '@/components/tickets/use-catalog';
import { useSession } from '@/lib/auth/auth-provider';
import { AgentsTable } from './agents-table';
import { BacklogBar } from './backlog-bar';
import { CreatedResolvedChart } from './created-resolved-chart';
import {
  type Better,
  compare,
  formatCount,
  formatDuration,
  formatRate,
  formatScore,
  localToday,
  type MetricKind,
} from './format';
import { KpiCard, KpiSkeleton } from './kpi-card';
import { Panel } from './panel';
import { SlaBreakdown } from './sla-breakdown';
import { ExportButton } from './export-button';
import { useAgentsReport, useOverview, useSlaReport, useTicketsOverTime } from './use-reports';

const presets = [
  { value: '7', label: '7 días' },
  { value: '14', label: '14 días' },
  { value: '30', label: '30 días' },
  { value: '90', label: '90 días' },
] as const;
type Preset = (typeof presets)[number]['value'];

const kpis: {
  key: keyof ReportMetrics;
  label: string;
  kind: MetricKind;
  better: Better;
}[] = [
  { key: 'created', label: 'Creados', kind: 'count', better: 'neutral' },
  { key: 'resolved', label: 'Resueltos', kind: 'count', better: 'up' },
  {
    key: 'avgFirstResponseMinutes',
    label: '1.ª respuesta media',
    kind: 'duration',
    better: 'down',
  },
  { key: 'avgResolutionMinutes', label: 'Resolución media', kind: 'duration', better: 'down' },
  { key: 'slaCompliance', label: 'Cumplimiento SLA', kind: 'rate', better: 'up' },
  { key: 'csatAverage', label: 'CSAT', kind: 'score', better: 'up' },
];

function formatKpi(value: number | null, kind: MetricKind) {
  if (kind === 'count') return formatCount(value ?? 0);
  if (kind === 'duration') return formatDuration(value);
  if (kind === 'score') return formatScore(value);
  return formatRate(value);
}

const csatHint = (responses: number) =>
  responses === 0
    ? 'Sin respuestas'
    : responses === 1
      ? '1 respuesta'
      : `${formatCount(responses)} respuestas`;

/**
 * Performance dashboard (RF-45, RF-46, DESIGN §6.9). Supervisors and admins see the whole
 * operation, filterable by team; agents see their own KPIs and backlog.
 */
export function DashboardScreen() {
  const { can } = useSession();
  const global = can('reports:read:any');
  const [preset, setPreset] = useState<Preset>('14');
  const [teamId, setTeamId] = useState('');
  const teams = useTeams(global);

  const days = Number(preset);
  const to = localToday();
  const query: ReportQueryInput = {
    from: shiftDay(to, -(days - 1)),
    to,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...(global && teamId ? { teamId } : {}),
  };
  const overview = useOverview(query);
  const series = useTicketsOverTime(query, global);
  const agents = useAgentsReport(query, global);
  const sla = useSlaReport(query, global);

  // Reports are never kept on the device: without a connection there is nothing to show.
  if (overview.isPending && overview.isPaused) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Dashboard" />
        <section className="rounded-lg bg-surface shadow-ring">
          <NotSaved />
        </section>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Dashboard"
        refresh={[queryKeys.reportsAll, queryKeys.teams]}
        actionsClassName="max-sm:w-full max-sm:flex-col max-sm:items-stretch"
        actions={
          <>
            {global && (
              <FilterSelect
                aria-label="Equipo"
                active={!!teamId}
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
              >
                <option value="">Todos los equipos</option>
                {teams.data?.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} · {t.departmentName}
                  </option>
                ))}
              </FilterSelect>
            )}
            <div className="w-[300px] whitespace-nowrap max-sm:w-full">
              <Segmented
                label="Período"
                value={preset}
                options={[...presets]}
                onChange={setPreset}
              />
            </div>
            {can('reports:export') && <ExportButton query={query} />}
          </>
        }
      />
      {!global && (
        <p className="-mt-2 text-[13px] text-ink-2">
          Tus métricas: los tickets que tenés asignados.
        </p>
      )}

      {overview.isError ? (
        <section className="rounded-lg bg-surface shadow-ring">
          <QueryError error={overview.error} onRetry={() => void overview.refetch()} />
        </section>
      ) : (
        <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-1 min-[1180px]:grid-cols-6">
          {overview.data
            ? kpis.map((kpi) => (
                <KpiCard
                  key={kpi.key}
                  label={kpi.label}
                  value={formatKpi(overview.data.current[kpi.key], kpi.kind)}
                  delta={compare(
                    overview.data.current[kpi.key],
                    overview.data.previous[kpi.key],
                    kpi.kind,
                    kpi.better,
                  )}
                  days={overview.data.days}
                  {...(kpi.key === 'csatAverage' && {
                    hint: csatHint(overview.data.current.csatResponses),
                  })}
                />
              ))
            : kpis.map((kpi) => <KpiSkeleton key={kpi.key} />)}
        </div>
      )}

      <div className="grid grid-cols-3 gap-3 max-[1180px]:grid-cols-1">
        {global && (
          <Panel
            title="Creados vs. resueltos"
            note="Por día"
            className="col-span-2 max-[1180px]:col-span-1"
          >
            {series.isError ? (
              <QueryError error={series.error} onRetry={() => void series.refetch()} />
            ) : series.data ? (
              <CreatedResolvedChart points={series.data} />
            ) : (
              <SkeletonGroup className="px-4 pb-4">
                <Skeleton className="h-[284px] w-full" />
              </SkeletonGroup>
            )}
          </Panel>
        )}
        <Panel title="Backlog por estado" note="Ahora">
          {overview.data ? (
            <BacklogBar backlog={overview.data.backlog} />
          ) : (
            <SkeletonGroup className="flex flex-col gap-3 px-4 pb-4">
              <Skeleton className="h-7 w-28" />
              <Skeleton className="h-2.5 w-full" />
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-4 w-full" />
              ))}
            </SkeletonGroup>
          )}
        </Panel>
      </div>

      {global && (
        <div className="grid grid-cols-3 gap-3 max-[1180px]:grid-cols-1">
          <Panel
            title="Ranking de agentes"
            note="Tickets creados en el período"
            className="col-span-2 overflow-hidden max-[1180px]:col-span-1"
          >
            {agents.isError ? (
              <QueryError error={agents.error} onRetry={() => void agents.refetch()} />
            ) : agents.data ? (
              <AgentsTable rows={agents.data} />
            ) : (
              <SkeletonGroup className="flex flex-col gap-3 px-4 pb-4">
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className="h-8 w-full" />
                ))}
              </SkeletonGroup>
            )}
          </Panel>
          <Panel title="Cumplimiento SLA" note="Por prioridad">
            {sla.isError ? (
              <QueryError error={sla.error} onRetry={() => void sla.refetch()} />
            ) : sla.data ? (
              <SlaBreakdown report={sla.data} />
            ) : (
              <SkeletonGroup className="flex flex-col gap-4 px-4 pb-4">
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </SkeletonGroup>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
