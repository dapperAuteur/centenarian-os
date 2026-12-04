'use client';

// One total per week or per month, as columns from a zero baseline. One
// series, so no legend: the title says what is plotted. Only the latest
// period is labeled.

import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { GRID, SERIES, SERIES_HOVER, TEXT_PRIMARY, TEXT_SECONDARY, dateToTime, formatDay, formatDayYear, formatTick } from './chart-theme';

export interface WeekBar {
  /** The Monday of the week, or the first of the month. */
  start: string;
  value: number;
}

interface Props {
  title: string;
  weeks: WeekBar[];
  formatValue: (value: number) => string;
  bucket?: 'week' | 'month';
}

const MONTH = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const MONTH_SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const periodLabel = (start: string, bucket: 'week' | 'month') =>
  bucket === 'month' ? MONTH.format(new Date(dateToTime(start))) : `Week of ${formatDayYear(start)}`;

interface TooltipProps {
  active?: boolean;
  payload?: { payload: WeekBar }[];
  formatValue: (value: number) => string;
  bucket: 'week' | 'month';
}

function WeekTooltip({ active, payload, formatValue, bucket }: TooltipProps) {
  const week = active ? payload?.[0]?.payload : undefined;
  if (!week) return null;
  return (
    <div className="bg-white border border-gray-200 rounded-lg shadow-md px-3 py-2">
      <p className="text-sm font-semibold text-gray-900">{formatValue(week.value)}</p>
      <p className="text-xs text-gray-600">{periodLabel(week.start, bucket)}</p>
    </div>
  );
}

export default function WeeklyBars({ title, weeks, formatValue, bucket = 'week' }: Props) {
  const compact = weeks.some((w) => w.value >= 10000);
  const last = weeks.length - 1;
  const total = weeks.reduce((sum, w) => sum + w.value, 0);

  return (
    <figure className="m-0">
      <figcaption className="text-sm font-semibold text-gray-900 mb-1">{title}</figcaption>
      <div className="h-48" role="img" aria-label={`${title}: ${weeks.length} ${bucket === 'month' ? 'months' : 'weeks'}, ${formatValue(total)} in all. The table below lists every ${bucket}.`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={weeks} margin={{ top: 18, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis
              dataKey="start"
              tickFormatter={(d: string) => (bucket === 'month' ? MONTH_SHORT.format(new Date(dateToTime(d))) : formatDay(dateToTime(d)))}
              tick={{ fontSize: 11, fill: TEXT_SECONDARY }}
              axisLine={{ stroke: GRID }}
              tickLine={false}
              minTickGap={24}
            />
            <YAxis
              width={44}
              allowDecimals={false}
              tickFormatter={(v: number) => formatTick(v, compact)}
              tick={{ fontSize: 11, fill: TEXT_SECONDARY }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip content={<WeekTooltip formatValue={formatValue} bucket={bucket} />} cursor={false} isAnimationActive={false} />
            <Bar
              dataKey="value"
              fill={SERIES}
              maxBarSize={24}
              radius={[4, 4, 0, 0]}
              activeBar={{ fill: SERIES_HOVER }}
              isAnimationActive={false}
            >
              <LabelList
                dataKey="value"
                position="top"
                content={(props) => {
                  const { index, x, y, width, value } = props as { index?: number; x?: number | string; y?: number | string; width?: number | string; value?: number | string };
                  if (index !== last || !Number(value) || x == null || y == null) return null;
                  return (
                    <text x={Number(x) + Number(width ?? 0) / 2} y={Number(y) - 5} textAnchor="middle" fontSize={12} fontWeight={600} fill={TEXT_PRIMARY}>
                      {formatTick(Number(value), compact)}
                    </text>
                  );
                }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
