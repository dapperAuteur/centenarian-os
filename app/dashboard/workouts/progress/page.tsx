'use client';

// app/dashboard/workouts/progress/page.tsx
// Workout history as graphs, for any window of time: working sets and volume
// per week (or per month for long windows), then either one exercise over
// time or every session of one workout compared. One row of filters at the
// top scopes everything below.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { offlineFetch } from '@/lib/offline/offline-fetch';
import { todayLocal } from '@/lib/dates/local';
import { useTrackPageView } from '@/lib/hooks/useTrackPageView';
import type { WeightUnit } from '@/lib/workouts/prescription';
import WeeklyBars from '@/components/workouts/history/WeeklyBars';
import ExerciseHistoryPanel from '@/components/workouts/history/ExerciseHistoryPanel';
import WorkoutSessionsPanel from '@/components/workouts/history/WorkoutSessionsPanel';
import ConsistencyCard from '@/components/workouts/ConsistencyCard';
import PeriodFilter, { resolvePeriod, type PeriodChoice } from '@/components/workouts/history/PeriodFilter';
import { formatDayYear } from '@/components/workouts/history/chart-theme';

interface PeriodTotal {
  start: string;
  workouts: number;
  working_sets: number;
  volume: number;
}

interface Option {
  key: string;
  name: string;
  sessions: number;
}

interface ExerciseOption extends Option {
  exercise_id: string | null;
}

interface Summary {
  unit: WeightUnit;
  from: string;
  to: string;
  bucket: 'week' | 'month';
  periods: PeriodTotal[];
  exercises: ExerciseOption[];
  workouts: Option[];
}

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; summary: Summary };
type View = 'exercise' | 'workout';

const SELECT = 'min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-sky-500';
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

export default function WorkoutProgressPage() {
  useTrackPageView('workouts', '/dashboard/workouts/progress');
  const [today] = useState(() => todayLocal());
  const [period, setPeriod] = useState<PeriodChoice>({ preset: '12w', from: '', to: '' });
  const [view, setView] = useState<View>('exercise');
  const [state, setState] = useState<State>({ status: 'loading' });
  const [exerciseKey, setExerciseKey] = useState('');
  const [workoutKey, setWorkoutKey] = useState('');
  const [showTable, setShowTable] = useState(false);

  const range = resolvePeriod(period, today);

  useEffect(() => {
    if (range.error) return;
    let cancelled = false;
    setState({ status: 'loading' });
    const params = new URLSearchParams({ to: range.to });
    if (range.from) params.set('from', range.from);
    offlineFetch(`/api/workouts/history?${params.toString()}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('failed');
        const data = await res.json();
        if (cancelled) return;
        setState({
          status: 'ready',
          summary: {
            unit: data.unit === 'kg' ? 'kg' : 'lb',
            from: data.from ?? range.from ?? range.to,
            to: data.to ?? range.to,
            bucket: data.bucket === 'month' ? 'month' : 'week',
            periods: Array.isArray(data.periods) ? data.periods : [],
            exercises: Array.isArray(data.exercises) ? data.exercises : [],
            workouts: Array.isArray(data.workouts) ? data.workouts : [],
          },
        });
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [range.from, range.to, range.error]);

  const summary = state.status === 'ready' ? state.summary : null;
  // The choice made, or the one done most often when none is made or the
  // chosen one is not in this period.
  const exercise = summary?.exercises.find((e) => e.key === exerciseKey) ?? summary?.exercises[0] ?? null;
  const workout = summary?.workouts.find((w) => w.key === workoutKey) ?? summary?.workouts[0] ?? null;
  const totalSets = summary?.periods.reduce((sum, w) => sum + w.working_sets, 0) ?? 0;
  const totalVolume = summary?.periods.reduce((sum, w) => sum + w.volume, 0) ?? 0;
  const totalWorkouts = summary?.periods.reduce((sum, w) => sum + w.workouts, 0) ?? 0;
  const bucket = summary?.bucket ?? 'week';
  const per = bucket === 'month' ? 'month' : 'week';
  const periodName = (start: string) => (bucket === 'month' ? MONTH.format(new Date(`${start}T12:00:00Z`)) : formatDayYear(start));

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
            What you did each {per}, how one exercise has moved, and how sessions of one workout compare.
          </p>
        </div>
      </div>

      <ConsistencyCard />

      {/* One filter row for everything below it. */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
        <PeriodFilter value={period} onChange={setPeriod} today={today} error={range.error} />
        <div>
          <span id="progress-view-label" className="block text-xs font-medium text-gray-700 mb-1">Show</span>
          <div role="group" aria-labelledby="progress-view-label" className="grid grid-cols-2 rounded-lg border border-gray-300 overflow-hidden">
            {(['exercise', 'workout'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                aria-pressed={view === v}
                className={`min-h-11 text-sm font-medium ${view === v ? 'bg-sky-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
              >
                {v === 'exercise' ? 'By exercise' : 'By workout'}
              </button>
            ))}
          </div>
        </div>
        {view === 'exercise' ? (
          <div>
            <label htmlFor="progress-exercise" className="block text-xs font-medium text-gray-700 mb-1">Exercise</label>
            <select
              id="progress-exercise"
              value={exercise?.key ?? ''}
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
        ) : (
          <div>
            <label htmlFor="progress-workout" className="block text-xs font-medium text-gray-700 mb-1">Workout</label>
            <select
              id="progress-workout"
              value={workout?.key ?? ''}
              onChange={(e) => setWorkoutKey(e.target.value)}
              disabled={!summary || summary.workouts.length === 0}
              className={`${SELECT} disabled:bg-gray-100 disabled:text-gray-600`}
            >
              {(!summary || summary.workouts.length === 0) && <option value="">No workouts in this period</option>}
              {summary?.workouts.map((w) => (
                <option key={w.key} value={w.key}>
                  {w.name} ({w.sessions} {w.sessions === 1 ? 'session' : 'sessions'})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {state.status === 'loading' && !range.error && (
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
          <section aria-labelledby="progress-periods" className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-6 space-y-5">
            <div>
              <h2 id="progress-periods" className="text-base font-semibold text-gray-900">Each {per}</h2>
              <p className="text-xs text-gray-600">
                {formatDayYear(summary.from)} to {formatDayYear(summary.to)}
              </p>
            </div>

            <dl className="grid grid-cols-3 gap-2 text-center">
              <div className="bg-gray-50 rounded-xl px-2 py-2">
                <dt className="text-xs text-gray-600">Workouts</dt>
                <dd className="text-base font-semibold text-gray-900 tabular-nums">{totalWorkouts.toLocaleString('en-US')}</dd>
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
              title={`Working sets per ${per}`}
              bucket={bucket}
              weeks={summary.periods.map((w) => ({ start: w.start, value: w.working_sets }))}
              formatValue={(v) => `${v.toLocaleString('en-US')} ${v === 1 ? 'set' : 'sets'}`}
            />
            <WeeklyBars
              title={`Volume per ${per} (${summary.unit}: weight × reps over the working sets)`}
              bucket={bucket}
              weeks={summary.periods.map((w) => ({ start: w.start, value: w.volume }))}
              formatValue={(v) => `${Math.round(v).toLocaleString('en-US')} ${summary.unit}`}
            />

            <div>
              <button
                type="button"
                onClick={() => setShowTable((v) => !v)}
                aria-expanded={showTable}
                className="min-h-11 px-3 text-sm font-medium text-sky-700 hover:text-sky-800 underline-offset-2 hover:underline"
              >
                {showTable ? 'Hide the table' : `Show every ${per} as a table`}
              </button>
              {showTable && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <caption className="sr-only">{`Workouts, working sets and volume for each ${per}, newest first`}</caption>
                    <thead>
                      <tr className="text-xs text-gray-600 border-b border-gray-200">
                        <th scope="col" className="py-2 pr-3 font-medium">{bucket === 'month' ? 'Month' : 'Week of'}</th>
                        <th scope="col" className="py-2 pr-3 font-medium text-right">Workouts</th>
                        <th scope="col" className="py-2 pr-3 font-medium text-right">Working sets</th>
                        <th scope="col" className="py-2 font-medium text-right">Volume ({summary.unit})</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...summary.periods].reverse().map((w) => (
                        <tr key={w.start} className="border-b border-gray-100 text-gray-900">
                          <td className="py-2 pr-3 whitespace-nowrap">{periodName(w.start)}</td>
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
              {bucket === 'week' ? 'Weeks start on Monday. Windows longer than 26 weeks are shown by month. ' : ''}
              Warm-up sets are left out. Bodyweight sets add only their added weight to volume; timed sets count as sets.
            </p>
          </section>

          {view === 'exercise' && exercise && (
            <section aria-labelledby="progress-exercise-heading" className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-6 space-y-4">
              <h2 id="progress-exercise-heading" className="text-base font-semibold text-gray-900">{exercise.name}</h2>
              <ExerciseHistoryPanel
                key={`${exercise.key}-${summary.from}-${summary.to}`}
                exerciseId={exercise.exercise_id}
                name={exercise.name}
                since={summary.from}
                until={summary.to}
              />
            </section>
          )}

          {view === 'workout' && workout && (
            <section aria-labelledby="progress-workout-heading" className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-6 space-y-4">
              <div>
                <h2 id="progress-workout-heading" className="text-base font-semibold text-gray-900">{workout.name}</h2>
                <p className="text-xs text-gray-600">Every session of this workout in the period, compared.</p>
              </div>
              <WorkoutSessionsPanel workoutKey={workout.key} name={workout.name} from={summary.from} to={summary.to} />
            </section>
          )}
        </>
      )}
    </div>
  );
}
