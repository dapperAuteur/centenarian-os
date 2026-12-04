'use client';

// One block on the workout screen (plan 75): a superset, circuit, intervals,
// EMOM or AMRAP shown as one card that runs round by round. Each exercise
// shows the set row of the round on screen (round N is set N); the exercise up
// now is marked. Intervals, EMOM and AMRAP have a block clock; an AMRAP counts
// its rounds and extra reps.

import { useState } from 'react';
import { Check } from 'lucide-react';
import {
  amrapScore,
  amrapScoreText,
  blockSummary,
  roundState,
  timerSteps,
  type WorkoutBlock,
} from '@/lib/workouts/blocks';
import type { WeightUnit } from '@/lib/workouts/prescription';
import type { SetKind } from '@/lib/workouts/session-shape';
import SessionExerciseCard from './SessionExerciseCard';
import BlockTimer from './BlockTimer';
import type { SaveResult, SessionExerciseView, SetEntry } from './types';

interface Props {
  block: WorkoutBlock;
  letter: string;
  exercises: SessionExerciseView[];
  unit: WeightUnit;
  progressionPercent: number;
  onSaveSet: (exercise: SessionExerciseView, kind: SetKind, setNumber: number, entry: SetEntry) => Promise<SaveResult>;
  onRemoveSet: (exercise: SessionExerciseView, kind: SetKind, setNumber: number) => Promise<SaveResult>;
  onChange: (exercise: SessionExerciseView, body: Record<string, unknown>) => Promise<string>;
  onRemove: (exercise: SessionExerciseView) => Promise<string>;
  onShowHistory: (exercise: SessionExerciseView) => void;
  /** AMRAP: save a set of every exercise for this round. Resolves to an error message, or ''. */
  onRoundDone: (exercises: SessionExerciseView[], round: number) => Promise<string>;
  /** The block clock moved to this exercise: the screen can scroll to it. */
  onFollow: (exercise: SessionExerciseView) => void;
}

/** Working sets saved, per exercise. */
export function workingCounts(exercises: readonly SessionExerciseView[]): number[] {
  return exercises.map((ex) => new Set(ex.sets.filter((s) => s.kind === 'working').map((s) => s.set_number)).size);
}

export default function SessionBlockCard({
  block, letter, exercises, unit, progressionPercent, onSaveSet, onRemoveSet, onChange, onRemove, onShowHistory, onRoundDone, onFollow,
}: Props) {
  // null: follow the round in progress.
  const [viewRound, setViewRound] = useState<number | 'all' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const counts = workingCounts(exercises);
  const state = roundState(block, counts);
  const plannedMost = Math.max(0, ...exercises.map((ex) => ex.sets_planned ?? 0));
  const roundsTotal = block.kind === 'amrap' ? null : block.rounds ?? (plannedMost || null);
  const lastRound = Math.max(1, roundsTotal ?? 0, state.round, ...counts);
  const shownRound = viewRound === 'all' ? null : viewRound ?? state.round;
  const hasClock = timerSteps(block, exercises.length).length > 0;
  const upNow = state.done ? null : exercises[state.exercise] ?? null;
  const labels = exercises.map((_, i) => `${letter}${i + 1}`);

  const score = block.kind === 'amrap' ? amrapScore(exercises.map((ex) => ex.sets)) : null;
  const status = state.done
    ? `All ${roundsTotal} ${roundsTotal === 1 ? 'round' : 'rounds'} done`
    : block.kind === 'amrap'
      ? `Round ${state.round}${upNow ? `, up now: ${labels[state.exercise]} ${upNow.name}` : ''}`
      : `Round ${state.round}${roundsTotal ? ` of ${roundsTotal}` : ''}${upNow ? `, up now: ${labels[state.exercise]} ${upNow.name}` : ''}`;

  const roundDone = async () => {
    setBusy(true);
    setError('');
    const message = await onRoundDone(exercises, state.round);
    setBusy(false);
    if (message) setError(message);
  };

  const tabClass = (active: boolean) =>
    `min-h-11 min-w-11 px-3 rounded-lg text-sm font-semibold border ${active ? 'bg-fuchsia-600 border-fuchsia-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'}`;

  return (
    <section id={`blockcard-${block.key}`} aria-labelledby={`block-${block.key}-title`} className="scroll-mt-4 border-2 border-fuchsia-200 bg-fuchsia-50/40 rounded-2xl p-3 space-y-3">
      <header className="space-y-1">
        <p className="text-xs font-semibold text-fuchsia-800">Block {letter}</p>
        <h2 id={`block-${block.key}-title`} className="text-lg font-bold text-gray-900 leading-snug">
          {block.label ?? blockSummary(block).split(' · ')[0]}
        </h2>
        <p className="text-sm text-gray-700">{blockSummary(block)}</p>
        {block.notes && <p className="text-sm text-gray-700">{block.notes}</p>}
        <p className="text-sm font-semibold text-gray-900" role="status">
          {status}
          {score && (score.rounds > 0 || score.extraReps > 0) ? `. Score: ${amrapScoreText(score)}` : ''}
        </p>
      </header>

      {hasClock && (
        <BlockTimer
          block={block}
          exerciseNames={exercises.map((ex, i) => `${labels[i]} ${ex.name}`)}
          onExerciseChange={(i) => {
            const ex = exercises[i];
            if (!ex) return;
            // The clock moved on: show that exercise's round and follow it.
            setViewRound(null);
            onFollow(ex);
          }}
        />
      )}

      {block.kind === 'amrap' && (
        <div className="space-y-1">
          <button
            type="button"
            onClick={roundDone}
            disabled={busy}
            className="w-full min-h-11 rounded-xl bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700 disabled:opacity-60 inline-flex items-center justify-center gap-2"
          >
            <Check className="w-4 h-4" aria-hidden="true" /> {busy ? 'Saving...' : `Round ${state.round} done`}
          </button>
          <p className="text-xs text-gray-700">
            Saves a set of each exercise for this round, at last round&apos;s weight and reps or the plan&apos;s. When time runs out, log the reps of the unfinished round in its set rows.
          </p>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        </div>
      )}

      <div role="group" aria-label={`Block ${letter} rounds`} className="flex flex-wrap gap-1">
        {Array.from({ length: Math.min(lastRound, 50) }, (_, i) => i + 1).map((r) => (
          <button key={r} type="button" onClick={() => setViewRound(r)} aria-pressed={shownRound === r} className={tabClass(shownRound === r)}>
            <span className="sr-only">Round </span>{r}
          </button>
        ))}
        <button type="button" onClick={() => setViewRound('all')} aria-pressed={viewRound === 'all'} className={tabClass(viewRound === 'all')}>
          All rounds
        </button>
      </div>

      <div className="space-y-3">
        {exercises.map((ex, i) => (
          <SessionExerciseCard
            key={`${ex.id}-${ex.name}`}
            exercise={ex}
            unit={unit}
            position={i + 1}
            label={labels[i]}
            onlySetNumber={shownRound}
            highlighted={upNow?.id === ex.id && (shownRound == null || shownRound === state.round)}
            progressionPercent={progressionPercent}
            onSaveSet={onSaveSet}
            onRemoveSet={onRemoveSet}
            onChange={onChange}
            onRemove={onRemove}
            onShowHistory={onShowHistory}
          />
        ))}
      </div>
    </section>
  );
}
