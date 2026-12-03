'use client';

// The history of one exercise: top-set weight, reps on the top set, and volume
// over time, each on its own chart (three scales, so three charts, never two
// axes on one). A table under the charts lists every value.

import { useEffect, useState } from 'react';
import { offlineFetch } from '@/lib/offline/offline-fetch';
import type { WeightUnit } from '@/lib/workouts/prescription';
import type { HistoryPoint } from '@/lib/workouts/session-shape';
import { trimNumber } from '@/lib/workouts/format';
import TrendChart, { type TrendPoint } from './TrendChart';
import { dateToTime, formatDayYear } from './chart-theme';

interface Props {
  exerciseId: string | null;
  name: string;
  /** Only sessions on or after this date (YYYY-MM-DD). All of them when empty. */
  since?: string | null;
  /** Only sessions on or before this date (YYYY-MM-DD). */
  until?: string | null;
  /** Points already loaded (one workout's sessions): no request is made. */
  preloaded?: { unit: WeightUnit; points: HistoryPoint[] };
}

type State =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; unit: WeightUnit; points: HistoryPoint[] };

const topSetText = (p: HistoryPoint, unit: WeightUnit) =>
  p.top_weight ? `${trimNumber(p.top_weight)} ${unit} × ${p.top_reps ?? 0}` : `${p.top_reps ?? 0} reps`;

export default function ExerciseHistoryPanel({ exerciseId, name, since, until, preloaded }: Props) {
  const [fetched, setState] = useState<State>({ status: 'loading' });
  const state: State = preloaded ? { status: 'ready', ...preloaded } : fetched;
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    if (preloaded) return;
    let cancelled = false;
    const params = new URLSearchParams();
    if (exerciseId) params.set('exercise_id', exerciseId);
    if (name) params.set('name', name);
    offlineFetch(`/api/workouts/history?${params.toString()}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('failed');
        const data = await res.json();
        if (!cancelled) setState({ status: 'ready', unit: data.unit === 'kg' ? 'kg' : 'lb', points: data.points ?? [] });
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [exerciseId, name, preloaded]);

  if (state.status === 'loading') {
    return <p role="status" className="text-sm text-gray-600 py-6 text-center">Loading history...</p>;
  }
  if (state.status === 'error') {
    return (
      <p role="alert" className="text-sm text-red-700 py-6 text-center">
        The history could not be loaded. Check your connection and open it again.
      </p>
    );
  }

  const { unit } = state;
  const points = state.points.filter((p) => (!since || p.date >= since) && (!until || p.date <= until));
  if (points.length === 0) {
    return (
      <p className="text-sm text-gray-600 py-6 text-center">
        {state.points.length === 0
          ? `Nothing is recorded for ${name} yet. Save a set and it shows here.`
          : `Nothing is recorded for ${name} in this period. Choose a longer one.`}
      </p>
    );
  }

  const base = (p: HistoryPoint): Omit<TrendPoint, 'value'> => ({ t: dateToTime(p.date), date: p.date, detail: `${topSetText(p, unit)}, ${p.log_name}` });
  const weighted = points.filter((p) => p.top_weight != null && p.top_weight > 0);
  const weightPoints = weighted.map((p) => ({ ...base(p), value: p.top_weight as number }));
  const repPoints = points.filter((p) => p.top_reps != null).map((p) => ({ ...base(p), value: p.top_reps as number }));
  const volumePoints = weighted.map((p) => ({ ...base(p), value: p.volume }));
  const totalRepPoints = points.map((p) => ({ ...base(p), value: p.total_reps }));

  // The heaviest top set; at the same weight, the one with more reps.
  const beats = (b: HistoryPoint, a: HistoryPoint) =>
    (b.top_weight ?? 0) > (a.top_weight ?? 0) || ((b.top_weight ?? 0) === (a.top_weight ?? 0) && (b.top_reps ?? 0) > (a.top_reps ?? 0));
  const best = (weighted.length > 0 ? weighted : points).reduce((a, b) => (beats(b, a) ? b : a));
  const latest = points[points.length - 1];
  const anySummary = points.some((p) => p.from_summary);

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-3 gap-2 text-center">
        <div className="bg-gray-50 rounded-xl px-2 py-2">
          <dt className="text-xs text-gray-600">Sessions</dt>
          <dd className="text-base font-semibold text-gray-900">{points.length}</dd>
        </div>
        <div className="bg-gray-50 rounded-xl px-2 py-2">
          <dt className="text-xs text-gray-600">Best top set</dt>
          <dd className="text-base font-semibold text-gray-900">{topSetText(best, unit)}</dd>
        </div>
        <div className="bg-gray-50 rounded-xl px-2 py-2">
          <dt className="text-xs text-gray-600">Latest</dt>
          <dd className="text-base font-semibold text-gray-900">{topSetText(latest, unit)}</dd>
        </div>
      </dl>

      {points.length === 1 && (
        <p className="text-xs text-gray-600">One session so far. The lines fill in from the second.</p>
      )}

      {weightPoints.length > 0 && (
        <TrendChart title={`Top set weight (${unit})`} points={weightPoints} formatValue={(v) => `${trimNumber(v)} ${unit}`} />
      )}
      {repPoints.length > 0 && (
        <TrendChart title="Reps on the top set" points={repPoints} formatValue={(v) => `${v} reps`} whole />
      )}
      {volumePoints.length > 0 ? (
        <TrendChart
          title={`Volume (${unit}: weight × reps over the working sets)`}
          points={volumePoints}
          formatValue={(v) => `${v.toLocaleString('en-US')} ${unit}`}
        />
      ) : (
        <TrendChart title="Total reps over the working sets" points={totalRepPoints} formatValue={(v) => `${v} reps`} whole />
      )}

      {anySummary && (
        <p className="text-xs text-gray-600">
          Sessions logged as one line per exercise are read as equal sets at that weight and those reps.
        </p>
      )}

      <div>
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          aria-expanded={showTable}
          className="min-h-11 px-3 text-sm font-medium text-sky-700 hover:text-sky-800 underline-offset-2 hover:underline"
        >
          {showTable ? 'Hide the table' : 'Show every session as a table'}
        </button>
        {showTable && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <caption className="sr-only">{`Every recorded session of ${name}, newest first`}</caption>
              <thead>
                <tr className="text-xs text-gray-600 border-b border-gray-200">
                  <th scope="col" className="py-2 pr-3 font-medium">Date</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Workout</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Top set</th>
                  <th scope="col" className="py-2 pr-3 font-medium text-right">Sets</th>
                  <th scope="col" className="py-2 pr-3 font-medium text-right">Reps</th>
                  <th scope="col" className="py-2 font-medium text-right">Volume ({unit})</th>
                </tr>
              </thead>
              <tbody>
                {[...points].reverse().map((p, i) => (
                  <tr key={`${p.log_id}-${i}`} className="border-b border-gray-100 text-gray-900">
                    <td className="py-2 pr-3 whitespace-nowrap">{formatDayYear(p.date)}</td>
                    <td className="py-2 pr-3">{p.log_name}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{topSetText(p, unit)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{p.working_sets}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{p.total_reps}</td>
                    <td className="py-2 text-right tabular-nums">{p.volume ? p.volume.toLocaleString('en-US') : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
