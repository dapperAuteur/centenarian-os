'use client';

// app/dashboard/workouts/programs/[id]/page.tsx
// One program as its printed schedule: weeks, and the days of each week with
// their workout. Up next is the first day not done. Starting a day opens the
// set-by-set workout screen with that day's plan, linked to the day.

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, ChevronDown, ChevronUp, CircleDot, ListChecks, Moon, Pencil, Trash2 } from 'lucide-react';
import { offlineFetch } from '@/lib/offline/offline-fetch';
import { todayLocal } from '@/lib/dates/local';
import { useTrackPageView } from '@/lib/hooks/useTrackPageView';
import ExportWorkoutButtons from '@/components/workouts/ExportWorkoutButtons';
import SendCopyButton from '@/components/workouts/sharing/SendCopyButton';
import WorkoutPreview from '@/components/workouts/WorkoutPreview';
import SourceLink from '@/components/workouts/SourceLink';
import ConsistencyCard from '@/components/workouts/ConsistencyCard';
import { programSchedule, scheduleText } from '@/lib/workouts/consistency';

type DayStatus = 'done' | 'in_progress' | 'not_started';

interface ProgramDay {
  id: string;
  week_number: number;
  day_number: number;
  label: string | null;
  block_label: string | null;
  rest_day_after: boolean;
  template_id: string | null;
  template_name: string | null;
  exercise_count: number;
  status: DayStatus;
  log_id: string | null;
  log_date: string | null;
}

interface Program {
  id: string;
  name: string;
  description: string | null;
  source_note: string | null;
  source_label?: string | null;
  source_url?: string | null;
  progression_percent: number;
  /** The calendar (migration 240). */
  started_on?: string | null;
  paused_at?: string | null;
  paused_days?: number;
  days: ProgramDay[];
  next_day_id: string | null;
  done: number;
}

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; program: Program };

const DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const shortDate = (d: string) => DATE.format(new Date(`${d}T12:00:00Z`));
const dayTitle = (d: ProgramDay) => d.label || d.template_name || `Day ${d.day_number}`;

export default function ProgramPage() {
  useTrackPageView('workouts', '/dashboard/workouts/programs');
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [starting, setStarting] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pausing, setPausing] = useState(false);
  // Days whose exercise list is open. Each loads when first opened.
  const [openDays, setOpenDays] = useState<Set<string>>(new Set());
  const toggleDay = (dayId: string) =>
    setOpenDays((current) => {
      const next = new Set(current);
      if (next.has(dayId)) next.delete(dayId);
      else next.add(dayId);
      return next;
    });

  const load = useCallback(async () => {
    try {
      const res = await offlineFetch(`/api/workouts/programs/${id}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setState({ status: 'error', message: body.error ?? 'This program could not be loaded. Check your connection and try again.' });
        return;
      }
      setState({ status: 'ready', program: body as Program });
    } catch {
      setState({ status: 'error', message: 'This program could not be loaded. Check your connection and try again.' });
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Plain fetch: a queued start would have no workout to open.
  const start = async (day: ProgramDay) => {
    setActionError(null);
    setStarting(day.id);
    try {
      const res = await fetch('/api/workouts/logs/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ program_day_id: day.id, date: todayLocal() }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.id) {
        router.push(`/dashboard/workouts/${body.id}/session`);
        return;
      }
      setActionError(body.error ?? 'The workout could not be started. Try again.');
    } catch {
      setActionError('Starting a workout needs a connection. Check it and try again.');
    }
    setStarting(null);
  };

  const setPaused = async (paused: boolean) => {
    setPausing(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/workouts/programs/${id}/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused, today: todayLocal() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setActionError(body.error ?? 'The program was not changed. Try again.');
      else await load();
    } catch {
      setActionError('Pausing needs a connection. Check it and try again.');
    }
    setPausing(false);
  };

  const remove = async () => {
    setDeleting(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/workouts/programs/${id}`, { method: 'DELETE' });
      if (res.ok) {
        router.push('/dashboard/workouts');
        return;
      }
      const body = await res.json().catch(() => ({}));
      setActionError(body.error ?? 'The program was not deleted. Try again.');
    } catch {
      setActionError('Deleting needs a connection. Check it and try again.');
    }
    setDeleting(false);
  };

  if (state.status === 'loading') {
    return <p role="status" className="max-w-3xl mx-auto px-4 py-16 text-center text-sm text-gray-600">Loading the program...</p>;
  }
  if (state.status === 'error') {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <p role="alert" className="text-gray-900">{state.message}</p>
        <Link href="/dashboard/workouts" className="inline-flex min-h-11 items-center px-4 rounded-lg bg-sky-600 text-white text-sm font-medium hover:bg-sky-700">
          Back to workouts
        </Link>
      </div>
    );
  }

  const { program } = state;
  const next = program.days.find((d) => d.id === program.next_day_id) ?? null;
  const weeks = [...new Set(program.days.map((d) => d.week_number))].sort((a, b) => a - b);
  const total = program.days.length;
  const perWeek = Math.max(0, ...weeks.map((w) => program.days.filter((d) => d.week_number === w).length));
  const schedule = programSchedule({
    started_on: program.started_on ?? null,
    paused_at: program.paused_at ?? null,
    paused_days: program.paused_days ?? 0,
    days_per_week: perWeek,
    weeks: weeks.length,
    total_days: total,
    done: program.done,
    today: todayLocal(),
  });

  const action = (day: ProgramDay, prominent = false) => {
    const base = prominent
      ? 'min-h-11 w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 rounded-lg text-sm font-semibold'
      : 'min-h-11 inline-flex items-center gap-1.5 px-3 rounded-lg text-sm font-medium shrink-0';
    if (day.status === 'in_progress' && day.log_id) {
      return (
        <Link href={`/dashboard/workouts/${day.log_id}/session`} className={`${base} bg-sky-600 text-white hover:bg-sky-700`} aria-label={`Resume ${dayTitle(day)}`}>
          Resume
        </Link>
      );
    }
    if (!day.template_id) return <span className="text-xs text-gray-600">No workout set</span>;
    const label = day.status === 'done' ? 'Again' : 'Start';
    return (
      <button
        type="button"
        onClick={() => start(day)}
        disabled={starting !== null}
        aria-label={`${label} week ${day.week_number} day ${day.day_number}, ${dayTitle(day)}`}
        className={`${base} ${day.status === 'done' ? 'border border-gray-300 text-gray-700 hover:bg-gray-50' : 'bg-sky-600 text-white hover:bg-sky-700'} disabled:opacity-60`}
      >
        <ListChecks className="w-4 h-4" aria-hidden="true" />
        {starting === day.id ? 'Starting...' : label}
      </button>
    );
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">
      <div className="flex items-start gap-2">
        <Link href="/dashboard/workouts" aria-label="Back to workouts" className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-fuchsia-700">Program</p>
          <h1 className="text-2xl font-bold text-gray-900 leading-tight">{program.name}</h1>
          <p className="text-sm text-gray-600 mt-1">
            {weeks.length} {weeks.length === 1 ? 'week' : 'weeks'}, {total} training days. {program.done} done.
          </p>
        </div>
        <Link
          href={`/dashboard/workouts/programs/${program.id}/edit`}
          className="ml-auto shrink-0 min-h-11 px-3 inline-flex items-center gap-1.5 rounded-lg border border-gray-300 text-sm font-medium text-gray-800 hover:bg-gray-50"
        >
          <Pencil className="w-4 h-4" aria-hidden="true" /> Edit program
        </Link>
      </div>

      <div className="h-2 rounded-full bg-gray-200 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={program.done} aria-label={`${program.done} of ${total} days done`}>
        <div className="h-full bg-sky-600" style={{ width: `${total ? (program.done / total) * 100 : 0}%` }} />
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 -mt-3">
        <p className="text-sm text-gray-800" role="status">{scheduleText(schedule)}</p>
        {schedule.state !== 'complete' && schedule.state !== 'not_started' && (
          <button
            type="button"
            onClick={() => setPaused(schedule.state !== 'paused')}
            disabled={pausing}
            className="min-h-11 self-start sm:self-auto px-3 rounded-lg border border-gray-300 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-60"
          >
            {pausing ? 'Saving...' : schedule.state === 'paused' ? 'Resume program' : 'Pause program'}
          </button>
        )}
      </div>

      {program.description && <p className="text-sm text-gray-700 whitespace-pre-line">{program.description}</p>}
      <SourceLink label={program.source_label} url={program.source_url} programId={program.id} placement="program" className="text-sm" />

      {actionError && (
        <p role="alert" className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{actionError}</p>
      )}

      {next ? (
        <section aria-labelledby="program-next" className="bg-sky-50 border border-sky-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div>
            <h2 id="program-next" className="text-xs font-semibold uppercase tracking-wide text-sky-800">Up next</h2>
            <p className="text-lg font-bold text-gray-900">{dayTitle(next)}</p>
            <p className="text-sm text-gray-700">
              Week {next.week_number}, day {next.day_number}
              {next.block_label ? ` · ${next.block_label}` : ''}
              {next.exercise_count ? ` · ${next.exercise_count} exercises` : ''}
            </p>
          </div>
          {next.template_id && (
            <div>
              <h3 className="sr-only">Exercises</h3>
              <WorkoutPreview templateId={next.template_id} />
            </div>
          )}
          {action(next, true)}
        </section>
      ) : (
        <p className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3">
          Every day of this program is done.
        </p>
      )}

      <div className="space-y-3">
        {weeks.map((week) => {
          const days = program.days.filter((d) => d.week_number === week);
          const done = days.filter((d) => d.status === 'done').length;
          const block = days.find((d) => d.block_label)?.block_label;
          const current = next?.week_number === week;
          return (
            <details key={week} open={current} className="bg-white border border-gray-200 rounded-2xl overflow-hidden group">
              <summary className="min-h-11 flex items-center justify-between gap-3 px-4 py-3 cursor-pointer list-none">
                <span>
                  <span className="text-base font-semibold text-gray-900">Week {week}</span>
                  {block && <span className="ml-2 text-xs font-medium text-fuchsia-700">{block}</span>}
                </span>
                <span className="text-xs text-gray-600">{done} of {days.length} done</span>
              </summary>
              <ol className="divide-y divide-gray-100 border-t border-gray-100" aria-label={`Week ${week} days`}>
                {days.map((day) => (
                  <li key={day.id} className={`px-4 py-3 ${day.id === next?.id ? 'bg-sky-50/60' : ''}`}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-start gap-2 min-w-0">
                        {day.status === 'done' ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                        ) : day.status === 'in_progress' ? (
                          <CircleDot className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
                        ) : (
                          <span className="w-5 h-5 rounded-full border-2 border-gray-300 shrink-0 mt-0.5" aria-hidden="true" />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-gray-900">
                            Day {day.day_number}: {dayTitle(day)}
                          </p>
                          <p className="text-xs text-gray-600">
                            {day.status === 'done' && day.log_date && day.log_id ? (
                              <Link href={`/dashboard/workouts/${day.log_id}`} className="inline-flex min-h-11 items-center text-sky-700 hover:underline">
                                Done {shortDate(day.log_date)}
                              </Link>
                            ) : day.status === 'in_progress' ? (
                              'In progress'
                            ) : (
                              'Not started'
                            )}
                            {day.exercise_count ? ` · ${day.exercise_count} exercises` : ''}
                          </p>
                        </div>
                      </div>
                      {action(day)}
                    </div>
                    {day.template_id && day.id !== next?.id && (
                      <div className="ml-7">
                        <button
                          type="button"
                          onClick={() => toggleDay(day.id)}
                          aria-expanded={openDays.has(day.id)}
                          aria-label={`${openDays.has(day.id) ? 'Hide' : 'See'} the exercises for week ${day.week_number} day ${day.day_number}`}
                          className="min-h-11 inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline"
                        >
                          {openDays.has(day.id) ? 'Hide exercises' : 'See exercises'}
                          {openDays.has(day.id) ? <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" /> : <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />}
                        </button>
                        {openDays.has(day.id) && <WorkoutPreview templateId={day.template_id} />}
                      </div>
                    )}
                    {day.rest_day_after && (
                      <p className="mt-2 ml-7 text-xs text-gray-600 flex items-center gap-1">
                        <Moon className="w-3.5 h-3.5" aria-hidden="true" /> Rest day after this one
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            </details>
          );
        })}
      </div>

      <ConsistencyCard programId={program.id} />

      <p className="text-xs text-gray-600">
        Suggested weights follow this program&apos;s rule: about {program.progression_percent}% more once every working set
        reaches the top of its rep range.
        {program.source_note ? ` Source: ${program.source_note}` : ''}
      </p>

      <section aria-labelledby="program-export" className="space-y-2">
        <h2 id="program-export" className="text-sm font-semibold text-gray-900">Share or back up</h2>
        <p className="text-xs text-gray-600">
          Send a copy straight to someone&apos;s CentenarianOS by email, or save the program with its schedule and workouts as
          a file that anyone can load with Import a program.
        </p>
        <SendCopyButton kind="program" id={program.id} what={program.name} />
        <ExportWorkoutButtons programId={program.id} what="this program" />
      </section>

      <div className="border-t border-gray-200 pt-4">
        {confirmDelete ? (
          <div role="alert" className="bg-red-50 border border-red-200 rounded-xl p-4 space-y-3">
            <p className="text-sm text-red-900">
              Delete {program.name} and its {new Set(program.days.map((d) => d.template_id).filter(Boolean)).size} workout templates?
              Workouts you have logged from it stay in your history.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <button type="button" onClick={() => setConfirmDelete(false)} className="min-h-11 px-4 rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-800">
                Keep it
              </button>
              <button type="button" onClick={remove} disabled={deleting} className="min-h-11 px-4 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-60">
                {deleting ? 'Deleting...' : 'Delete program'}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmDelete(true)} className="min-h-11 inline-flex items-center gap-2 px-3 rounded-lg text-sm font-medium text-red-700 hover:bg-red-50">
            <Trash2 className="w-4 h-4" aria-hidden="true" /> Delete this program
          </button>
        )}
      </div>
    </div>
  );
}
