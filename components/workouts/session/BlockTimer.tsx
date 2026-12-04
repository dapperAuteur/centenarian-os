'use client';

// The clock of an intervals, EMOM or AMRAP block. It shows the time left in
// the current step, what to do now and what comes next, beeps at 3, 2, 1 and
// at each switch, and keeps the screen on while it runs.

import { useEffect, useMemo, useState } from 'react';
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { formatClock } from '@/lib/workouts/format';
import { timerPosition, timerSteps, type TimerStep, type WorkoutBlock } from '@/lib/workouts/blocks';
import { setTimerSound, timerSoundOn } from '@/lib/workouts/beeper';
import { useScreenOn, useStopwatch, useTimerCues } from './useTimer';

interface Props {
  block: WorkoutBlock;
  /** "A1 Push-up", in block order. */
  exerciseNames: string[];
  /** Called when the step moves to another exercise, so the screen can follow. */
  onExerciseChange?: (exerciseIndex: number) => void;
}

export default function BlockTimer({ block, exerciseNames, onExerciseChange }: Props) {
  const steps = useMemo(() => timerSteps(block, exerciseNames.length), [block, exerciseNames.length]);
  const { elapsed, running, start, pause, reset } = useStopwatch();
  const [soundOn, setSoundOn] = useState(true);
  useEffect(() => setSoundOn(timerSoundOn()), []);

  const position = timerPosition(steps, elapsed);
  useTimerCues(position, running, soundOn);
  useScreenOn(running);

  useEffect(() => {
    if (position.done && running) pause();
  }, [position.done, running, pause]);

  const currentExercise = position.step?.exercise ?? -1;
  useEffect(() => {
    if (running && currentExercise >= 0) onExerciseChange?.(currentExercise);
    // Only when the exercise changes, not every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentExercise, running]);

  if (steps.length === 0) return null;

  const started = elapsed > 0;
  const totalLeft = Math.max(0, Math.ceil(position.totalSeconds - elapsed));
  const roundsTotal = block.kind === 'intervals' ? block.rounds : block.kind === 'emom' ? Math.ceil(steps.length / Math.max(1, exerciseNames.length)) : null;
  const next = steps[position.index + 1] ?? null;

  const describe = (step: TimerStep | null): string => {
    if (!step) return 'Done';
    if (block.kind === 'amrap') return 'Go: as many rounds as you can';
    const name = exerciseNames[step.exercise] ?? '';
    if (step.kind === 'work') return name;
    if (step.kind === 'round_rest') return `Rest between rounds. Next: ${name}`;
    return `Rest. Next: ${name}`;
  };

  const phaseClass = position.done
    ? 'bg-emerald-50 border-emerald-300'
    : position.step?.kind === 'work'
      ? 'bg-sky-50 border-sky-300'
      : 'bg-amber-50 border-amber-300';

  const phaseWord = position.done ? 'Finished' : position.step?.kind === 'work' ? (block.kind === 'amrap' ? 'Time left' : 'Work') : 'Rest';

  return (
    <div className={`rounded-xl border px-3 py-3 space-y-2 ${phaseClass}`}>
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-700">{phaseWord}</p>
          <p
            role="timer"
            aria-label={`${phaseWord}, ${formatClock(position.secondsLeft)} left`}
            className="text-4xl font-bold tabular-nums text-gray-900 leading-none"
          >
            {position.done ? '0:00' : formatClock(position.secondsLeft)}
          </p>
          <p className="text-sm font-medium text-gray-900 mt-1">{describe(position.step)}</p>
          {/* Announced when the step changes, not every second. */}
          <span className="sr-only" role="status">{started ? describe(position.step) : ''}</span>
        </div>
        <div className="flex flex-col gap-1 shrink-0">
          {running ? (
            <button type="button" onClick={pause} aria-label="Pause the block timer" className="min-h-11 min-w-11 flex items-center justify-center rounded-lg bg-gray-900 text-white hover:bg-gray-800">
              <Pause className="w-5 h-5" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => { if (position.done) reset(); start(); }}
              aria-label={position.done ? 'Start the block timer again' : started ? 'Resume the block timer' : 'Start the block timer'}
              className="min-h-11 min-w-11 flex items-center justify-center rounded-lg bg-sky-600 text-white hover:bg-sky-700"
            >
              <Play className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
          <button type="button" onClick={reset} disabled={!started} aria-label="Reset the block timer" className="min-h-11 min-w-11 flex items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40">
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-700">
        {roundsTotal != null && position.step && <span>Round {position.step.round} of {roundsTotal}</span>}
        {block.kind !== 'amrap' && <span>{formatClock(totalLeft)} left in the block</span>}
        {next && block.kind !== 'amrap' && <span>Then: {describe(next)}</span>}
        <button
          type="button"
          onClick={() => { const on = !soundOn; setSoundOn(on); setTimerSound(on); }}
          aria-pressed={soundOn}
          className="ml-auto min-h-11 px-2 inline-flex items-center gap-1 rounded-lg text-gray-700 hover:bg-white/60"
        >
          {soundOn ? <Volume2 className="w-4 h-4" aria-hidden="true" /> : <VolumeX className="w-4 h-4" aria-hidden="true" />}
          {soundOn ? 'Sound on' : 'Sound off'}
        </button>
      </div>
      {!started && (
        <p className="text-xs text-gray-700">Press Start when you begin. It beeps at 3, 2, 1 and at each switch; keep the screen open.</p>
      )}
    </div>
  );
}
