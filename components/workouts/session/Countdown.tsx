'use client';

// A countdown for one timed exercise (a 45-second plank, a 40-second station):
// press Start, it beeps at 3, 2, 1 and at zero.

import { useEffect, useMemo, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { formatClock } from '@/lib/workouts/format';
import { timerPosition, type TimerStep } from '@/lib/workouts/blocks';
import { timerSoundOn } from '@/lib/workouts/beeper';
import { useScreenOn, useStopwatch, useTimerCues } from './useTimer';

interface Props {
  seconds: number;
  /** What it times, for screen readers: "Plank". */
  name: string;
}

export default function Countdown({ seconds, name }: Props) {
  const steps = useMemo<TimerStep[]>(() => [{ kind: 'work', round: 1, exercise: 0, seconds }], [seconds]);
  const { elapsed, running, start, pause, reset } = useStopwatch();
  const [soundOn, setSoundOn] = useState(true);
  useEffect(() => setSoundOn(timerSoundOn()), []);
  const position = timerPosition(steps, elapsed);
  useTimerCues(position, running, soundOn);
  useScreenOn(running);

  useEffect(() => {
    if (position.done && running) pause();
  }, [position.done, running, pause]);

  const started = elapsed > 0;
  return (
    <div className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 ${position.done ? 'bg-emerald-50 border-emerald-300' : running ? 'bg-sky-50 border-sky-300' : 'bg-gray-50 border-gray-200'}`}>
      <span role="timer" aria-label={`${name} timer, ${formatClock(position.done ? 0 : position.secondsLeft)} left`} className="text-xl font-bold tabular-nums text-gray-900">
        {position.done ? '0:00' : formatClock(position.secondsLeft)}
      </span>
      <span className="text-xs text-gray-700 flex-1">{position.done ? 'Time. Log it below.' : running ? 'Go' : started ? 'Paused' : `${formatClock(seconds)} timer`}</span>
      <span className="sr-only" role="status">{position.done ? 'Time is up' : ''}</span>
      {running ? (
        <button type="button" onClick={pause} aria-label={`Pause the ${name} timer`} className="min-h-11 min-w-11 flex items-center justify-center rounded-lg bg-gray-900 text-white hover:bg-gray-800">
          <Pause className="w-4 h-4" aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => { if (position.done) reset(); start(); }}
          aria-label={`Start the ${name} timer`}
          className="min-h-11 min-w-11 flex items-center justify-center rounded-lg bg-sky-600 text-white hover:bg-sky-700"
        >
          <Play className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
      <button type="button" onClick={reset} disabled={!started} aria-label={`Reset the ${name} timer`} className="min-h-11 min-w-11 flex items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40">
        <RotateCcw className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}
