'use client';

// Counts up from the moment a set is saved, against the plan's rest range.
// It runs from a start time, not a tick count, so it stays right when the
// phone sleeps or the tab is in the background.

import { useEffect, useState } from 'react';
import { Timer, X } from 'lucide-react';
import { formatClock, formatRest } from '@/lib/workouts/format';

interface Props {
  /** Epoch milliseconds when the set was saved. */
  startedAt: number;
  exerciseName: string;
  minSec: number | null;
  maxSec: number | null;
  onDismiss: () => void;
}

export default function RestTimer({ startedAt, exerciseName, minSec, maxSec, onDismiss }: Props) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const elapsed = Math.max(0, (now - startedAt) / 1000);
  const ready = minSec != null && elapsed >= minSec;
  const over = maxSec != null && elapsed >= maxSec;
  const target = formatRest(minSec, maxSec);
  const state = over ? 'Rest is over' : ready ? 'Ready when you are' : 'Resting';

  return (
    <div
      className={`rounded-2xl border px-4 py-2 flex items-center gap-3 shadow-lg ${
        over ? 'bg-amber-50 border-amber-300' : ready ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-gray-200'
      }`}
    >
      <Timer className="w-5 h-5 text-gray-600 shrink-0" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-gray-900">
          <span role="timer" aria-label={`Rest time ${formatClock(elapsed)}`} className="tabular-nums text-lg mr-2">
            {formatClock(elapsed)}
          </span>
          {state}
        </p>
        <p className="text-xs text-gray-600 truncate">
          {target ? `Rest ${target} after ${exerciseName}` : `After ${exerciseName}`}
        </p>
        {/* Announced once when the state changes, not every second. */}
        <span className="sr-only" role="status">{ready || over ? state : ''}</span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Close rest timer"
        className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}
