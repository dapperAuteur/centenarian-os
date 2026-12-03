'use client';

// app/dashboard/workouts/progress/page.tsx
// Workout history as graphs: working sets and volume per week, then one
// exercise over time. One row of filters at the top scopes everything below.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { offlineFetch } from '@/lib/offline/offline-fetch';
import { todayLocal } from '@/lib/dates/local';
import { useTrackPageView } from '@/lib/hooks/useTrackPageView';
import type { WeightUnit } from '@/lib/workouts/prescription';
import WeeklyBars from '@/components/workouts/history/WeeklyBars';
import ExerciseHistoryPanel from '@/components/workouts/history/ExerciseHistoryPanel';
import { formatDayYear } from '@/components/workouts/history/chart-theme';

interface WeekTotal {
  week_start: string;
  workouts: number;
  working_sets: number;
  volume: number;
}

interface ExerciseOption {
  key: string;
  name: string;
  exercise_id: string | null;
  sessions: number;
  last_date: string;
}

interface Summary {
  unit: WeightUnit;
  weeks: WeekTotal[];
  exercises: ExerciseOption[];
}

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; summary: Summary };

const RANGES = [
  { weeks: 4, label: 'Last 4 weeks' },
  { weeks: 12, label: 'Last 12 weeks' },
  { weeks: 26, label: 'Last 26 weeks' },
  { weeks: 52, label: 'Last 52 weeks' },
];

const SELECT = 'min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-sky-500';

export default function WorkoutProgressPage() {
  useTrackPageView('workouts', '/dashboard/workouts/progress');
  const [weeks, setWeeks] = useState(12);
  const [state, setState] = useState<State>({ status: 'loading' });
  const [exerciseKey, setExerciseKey] = useState('');
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    offlineFetch(`/api/workouts/history?weeks=${weeks}&today=${todayLocal()}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('failed');
        const data = await res.json();
        if (cancelled) return;
        const summary: Summary = {
          unit: data.unit === 'kg' ? 'kg' : 'lb',
          weeks: Array.isArray(data.weeks) ? data.weeks : [],
          exercises: Array.isArray(data.exercises) ? data.exercises : [],
        };
        setState({ status: 'ready', summary });
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [weeks]);

  const summary = state.status === 'ready' ? state.summary : null;
  // The exercise chosen, or the one done most often when none is chosen or the
  // chosen one is not in this period.
  const selected = summary?.exercises.find((e) => e.key === exerciseKey) ?? summary?.exercises[0] ?? null;
  const since = summary?.weeks[0]?.week_start ?? null;
  const totalSets = summary?.weeks.reduce((sum, w) => sum + w.working_sets, 0) ?? 0;
  const totalVolume = summary?.weeks.reduce((sum, w) => sum + w.volume, 0) ?? 0;
  const totalWorkouts = summary?.weeks.reduce((sum, w) => sum + w.workouts, 0) ?? 0;

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div className="flex items-start gap-2">
        <Link
          href="/dashboard/workouts"
          aria-label="Back to workouts"
          className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Workout progress</h1>
          <p className="text-sm text-gray-600 mt-0.5">
            What you did each week, and how one exercise has moved over time.
          </p>
        </div>
      </div>

      {/* One filter row for everything below it. */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="progress-range" className="block text-xs font-medium text-gray-700 mb-1">Period</label>
          <select id="progress-range" value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} className={SELECT}>
            {RANGES.map((r) => (
              <option key={r.weeks} value={r.weeks}>{r.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="progress-exercise" className="block text-xs font-medium text-gray-700 mb-1">Exercise</label>
          <select
            id="progress-exercise"
            value={selected?.key ?? ''}
            onChange={(e) => setExerciseKey(e.target.value)}
            disabled={!summary || summary.exercises.length === 0}
            className={`${SELECT} disabled:bg-gray-100 disabled:text-gray-600`}
          >
            {(!summary || summary.exercises.length === 0) && <option value="">No exercises in this period</option>}
            {summary?.exercises.map((e) => (
              <option key={e.key} value={e.key}>
                {e.name} ({e.sessions} {e.sessions === 1 ? 'session' : 'sessions'})
              </option>
            ))}
          </select>
        </div>
      </div>

      {state.status === 'loading' && (
        <p role="status" className="text-sm text-gray-600 py-10 text-center">Loading your workouts...</p>
      )}

      {state.status === 'error' && (
        <p role="alert" className="text-sm text-red-700 py-10 text-center">
          Your workout history could not be loaded. Check your connection and open this page again.
        </p>
      )}

      {summary && totalWorkouts === 0 && (
        <div className="bg-white border border-gray-200 rounded-2xl p-6 text-center">
          <p className="text-sm text-gray-700">No workouts with sets, reps or weight are recorded in this period.</p>
          <p className="text-sm text-gray-600 mt-1">Choose a longer period, or log a workout and it shows here.</p>
          <Link
            href="/dashboard/workouts"
            className="mt-4 inline-flex min-h-11 items-center px-4 rounded-lg bg-sky-600 text-white text-sm font-medium hover:bg-sky-700"
          >
            Go to workouts
          </Link>
        </div>
      )}

      {summary && totalWorkouts > 0 && (
        <>
          <section aria-labelledby="progress-weekly" className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-6 space-y-5">
            <h2 id="progress-weekly" className="text-base font-semibold text-gray-900">Each week</h2>

            <dl className="grid grid-cols-3 gap-2 text-center">
              <div className="bg-gray-50 rounded-xl px-2 py-2">
                <dt className="text-xs text-gray-600">Workouts</dt>
                <dd className="text-base font-semibold text-gray-900 tabular-nums">{totalWorkouts}</dd>
              </div>
              <div className="bg-gray-50 rounded-xl px-2 py-2">
                <dt className="text-xs text-gray-600">Working sets</dt>
                <dd className="text-base font-semibold text-gray-900 tabular-nums">{totalSets.toLocaleString('en-US')}</dd>
              </div>
              <div className="bg-gray-50 rounded-xl px-2 py-2">
                <dt className="text-xs text-gray-600">Volume ({summary.unit})</dt>
                <dd className="text-base font-semibold text-gray-900 tabular-nums">{Math.round(totalVolume).toLocaleString('en-US')}</dd>
              </div>
            </dl>

            <WeeklyBars
              title="Working sets per week"
              weeks={summary.weeks.map((w) => ({ week_start: w.week_start, value: w.working_sets }))}
              formatValue={(v) => `${v.toLocaleString('en-US')} ${v === 1 ? 'set' : 'sets'}`}
            />
            <WeeklyBars
              title={`Volume per week (${summary.unit}: weight × reps over the working sets)`}
              weeks={summary.weeks.map((w) => ({ week_start: w.week_start, value: w.volume }))}
              formatValue={(v) => `${Math.round(v).toLocaleString('en-US')} ${summary.unit}`}
            />

            <div>
              <button
                type="button"
                onClick={() => setShowTable((v) => !v)}
                aria-expanded={showTable}
                className="min-h-11 px-3 text-sm font-medium text-sky-700 hover:text-sky-800 underline-offset-2 hover:underline"
              >
                {showTable ? 'Hide the table' : 'Show every week as a table'}
              </button>
              {showTable && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <caption className="sr-only">Workouts, working sets and volume for each week, newest first</caption>
                    <thead>
                      <tr className="text-xs text-gray-600 border-b border-gray-200">
                        <th scope="col" className="py-2 pr-3 font-medium">Week of</th>
                        <th scope="col" className="py-2 pr-3 font-medium text-right">Workouts</th>
                        <th scope="col" className="py-2 pr-3 font-medium text-right">Working sets</th>
                        <th scope="col" className="py-2 font-medium text-right">Volume ({summary.unit})</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...summary.weeks].reverse().map((w) => (
                        <tr key={w.week_start} className="border-b border-gray-100 text-gray-900">
                          <td className="py-2 pr-3 whitespace-nowrap">{formatDayYear(w.week_start)}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{w.workouts}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{w.working_sets}</td>
                          <td className="py-2 text-right tabular-nums">{Math.round(w.volume).toLocaleString('en-US')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <p className="text-xs text-gray-600">
              Weeks start on Monday. Warm-up sets are left out. Bodyweight and timed sets count as sets and add nothing to volume.
            </p>
          </section>

          {selected && (
            <section aria-labelledby="progress-exercise-heading" className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-6 space-y-4">
              <h2 id="progress-exercise-heading" className="text-base font-semibold text-gray-900">{selected.name}</h2>
              <ExerciseHistoryPanel key={`${selected.key}-${weeks}`} exerciseId={selected.exercise_id} name={selected.name} since={since} />
            </section>
          )}
        </>
      )}
    </div>
  );
}
