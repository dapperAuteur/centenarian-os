'use client';

// The plan for an exercise as a printed program sheet gives it: a rep range, a
// rest range, warm-up sets, effort for the early sets and the last set, what
// the last set is taken to, and the exercises that may stand in for it. The
// set-by-set workout screen reads these as the day's target.

import { useId, useState } from 'react';
import { Plus, X } from 'lucide-react';
import ExercisePicker from '@/components/exercises/ExercisePicker';
import { LAST_SET_TECHNIQUES } from '@/lib/workouts/prescription';
import { MAX_SUBSTITUTIONS } from '@/lib/workouts/exercise-rows';

export interface Substitution {
  name: string;
  exercise_id: string | null;
}

export interface PrescriptionValues {
  reps_min?: number | null;
  reps_max?: number | null;
  rest_sec_min?: number | null;
  rest_sec_max?: number | null;
  warmup_sets_min?: number | null;
  warmup_sets_max?: number | null;
  rpe_early_min?: number | null;
  rpe_early_max?: number | null;
  rpe_last_min?: number | null;
  rpe_last_max?: number | null;
  last_set_technique?: string | null;
  substitutions?: Substitution[] | null;
}

type RangeKey = Exclude<keyof PrescriptionValues, 'last_set_technique' | 'substitutions'>;

/** True when any plan field holds a value, so the form can open the section. */
export function hasPlanValues(values: PrescriptionValues): boolean {
  return (
    [values.reps_min, values.reps_max, values.rest_sec_min, values.rest_sec_max, values.warmup_sets_min, values.warmup_sets_max,
      values.rpe_early_min, values.rpe_early_max, values.rpe_last_min, values.rpe_last_max].some((v) => v != null) ||
    !!values.last_set_technique ||
    (values.substitutions ?? []).length > 0
  );
}

interface Props {
  values: PrescriptionValues;
  /** The exercise these belong to, so a substitution cannot be the exercise itself. */
  exerciseName: string;
  onChange: (changes: Partial<PrescriptionValues>) => void;
  /** The rep and rest ranges are shown in the exercise's main row instead. */
  rangesShownAbove?: boolean;
}

const INPUT = 'w-full min-h-11 px-2 border border-gray-300 rounded-lg text-sm text-gray-900 text-center focus:outline-none focus:ring-2 focus:ring-sky-500';

interface RangeProps {
  legend: string;
  hint?: string;
  low: RangeKey;
  high: RangeKey;
  values: PrescriptionValues;
  onChange: (changes: Partial<PrescriptionValues>) => void;
  step?: number;
  max?: number;
}

export function RangeField({ legend, hint, low, high, values, onChange, step = 1, max }: RangeProps) {
  const id = useId();
  const read = (text: string): number | null => {
    if (text.trim() === '') return null;
    const n = Number(text);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  return (
    <fieldset className="min-w-0">
      <legend className="text-xs font-medium text-gray-700 mb-1">{legend}</legend>
      <div className="flex items-center gap-1.5">
        <label htmlFor={`${id}-low`} className="sr-only">{`${legend}, from`}</label>
        <input
          id={`${id}-low`}
          type="number"
          inputMode="decimal"
          min={0}
          max={max}
          step={step}
          value={values[low] ?? ''}
          onChange={(e) => onChange({ [low]: read(e.target.value) })}
          placeholder="from"
          className={INPUT}
        />
        <span className="text-sm text-gray-600" aria-hidden="true">to</span>
        <label htmlFor={`${id}-high`} className="sr-only">{`${legend}, to`}</label>
        <input
          id={`${id}-high`}
          type="number"
          inputMode="decimal"
          min={0}
          max={max}
          step={step}
          value={values[high] ?? ''}
          onChange={(e) => onChange({ [high]: read(e.target.value) })}
          placeholder="to"
          className={INPUT}
        />
      </div>
      {hint && <p className="text-xs text-gray-600 mt-1">{hint}</p>}
    </fieldset>
  );
}

export default function PrescriptionFields({ values, exerciseName, onChange, rangesShownAbove = false }: Props) {
  const id = useId();
  const [subName, setSubName] = useState('');
  const [subId, setSubId] = useState<string | null>(null);
  const [subError, setSubError] = useState('');
  const substitutions = values.substitutions ?? [];
  const full = substitutions.length >= MAX_SUBSTITUTIONS;

  const addSubstitution = () => {
    const name = subName.trim();
    if (!name) return;
    const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
    if (same(name, exerciseName)) {
      setSubError('That is this exercise. Choose a different one to stand in for it.');
      return;
    }
    if (substitutions.some((s) => same(s.name, name))) {
      setSubError(`${name} is already listed.`);
      return;
    }
    onChange({ substitutions: [...substitutions, { name, exercise_id: subId }] });
    setSubName('');
    setSubId(null);
    setSubError('');
  };

  return (
    <div className="space-y-3 rounded-lg bg-sky-50/60 border border-sky-100 p-3">
      <div>
        <p className="text-sm font-semibold text-gray-900">Set-by-set plan</p>
        <p className="text-xs text-gray-600 mt-0.5">
          Shown as the target when this workout is started with Start. Every field is optional.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {!rangesShownAbove && (
          <>
            <RangeField legend="Reps" low="reps_min" high="reps_max" values={values} onChange={onChange} />
            <RangeField legend="Rest between sets, in seconds" low="rest_sec_min" high="rest_sec_max" values={values} onChange={onChange} step={5} />
          </>
        )}
        <RangeField legend="Warm-up sets" low="warmup_sets_min" high="warmup_sets_max" values={values} onChange={onChange} />
        <RangeField legend="Effort on the early sets (RPE 1 to 10)" low="rpe_early_min" high="rpe_early_max" values={values} onChange={onChange} step={0.5} max={10} />
        <RangeField legend="Effort on the last set (RPE 1 to 10)" low="rpe_last_min" high="rpe_last_max" values={values} onChange={onChange} step={0.5} max={10} />
        <div>
          <label htmlFor={`${id}-technique`} className="block text-xs font-medium text-gray-700 mb-1">The last set is taken to</label>
          <select
            id={`${id}-technique`}
            value={values.last_set_technique ?? ''}
            onChange={(e) => onChange({ last_set_technique: e.target.value || null })}
            className="w-full min-h-11 px-2 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="">Nothing special</option>
            {LAST_SET_TECHNIQUES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <p className="text-xs font-medium text-gray-700 mb-1">
          Substitutions ({substitutions.length} of {MAX_SUBSTITUTIONS})
        </p>
        <p className="text-xs text-gray-600 mb-2">
          Exercises that can stand in for this one. During a workout, Swap lists them first.
        </p>
        {substitutions.length > 0 && (
          <ul className="space-y-1.5 mb-2" aria-label={`Substitutions for ${exerciseName || 'this exercise'}`}>
            {substitutions.map((sub) => (
              <li key={sub.name} className="flex items-center justify-between gap-2 bg-white border border-gray-200 rounded-lg pl-3">
                <span className="text-sm text-gray-900 min-w-0 truncate">{sub.name}</span>
                <button
                  type="button"
                  onClick={() => onChange({ substitutions: substitutions.filter((s) => s.name !== sub.name) })}
                  aria-label={`Remove ${sub.name} from the substitutions`}
                  className="min-h-11 min-w-11 shrink-0 flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {!full && (
          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <ExercisePicker
                value={subName}
                exerciseId={subId}
                onChange={(name, exerciseId) => {
                  setSubName(name);
                  setSubId(exerciseId);
                  setSubError('');
                }}
                placeholder="Search for a substitution"
              />
            </div>
            <button
              type="button"
              onClick={addSubstitution}
              disabled={!subName.trim()}
              className="min-h-11 px-3 shrink-0 inline-flex items-center gap-1 rounded-lg bg-sky-600 text-white text-sm font-medium hover:bg-sky-700 disabled:opacity-60"
            >
              <Plus className="w-4 h-4" aria-hidden="true" /> Add
            </button>
          </div>
        )}
        {subError && <p role="alert" className="text-xs text-red-700 mt-1">{subError}</p>}
      </div>
    </div>
  );
}
