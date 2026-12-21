'use client';

import type { TicketsOverTimePoint } from '@helpdesk/shared';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  type TooltipValueType,
  XAxis,
  YAxis,
} from 'recharts';
import { SLA_GOAL, formatCount, formatDay, formatRate, rollingRate } from './format';

/** Over a month of days, the SLA line is a 7-day rolling rate. */
const ROLLING_FROM = 31;
const ROLLING_DAYS = 7;

const axis = { fontSize: 11.5, fill: 'var(--ink-3)' } as const;

function ChartTooltip({
  active,
  payload,
  label,
}: TooltipContentProps<TooltipValueType, string | number>) {
  if (!active || !payload?.length) return null;
  const point = payload[0]!.payload as TicketsOverTimePoint & {
    sla: number | null;
    rolling: boolean;
  };
  return (
    <div className="min-w-40 rounded-[10px] bg-surface-pop px-3 py-2.5 text-[12.5px] shadow-pop">
      <p className="mb-1.5 font-medium">{formatDay(String(label))}</p>
      <Row color="var(--accent)" label="Creados" value={formatCount(point.created)} />
      <Row color="var(--chart-2)" label="Resueltos" value={formatCount(point.resolved)} />
      <Row
        color="var(--ok)"
        label={point.rolling ? `SLA (${ROLLING_DAYS} días)` : 'SLA cumplido'}
        value={formatRate(point.sla === null ? null : point.sla / 100)}
        line
      />
    </div>
  );
}

function Row({
  color,
  label,
  value,
  line,
}: {
  color: string;
  label: string;
  value: string;
  line?: boolean;
}) {
  return (
    <p className="flex items-center gap-2 py-0.5">
      <span
        aria-hidden
        className={line ? 'h-0.5 w-2.5 rounded-full' : 'size-2.5 rounded-[3px]'}
        style={{ background: color }}
      />
      <span className="flex-1 text-ink-2">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </p>
  );
}

/**
 * Created vs resolved per day (bars: --accent and --chart-2) with the SLA compliance of the tickets
 * created that day on the right axis and the goal dashed.
 */
export function CreatedResolvedChart({ points }: { points: TicketsOverTimePoint[] }) {
  const dense = points.length > ROLLING_FROM;
  const rates = rollingRate(points, dense ? ROLLING_DAYS : 1);
  const data = points.map((p, i) => ({
    ...p,
    sla: rates[i] === null ? null : rates[i]! * 100,
    rolling: dense,
  }));
  return (
    <div className="px-2 pb-3">
      <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 px-2 text-[12px] text-ink-2">
        <Legend color="var(--accent)">Creados</Legend>
        <Legend color="var(--chart-2)">Resueltos</Legend>
        <Legend color="var(--ok)" line>
          {dense ? `SLA cumplido (${ROLLING_DAYS} días)` : 'SLA cumplido'}
        </Legend>
        <Legend color="var(--ink-3)" line dashed>
          Meta {Math.round(SLA_GOAL * 100)} %
        </Legend>
      </ul>
      <div className="h-[260px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 6, right: 4, bottom: 0, left: -12 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis
              dataKey="date"
              tickFormatter={formatDay}
              tick={axis}
              tickLine={false}
              axisLine={{ stroke: 'var(--line-2)' }}
              minTickGap={18}
            />
            <YAxis
              yAxisId="count"
              allowDecimals={false}
              tick={axis}
              tickLine={false}
              axisLine={false}
              width={40}
            />
            <YAxis
              yAxisId="rate"
              orientation="right"
              domain={[0, 100]}
              tickFormatter={(v: number) => `${v} %`}
              tick={axis}
              tickLine={false}
              axisLine={false}
              width={44}
            />
            <Tooltip
              content={ChartTooltip}
              cursor={{ fill: 'var(--surface-3)', opacity: 0.6 }}
              isAnimationActive={false}
            />
            <Bar
              yAxisId="count"
              dataKey="created"
              fill="var(--accent)"
              radius={dense ? 1 : 3}
              maxBarSize={14}
              isAnimationActive={false}
            />
            <Bar
              yAxisId="count"
              dataKey="resolved"
              fill="var(--chart-2)"
              radius={dense ? 1 : 3}
              maxBarSize={14}
              isAnimationActive={false}
            />
            <ReferenceLine
              yAxisId="rate"
              y={SLA_GOAL * 100}
              stroke="var(--ink-3)"
              strokeDasharray="4 4"
            />
            <Line
              yAxisId="rate"
              dataKey="sla"
              type="monotone"
              stroke="var(--ok)"
              strokeWidth={2}
              dot={false}
              connectNulls
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function Legend({
  color,
  line,
  dashed,
  children,
}: {
  color: string;
  line?: boolean;
  dashed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-1.5">
      <span
        aria-hidden
        className={line ? 'w-3.5' : 'size-2.5 rounded-[3px]'}
        style={
          line
            ? { borderTop: `2px ${dashed ? 'dashed' : 'solid'} ${color}` }
            : { background: color }
        }
      />
      {children}
    </li>
  );
}
