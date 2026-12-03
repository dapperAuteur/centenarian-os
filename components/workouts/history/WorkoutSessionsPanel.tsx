'use client';

// Every session of one workout (one template, or one name logged without a
// template) side by side over time: volume, working sets and minutes per
// session, a table of every session, and one exercise followed within it.

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { offlineFetch } from '@/lib/offline/offline-fetch';
import type { WeightUnit } from '@/lib/workouts/prescription';
import type { HistoryPoint, SessionTotal } from '@/lib/workouts/session-shape';
import TrendChart from './TrendChart';
import ExerciseHistoryPanel from './ExerciseHistoryPanel';
import { dateToTime, formatDayYear } from './chart-theme';

interface ExerciseSeries {
  name: string;
  exercise_id: string | null;
  points: HistoryPoint[];
}

type State =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; unit: WeightUnit; sessions: SessionTotal[]; exercises: ExerciseSeries[] };

interface Props {
  /** A template id, or "name:<name>". */
  workoutKey: string;
  name: string;
  from: string | null;
  to: string;
}

const FIELD = 'min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-sky-500';

export default function WorkoutSessionsPanel({ workoutKey, name, from, to }: Props) {
  const id = useId();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [exerciseIndex, setExerciseIndex] = useState(0);
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    const params = new URLSearchParams({ workout: workoutKey, to });
    if (from) params.set('from', from);
    offlineFetch(`/api/workouts/history?${params.toString()}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('failed');
        const data = await res.json();
        if (cancelled) return;
        setExerciseIndex(0);
        setState({
          status: 'ready',
          unit: data.unit === 'kg' ? 'kg' : 'lb',
          sessions: Array.isArray(data.sessions) ? data.sessions : [],
          exercises: Array.isArray(data.exercises) ? data.exercises : [],
        });
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [workoutKey, from, to]);

  if (state.status === 'loading') {
    return <p role="status" className="text-sm text-gray-600 py-6 text-center">Loading the sessions...</p>;
  }
  if (state.status === 'error') {
    return (
      <p role="alert" className="text-sm text-red-700 py-6 text-center">
        The sessions could not be loaded. Check your connection and choose the workout again.
      </p>
    );
  }

  const { unit, sessions, exercises } = state;
  if (sessions.length === 0) {
    return <p className="text-sm text-gray-600 py-6 text-center">{`No sessions of ${name} in this period. Choose a longer one.`}</p>;
  }

  const point = (s: SessionTotal, value: number) => ({
    t: dateToTime(s.date),
    date: s.date,
    value,
    detail: `${s.working_sets} working sets, ${s.exercises} ${s.exercises === 1 ? 'exercise' : 'exercises'}`,
  });
  const withVolume = sessions.filter((s) => s.volume > 0);
  const withMinutes = sessions.filter((s) => s.duration_min != null && s.duration_min > 0);
  const best = withVolume.length > 0 ? withVolume.reduce((a, b) => (b.volume > a.volume ? b : a)) : null;
  const latest = sessions[sessions.length - 1];
  const chosen = exercises[Math.min(exerciseIndex, exercises.length - 1)];

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-3 gap-2 text-center">
        <div className="bg-gray-50 rounded-xl px-2 py-2">
          <dt className="text-xs text-gray-600">Sessions</dt>
          <dd className="text-base font-semibold text-gray-900 tabular-nums">{sessions.length}</dd>
        </div>
        <div className="bg-gray-50 rounded-xl px-2 py-2">
          <dt className="text-xs text-gray-600">Best volume ({unit})</dt>
          <dd className="text-base font-semibold text-gray-900 tabular-nums">{best ? best.volume.toLocaleString('en-US') : '–'}</dd>
        </div>
        <div className="bg-gray-50 rounded-xl px-2 py-2">
          <dt className="text-xs text-gray-600">Latest</dt>
          <dd className="text-base font-semibold text-gray-900">{formatDayYear(latest.date)}</dd>
        </div>
      </dl>

      {sessions.length === 1 && <p className="text-xs text-gray-600">One session so far. The lines fill in from the second.</p>}

      {withVolume.length > 0 && (
        <TrendChart
          title={`Volume per session (${unit}: weight × reps over the working sets)`}
          points={withVolume.map((s) => point(s, s.volume))}
          formatValue={(v) => `${v.toLocaleString('en-US')} ${unit}`}
        />
      )}
      <TrendChart
        title="Working sets per session"
        points={sessions.map((s) => point(s, s.working_sets))}
        formatValue={(v) => `${v} ${v === 1 ? 'set' : 'sets'}`}
        whole
      />
      {withMinutes.length > 0 && (
        <TrendChart
          title="Minutes per session"
          points={withMinutes.map((s) => point(s, s.duration_min as number))}
          formatValue={(v) => `${v} min`}
          whole
        />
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
              <caption className="sr-only">{`Every session of ${name}, newest first`}</caption>
              <thead>
                <tr className="text-xs text-gray-600 border-b border-gray-200">
                  <th scope="col" className="py-2 pr-3 font-medium">Date</th>
                  <th scope="col" className="py-2 pr-3 font-medium text-right">Sets</th>
                  <th scope="col" className="py-2 pr-3 font-medium text-right">Reps</th>
                  <th scope="col" className="py-2 pr-3 font-medium text-right">Volume ({unit})</th>
                  <th scope="col" className="py-2 font-medium text-right">Minutes</th>
                </tr>
              </thead>
              <tbody>
                {[...sessions].reverse().map((s) => (
                  <tr key={s.log_id} className="border-b border-gray-100 text-gray-900">
                    <td className="py-2 pr-3 whitespace-nowrap">
                      <Link href={`/dashboard/workouts/${s.log_id}`} className="inline-flex min-h-11 items-center text-sky-700 hover:underline">
                        {formatDayYear(s.date)}
                      </Link>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{s.working_sets}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{s.total_reps}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{s.volume ? s.volume.toLocaleString('en-US') : ''}</td>
                    <td className="py-2 text-right tabular-nums">{s.duration_min ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {chosen && (
        <div className="space-y-3 border-t border-gray-100 pt-4">
          <div>
            <label htmlFor={`${id}-exercise`} className="block text-xs font-medium text-gray-700 mb-1">
              One exercise in this workout
            </label>
            <select
              id={`${id}-exercise`}
              value={Math.min(exerciseIndex, exercises.length - 1)}
              onChange={(e) => setExerciseIndex(Number(e.target.value))}
              className={FIELD}
            >
              {exercises.map((e, i) => (
                <option key={`${e.exercise_id ?? e.name}-${i}`} value={i}>
                  {e.name} ({e.points.length} {e.points.length === 1 ? 'session' : 'sessions'})
                </option>
              ))}
            </select>
          </div>
          <ExerciseHistoryPanel
            key={`${chosen.exercise_id ?? chosen.name}-${workoutKey}`}
            exerciseId={chosen.exercise_id}
            name={chosen.name}
            preloaded={{ unit, points: chosen.points }}
          />
        </div>
      )}
    </div>
  );
}
