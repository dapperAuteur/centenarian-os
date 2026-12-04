'use client';

// app/dashboard/workouts/[id]/session/page.tsx
// A workout logged set by set. Each exercise shows today's target, what was
// done last time and a suggestion; every set saves when it is marked done, so
// nothing depends on a final Save. Works for a workout in progress and for
// going back over a finished one.

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Plus } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import ExercisePicker from '@/components/exercises/ExercisePicker';
import SessionExerciseCard from '@/components/workouts/session/SessionExerciseCard';
import SessionBlockCard, { workingCounts } from '@/components/workouts/session/SessionBlockCard';
import RestTimer from '@/components/workouts/session/RestTimer';
import ExerciseHistoryPanel from '@/components/workouts/history/ExerciseHistoryPanel';
import { offlineFetch, isQueuedResponse } from '@/lib/offline/offline-fetch';
import { convertWeight, type WeightUnit } from '@/lib/workouts/prescription';
import { afterSet, cleanBlocks, groupForDisplay, timerSteps, type DisplayItem } from '@/lib/workouts/blocks';
import { autoAdvanceOn, setAutoAdvance as saveAutoAdvance } from '@/lib/workouts/beeper';
import type { SetKind } from '@/lib/workouts/session-shape';
import type { SaveResult, SessionExerciseView, SessionView, SetEntry, SetView } from '@/components/workouts/session/types';
import SourceLink from '@/components/workouts/SourceLink';

type PageState =
  | { status: 'loading' }
  | { status: 'error'; message: string; notReady: boolean }
  | { status: 'ready'; session: SessionView };

const OFFLINE_CHANGE = 'You are offline. This change is kept on this device and applied when you reconnect; reload the workout then.';
const FEELINGS = [
  { value: 1, label: 'Rough' },
  { value: 2, label: 'Hard' },
  { value: 3, label: 'Okay' },
  { value: 4, label: 'Good' },
  { value: 5, label: 'Great' },
];

const DATE = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const longDate = (date: string) => DATE.format(new Date(`${date.slice(0, 10)}T12:00:00Z`));

/** Scrolls a card into view, gently unless the reader asked for less motion. */
function scrollToCard(elementId: string) {
  requestAnimationFrame(() => {
    const el = document.getElementById(elementId);
    if (!el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  });
}

const itemElementId = (item: DisplayItem<SessionExerciseView>) =>
  item.type === 'single' ? `card-${item.exercise.id}` : `blockcard-${item.block.key}`;

async function errorFrom(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    return typeof data?.error === 'string' ? data.error : fallback;
  } catch {
    return fallback;
  }
}

function minutesBetween(start: string | null, end: number): number | null {
  if (!start) return null;
  const minutes = Math.round((end - Date.parse(start)) / 60000);
  return Number.isFinite(minutes) && minutes >= 0 && minutes <= 24 * 60 ? minutes : null;
}

export default function WorkoutSessionPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [state, setState] = useState<PageState>({ status: 'loading' });
  const [unit, setUnit] = useState<WeightUnit>('lb');
  const [unitError, setUnitError] = useState('');
  const [rest, setRest] = useState<{ startedAt: number; name: string; min: number | null; max: number | null } | null>(null);
  const [historyFor, setHistoryFor] = useState<SessionExerciseView | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // After Done, go to the next exercise on its own (kept on this device).
  const [autoAdvance, setAutoAdvanceState] = useState(true);
  useEffect(() => setAutoAdvanceState(autoAdvanceOn()), []);

  const [addName, setAddName] = useState('');
  const [addId, setAddId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');

  const [finishOpen, setFinishOpen] = useState(false);
  const [feeling, setFeeling] = useState<number | null>(null);
  const [finishNotes, setFinishNotes] = useState('');
  // Minutes, as typed. Filled from the clock when the dialog opens; editable.
  const [finishMinutes, setFinishMinutes] = useState('');
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await offlineFetch(`/api/workouts/logs/${id}/session`);
      if (!res.ok) {
        let code = '';
        let message = 'This workout could not be loaded. Check your connection and try again.';
        try {
          const data = await res.json();
          code = data?.code ?? '';
          if (typeof data?.error === 'string') message = data.error;
        } catch {
          // keep the fallback
        }
        setState({ status: 'error', message, notReady: code === 'per_set_not_ready' });
        return;
      }
      const session = (await res.json()) as SessionView;
      setUnit(session.unit === 'kg' ? 'kg' : 'lb');
      setFeeling(session.log.overall_feeling ?? null);
      setFinishNotes(session.log.notes ?? '');
      setState({ status: 'ready', session });
    } catch {
      setState({ status: 'error', message: 'This workout could not be loaded. Check your connection and try again.', notReady: false });
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Elapsed time in the header.
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(tick);
  }, []);

  const updateExercise = (rowId: string, change: (ex: SessionExerciseView) => SessionExerciseView) => {
    setState((current) =>
      current.status !== 'ready'
        ? current
        : { status: 'ready', session: { ...current.session, exercises: current.session.exercises.map((ex) => (ex.id === rowId ? change(ex) : ex)) } },
    );
  };

  const withSet = (ex: SessionExerciseView, set: SetView): SessionExerciseView => ({
    ...ex,
    sets: [...ex.sets.filter((s) => !(s.kind === set.kind && s.set_number === set.set_number)), set],
  });

  /** Saves one set and updates the screen. No rest timer or scrolling. */
  const saveSet = async (ex: SessionExerciseView, kind: SetKind, setNumber: number, entry: SetEntry): Promise<{ result: SaveResult; saved: SetView | null }> => {
    const payload = { log_exercise_id: ex.id, kind, set_number: setNumber, weight_unit: unit, ...entry };
    try {
      const res = await offlineFetch(`/api/workouts/logs/${id}/sets`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const queued = isQueuedResponse(res);
      if (!res.ok && !queued) return { result: { state: 'error', message: await errorFrom(res, 'This set was not saved. Check your connection and press Done again.') }, saved: null };
      const raw: SetView = queued
        ? { ...payload, technique: null, completed_at: new Date().toISOString() }
        : ((await res.json()).set as SetView);
      const saved = { ...raw, weight: raw.weight == null ? null : Number(raw.weight), rpe: raw.rpe == null ? null : Number(raw.rpe) };
      updateExercise(ex.id, (current) => withSet(current, saved));
      return { result: { state: queued ? 'queued' : 'saved' }, saved };
    } catch {
      return { result: { state: 'error', message: 'This set was not saved. Check your connection and press Done again.' }, saved: null };
    }
  };

  /**
   * After a working set: the rest timer, and (when the choice is on) a scroll
   * to what comes next. Inside a block the block decides both: a circuit's
   * short rest between exercises, none in a superset, the rest between rounds
   * after a round's last exercise. A block with its own clock keeps time itself.
   */
  const afterWorkingSet = (ex: SessionExerciseView, setNumber: number, saved: SetView) => {
    if (state.status !== 'ready') return;
    const { session } = state;
    const blocks = cleanBlocks(session.log.blocks);
    const items = groupForDisplay(session.exercises, blocks);
    const itemIndex = items.findIndex((item) =>
      item.type === 'single' ? item.exercise.id === ex.id : item.exercises.some((m) => m.exercise.id === ex.id),
    );
    const item = items[itemIndex];
    const nextItem = items[itemIndex + 1];

    if (item?.type === 'block') {
      const members = item.exercises.map((m) => m.exercise);
      const before = workingCounts(members);
      const after = workingCounts(members.map((m) => (m.id === ex.id ? withSet(m, saved) : m)));
      const next = afterSet(item.block, before, after);
      const hasClock = timerSteps(item.block, members.length).length > 0;
      setRest(!hasClock && next.restSec
        ? { startedAt: Date.now(), name: next.roundDone ? `round ${Math.min(...before) + 1}` : ex.name, min: next.restSec, max: next.restSec }
        : null);
      if (!autoAdvance || hasClock) return;
      if (next.blockDone) {
        if (nextItem) scrollToCard(itemElementId(nextItem));
      } else if (next.next != null && members[next.next] && members[next.next].id !== ex.id) {
        scrollToCard(`card-${members[next.next].id}`);
      }
      return;
    }

    setRest({ startedAt: Date.now(), name: ex.name, min: ex.rest_sec_min ?? ex.rest_sec ?? null, max: ex.rest_sec_max ?? ex.rest_sec ?? null });
    // Straight sets: move on once the planned sets are all done.
    const planned = Math.max(ex.sets_planned ?? 0, 1);
    if (autoAdvance && setNumber >= planned && nextItem) scrollToCard(itemElementId(nextItem));
  };

  const handleSaveSet = async (ex: SessionExerciseView, kind: SetKind, setNumber: number, entry: SetEntry): Promise<SaveResult> => {
    const { result, saved } = await saveSet(ex, kind, setNumber, entry);
    if (saved && kind === 'working') afterWorkingSet(ex, setNumber, saved);
    return result;
  };

  /**
   * AMRAP "Round N done": a set of every exercise in the block, at the last
   * round's weight and reps, or the plan's reps when this is the first round.
   */
  const handleRoundDone = async (members: SessionExerciseView[], round: number): Promise<string> => {
    for (const ex of members) {
      if (ex.sets.some((s) => s.kind === 'working' && s.set_number === round)) continue;
      const prior = ex.sets
        .filter((s) => s.kind === 'working' && s.set_number < round)
        .sort((a, b) => b.set_number - a.set_number)[0];
      const entry: SetEntry = {
        weight: prior?.weight == null ? null : Math.round(convertWeight(prior.weight, prior.weight_unit, unit) * 10) / 10,
        reps: ex.is_timed ? null : prior?.reps ?? ex.reps_max ?? ex.reps_min ?? null,
        duration_sec: ex.is_timed ? prior?.duration_sec ?? ex.duration_sec ?? ex.reps_max ?? ex.reps_min ?? null : null,
        rpe: null,
        extra_reps: null,
      };
      const { result } = await saveSet(ex, 'working', round, entry);
      if (result.state === 'error') return `${ex.name}: ${result.message}`;
    }
    return '';
  };

  const handleRemoveSet = async (ex: SessionExerciseView, kind: SetKind, setNumber: number): Promise<SaveResult> => {
    const params = new URLSearchParams({ log_exercise_id: ex.id, kind, set_number: String(setNumber) });
    try {
      const res = await offlineFetch(`/api/workouts/logs/${id}/sets?${params.toString()}`, { method: 'DELETE' });
      const queued = isQueuedResponse(res);
      if (!res.ok && !queued) return { state: 'error', message: await errorFrom(res, 'The set was not cleared. Try again.') };
      updateExercise(ex.id, (current) => ({ ...current, sets: current.sets.filter((s) => !(s.kind === kind && s.set_number === setNumber)) }));
      return { state: queued ? 'queued' : 'saved' };
    } catch {
      return { state: 'error', message: 'The set was not cleared. Try again.' };
    }
  };

  const handleChangeExercise = async (ex: SessionExerciseView, body: Record<string, unknown>): Promise<string> => {
    try {
      const res = await offlineFetch(`/api/workouts/logs/${id}/exercises/${ex.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (isQueuedResponse(res)) return OFFLINE_CHANGE;
      if (!res.ok) return errorFrom(res, 'The change was not saved. Try again.');
      if ('swap_to' in body) {
        // A different exercise has its own "last time" and suggestion.
        await load();
      } else {
        updateExercise(ex.id, (current) => ({
          ...current,
          ...(typeof body.sets_planned === 'number' ? { sets_planned: body.sets_planned } : {}),
          ...(typeof body.notes === 'string' ? { notes: body.notes.trim() || null } : {}),
        }));
      }
      return '';
    } catch {
      return 'The change was not saved. Check your connection and try again.';
    }
  };

  const handleRemoveExercise = async (ex: SessionExerciseView): Promise<string> => {
    try {
      const res = await offlineFetch(`/api/workouts/logs/${id}/exercises/${ex.id}`, { method: 'DELETE' });
      if (isQueuedResponse(res)) return OFFLINE_CHANGE;
      if (!res.ok) return errorFrom(res, 'The exercise was not removed. Try again.');
      setState((current) =>
        current.status !== 'ready'
          ? current
          : { status: 'ready', session: { ...current.session, exercises: current.session.exercises.filter((e) => e.id !== ex.id) } },
      );
      return '';
    } catch {
      return 'The exercise was not removed. Check your connection and try again.';
    }
  };

  const handleAddExercise = async () => {
    const name = addName.trim();
    if (!name) return;
    setAdding(true);
    setAddError('');
    try {
      const res = await offlineFetch(`/api/workouts/logs/${id}/exercises`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, exercise_id: addId }),
      });
      if (isQueuedResponse(res)) setAddError(OFFLINE_CHANGE);
      else if (!res.ok) setAddError(await errorFrom(res, 'The exercise was not added. Try again.'));
      else {
        setAddName('');
        setAddId(null);
        await load();
      }
    } catch {
      setAddError('The exercise was not added. Check your connection and try again.');
    } finally {
      setAdding(false);
    }
  };

  const handleUnit = async (next: WeightUnit) => {
    if (next === unit) return;
    setUnitError('');
    try {
      const res = await offlineFetch('/api/workouts/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weight_unit: next }),
      });
      if (!res.ok && !isQueuedResponse(res)) {
        setUnitError(await errorFrom(res, 'The unit was not changed. Try again.'));
        return;
      }
      setUnit(next);
    } catch {
      setUnitError('The unit was not changed. Check your connection and try again.');
    }
  };

  const handleFinish = async (log: SessionView['log']) => {
    setFinishing(true);
    setFinishError('');
    try {
      const finishedAt = log.finished_at ?? new Date().toISOString();
      const res = await offlineFetch(`/api/workouts/logs/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          finished_at: finishedAt,
          duration_min: finishMinutes.trim() === '' ? null : Math.max(0, Math.round(Number(finishMinutes))),
          overall_feeling: feeling,
          notes: finishNotes.trim() || null,
        }),
      });
      if (!res.ok && !isQueuedResponse(res)) {
        setFinishError(await errorFrom(res, 'The workout was not finished. Your sets are saved; try again.'));
        return;
      }
      router.push(`/dashboard/workouts/${id}`);
    } catch {
      setFinishError('The workout was not finished. Your sets are saved; check your connection and try again.');
    } finally {
      setFinishing(false);
    }
  };

  if (state.status === 'loading') {
    return <div className="max-w-2xl mx-auto px-4 py-16 text-center text-gray-600" role="status">Loading your workout...</div>;
  }

  if (state.status === 'error') {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
        <p role="alert" className="text-gray-900">{state.message}</p>
        <div className="flex flex-col sm:flex-row gap-2 justify-center">
          {!state.notReady && (
            <button type="button" onClick={() => { setState({ status: 'loading' }); load(); }} className="min-h-11 px-4 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700">
              Try again
            </button>
          )}
          <Link href="/dashboard/workouts" className="min-h-11 px-4 inline-flex items-center justify-center rounded-lg border border-gray-300 text-sm font-semibold text-gray-800 hover:bg-gray-50">
            Back to workouts
          </Link>
        </div>
      </div>
    );
  }

  const { log, exercises } = state.session;
  const finished = !!log.finished_at;
  const elapsed = finished ? null : minutesBetween(log.started_at, now);
  const setsDone = exercises.reduce((sum, ex) => sum + ex.sets.filter((s) => s.kind === 'working').length, 0);
  const setsPlanned = exercises.reduce((sum, ex) => sum + Math.max(ex.sets_planned ?? 0, ex.sets.filter((s) => s.kind === 'working').length), 0);
  const items = groupForDisplay(exercises, cleanBlocks(log.blocks));
  const hasBlocks = items.some((item) => item.type === 'block');

  return (
    <div className="max-w-2xl mx-auto px-4 pt-6 pb-48 space-y-4">
      {/* How far through the workout, kept in view below the top bar while you scroll (plan 76). */}
      {!finished && setsPlanned > 0 && (
        <div className="sticky top-16 z-40 -mx-4 px-4 py-2 bg-white/95 backdrop-blur border-b border-gray-200">
          <div className="flex items-center justify-between text-xs font-medium text-gray-800">
            <span>{setsDone} of {setsPlanned} sets</span>
            <span>
              {setsPlanned - setsDone > 0 ? `${setsPlanned - setsDone} to go` : 'Every planned set done'}
              {elapsed != null ? ` · ${elapsed} min` : ''}
            </span>
          </div>
          <div
            className="mt-1 h-1.5 rounded-full bg-gray-200 overflow-hidden"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={setsPlanned}
            aria-valuenow={Math.min(setsDone, setsPlanned)}
            aria-label={`${setsDone} of ${setsPlanned} sets done`}
          >
            <div className="h-full bg-sky-600 transition-all" style={{ width: `${Math.min(100, (setsDone / setsPlanned) * 100)}%` }} />
          </div>
        </div>
      )}
      <header className="space-y-3">
        <div className="flex items-start gap-2">
          <Link href={finished ? `/dashboard/workouts/${id}` : '/dashboard/workouts'} aria-label={finished ? 'Back to this workout' : 'Back to workouts'} className="min-h-11 min-w-11 flex items-center justify-center rounded-lg hover:bg-gray-100">
            <ArrowLeft className="w-5 h-5 text-gray-700" aria-hidden="true" />
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="text-2xl font-bold text-gray-900 leading-tight">{log.name}</h1>
            <p className="text-sm text-gray-600">
              {longDate(log.date)}
              {finished ? ', finished' : elapsed != null ? `, ${elapsed} min so far` : ''}
              {finished && setsPlanned > 0 ? `, ${setsDone} of ${setsPlanned} sets done` : ''}
            </p>
            {state.session.source && (
              <SourceLink
                label={state.session.source.source_label}
                url={state.session.source.source_url}
                templateId={state.session.source.template_id}
                placement="session"
              />
            )}
          </div>
        </div>

        <label className="min-h-11 inline-flex items-center gap-2 text-sm text-gray-800 cursor-pointer">
          <input
            type="checkbox"
            checked={autoAdvance}
            onChange={(e) => { setAutoAdvanceState(e.target.checked); saveAutoAdvance(e.target.checked); }}
            className="w-5 h-5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
          />
          After Done, go to the next exercise on its own
        </label>

        <fieldset className="flex items-center gap-3">
          <legend className="sr-only">Weight unit</legend>
          <span className="text-sm text-gray-700" aria-hidden="true">Weights in</span>
          <div className="inline-flex rounded-lg border border-gray-300 overflow-hidden">
            {(['lb', 'kg'] as const).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => handleUnit(u)}
                aria-pressed={unit === u}
                aria-label={u === 'lb' ? 'Pounds' : 'Kilograms'}
                className={`min-h-11 min-w-14 px-3 text-sm font-semibold ${unit === u ? 'bg-sky-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
              >
                {u}
              </button>
            ))}
          </div>
        </fieldset>
        {unitError && <p role="alert" className="text-sm text-red-700">{unitError}</p>}
      </header>

      {exercises.length === 0 && (
        <p className="text-sm text-gray-700 bg-white border border-gray-200 rounded-2xl p-4">
          This workout has no exercises yet. Add the first one below.
        </p>
      )}

      {items.map((item) =>
        item.type === 'single' ? (
          <SessionExerciseCard
            key={`${item.exercise.id}-${item.exercise.name}`}
            exercise={item.exercise}
            unit={unit}
            position={item.index + 1}
            label={hasBlocks ? `${item.letter}1` : undefined}
            progressionPercent={state.session.progression_percent ?? 10}
            onSaveSet={handleSaveSet}
            onRemoveSet={handleRemoveSet}
            onChange={handleChangeExercise}
            onRemove={handleRemoveExercise}
            onShowHistory={setHistoryFor}
          />
        ) : (
          <SessionBlockCard
            key={`block-${item.block.key}`}
            block={item.block}
            letter={item.letter}
            exercises={item.exercises.map((m) => m.exercise)}
            unit={unit}
            progressionPercent={state.session.progression_percent ?? 10}
            onSaveSet={handleSaveSet}
            onRemoveSet={handleRemoveSet}
            onChange={handleChangeExercise}
            onRemove={handleRemoveExercise}
            onShowHistory={setHistoryFor}
            onRoundDone={handleRoundDone}
            onFollow={(ex) => { if (autoAdvance) scrollToCard(`card-${ex.id}`); }}
          />
        ),
      )}

      <section aria-labelledby="add-exercise-title" className="bg-white border border-dashed border-gray-300 rounded-2xl p-4 space-y-2">
        <h2 id="add-exercise-title" className="text-sm font-semibold text-gray-900">Add an exercise</h2>
        <div className="flex gap-2 items-start">
          <div className="flex-1 min-w-0">
            <ExercisePicker value={addName} exerciseId={addId} onChange={(name, exerciseId) => { setAddName(name); setAddId(exerciseId); }} placeholder="Search or type a name" />
          </div>
          <button
            type="button"
            onClick={handleAddExercise}
            disabled={adding || !addName.trim()}
            className="min-h-11 px-4 inline-flex items-center gap-1 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" aria-hidden="true" /> {adding ? 'Adding...' : 'Add'}
          </button>
        </div>
        {addError && <p role="alert" className="text-sm text-red-700">{addError}</p>}
      </section>

      {/* Fixed above the mobile bottom bar, within thumb reach. */}
      <div className="fixed inset-x-0 bottom-16 lg:bottom-0 z-40 px-4 pb-3 pt-2 bg-linear-to-t from-gray-50 via-gray-50 to-transparent">
        <div className="max-w-2xl mx-auto space-y-2">
          {rest && (
            <RestTimer startedAt={rest.startedAt} exerciseName={rest.name} minSec={rest.min} maxSec={rest.max} onDismiss={() => setRest(null)} />
          )}
          <button
            type="button"
            onClick={() => {
              setFinishError('');
              // A finished workout keeps its saved minutes; one in progress counts from its start.
              const minutes = log.finished_at ? log.duration_min ?? null : minutesBetween(log.started_at, Date.now());
              setFinishMinutes(minutes == null ? '' : String(minutes));
              setFinishOpen(true);
            }}
            className="w-full min-h-12 rounded-xl bg-gray-900 text-white text-base font-semibold hover:bg-gray-800 shadow-lg"
          >
            {finished ? 'Save and close' : 'Finish workout'}
          </button>
        </div>
      </div>

      <Modal isOpen={finishOpen} onClose={() => setFinishOpen(false)} title={finished ? 'Workout notes' : 'Finish workout'} size="sm">
        <div className="p-6 space-y-4">
          <p className="text-sm text-gray-700">
            {setsDone === 0 ? 'No sets are saved yet.' : `${setsDone} ${setsDone === 1 ? 'set is' : 'sets are'} saved already.`}{' '}
            This {finished ? 'updates' : 'records the end time and'} how it went.
          </p>
          <fieldset>
            <legend className="text-sm font-medium text-gray-900 mb-2">How did it feel?</legend>
            <div className="grid grid-cols-5 gap-1.5">
              {FEELINGS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => setFeeling(feeling === f.value ? null : f.value)}
                  aria-pressed={feeling === f.value}
                  className={`min-h-11 rounded-lg border text-xs font-semibold ${feeling === f.value ? 'bg-fuchsia-600 border-fuchsia-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor="finish-minutes" className="block text-sm font-medium text-gray-900 mb-1">Duration (minutes)</label>
            <input
              id="finish-minutes"
              type="number"
              inputMode="numeric"
              min={0}
              value={finishMinutes}
              onChange={(e) => setFinishMinutes(e.target.value)}
              aria-describedby="finish-minutes-hint"
              className="w-full min-h-11 px-3 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <p id="finish-minutes-hint" className="text-xs text-gray-600 mt-1">
              Counted from when you pressed Start. Change it if the workout ran shorter or longer.
            </p>
          </div>
          <div>
            <label htmlFor="finish-notes" className="block text-sm font-medium text-gray-900 mb-1">Notes</label>
            <textarea
              id="finish-notes"
              value={finishNotes}
              onChange={(e) => setFinishNotes(e.target.value)}
              rows={3}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
              placeholder="Anything to remember next time"
            />
          </div>
          {finishError && <p role="alert" className="text-sm text-red-700">{finishError}</p>}
          <div className="flex flex-col sm:flex-row gap-2">
            <button type="button" onClick={() => setFinishOpen(false)} className="min-h-11 flex-1 rounded-lg border border-gray-300 text-sm font-semibold text-gray-800 hover:bg-gray-50">
              Keep going
            </button>
            <button type="button" onClick={() => handleFinish(log)} disabled={finishing} className="min-h-11 flex-1 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700 disabled:opacity-60">
              {finishing ? 'Saving...' : finished ? 'Save' : 'Finish workout'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={historyFor !== null} onClose={() => setHistoryFor(null)} title={historyFor ? `${historyFor.name} history` : 'History'} size="md">
        <div className="p-6">
          {historyFor && <ExerciseHistoryPanel exerciseId={historyFor.exercise_id} name={historyFor.name} />}
        </div>
      </Modal>
    </div>
  );
}
