// lib/workouts/format.ts
// Wording for the set-by-set workout screen and history: ranges, rest, weights,
// one set, a line of sets, the target for today, and the suggestion.

import {
  LAST_SET_TECHNIQUES,
  convertWeight,
  type NextSuggestion,
  type WeightUnit,
} from './prescription.ts';

type Maybe = number | null | undefined;

/** "8–10", "8" when both ends match or only one is given, "" when neither is. */
export function formatRange(min: Maybe, max: Maybe): string {
  const low = min ?? max;
  const high = max ?? min;
  if (low == null || high == null) return '';
  return low === high ? String(low) : `${low}–${high}`;
}

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** "2–3 min", "90 sec", "1:30–2:00" when a range does not fall on whole minutes. */
export function formatRest(minSec: Maybe, maxSec: Maybe): string {
  const low = minSec ?? maxSec;
  const high = maxSec ?? minSec;
  if (low == null || high == null) return '';
  if (low % 60 === 0 && high % 60 === 0 && low > 0) return `${formatRange(low / 60, high / 60)} min`;
  if (low === high) return low < 120 ? `${low} sec` : clock(low);
  return high < 120 ? `${low}–${high} sec` : `${clock(low)}–${clock(high)}`;
}

/** Elapsed or remaining time as m:ss. */
export function formatClock(seconds: number): string {
  return clock(Math.max(0, Math.floor(seconds)));
}

/** A weight with at most two decimals and no trailing zeros: 185, 82.5, 2.25. */
export function trimNumber(value: number): string {
  return String(Math.round(value * 100) / 100);
}

export function formatWeight(weight: number, unit: WeightUnit): string {
  return `${trimNumber(weight)} ${unit}`;
}

export interface SetLike {
  kind?: 'warmup' | 'working';
  weight: number | null;
  weight_unit?: WeightUnit;
  reps: number | null;
  duration_sec?: number | null;
  extra_reps?: number | null;
}

/** A set's weight in the unit shown, rounded for display. Null for bodyweight. */
export function displayWeight(set: SetLike, unit: WeightUnit): number | null {
  if (set.weight == null) return null;
  const from = set.weight_unit ?? 'lb';
  if (from === unit) return set.weight;
  // A converted weight is shown to the nearest half unit: 100 kg reads 220.5 lb.
  return Math.round(convertWeight(set.weight, from, unit) * 2) / 2;
}

/**
 * "185 × 10", "BW × 12", "185 × 10 + 4", "45 sec". For a bodyweight exercise a
 * weight is load added to the body (a vest or belt): "BW+20 × 10".
 */
export function formatSet(set: SetLike, unit: WeightUnit, options: { bodyweight?: boolean } = {}): string {
  const w = displayWeight(set, unit);
  const added = options.bodyweight && w != null && w !== 0;
  if (set.reps == null && set.duration_sec != null) {
    if (added) return `BW+${trimNumber(w)} × ${set.duration_sec} sec`;
    return w == null || w === 0 ? `${set.duration_sec} sec` : `${trimNumber(w)} × ${set.duration_sec} sec`;
  }
  const load = w == null || w === 0 ? 'BW' : added ? `BW+${trimNumber(w)}` : trimNumber(w);
  const extra = set.extra_reps ? ` + ${set.extra_reps}` : '';
  return `${load} × ${set.reps ?? 0}${extra}`;
}

/** The working sets of a session on one line: "185 × 10, 185 × 9, 185 × 8". */
export function formatSetsLine(sets: readonly SetLike[], unit: WeightUnit, options: { bodyweight?: boolean } = {}): string {
  return sets
    .filter((s) => (s.kind ?? 'working') === 'working' && (s.reps != null || s.duration_sec != null))
    .map((s) => formatSet(s, unit, options))
    .join(', ');
}

export function techniqueLabel(value: unknown): string {
  return LAST_SET_TECHNIQUES.find((t) => t.value === value)?.label ?? '';
}

export interface TargetLike {
  sets_planned?: Maybe;
  reps_min?: Maybe;
  reps_max?: Maybe;
  rest_sec_min?: Maybe;
  rest_sec_max?: Maybe;
  rest_sec?: Maybe;
  warmup_sets_min?: Maybe;
  warmup_sets_max?: Maybe;
  rpe_early_min?: Maybe;
  rpe_early_max?: Maybe;
  rpe_last_min?: Maybe;
  rpe_last_max?: Maybe;
  last_set_technique?: string | null;
  is_timed?: boolean | null;
  per_side?: boolean | null;
}

/**
 * Today's target as short labelled parts, in the order they are read out:
 * sets, reps, effort, rest, warm-up, last-set technique. Empty parts are left out.
 */
export function targetParts(ex: TargetLike): { label: string; value: string }[] {
  const parts: { label: string; value: string }[] = [];
  if (ex.sets_planned) parts.push({ label: 'Sets', value: String(ex.sets_planned) });
  const reps = formatRange(ex.reps_min, ex.reps_max);
  if (reps) parts.push({ label: ex.is_timed ? 'Seconds' : 'Reps', value: ex.per_side ? `${reps} each side` : reps });
  const early = formatRange(ex.rpe_early_min, ex.rpe_early_max);
  const last = formatRange(ex.rpe_last_min, ex.rpe_last_max);
  if (early && last && early !== last) parts.push({ label: 'Effort (RPE)', value: `${early}, last set ${last}` });
  else if (early || last) parts.push({ label: 'Effort (RPE)', value: early || last });
  const rest = formatRest(ex.rest_sec_min ?? ex.rest_sec, ex.rest_sec_max ?? ex.rest_sec);
  if (rest) parts.push({ label: 'Rest', value: rest });
  const warm = formatRange(ex.warmup_sets_min, ex.warmup_sets_max);
  if (warm && warm !== '0') parts.push({ label: 'Warm-up sets', value: warm });
  const technique = techniqueLabel(ex.last_set_technique);
  if (technique) parts.push({ label: 'Last set', value: technique });
  return parts;
}

/** The suggestion as a sentence, with the reason. Empty when there is none. */
export function suggestionText(suggestion: NextSuggestion, unit: WeightUnit, repsMax: Maybe): string {
  const { weight, reps, basis } = suggestion;
  if (basis === 'first_time') {
    return reps != null ? `First time logging this. Start with a weight you can do for ${reps} reps.` : '';
  }
  const load = weight == null ? '' : `${formatWeight(weight, unit)} × `;
  const aim = reps != null ? `${load}${reps} reps` : load.replace(' × ', '');
  if (basis === 'more_weight') {
    return `Aim for ${aim}. Every set reached ${repsMax ?? 'the top'} last time, so the weight goes up.`;
  }
  return repsMax != null && reps != null && reps <= repsMax
    ? `Aim for ${aim}. Same weight, more reps, until every set reaches ${repsMax}.`
    : `Aim for ${aim}. Same weight, more reps.`;
}
