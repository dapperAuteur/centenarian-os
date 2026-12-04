'use client';

// components/workouts/ConsistencyCard.tsx
// How often you train (plan 76, part 2): days this week against your weekly
// goal, this month, your usual week and month, a strip of the last 12 weeks and
// the streak of weeks that met the goal. Any logged workout counts. Shown on
// Workouts, Progress, a program's page (that program only) and the Planner.
// The goal starts as the program's days a week (or 3) and can be changed here.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Flame, Loader2 } from 'lucide-react';
import { todayLocal } from '@/lib/dates/local';

interface WeekCount {
  week_start: string;
  days: number;
  met_goal: boolean;
}

interface ConsistencyView {
  goal: number;
  goal_source: 'set' | 'program' | 'default';
  suggested_goal: number;
  suggested_from: string | null;
  goal_editable: boolean;
  this_week: number;
  this_month: number;
  usual_week: number;
  usual_month: number;
  weeks: WeekCount[];
  streak_weeks: number;
  compared: 'more' | 'fewer' | 'same';
  scope: 'all' | 'program' | 'template';
}

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: ConsistencyView };

interface Props {
  programId?: string;
  templateId?: string;
  /** A smaller card without the goal editor, with a link to Workouts (for the Planner). */
  compact?: boolean;
  className?: string;
}

const WEEK = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const weekLabel = (start: string) => WEEK.format(new Date(`${start}T12:00:00Z`));
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
const trim = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** One shade of sky per week, darker for more days: none, some, at the goal. */
function cellClass(w: WeekCount, goal: number): string {
  if (w.days === 0) return 'bg-gray-100 border border-gray-300';
  if (w.met_goal) return 'bg-sky-700';
  return w.days >= goal / 2 ? 'bg-sky-400' : 'bg-sky-200';
}

export default function ConsistencyCard({ programId, templateId, compact = false, className = '' }: Props) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [editing, setEditing] = useState(false);
  const [goalInput, setGoalInput] = useState('3');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const query = new URLSearchParams({ today: todayLocal() });
  if (programId) query.set('program', programId);
  else if (templateId) query.set('template', templateId);
  const url = `/api/workouts/consistency?${query.toString()}`;

  const load = useCallback(async () => {
    try {
      const res = await fetch(url);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setState({ status: 'error', message: body.error ?? 'Your training days could not be loaded.' });
        return;
      }
      setState({ status: 'ready', data: body as ConsistencyView });
      setGoalInput(String((body as ConsistencyView).goal));
    } catch {
      setState({ status: 'error', message: 'Your training days could not be loaded. Check your connection.' });
    }
  }, [url]);

  useEffect(() => {
    load();
  }, [load]);

  const saveGoal = async (value: number | null) => {
    setSaving(true);
    setSaveError('');
    try {
      const res = await fetch('/api/workouts/consistency', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weekly_goal_days: value }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSaveError(body.error ?? 'The goal was not saved. Try again.');
        return;
      }
      setEditing(false);
      await load();
    } catch {
      setSaveError('The goal was not saved. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const title = programId ? 'Consistency on this program' : templateId ? 'Consistency on this workout' : 'Consistency';
  const box = `bg-white border border-gray-200 rounded-2xl p-4 sm:p-5 space-y-3 ${className}`;

  if (state.status === 'loading') {
    return (
      <section className={box} aria-label={title}>
        <p role="status" className="flex items-center gap-2 text-sm text-gray-600">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading your training days...
        </p>
      </section>
    );
  }
  if (state.status === 'error') {
    return (
      <section className={box} aria-label={title}>
        <p role="alert" className="text-sm text-red-800">{state.message}</p>
      </section>
    );
  }

  const d = state.data;
  const goalNote =
    d.goal_source === 'set'
      ? 'your goal'
      : d.goal_source === 'program'
        ? `${d.suggested_from ? `${d.suggested_from}'s` : "your program's"} days a week`
        : 'a starting goal';
  const usualLine =
    d.compared === 'more'
      ? `More than your usual ${trim(d.usual_week)} a week.`
      : d.compared === 'fewer'
        ? `Your usual is ${trim(d.usual_week)} a week.`
        : `About your usual ${trim(d.usual_week)} a week.`;
  const toGoal = Math.min(1, d.goal > 0 ? d.this_week / d.goal : 0);
  const headingId = `consistency-${programId ?? templateId ?? 'all'}${compact ? '-compact' : ''}`;

  return (
    <section className={box} aria-labelledby={headingId}>
      <div className="flex items-start justify-between gap-3">
        <h2 id={headingId} className="text-base font-semibold text-gray-900">{title}</h2>
        {d.streak_weeks > 0 && (
          <p className="flex items-center gap-1 text-sm font-medium text-fuchsia-800">
            <Flame className="w-4 h-4" aria-hidden="true" />
            {d.streak_weeks} {d.streak_weeks === 1 ? 'week' : 'weeks'} in a row at your goal
          </p>
        )}
      </div>

      <div>
        <p className="text-sm text-gray-900">
          <span className="text-2xl font-bold">{d.this_week}</span> of {days(d.goal)} this week
          <span className="text-gray-600"> ({goalNote})</span>
        </p>
        <div
          className="mt-1 h-2 rounded-full bg-gray-200 overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={d.goal}
          aria-valuenow={Math.min(d.this_week, d.goal)}
          aria-label={`${d.this_week} of ${d.goal} training days this week`}
        >
          <div className="h-full bg-sky-600" style={{ width: `${toGoal * 100}%` }} />
        </div>
        <p className="mt-1 text-sm text-gray-700">{usualLine}</p>
      </div>

      <p className="text-sm text-gray-700">
        This month: <span className="font-semibold text-gray-900">{days(d.this_month)}</span>; your usual month is {trim(d.usual_month)}.
      </p>

      <div>
        <p className="text-xs text-gray-600 mb-1">Last 12 weeks, days trained each week</p>
        <ol className="grid grid-cols-12 gap-1" aria-label="Days trained in each of the last 12 weeks">
          {d.weeks.map((w) => (
            <li key={w.week_start} className="flex flex-col items-center gap-0.5">
              <span
                className={`block w-full aspect-square rounded ${cellClass(w, d.goal)}`}
                title={`Week of ${weekLabel(w.week_start)}: ${days(w.days)}${w.met_goal ? ', goal met' : ''}`}
                aria-hidden="true"
              />
              <span className="text-[10px] text-gray-700 tabular-nums" aria-hidden="true">{w.days}</span>
              <span className="sr-only">
                Week of {weekLabel(w.week_start)}: {days(w.days)}{w.met_goal ? ', goal met' : ''}
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-1 text-[11px] text-gray-600 flex flex-wrap gap-x-3">
          <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-sky-700 align-middle" aria-hidden="true" /> goal met</span>
          <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-sky-400 align-middle" aria-hidden="true" /> half or more</span>
          <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-sky-200 align-middle" aria-hidden="true" /> some</span>
          <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-gray-100 border border-gray-300 align-middle" aria-hidden="true" /> none</span>
        </p>
      </div>

      {compact ? (
        <Link href="/dashboard/workouts" className="inline-flex min-h-11 items-center text-sm font-medium text-sky-700 hover:underline">
          Go to workouts
        </Link>
      ) : (
        d.goal_editable && (
          <div className="border-t border-gray-100 pt-3">
            {editing ? (
              <div className="space-y-2">
                <label htmlFor={`${headingId}-goal`} className="block text-sm font-medium text-gray-900">
                  Weekly goal (training days)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    id={`${headingId}-goal`}
                    value={goalInput}
                    onChange={(e) => setGoalInput(e.target.value)}
                    className="min-h-11 border border-gray-300 rounded-lg px-3 text-sm bg-white"
                  >
                    {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                      <option key={n} value={n}>{days(n)} a week</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => saveGoal(Number(goalInput))}
                    disabled={saving}
                    className="min-h-11 px-4 rounded-lg bg-sky-600 text-white text-sm font-medium hover:bg-sky-700 disabled:opacity-60"
                  >
                    {saving ? 'Saving...' : 'Save goal'}
                  </button>
                  {d.goal_source === 'set' && (
                    <button
                      type="button"
                      onClick={() => saveGoal(null)}
                      disabled={saving}
                      className="min-h-11 px-4 rounded-lg border border-gray-300 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-60"
                    >
                      Use the suggestion ({days(d.suggested_goal)})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => { setEditing(false); setSaveError(''); }}
                    className="min-h-11 px-4 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-100"
                  >
                    Cancel
                  </button>
                </div>
                {saveError && <p role="alert" className="text-sm text-red-800">{saveError}</p>}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="min-h-11 inline-flex items-center text-sm font-medium text-sky-700 hover:underline"
              >
                Change weekly goal
              </button>
            )}
          </div>
        )
      )}
    </section>
  );
}
