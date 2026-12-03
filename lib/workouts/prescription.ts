// lib/workouts/prescription.ts
// Rules for per-set workout logging that need no database: weight units, the
// last-set techniques a workout can prescribe, the one-line summary written to
// the older columns, and the suggestion for next time.
//
// Progression default (BAM, 2026-12-02): go up by 10%. When every working set
// reached the top of the rep range, add 10% weight. Otherwise add 10% reps.

export type WeightUnit = 'lb' | 'kg';

export const KG_PER_LB = 0.45359237;

/** Smallest weight change suggested, per unit. */
export const DEFAULT_WEIGHT_STEP: Record<WeightUnit, number> = { lb: 5, kg: 2.5 };

export const DEFAULT_PROGRESSION_PERCENT = 10;

/**
 * Techniques for the last set of an exercise. Stored as text in
 * last_set_technique (migration 235) and checked here, not by the database.
 */
export const LAST_SET_TECHNIQUES = [
  { value: 'failure', label: 'To failure' },
  { value: 'failure_partials', label: 'Failure, then partial reps' },
  { value: 'myo_reps', label: 'Myo-reps' },
  { value: 'static_stretch', label: 'Static stretch after the set' },
  { value: 'drop_set', label: 'Drop set' },
  { value: 'rest_pause', label: 'Rest-pause' },
] as const;

export type LastSetTechnique = (typeof LAST_SET_TECHNIQUES)[number]['value'];

export function isLastSetTechnique(value: unknown): value is LastSetTechnique {
  return LAST_SET_TECHNIQUES.some((t) => t.value === value);
}

export function convertWeight(weight: number, from: WeightUnit, to: WeightUnit): number {
  if (from === to) return weight;
  return from === 'lb' ? weight * KG_PER_LB : weight / KG_PER_LB;
}

/** Round to the nearest multiple of step (5 lb, 2.5 kg). */
export function roundToStep(weight: number, step: number): number {
  if (!(step > 0)) return weight;
  return Math.round((Math.round(weight / step) * step) * 100) / 100;
}

export interface PerformedSet {
  kind?: 'warmup' | 'working';
  weight: number | null;
  weight_unit?: WeightUnit;
  reps: number | null;
}

/** Working sets that were actually done (reps entered). Warm-ups never count. */
export function workingSets(sets: PerformedSet[]): PerformedSet[] {
  return sets.filter((s) => (s.kind ?? 'working') === 'working' && s.reps != null);
}

const inLb = (s: PerformedSet): number | null =>
  s.weight == null ? null : convertWeight(s.weight, s.weight_unit ?? 'lb', 'lb');

/**
 * The one line per exercise that older screens, exports and readers use:
 * sets done, and the reps and weight (in pounds) of the heaviest set.
 */
export function rollupSets(sets: PerformedSet[]): {
  sets_completed: number | null;
  reps_completed: number | null;
  weight_lbs: number | null;
} {
  const done = workingSets(sets);
  if (done.length === 0) return { sets_completed: null, reps_completed: null, weight_lbs: null };
  const top = topSet(done);
  const lb = top ? inLb(top) : null;
  return {
    sets_completed: done.length,
    reps_completed: top?.reps ?? null,
    weight_lbs: lb == null ? null : Math.round(lb * 10) / 10,
  };
}

/** Heaviest working set; among equals, the one with the most reps. */
export function topSet(sets: PerformedSet[]): PerformedSet | null {
  const done = workingSets(sets);
  if (done.length === 0) return null;
  return done.reduce((best, s) => {
    const a = inLb(s) ?? 0;
    const b = inLb(best) ?? 0;
    if (a > b) return s;
    if (a === b && (s.reps ?? 0) > (best.reps ?? 0)) return s;
    return best;
  });
}

/** Total weight moved in the working sets, in pounds. For history graphs. */
export function volumeLb(sets: PerformedSet[]): number {
  const total = workingSets(sets).reduce((sum, s) => sum + (inLb(s) ?? 0) * (s.reps ?? 0), 0);
  return Math.round(total * 10) / 10;
}

export interface NextSuggestion {
  /** In the unit asked for. Null when the exercise has no weight or no history. */
  weight: number | null;
  reps: number | null;
  basis: 'first_time' | 'more_weight' | 'more_reps';
}

/**
 * What to aim for next time, from the last session's sets.
 *
 * - No history: start at the bottom of the rep range, no weight suggested.
 * - Every working set reached the top of the range, and there is a weight:
 *   10% more weight, rounded to the step and at least one step, back at the
 *   bottom of the range.
 * - Otherwise: the same weight, and 10% more reps than the lowest set, rounded
 *   up so it is at least one more rep, capped at the top of the range.
 */
export function suggestNext(input: {
  lastSets: PerformedSet[];
  repsMin?: number | null;
  repsMax?: number | null;
  unit: WeightUnit;
  step?: number;
  percent?: number;
}): NextSuggestion {
  const { lastSets, unit } = input;
  const step = input.step ?? DEFAULT_WEIGHT_STEP[unit];
  const factor = 1 + (input.percent ?? DEFAULT_PROGRESSION_PERCENT) / 100;
  const top = input.repsMax ?? input.repsMin ?? null;
  const bottom = input.repsMin ?? input.repsMax ?? null;

  const done = workingSets(lastSets);
  if (done.length === 0) return { weight: null, reps: bottom, basis: 'first_time' };

  const heaviest = topSet(done);
  const loggedIn = heaviest?.weight_unit ?? 'lb';
  const lastWeight = heaviest?.weight == null ? null : convertWeight(heaviest.weight, loggedIn, unit);
  // "The same weight" is the number that was logged. Logged in the other unit,
  // it is the nearest half: 120 lb reads 54.5 kg, not 54.43.
  const sameWeight =
    lastWeight == null ? null : loggedIn === unit ? Math.round(lastWeight * 100) / 100 : roundToStep(lastWeight, 0.5);
  const lowestReps = Math.min(...done.map((s) => s.reps ?? 0));
  const reachedTop = top != null && lowestReps >= top;

  if (reachedTop && lastWeight != null && lastWeight > 0) {
    const raised = Math.max(roundToStep(lastWeight * factor, step), roundToStep(lastWeight, step) + step);
    return { weight: Math.round(raised * 100) / 100, reps: bottom, basis: 'more_weight' };
  }

  let reps = Math.max(Math.ceil(lowestReps * factor), lowestReps + 1);
  // Below the top of the range, never ask for more than the top.
  if (top != null && !reachedTop) reps = Math.min(reps, top);
  return { weight: sameWeight, reps, basis: 'more_reps' };
}
