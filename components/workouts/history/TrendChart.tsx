'use client';

// One measure of one exercise over time, as a line. One series, so no legend:
// the title says what is plotted. The last point carries its value; the rest
// are read from the axis, the tooltip, or the table under the charts.

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { GRID, SERIES, SURFACE, TEXT_PRIMARY, TEXT_SECONDARY, formatDay, formatDayYear, formatTick } from './chart-theme';

export interface TrendPoint {
  /** Position on the time axis, from dateToTime(). */
  t: number;
  date: string;
  value: number;
  /** Second line of the tooltip, such as the workout's name. */
  detail?: string;
}

interface Props {
  title: string;
  points: TrendPoint[];
  /** The value with its unit, for the tooltip and the end label: "185 lb". */
  formatValue: (value: number) => string;
  /** Counts such as reps: the axis shows whole numbers only. */
  whole?: boolean;
}

interface TooltipProps {
  active?: boolean;
  payload?: { payload: TrendPoint }[];
  formatValue: (value: number) => string;
}

function TrendTooltip({ active, payload, formatValue }: TooltipProps) {
  const point = active ? payload?.[0]?.payload : undefined;
  if (!point) return null;
  return (
    <div className="bg-white border border-gray-200 rounded-lg shadow-md px-3 py-2">
      <p className="text-sm font-semibold text-gray-900">{formatValue(point.value)}</p>
      <p className="text-xs text-gray-600">{formatDayYear(point.date)}</p>
      {point.detail && <p className="text-xs text-gray-600">{point.detail}</p>}
    </div>
  );
}

export default function TrendChart({ title, points, formatValue, whole = false }: Props) {
  const compact = points.some((p) => p.value >= 10000);
  const last = points.length - 1;
  // A single session has no span: pad a day each side so the dot sits mid-plot.
  const domain: [number | string, number | string] =
    points.length === 1 ? [points[0].t - 86400000, points[0].t + 86400000] : ['dataMin', 'dataMax'];

  return (
    <figure className="m-0">
      <figcaption className="text-sm font-semibold text-gray-900 mb-1">{title}</figcaption>
      <div className="h-48" role="img" aria-label={`${title}: ${points.length} sessions, latest ${points.length ? formatValue(points[last].value) : 'none'}. The table below lists every value.`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 12, right: 56, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={domain}
              tickFormatter={formatDay}
              tick={{ fontSize: 11, fill: TEXT_SECONDARY }}
              axisLine={{ stroke: GRID }}
              tickLine={false}
              minTickGap={32}
            />
            <YAxis
              width={44}
              domain={['auto', 'auto']}
              allowDecimals={!whole}
              tickFormatter={(v: number) => formatTick(v, compact)}
              tick={{ fontSize: 11, fill: TEXT_SECONDARY }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              content={<TrendTooltip formatValue={formatValue} />}
              cursor={{ stroke: '#9ca3af', strokeWidth: 1 }}
              isAnimationActive={false}
            />
            <Line
              type="linear"
              dataKey="value"
              stroke={SERIES}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              dot={{ r: 4, fill: SERIES, stroke: SURFACE, strokeWidth: 2 }}
              activeDot={{ r: 6, fill: SERIES, stroke: SURFACE, strokeWidth: 2 }}
              isAnimationActive={false}
              label={(props) => {
                const { index, x, y, value } = props as { index?: number; x?: number | string; y?: number | string; value?: number | string | null };
                if (index !== last || x == null || y == null || value == null) return <g />;
                return (
                  <text x={Number(x) + 9} y={Number(y) + 4} fontSize={12} fontWeight={600} fill={TEXT_PRIMARY}>
                    {formatTick(Number(value), compact)}
                  </text>
                );
              }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
