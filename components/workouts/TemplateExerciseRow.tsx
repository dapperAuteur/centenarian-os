'use client';

import { useId, useState } from 'react';
import { ChevronDown, ChevronUp, GripVertical, SlidersHorizontal, Trash2 } from 'lucide-react';
import ExercisePicker from '@/components/exercises/ExercisePicker';
import PrescriptionFields, { hasPlanValues, type PrescriptionValues } from './PrescriptionFields';

export interface TemplateExercise extends PrescriptionValues {
  /** The saved row's id, sent back so an edit updates the row in place. */
  id?: string;
  name: string;
  exercise_id?: string | null;
  sets?: number | null;
  reps?: number | null;
  weight_lbs?: number | null;
  duration_sec?: number | null;
  rest_sec?: number | null;
  notes?: string | null;
  equipment_id?: string | null;
  is_circuit?: boolean;
  is_negative?: boolean;
  is_isometric?: boolean;
  to_failure?: boolean;
  is_superset?: boolean;
  superset_group?: number | null;
  is_balance?: boolean;
  is_unilateral?: boolean;
  percent_of_max?: number | null;
  rpe?: number | null;
  tempo?: string | null;
  distance_miles?: number | null;
  hold_sec?: number | null;
  phase?: string | null;
  is_bodyweight?: boolean;
  is_timed?: boolean;
  per_side?: boolean;
  /** The block it belongs to (migration 238), or null for straight sets on its own. */
  block_key?: string | null;
}

interface Props {
  exercise: TemplateExercise;
  onChange: (ex: TemplateExercise) => void;
  onRemove: () => void;
  equipment?: { id: string; name: string }[];
  /** Show the set-by-set plan fields. Off until the database has their columns (migration 235). */
  showPlan?: boolean;
  /** "A1": where the row sits in the workout. */
  label?: string;
  /** Set when the row's block decides its sets ("3 rounds"): the Sets box shows this instead. */
  setsFromBlock?: string | null;
  /** Shown above the name: the block picker and move buttons, from the form. */
  toolbar?: React.ReactNode;
  /** Blocks replace the old Circuit and Superset flags: hide those two once blocks can be saved. */
  hideGroupFlags?: boolean;
}

const LABEL = 'block text-xs font-medium text-gray-700 mb-1';
const INPUT = 'w-full min-h-11 px-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-sky-500';
const readInt = (text: string): number | null => (text === '' ? null : parseInt(text, 10));

export default function TemplateExerciseRow({ exercise, onChange, onRemove, equipment, showPlan = false, label, setsFromBlock, toolbar, hideGroupFlags = false }: Props) {
  const rowId = useId();
  const [showAdvanced, setShowAdvanced] = useState(false);
  // A row that already has a plan opens with it showing.
  const [showPlanBox, setShowPlanBox] = useState(() => hasPlanValues({ ...exercise, reps_min: null, reps_max: null, rest_sec_min: null, rest_sec_max: null }));

  // A template saved with one rep count and no range shows that count at both ends.
  const repsLow = exercise.reps_min ?? (exercise.reps_max == null ? exercise.reps ?? null : null);
  const repsHigh = exercise.reps_max ?? (exercise.reps_min == null ? exercise.reps ?? null : null);
  const restLow = exercise.rest_sec_min ?? (exercise.rest_sec_max == null ? exercise.rest_sec ?? null : null);
  const restHigh = exercise.rest_sec_max ?? (exercise.rest_sec_min == null ? exercise.rest_sec ?? null : null);
  // The single Reps and Rest values stay filled for the one-line Log form: the
  // top of the rep range, the bottom of the rest range.
  const setRepsRange = (low: number | null, high: number | null) =>
    onChange({ ...exercise, reps_min: low, reps_max: high, reps: high ?? low });
  const setRestRange = (low: number | null, high: number | null) =>
    onChange({ ...exercise, rest_sec_min: low, rest_sec_max: high, rest_sec: low ?? high });
  const planCount = [exercise.warmup_sets_min, exercise.warmup_sets_max, exercise.rpe_early_min, exercise.rpe_early_max,
    exercise.rpe_last_min, exercise.rpe_last_max, exercise.last_set_technique].filter((v) => v != null && v !== '').length
    + (exercise.substitutions ?? []).length;

  const set = <K extends keyof TemplateExercise>(key: K, val: TemplateExercise[K]) => {
    onChange({ ...exercise, [key]: val });
  };

  const toggleBool = (key: keyof TemplateExercise) => {
    onChange({ ...exercise, [key]: !exercise[key] });
  };

  const boolFlags: { key: keyof TemplateExercise; label: string }[] = [
    { key: 'is_circuit', label: 'Circuit' },
    { key: 'is_negative', label: 'Negatives' },
    { key: 'is_isometric', label: 'Isometric' },
    { key: 'to_failure', label: 'To Failure' },
    { key: 'is_superset', label: 'Superset' },
    { key: 'is_balance', label: 'Balance' },
    { key: 'is_unilateral', label: 'Unilateral' },
  ].filter((flag) => !hideGroupFlags || (flag.key !== 'is_circuit' && flag.key !== 'is_superset')) as { key: keyof TemplateExercise; label: string }[];

  return (
    <div className="border border-gray-200 rounded-lg p-3 space-y-3 bg-white" role="group" aria-label={`${label ? `${label} ` : ''}${exercise.name || 'Exercise'}`}>
      {toolbar}
      {/* Exercise name, options, remove */}
      <div className="flex items-start gap-2">
        {label ? (
          <span className="mt-3 w-7 shrink-0 text-xs font-bold text-fuchsia-700" aria-hidden="true">{label}</span>
        ) : (
          <GripVertical className="w-4 h-4 text-gray-300 mt-3.5 shrink-0" aria-hidden="true" />
        )}
        <div className="flex-1 min-w-0">
          <ExercisePicker
            value={exercise.name}
            exerciseId={exercise.exercise_id}
            onChange={(name, exerciseId, defaults) => {
              const updates: Partial<TemplateExercise> = { name, exercise_id: exerciseId };
              if (defaults) {
                if (defaults.sets != null) updates.sets = defaults.sets;
                if (defaults.reps != null) updates.reps = defaults.reps;
                if (defaults.weight_lbs != null) updates.weight_lbs = defaults.weight_lbs;
                if (defaults.duration_sec != null) updates.duration_sec = defaults.duration_sec;
                if (defaults.rest_sec != null) updates.rest_sec = defaults.rest_sec;
                if (defaults.is_bodyweight_default != null) updates.is_bodyweight = defaults.is_bodyweight_default;
                if (defaults.is_timed_default != null) updates.is_timed = defaults.is_timed_default;
                if (defaults.per_side_default != null) updates.per_side = defaults.per_side_default;
              }
              onChange({ ...exercise, ...updates });
            }}
          />
        </div>
        <button type="button" onClick={() => setShowAdvanced(!showAdvanced)}
          className="min-h-11 min-w-11 flex items-center justify-center rounded text-gray-500 hover:text-gray-700 hover:bg-gray-100"
          aria-label="More options for this exercise" aria-expanded={showAdvanced}>
          <SlidersHorizontal className={`w-4 h-4 ${showAdvanced ? 'text-sky-700' : ''}`} aria-hidden="true" />
        </button>
        <button type="button" onClick={onRemove}
          className="min-h-11 min-w-11 flex items-center justify-center rounded text-gray-500 hover:text-red-600 hover:bg-red-50"
          aria-label={`Remove ${exercise.name || 'this exercise'}`}>
          <Trash2 className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Sets, reps, weight, rest: with visible labels */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pl-6">
        {setsFromBlock ? (
          <div>
            <span className={LABEL}>Sets</span>
            <p className="min-h-11 flex items-center text-sm text-gray-700">{setsFromBlock}</p>
          </div>
        ) : (
          <div>
            <label htmlFor={`${rowId}-sets`} className={LABEL}>Sets</label>
            <input id={`${rowId}-sets`} type="number" inputMode="numeric" min={0} value={exercise.sets ?? ''}
              onChange={(e) => set('sets', readInt(e.target.value))}
              className={INPUT} />
          </div>
        )}

        {exercise.is_timed ? (
          <div>
            <label htmlFor={`${rowId}-time`} className={LABEL}>Time (sec)</label>
            <input id={`${rowId}-time`} type="number" inputMode="numeric" min={0} value={exercise.duration_sec ?? ''}
              onChange={(e) => set('duration_sec', readInt(e.target.value))}
              className={INPUT} />
          </div>
        ) : showPlan ? (
          <fieldset className="min-w-0">
            <legend className={LABEL}>{exercise.per_side ? 'Reps per side' : 'Reps'}, from–to</legend>
            <div className="flex items-center gap-1">
              <label htmlFor={`${rowId}-reps-low`} className="sr-only">Reps, from</label>
              <input id={`${rowId}-reps-low`} type="number" inputMode="numeric" min={0} value={repsLow ?? ''}
                onChange={(e) => setRepsRange(readInt(e.target.value), repsHigh)}
                className={INPUT} />
              <span className="text-gray-500 text-sm" aria-hidden="true">–</span>
              <label htmlFor={`${rowId}-reps-high`} className="sr-only">Reps, to</label>
              <input id={`${rowId}-reps-high`} type="number" inputMode="numeric" min={0} value={repsHigh ?? ''}
                onChange={(e) => setRepsRange(repsLow, readInt(e.target.value))}
                className={INPUT} />
            </div>
          </fieldset>
        ) : (
          <div>
            <label htmlFor={`${rowId}-reps`} className={LABEL}>{exercise.per_side ? 'Reps per side' : 'Reps'}</label>
            <input id={`${rowId}-reps`} type="number" inputMode="numeric" min={0} value={exercise.reps ?? ''}
              onChange={(e) => set('reps', readInt(e.target.value))}
              className={INPUT} />
          </div>
        )}

        <div>
          <label htmlFor={`${rowId}-weight`} className={LABEL}>{exercise.is_bodyweight ? 'Added weight (lb)' : 'Weight (lb)'}</label>
          <input id={`${rowId}-weight`} type="number" inputMode="decimal" min={0} step="any"
            value={exercise.weight_lbs ?? ''}
            placeholder={exercise.is_bodyweight ? 'vest, belt' : ''}
            onChange={(e) => set('weight_lbs', e.target.value === '' ? null : parseFloat(e.target.value))}
            className={INPUT} />
        </div>

        {showPlan ? (
          <fieldset className="min-w-0">
            <legend className={LABEL}>Rest (sec), from–to</legend>
            <div className="flex items-center gap-1">
              <label htmlFor={`${rowId}-rest-low`} className="sr-only">Rest in seconds, from</label>
              <input id={`${rowId}-rest-low`} type="number" inputMode="numeric" min={0} step={5} value={restLow ?? ''}
                onChange={(e) => setRestRange(readInt(e.target.value), restHigh)}
                className={INPUT} />
              <span className="text-gray-500 text-sm" aria-hidden="true">–</span>
              <label htmlFor={`${rowId}-rest-high`} className="sr-only">Rest in seconds, to</label>
              <input id={`${rowId}-rest-high`} type="number" inputMode="numeric" min={0} step={5} value={restHigh ?? ''}
                onChange={(e) => setRestRange(restLow, readInt(e.target.value))}
                className={INPUT} />
            </div>
          </fieldset>
        ) : (
          <div>
            <label htmlFor={`${rowId}-rest`} className={LABEL}>Rest (sec)</label>
            <input id={`${rowId}-rest`} type="number" inputMode="numeric" min={0} value={exercise.rest_sec ?? ''}
              onChange={(e) => set('rest_sec', readInt(e.target.value))}
              className={INPUT} />
          </div>
        )}
      </div>

      {/* Mode toggles and the plan button: always visible */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-6">
        <label className="inline-flex items-center gap-2 text-sm cursor-pointer min-h-11">
          <input type="checkbox"
            checked={exercise.is_timed ?? false}
            onChange={() => toggleBool('is_timed')}
            className="w-4 h-4 rounded border-gray-300 text-fuchsia-600 focus:ring-fuchsia-500" />
          <span className="text-gray-700 font-medium">Timed</span>
        </label>
        <label className="inline-flex items-center gap-2 text-sm cursor-pointer min-h-11">
          <input type="checkbox"
            checked={exercise.is_bodyweight ?? false}
            onChange={() => toggleBool('is_bodyweight')}
            className="w-4 h-4 rounded border-gray-300 text-fuchsia-600 focus:ring-fuchsia-500" />
          <span className="text-gray-700 font-medium">Bodyweight</span>
        </label>
        <label className="inline-flex items-center gap-2 text-sm cursor-pointer min-h-11">
          <input type="checkbox"
            checked={exercise.per_side ?? false}
            onChange={() => toggleBool('per_side')}
            className="w-4 h-4 rounded border-gray-300 text-fuchsia-600 focus:ring-fuchsia-500" />
          <span className="text-gray-700 font-medium">Per side</span>
        </label>
        {showPlan && (
          <button type="button" onClick={() => setShowPlanBox(!showPlanBox)} aria-expanded={showPlanBox}
            className="min-h-11 inline-flex items-center gap-1 text-sm font-medium text-sky-700 hover:text-sky-800">
            {showPlanBox ? <ChevronUp className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
            Plan: warm-ups, effort, substitutions{planCount > 0 ? ' (filled in)' : ''}
          </button>
        )}
      </div>
      {exercise.is_bodyweight && (
        <p className="pl-6 text-xs text-gray-600 -mt-2">
          Bodyweight: put any added load, such as a weight vest or dip belt, in Added weight. Leave it empty for bodyweight alone.
        </p>
      )}

      {showPlan && showPlanBox && (
        <div className="pl-6">
          <PrescriptionFields
            values={exercise}
            exerciseName={exercise.name}
            rangesShownAbove
            onChange={(changes) => onChange({ ...exercise, ...changes })}
          />
        </div>
      )}

      {/* Advanced section */}
      {showAdvanced && (
        <div className="pl-6 space-y-3 border-t border-gray-100 pt-3">
          {/* Boolean toggles */}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Exercise flags">
            {boolFlags.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => toggleBool(key)}
                aria-pressed={!!exercise[key]}
                className={`px-2 py-1 rounded text-xs font-medium transition border ${
                  exercise[key]
                    ? 'bg-fuchsia-600 text-white border-fuchsia-600'
                    : 'bg-white text-gray-600 border-gray-300 hover:border-gray-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Numeric + text fields */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {exercise.is_superset && (
              <div>
                <label className="block text-xs text-gray-500 mb-0.5">Superset Group</label>
                <input type="number" value={exercise.superset_group ?? ''}
                  onChange={(e) => set('superset_group', e.target.value === '' ? null : parseInt(e.target.value))}
                  className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm" min={1} />
              </div>
            )}
            <div>
              <label className="block text-xs text-gray-500 mb-0.5">% of Max</label>
              <input type="number" value={exercise.percent_of_max ?? ''}
                onChange={(e) => set('percent_of_max', e.target.value === '' ? null : parseFloat(e.target.value))}
                className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm" step="any" max={100} />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-0.5">RPE (1-10)</label>
              <input type="number" value={exercise.rpe ?? ''}
                onChange={(e) => set('rpe', e.target.value === '' ? null : parseInt(e.target.value))}
                className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm" min={1} max={10} />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-0.5">Tempo</label>
              <input value={exercise.tempo || ''}
                onChange={(e) => set('tempo', e.target.value)}
                className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm"
                placeholder="3-1-2-0" />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-0.5">Distance (mi)</label>
              <input type="number" value={exercise.distance_miles ?? ''}
                onChange={(e) => set('distance_miles', e.target.value === '' ? null : parseFloat(e.target.value))}
                className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm" step="any" />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-0.5">Hold (sec)</label>
              <input type="number" value={exercise.hold_sec ?? ''}
                onChange={(e) => set('hold_sec', e.target.value === '' ? null : parseInt(e.target.value))}
                className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm" />
            </div>
            {/* Only show Duration in Advanced if NOT timed (it's in main row when timed) */}
            {!exercise.is_timed && (
              <div>
                <label className="block text-xs text-gray-500 mb-0.5">Duration (sec)</label>
                <input type="number" value={exercise.duration_sec ?? ''}
                  onChange={(e) => set('duration_sec', e.target.value === '' ? null : parseInt(e.target.value))}
                  className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm" />
              </div>
            )}
            <div>
              <label className="block text-xs text-gray-500 mb-0.5">Phase</label>
              <select value={exercise.phase || ''}
                onChange={(e) => set('phase', e.target.value || null)}
                className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm bg-white">
                <option value="">—</option>
                <option value="warmup">Warm-up</option>
                <option value="working">Working</option>
                <option value="cooldown">Cool-down</option>
              </select>
            </div>
          </div>

          {/* Equipment */}
          {equipment && equipment.length > 0 && (
            <div>
              <label className="block text-xs text-gray-500 mb-0.5">Equipment</label>
              <select value={exercise.equipment_id || ''}
                onChange={(e) => set('equipment_id', e.target.value || null)}
                className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm bg-white">
                <option value="">None</option>
                {equipment.map((eq) => (
                  <option key={eq.id} value={eq.id}>{eq.name}</option>
                ))}
              </select>
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="block text-xs text-gray-500 mb-0.5">Notes</label>
            <input value={exercise.notes || ''}
              onChange={(e) => set('notes', e.target.value)}
              className="w-full px-2 py-1.5 border border-gray-300 rounded text-sm"
              placeholder="Notes for this exercise..." />
          </div>
        </div>
      )}
    </div>
  );
}
