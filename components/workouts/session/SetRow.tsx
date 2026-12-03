'use client';

// One set on the workout screen: weight, reps (or seconds), effort, and a Done
// button that saves it. Saving again updates the same set.

import { useState } from 'react';
import { Check, CloudOff, Loader2 } from 'lucide-react';
import type { WeightUnit } from '@/lib/workouts/prescription';
import { displayWeight, trimNumber } from '@/lib/workouts/format';
import type { SaveResult, SetEntry, SetView } from './types';

interface Props {
  /** Unique within the page; used for input ids. */
  idPrefix: string;
  /** "Set 1", "Warm-up 2". Read by screen readers on every control of the row. */
  label: string;
  /** What the narrow first column shows when the label does not fit: "Warm 2". */
  shortLabel?: string;
  unit: WeightUnit;
  saved: SetView | null;
  /** Shown as placeholders, and used when Done is pressed with nothing typed. */
  suggestedWeight: number | null;
  suggestedReps: number | null;
  isTimed: boolean;
  isBodyweight: boolean;
  /** The last working set of an exercise whose plan extends it past the main count. */
  showExtraReps: boolean;
  onSave: (entry: SetEntry) => Promise<SaveResult>;
  onRemove: () => Promise<SaveResult>;
}

const numberOrNull = (text: string): number | null => {
  const trimmed = text.trim().replace(',', '.');
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : NaN;
};

const text = (value: number | null | undefined) => (value == null ? '' : trimNumber(value));

export default function SetRow({
  idPrefix, label, shortLabel, unit, saved, suggestedWeight, suggestedReps, isTimed, isBodyweight, showExtraReps, onSave, onRemove,
}: Props) {
  const [weight, setWeight] = useState(() => (saved ? text(displayWeight(saved, unit)) : ''));
  const [reps, setReps] = useState(() => text(saved ? (isTimed ? saved.duration_sec : saved.reps) : null));
  const [rpe, setRpe] = useState(() => text(saved?.rpe));
  const [extra, setExtra] = useState(() => text(saved?.extra_reps));
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'queued'>(saved ? 'saved' : 'idle');
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');

  const edit = (setter: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setter(e.target.value);
    setDirty(true);
    setError('');
  };

  const handleDone = async () => {
    let w = numberOrNull(weight);
    let r = numberOrNull(reps);
    const effort = numberOrNull(rpe);
    const more = numberOrNull(extra);
    // An empty box records the suggestion shown in it, so what is on screen is
    // what is saved: Done with nothing typed records the whole suggestion.
    if (w === null && suggestedWeight != null) {
      w = suggestedWeight;
      setWeight(text(w));
    }
    if (r === null && suggestedReps != null) {
      r = suggestedReps;
      setReps(text(r));
    }
    if ([w, r, effort, more].some((n) => Number.isNaN(n))) {
      setError('Use numbers only.');
      return;
    }
    if (r === null) {
      setError(isTimed ? 'Enter the seconds for this set.' : 'Enter the reps for this set.');
      return;
    }
    if (effort !== null && (effort < 1 || effort > 10)) {
      setError('Effort (RPE) is a number from 1 to 10.');
      return;
    }
    setStatus('saving');
    setError('');
    const result = await onSave({
      weight: w,
      reps: isTimed ? null : r,
      duration_sec: isTimed ? r : null,
      rpe: effort,
      extra_reps: showExtraReps ? more : null,
    });
    if (result.state === 'error') {
      setStatus(saved ? 'saved' : 'idle');
      setError(result.message);
      return;
    }
    setStatus(result.state);
    setDirty(false);
  };

  const handleRemove = async () => {
    setStatus('saving');
    const result = await onRemove();
    if (result.state === 'error') {
      setStatus('saved');
      setError(result.message);
      return;
    }
    setWeight('');
    setReps('');
    setRpe('');
    setExtra('');
    setDirty(false);
    setStatus('idle');
  };

  const done = (status === 'saved' || status === 'queued') && !dirty;
  const inputClass =
    'w-full min-h-11 px-2 border border-gray-300 rounded-lg text-base text-gray-900 text-center focus:outline-none focus:ring-2 focus:ring-sky-500';
  const repsLabel = isTimed ? 'seconds' : 'reps';

  return (
    <div className={`rounded-xl px-2 py-1.5 ${done ? 'bg-emerald-50' : ''}`}>
      <div className="grid grid-cols-[2.75rem_1.3fr_1fr_0.9fr_auto] items-center gap-1.5">
        <span className="text-xs font-semibold text-gray-700 leading-tight">{shortLabel ?? label}</span>
        <div>
          <label htmlFor={`${idPrefix}-w`} className="sr-only">{isBodyweight ? `${label} added weight in ${unit}, empty for bodyweight alone` : `${label} weight in ${unit}`}</label>
          <input
            id={`${idPrefix}-w`}
            inputMode="decimal"
            value={weight}
            onChange={edit(setWeight)}
            placeholder={suggestedWeight != null ? trimNumber(suggestedWeight) : isBodyweight ? 'BW' : unit}
            className={inputClass}
            autoComplete="off"
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-r`} className="sr-only">{`${label} ${repsLabel}`}</label>
          <input
            id={`${idPrefix}-r`}
            inputMode="numeric"
            value={reps}
            onChange={edit(setReps)}
            placeholder={suggestedReps != null ? String(suggestedReps) : repsLabel}
            className={inputClass}
            autoComplete="off"
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-e`} className="sr-only">{`${label} effort, RPE 1 to 10`}</label>
          <input
            id={`${idPrefix}-e`}
            inputMode="decimal"
            value={rpe}
            onChange={edit(setRpe)}
            placeholder="RPE"
            className={inputClass}
            autoComplete="off"
          />
        </div>
        <button
          type="button"
          onClick={handleDone}
          disabled={status === 'saving'}
          aria-label={done ? `${label} saved` : dirty && saved ? `Update ${label}` : `Mark ${label} done`}
          className={`min-h-11 min-w-16 px-2 rounded-lg text-sm font-semibold flex items-center justify-center gap-1 transition disabled:opacity-60 ${
            done ? 'bg-emerald-600 text-white' : 'bg-sky-600 text-white hover:bg-sky-700'
          }`}
        >
          {status === 'saving' ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : done ? (
            <Check className="w-4 h-4" aria-hidden="true" />
          ) : null}
          {status === 'saving' ? 'Saving' : done ? 'Saved' : dirty && saved ? 'Update' : 'Done'}
        </button>
      </div>

      {showExtraReps && (
        <div className="mt-1.5 flex items-center gap-2 pl-[3.1rem]">
          <label htmlFor={`${idPrefix}-x`} className="text-xs text-gray-600">Extra reps past the main count</label>
          <input
            id={`${idPrefix}-x`}
            inputMode="numeric"
            value={extra}
            onChange={edit(setExtra)}
            className="w-16 min-h-11 px-2 border border-gray-300 rounded-lg text-base text-center focus:outline-none focus:ring-2 focus:ring-sky-500"
            autoComplete="off"
          />
        </div>
      )}

      {(saved || status === 'queued') && (
        <div className="flex items-center justify-between pl-[3.1rem]">
          <p role="status" className="text-xs text-gray-600 flex items-center gap-1">
            {status === 'queued' && (
              <>
                <CloudOff className="w-3.5 h-3.5" aria-hidden="true" />
                Saved on this device. It is sent when you are back online.
              </>
            )}
          </p>
          {saved && (
            <button
              type="button"
              onClick={handleRemove}
              disabled={status === 'saving'}
              className="min-h-11 px-2 text-xs font-medium text-gray-600 hover:text-red-700 underline-offset-2 hover:underline disabled:opacity-60"
            >
              Clear {label.toLowerCase()}
            </button>
          )}
        </div>
      )}

      {error && <p role="alert" className="mt-1 pl-[3.1rem] text-xs text-red-700">{error}</p>}
    </div>
  );
}
