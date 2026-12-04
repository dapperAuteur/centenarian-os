// lib/workouts/today-target.ts
// What to aim for today on one exercise: the weight and reps the workout screen
// fills in when Done is pressed with nothing typed, and the sentence that says
// why. The workout screen and the preview before Start both use it, so they
// always agree.
//
// Pure. Relative imports keep their ".ts" extension so this file loads under
// `node --test --experimental-strip-types`.

import { convertWeight, roundToStep, suggestNext, type PerformedSet, type WeightUnit } from './prescription.ts';
import { formatRange, formatRest, suggestionText } from './format.ts';

export interface TodayInput {
  is_timed?: boolean | null;
  is_bodyweight?: boolean | null;
  reps_min?: number | null;
  reps_max?: number | null;
  /** The plan's starting weight, in pounds (the template's weight). */
  target_weight_lbs?: number | null;
  last?: { sets: PerformedSet[] } | null;
}

export interface TodayTarget {
  weight: number | null;
  reps: number | null;
  /** "Aim for 140 lb × 8 reps. ..." or "" when there is nothing to say. */
  line: string;
}

export function todayTarget(exercise: TodayInput, unit: WeightUnit, progressionPercent = 10): TodayTarget {
  const suggestion = exercise.is_timed
    ? null
    : suggestNext({
        lastSets: exercise.last?.sets ?? [],
        repsMin: exercise.reps_min,
        repsMax: exercise.reps_max,
        unit,
        percent: progressionPercent,
      });
  // A first-time exercise takes the plan's starting weight when there is one.
  const planWeight =
    exercise.target_weight_lbs != null ? roundToStep(convertWeight(exercise.target_weight_lbs, 'lb', unit), 0.5) : null;
  const weight = suggestion?.basis === 'first_time' ? planWeight : suggestion?.weight ?? null;
  const reps = suggestion?.reps ?? (exercise.is_timed ? exercise.reps_min ?? null : null);
  let line = '';
  if (suggestion) {
    if (suggestion.basis === 'first_time' && planWeight != null && suggestion.reps != null) {
      line = exercise.is_bodyweight
        ? `First time logging this. The plan adds ${planWeight} ${unit} for ${suggestion.reps} reps.`
        : `First time logging this. The plan starts at ${planWeight} ${unit} × ${suggestion.reps} reps.`;
    } else if (suggestion.basis === 'first_time' && exercise.is_bodyweight) {
      line = suggestion.reps != null ? `First time logging this. Aim for ${suggestion.reps} reps.` : '';
    } else {
      line = suggestionText(suggestion, unit, exercise.reps_max ?? exercise.reps_min);
    }
  }
  return { weight, reps, line };
}

export interface PlanInput {
  sets_planned?: number | null;
  reps_min?: number | null;
  reps_max?: number | null;
  rest_sec_min?: number | null;
  rest_sec_max?: number | null;
  duration_sec?: number | null;
  target_weight_lbs?: number | null;
  is_timed?: boolean | null;
  is_bodyweight?: boolean | null;
  per_side?: boolean | null;
}

/** The plan in one line: "3 sets × 8–10 reps · 135 lb · rest 2–3 min", or "" when the plan is empty. */
export function planLine(ex: PlanInput, unit: WeightUnit): string {
  const parts: string[] = [];
  const side = ex.per_side ? ' each side' : '';
  const sets = ex.sets_planned ? `${ex.sets_planned} ${ex.sets_planned === 1 ? 'set' : 'sets'}` : '';
  let work = '';
  if (ex.is_timed) {
    const seconds = ex.duration_sec ?? ex.reps_max ?? ex.reps_min ?? null;
    if (seconds != null) work = `${formatDuration(seconds)}${side}`;
  } else {
    const reps = formatRange(ex.reps_min, ex.reps_max);
    if (reps) work = `${reps} reps${side}`;
  }
  if (sets && work) parts.push(`${sets} × ${work}`);
  else if (sets || work) parts.push(sets || work);
  if (ex.target_weight_lbs != null && ex.target_weight_lbs > 0) {
    const w = roundToStep(convertWeight(ex.target_weight_lbs, 'lb', unit), 0.5);
    parts.push(ex.is_bodyweight ? `BW+${w} ${unit}` : `${w} ${unit}`);
  } else if (ex.is_bodyweight) {
    parts.push('bodyweight');
  }
  const rest = formatRest(ex.rest_sec_min, ex.rest_sec_max);
  if (rest) parts.push(`rest ${rest}`);
  return parts.join(' · ');
}

function formatDuration(seconds: number): string {
  if (seconds >= 60 && seconds % 60 === 0) return `${seconds / 60} min`;
  if (seconds > 60) return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
  return `${seconds} s`;
}
