import type { AgentReportRow } from '@helpdesk/shared';
import { Users } from 'lucide-react';
import { NoResults } from '@/components/query-state';
import { CardList, ListCard } from '@/components/ui/card-list';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { formatCount, formatDuration, formatRate, formatScore, rateTone } from './format';
import { toneText } from './sla-breakdown';

function SlaValue({ rate }: { rate: number | null }) {
  return (
    <span className={cn('tabular-nums', toneText[rateTone(rate) ?? 'none'])}>
      {formatRate(rate)}
    </span>
  );
}

/** Agent ranking (RF-46): resolved first, then the rest of their numbers and current load. */
export function AgentsTable({ rows }: { rows: AgentReportRow[] }) {
  if (!rows.length) {
    return <NoResults icon={Users} title="Sin agentes en este equipo" />;
  }
  return (
    <>
      <Table hideOnMobile>
        <thead>
          <tr>
            <Th>Agente</Th>
            <Th className="text-right">Asignados</Th>
            <Th className="text-right">Resueltos</Th>
            <Th className="text-right">1.ª respuesta</Th>
            <Th className="text-right">Resolución</Th>
            <Th className="text-right">SLA</Th>
            <Th className="text-right">CSAT</Th>
            <Th className="text-right">Activos</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Tr key={row.userId}>
              <Td className="max-w-48 truncate font-medium">{row.fullName}</Td>
              <Td className="text-right tabular-nums">{formatCount(row.assigned)}</Td>
              <Td className="text-right tabular-nums">{formatCount(row.resolved)}</Td>
              <Td className="text-right whitespace-nowrap text-ink-2">
                {formatDuration(row.avgFirstResponseMinutes)}
              </Td>
              <Td className="text-right whitespace-nowrap text-ink-2">
                {formatDuration(row.avgResolutionMinutes)}
              </Td>
              <Td className="text-right">
                <SlaValue rate={row.slaCompliance} />
              </Td>
              <Td className="text-right whitespace-nowrap text-ink-2 tabular-nums">
                {row.csatAverage === null ? '—' : formatScore(row.csatAverage).replace(' / 5', '')}
              </Td>
              <Td className="text-right tabular-nums">{formatCount(row.openLoad)}</Td>
            </Tr>
          ))}
        </tbody>
      </Table>
      <CardList>
        {rows.map((row) => (
          <ListCard
            key={row.userId}
            title={row.fullName}
            meta={
              <>
                {formatCount(row.resolved)} resueltos de {formatCount(row.assigned)} asignados ·{' '}
                {formatCount(row.openLoad)} activos
                <br />
                1.ª respuesta {formatDuration(row.avgFirstResponseMinutes)} · resolución{' '}
                {formatDuration(row.avgResolutionMinutes)}
              </>
            }
            badges={
              <span className="text-[12.5px]">
                SLA <SlaValue rate={row.slaCompliance} />
                {row.csatAverage !== null ? (
                  <span className="text-ink-2"> · CSAT {formatScore(row.csatAverage)}</span>
                ) : null}
              </span>
            }
          />
        ))}
      </CardList>
    </>
  );
}
