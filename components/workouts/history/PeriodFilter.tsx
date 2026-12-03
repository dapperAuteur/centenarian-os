'use client';

// One way to choose a time window, shared by the Progress page and the History
// tab: a preset (last N weeks, all time) or a start and end date of your own.

import { useId } from 'react';

export type PeriodPreset = '4w' | '12w' | '26w' | '52w' | 'all' | 'custom';

export interface PeriodChoice {
  preset: PeriodPreset;
  /** Used when preset is 'custom' (YYYY-MM-DD). */
  from: string;
  to: string;
}

export const PRESETS: { value: PeriodPreset; label: string; weeks?: number }[] = [
  { value: '4w', label: 'Last 4 weeks', weeks: 4 },
  { value: '12w', label: 'Last 12 weeks', weeks: 12 },
  { value: '26w', label: 'Last 26 weeks', weeks: 26 },
  { value: '52w', label: 'Last 52 weeks', weeks: 52 },
  { value: 'all', label: 'All time' },
  { value: 'custom', label: 'Choose dates' },
];

const shiftDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/**
 * The window as dates. `from` is null for all time. A preset of N weeks runs
 * from the Monday N-1 weeks before this week's Monday to `today`. A custom
 * window missing a date, or with its dates the wrong way round, gives an error.
 */
export function resolvePeriod(choice: PeriodChoice, today: string): { from: string | null; to: string; error: string | null } {
  if (choice.preset === 'all') return { from: null, to: today, error: null };
  if (choice.preset === 'custom') {
    if (!choice.from || !choice.to) return { from: null, to: today, error: 'Choose a start date and an end date.' };
    if (choice.from > choice.to) return { from: null, to: today, error: 'The start date is after the end date.' };
    return { from: choice.from, to: choice.to, error: null };
  }
  const weeks = PRESETS.find((p) => p.value === choice.preset)?.weeks ?? 12;
  const d = new Date(`${today}T00:00:00Z`);
  const monday = shiftDays(today, -((d.getUTCDay() + 6) % 7));
  return { from: shiftDays(monday, -7 * (weeks - 1)), to: today, error: null };
}

const FIELD = 'min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-sky-500';

interface Props {
  value: PeriodChoice;
  onChange: (value: PeriodChoice) => void;
  today: string;
  error?: string | null;
}

export default function PeriodFilter({ value, onChange, today, error }: Props) {
  const id = useId();
  return (
    <div className="space-y-2">
      <div>
        <label htmlFor={`${id}-preset`} className="block text-xs font-medium text-gray-700 mb-1">Period</label>
        <select
          id={`${id}-preset`}
          value={value.preset}
          onChange={(e) => onChange({ ...value, preset: e.target.value as PeriodPreset })}
          className={FIELD}
        >
          {PRESETS.map((p) => (
            <option key={p.value} value={p.value}>{p.label}</option>
          ))}
        </select>
      </div>
      {value.preset === 'custom' && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor={`${id}-from`} className="block text-xs font-medium text-gray-700 mb-1">Start date</label>
            <input
              id={`${id}-from`}
              type="date"
              value={value.from}
              max={value.to || today}
              onChange={(e) => onChange({ ...value, from: e.target.value })}
              className={FIELD}
            />
          </div>
          <div>
            <label htmlFor={`${id}-to`} className="block text-xs font-medium text-gray-700 mb-1">End date</label>
            <input
              id={`${id}-to`}
              type="date"
              value={value.to}
              min={value.from || undefined}
              onChange={(e) => onChange({ ...value, to: e.target.value })}
              className={FIELD}
            />
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </div>
  );
}
