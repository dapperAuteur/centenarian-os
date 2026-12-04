'use client';

// One exercise on the workout screen: what the plan asks for today, what was
// done last time, a suggestion, and a row per set that saves as it is entered.

import { useState } from 'react';
import Link from 'next/link';
import { ChartLine, ExternalLink, Plus, Repeat, Trash2 } from 'lucide-react';
import ExercisePicker from '@/components/exercises/ExercisePicker';
import { DEFAULT_WEIGHT_STEP, convertWeight, roundToStep, suggestNext, type WeightUnit } from '@/lib/workouts/prescription';
import { formatRange, formatSetsLine, suggestionText, targetParts } from '@/lib/workouts/format';
import { MAX_SETS_PER_EXERCISE, type SetKind } from '@/lib/workouts/session-shape';
import SetRow from './SetRow';
import Countdown from './Countdown';
import type { SaveResult, SessionExerciseView, SetEntry, SetView } from './types';

interface Props {
  /** Percent more weight or reps for the suggestion (the program's rule). */
  progressionPercent?: number;
  exercise: SessionExerciseView;
  unit: WeightUnit;
  position: number;
  onSaveSet: (exercise: SessionExerciseView, kind: SetKind, setNumber: number, entry: SetEntry) => Promise<SaveResult>;
  onRemoveSet: (exercise: SessionExerciseView, kind: SetKind, setNumber: number) => Promise<SaveResult>;
  /** Changes planned sets, the note, or swaps the exercise. Resolves to an error message, or '' when saved. */
  onChange: (exercise: SessionExerciseView, body: Record<string, unknown>) => Promise<string>;
  onRemove: (exercise: SessionExerciseView) => Promise<string>;
  onShowHistory: (exercise: SessionExerciseView) => void;
  /** "A2": its place in the workout. Without it the card says "Exercise 3". */
  label?: string;
  /** Inside a block: show only this round's set row (round N is set N). */
  onlySetNumber?: number | null;
  /** Inside a block: this exercise is up now. */
  highlighted?: boolean;
}

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const shortDate = (date: string) => DAY.format(new Date(`${date.slice(0, 10)}T12:00:00Z`));

const EXTENDED_TECHNIQUES = new Set(['failure_partials', 'myo_reps', 'drop_set', 'rest_pause']);

export default function SessionExerciseCard({
  exercise, unit, position, progressionPercent = 10, onSaveSet, onRemoveSet, onChange, onRemove, onShowHistory,
  label, onlySetNumber = null, highlighted = false,
}: Props) {
  const [warmupRows, setWarmupRows] = useState(0);
  const [panel, setPanel] = useState<'none' | 'swap' | 'remove' | 'how'>('none');
  const [swapName, setSwapName] = useState('');
  const [swapId, setSwapId] = useState<string | null>(null);
  const [notes, setNotes] = useState(exercise.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const savedOf = (kind: SetKind) => exercise.sets.filter((s) => s.kind === kind);
  const savedAt = (kind: SetKind, n: number): SetView | null => exercise.sets.find((s) => s.kind === kind && s.set_number === n) ?? null;
  const highest = (kind: SetKind) => savedOf(kind).reduce((max, s) => Math.max(max, s.set_number), 0);

  const workingCount = Math.min(Math.max(exercise.sets_planned ?? 0, highest('working'), 1), MAX_SETS_PER_EXERCISE);
  // Inside a block one round shows at a time; an AMRAP can go past its planned sets.
  const roundView = onlySetNumber != null && onlySetNumber >= 1 && onlySetNumber <= MAX_SETS_PER_EXERCISE;
  const workingNumbers = roundView ? [onlySetNumber as number] : Array.from({ length: workingCount }, (_, i) => i + 1);
  const timedSeconds = exercise.is_timed ? exercise.duration_sec ?? exercise.reps_max ?? exercise.reps_min ?? null : null;
  const warmupCount = Math.min(Math.max(warmupRows, highest('warmup')), MAX_SETS_PER_EXERCISE);

  // The suggestion for today, from last time. A first-time exercise takes the
  // plan's starting weight when the template gives one.
  const suggestion = exercise.is_timed
    ? null
    : suggestNext({ lastSets: exercise.last?.sets ?? [], repsMin: exercise.reps_min, repsMax: exercise.reps_max, unit, percent: progressionPercent });
  const planWeight =
    exercise.target_weight_lbs != null
      ? roundToStep(convertWeight(exercise.target_weight_lbs, 'lb', unit), 0.5)
      : null;
  const suggestedWeight = suggestion?.basis === 'first_time' ? planWeight : suggestion?.weight ?? null;
  const suggestedReps = suggestion?.reps ?? (exercise.is_timed ? exercise.reps_min ?? null : null);
  const suggestionLine = suggestion
    ? suggestion.basis === 'first_time' && planWeight != null && suggestion.reps != null
      ? `First time logging this. The plan starts at ${planWeight} ${unit} × ${suggestion.reps} reps.`
      : suggestionText(suggestion, unit, exercise.reps_max ?? exercise.reps_min)
    : '';

  const target = targetParts(exercise);
  const warmupHint = formatRange(exercise.warmup_sets_min, exercise.warmup_sets_max);
  const substitutions = (exercise.substitutions ?? []).filter((s) => s.name.trim().toLowerCase() !== exercise.name.trim().toLowerCase());
  const lastLine = exercise.last ? formatSetsLine(exercise.last.sets, unit, { bodyweight: exercise.is_bodyweight }) : '';
  const step = DEFAULT_WEIGHT_STEP[unit];

  const run = async (action: () => Promise<string>, closePanel = true) => {
    setBusy(true);
    setError('');
    const message = await action();
    setBusy(false);
    if (message) setError(message);
    else if (closePanel) setPanel('none');
  };

  const swapTo = (name: string, exerciseId: string | null) =>
    run(() => onChange(exercise, { swap_to: { name, exercise_id: exerciseId } }));

  const toggle = (next: 'swap' | 'remove' | 'how') => {
    setError('');
    setPanel((current) => (current === next ? 'none' : next));
  };

  const headingId = `ex-${exercise.id}-title`;
  const actionClass =
    'min-h-11 px-3 inline-flex items-center gap-1.5 rounded-lg border border-gray-200 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60';

  return (
    <section
      id={`card-${exercise.id}`}
      aria-labelledby={headingId}
      className={`scroll-mt-4 bg-white border rounded-2xl p-4 space-y-3 ${highlighted ? 'border-sky-500 ring-2 ring-sky-200' : 'border-gray-200'}`}
    >
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium text-gray-600">
            {label ?? `Exercise ${position}`}
            {highlighted && <span className="ml-2 text-sky-800 font-semibold">Up now</span>}
          </p>
          <h2 id={headingId} className="text-lg font-bold text-gray-900 leading-snug">{exercise.name}</h2>
          {exercise.substituted_for && (
            <p className="text-xs text-fuchsia-700 mt-0.5">In place of {exercise.substituted_for}</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => toggle('remove')}
          aria-expanded={panel === 'remove'}
          aria-label={`Remove ${exercise.name} from this workout`}
          className="min-h-11 min-w-11 -mt-1 -mr-1 shrink-0 flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100"
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
        </button>
      </header>

      {target.length > 0 && (
        <dl className="flex flex-wrap gap-x-4 gap-y-1">
          {target.map((part) => (
            <div key={part.label} className="flex items-baseline gap-1">
              <dt className="text-xs text-gray-600">{part.label}</dt>
              <dd className="text-sm font-semibold text-gray-900">{part.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {exercise.plan_notes && (
        <p className="text-sm text-gray-700 bg-gray-50 rounded-xl px-3 py-2">
          <span className="font-medium text-gray-900">From the plan: </span>
          {exercise.plan_notes}
        </p>
      )}

      <div className="text-sm space-y-0.5">
        <p className="text-gray-700">
          <span className="font-medium text-gray-900">Last time: </span>
          {exercise.last && lastLine
            ? `${lastLine} (${shortDate(exercise.last.date)}${exercise.last.from_summary ? ', logged as one line' : ''})`
            : 'no earlier record of this exercise.'}
        </p>
        {suggestionLine && <p className="text-sky-800 font-medium">{suggestionLine}</p>}
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onShowHistory(exercise)} className={actionClass}>
          <ChartLine className="w-4 h-4" aria-hidden="true" /> History
        </button>
        <button type="button" onClick={() => toggle('swap')} aria-expanded={panel === 'swap'} className={actionClass}>
          <Repeat className="w-4 h-4" aria-hidden="true" /> Swap
        </button>
        <button type="button" onClick={() => toggle('how')} aria-expanded={panel === 'how'} className={actionClass}>
          How to do it
        </button>
      </div>

      {panel === 'how' && (
        <div className="bg-gray-50 rounded-xl px-3 py-3 text-sm text-gray-700 space-y-2">
          {exercise.exercises?.instructions ? <p>{exercise.exercises.instructions}</p> : null}
          {exercise.exercises?.form_cues ? (
            <p><span className="font-medium text-gray-900">Form cues: </span>{exercise.exercises.form_cues}</p>
          ) : null}
          {!exercise.exercises?.instructions && !exercise.exercises?.form_cues && (
            <p>This exercise has no instructions saved. Add it from the System Library to get them.</p>
          )}
          <div className="flex flex-wrap gap-x-4">
            {exercise.exercises?.video_url && (
              <a href={exercise.exercises.video_url} target="_blank" rel="noopener noreferrer" className="min-h-11 inline-flex items-center gap-1 text-sky-700 font-medium hover:underline">
                Watch a demo <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}
            <Link
              href={exercise.exercise_id ? `/dashboard/exercises/${exercise.exercise_id}` : `/dashboard/exercises?tab=system&search=${encodeURIComponent(exercise.name)}`}
              target="_blank"
              className="min-h-11 inline-flex items-center gap-1 text-sky-700 font-medium hover:underline"
            >
              Open in the exercise library <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}

      {panel === 'swap' && (
        <div className="bg-gray-50 rounded-xl px-3 py-3 space-y-3">
          <p className="text-sm text-gray-700">
            Swap for today only. The plan keeps {exercise.substituted_for ?? exercise.name}, and sets already saved stay with this row.
          </p>
          {exercise.substituted_for && (
            <button type="button" disabled={busy} onClick={() => swapTo(exercise.substituted_for as string, null)} className={`${actionClass} bg-white w-full justify-start`}>
              Back to {exercise.substituted_for}
            </button>
          )}
          {substitutions.length > 0 && (
            <ul className="space-y-2" aria-label="Substitutions from the plan">
              {substitutions.map((sub) => (
                <li key={sub.name} className="flex items-center gap-2">
                  <button type="button" disabled={busy} onClick={() => swapTo(sub.name, sub.exercise_id)} className={`${actionClass} bg-white flex-1 justify-start`}>
                    Use {sub.name}
                  </button>
                  <Link
                    href={sub.exercise_id ? `/dashboard/exercises/${sub.exercise_id}` : `/dashboard/exercises?tab=system&search=${encodeURIComponent(sub.name)}`}
                    target="_blank"
                    aria-label={`Learn about ${sub.name}`}
                    className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-sky-700 hover:bg-white"
                  >
                    <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <div>
            <p className="text-xs font-medium text-gray-700 mb-1">Or any other exercise</p>
            <div className="flex gap-2 items-start">
              <div className="flex-1 min-w-0">
                <ExercisePicker value={swapName} exerciseId={swapId} onChange={(name, id) => { setSwapName(name); setSwapId(id); }} placeholder="Search exercises" />
              </div>
              <button
                type="button"
                disabled={busy || !swapName.trim()}
                onClick={() => swapTo(swapName.trim(), swapId)}
                className="min-h-11 px-3 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700 disabled:opacity-50"
              >
                Swap
              </button>
            </div>
          </div>
        </div>
      )}

      {panel === 'remove' && (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-xl px-3 py-3">
          <p className="text-sm text-red-900 font-medium">Remove {exercise.name} and its {exercise.sets.length} saved {exercise.sets.length === 1 ? 'set' : 'sets'} from this workout?</p>
          <div className="mt-2 flex flex-col sm:flex-row gap-2">
            <button type="button" onClick={() => setPanel('none')} className="min-h-11 px-4 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700">
              Keep it
            </button>
            <button type="button" disabled={busy} onClick={() => run(() => onRemove(exercise))} className="min-h-11 px-4 rounded-lg border border-red-300 text-red-800 text-sm font-semibold hover:bg-red-100 disabled:opacity-60">
              Remove exercise
            </button>
          </div>
        </div>
      )}

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

      {timedSeconds != null && timedSeconds > 0 && <Countdown seconds={timedSeconds} name={exercise.name} />}

      <div className="space-y-1">
        <div className="grid grid-cols-[2.75rem_1.3fr_1fr_0.9fr_auto] gap-1.5 px-2 text-[11px] font-medium text-gray-600" aria-hidden="true">
          <span />
          <span className="text-center">{exercise.is_bodyweight ? `Added (${unit})` : `Weight (${unit})`}</span>
          <span className="text-center">{exercise.is_timed ? 'Seconds' : 'Reps'}</span>
          <span className="text-center">RPE</span>
          <span className="min-w-16" />
        </div>

        {!roundView && Array.from({ length: warmupCount }, (_, i) => i + 1).map((n) => (
          <SetRow
            key={`w-${n}-${unit}`}
            idPrefix={`${exercise.id}-w${n}`}
            label={`Warm-up ${n}`}
            shortLabel={`Warm ${n}`}
            unit={unit}
            saved={savedAt('warmup', n)}
            suggestedWeight={null}
            suggestedReps={null}
            isTimed={exercise.is_timed}
            isBodyweight={exercise.is_bodyweight}
            showExtraReps={false}
            onSave={(entry) => onSaveSet(exercise, 'warmup', n, entry)}
            onRemove={() => onRemoveSet(exercise, 'warmup', n)}
          />
        ))}

        {workingNumbers.map((n) => (
          <SetRow
            key={`s-${n}-${unit}`}
            idPrefix={`${exercise.id}-s${n}`}
            label={roundView ? `Round ${n}` : `Set ${n}`}
            shortLabel={roundView ? `Rd ${n}` : undefined}
            unit={unit}
            saved={savedAt('working', n)}
            suggestedWeight={suggestedWeight}
            suggestedReps={suggestedReps}
            isTimed={exercise.is_timed}
            isBodyweight={exercise.is_bodyweight}
            showExtraReps={n === workingCount && EXTENDED_TECHNIQUES.has(exercise.last_set_technique ?? '')}
            onSave={(entry) => onSaveSet(exercise, 'working', n, entry)}
            onRemove={() => onRemoveSet(exercise, 'working', n)}
          />
        ))}
      </div>

      {!roundView && (
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || workingCount >= MAX_SETS_PER_EXERCISE}
          onClick={() => run(() => onChange(exercise, { sets_planned: workingCount + 1 }), false)}
          className={actionClass}
        >
          <Plus className="w-4 h-4" aria-hidden="true" /> Add set
        </button>
        {workingCount > 1 && !savedAt('working', workingCount) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => onChange(exercise, { sets_planned: workingCount - 1 }), false)}
            className={actionClass}
          >
            Remove last set
          </button>
        )}
        <button
          type="button"
          disabled={warmupCount >= MAX_SETS_PER_EXERCISE}
          onClick={() => setWarmupRows(warmupCount + 1)}
          className={actionClass}
        >
          <Plus className="w-4 h-4" aria-hidden="true" /> Warm-up set{warmupHint && warmupHint !== '0' ? ` (plan: ${warmupHint})` : ''}
        </button>
      </div>
      )}

      <div>
        <label htmlFor={`${exercise.id}-notes`} className="block text-xs font-medium text-gray-600 mb-1">Your notes for this exercise</label>
        <input
          id={`${exercise.id}-notes`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => {
            if ((exercise.notes ?? '') !== notes.trim()) run(() => onChange(exercise, { notes }), false);
          }}
          placeholder={`For example: seat height 4, or a ${step} ${unit} jump felt easy`}
          className="w-full min-h-11 px-3 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
        />
      </div>
    </section>
  );
}
