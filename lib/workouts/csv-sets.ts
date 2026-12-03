// lib/workouts/csv-sets.ts
// Per-set rows in the workout CSV. The file keeps one row per exercise, so the
// sets of an exercise travel in one cell, "Set Detail":
//
//   W1: 45 lb x 10; 1: 100 lb x 12; 2: 100 lb x 11 @8.5; 3: 100 lb x 9 +4
//
// W marks a warm-up set, the number is the set's place, "+4" is reps past the
// main count and "@8.5" is effort (RPE). A bodyweight set reads "BW x 12" and a
// timed set "45s" in place of the reps. Sets are separated by semicolons.
//
// Relative imports keep their ".ts" extension so this file loads under
// `node --test --experimental-strip-types`.

import type { WeightUnit } from './prescription.ts';

export interface CsvSet {
  kind: 'warmup' | 'working';
  set_number: number;
  weight: number | null;
  weight_unit: WeightUnit;
  reps: number | null;
  duration_sec: number | null;
  extra_reps: number | null;
  rpe: number | null;
}

/** Most sets one exercise can carry; the same cap as the workout screen. */
const MAX_SETS = 30;

const trim = (n: number): string => String(Math.round(n * 100) / 100);

/** The sets of one exercise as one cell, warm-ups first, each kind in order. */
export function encodeSetDetail(sets: readonly Partial<CsvSet>[]): string {
  const order = (s: Partial<CsvSet>) => (s.kind === 'warmup' ? 0 : 1) * 1000 + (s.set_number ?? 0);
  return [...sets]
    .filter((s) => s.set_number != null && (s.reps != null || s.duration_sec != null))
    .sort((a, b) => order(a) - order(b))
    .map((s) => {
      const weight = s.weight == null || Number(s.weight) === 0 ? 'BW' : `${trim(Number(s.weight))} ${s.weight_unit === 'kg' ? 'kg' : 'lb'}`;
      const amount = s.reps != null ? String(s.reps) : `${s.duration_sec}s`;
      const extra = s.extra_reps ? ` +${s.extra_reps}` : '';
      const effort = s.rpe != null ? ` @${trim(Number(s.rpe))}` : '';
      return `${s.kind === 'warmup' ? 'W' : ''}${s.set_number}: ${weight} x ${amount}${extra}${effort}`;
    })
    .join('; ');
}

const TOKEN =
  /^(w)?\s*(\d{1,2})\s*:\s*(?:(bw)|(\d+(?:\.\d+)?)\s*(lb|lbs|kg)?)\s*[x×*]\s*(\d{1,4})\s*(s|sec)?\s*(?:\+\s*(\d{1,3}))?\s*(?:@\s*(\d{1,2}(?:\.\d)?))?$/i;

/**
 * Reads a "Set Detail" cell. An empty cell is no sets and no error. A cell
 * that cannot be read in full returns no sets and says which part failed, so
 * half an exercise is never imported.
 */
export function decodeSetDetail(cell: unknown): { sets: CsvSet[]; error: string | null } {
  const text = typeof cell === 'string' ? cell.trim() : '';
  if (!text) return { sets: [], error: null };

  const sets: CsvSet[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(';')) {
    const part = raw.trim();
    if (!part) continue;
    const m = TOKEN.exec(part);
    if (!m) return { sets: [], error: `"${part}" is not a set. Write a set as "1: 100 lb x 12".` };
    const kind = m[1] ? 'warmup' : 'working';
    const setNumber = Number(m[2]);
    if (setNumber < 1 || setNumber > MAX_SETS) return { sets: [], error: `"${part}": the set number is between 1 and ${MAX_SETS}.` };
    const slot = `${kind}:${setNumber}`;
    if (seen.has(slot)) return { sets: [], error: `"${part}": that set is listed twice.` };
    seen.add(slot);
    const rpe = m[9] == null ? null : Number(m[9]);
    if (rpe != null && (rpe < 1 || rpe > 10)) return { sets: [], error: `"${part}": effort (RPE) is from 1 to 10.` };
    const amount = Number(m[6]);
    const timed = !!m[7];
    sets.push({
      kind,
      set_number: setNumber,
      weight: m[3] ? null : Number(m[4]),
      weight_unit: (m[5] ?? '').toLowerCase() === 'kg' ? 'kg' : 'lb',
      reps: timed ? null : amount,
      duration_sec: timed ? amount : null,
      extra_reps: m[8] == null ? null : Number(m[8]),
      rpe,
    });
  }
  return { sets, error: null };
}

/** The workout export's columns, in order. One row per exercise. */
export const WORKOUT_EXPORT_HEADERS = [
  'Date', 'Workout Name', 'Duration Min', 'Purpose', 'Overall Feeling',
  'Exercise', 'Sets', 'Reps', 'Weight lbs', 'Duration Sec', 'Rest Sec',
  'RPE', 'Tempo', 'Percent of Max', 'Distance Miles', 'Hold Sec',
  'Phase', 'Side', 'Feeling',
  'Circuit', 'Negative', 'Isometric', 'To Failure', 'Superset', 'Superset Group',
  'Balance', 'Unilateral', 'Notes', 'Set Detail',
  'Workout Notes', 'Warmup Notes', 'Cooldown Notes',
] as const;

/**
 * The export's column headers, after the importer lower-cases them and joins
 * words with underscores, mapped to the keys the import reads. With these an
 * exported file can be imported as it is.
 */
const EXPORT_HEADER_KEYS: Record<string, string> = {
  workout_name: 'name',
  exercise: 'exercise_name',
  sets: 'sets_completed',
  reps: 'reps_completed',
  circuit: 'is_circuit',
  negative: 'is_negative',
  isometric: 'is_isometric',
  superset: 'is_superset',
  balance: 'is_balance',
  unilateral: 'is_unilateral',
};

/** One CSV row with the export's headers renamed. A key the row already has is kept. */
export function normalizeWorkoutCsvRow<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = { ...row };
  for (const [from, to] of Object.entries(EXPORT_HEADER_KEYS)) {
    if (out[to] === undefined && out[from] !== undefined) out[to] = out[from];
  }
  return out as T;
}
