// components/workouts/session/types.ts
// What GET /api/workouts/logs/[id]/session returns, as the screen uses it.

import type { WeightUnit } from '@/lib/workouts/prescription';
import type { LastSession, SetKind } from '@/lib/workouts/session-shape';

export interface SetView {
  id?: string;
  log_exercise_id: string;
  kind: SetKind;
  set_number: number;
  weight: number | null;
  weight_unit: WeightUnit;
  reps: number | null;
  duration_sec: number | null;
  rpe: number | null;
  extra_reps: number | null;
  technique?: string | null;
  completed_at?: string | null;
}

export interface SubstitutionView {
  name: string;
  exercise_id: string | null;
}

export interface SessionExerciseView {
  id: string;
  name: string;
  exercise_id: string | null;
  notes: string | null;
  plan_notes: string | null;
  substituted_for: string | null;
  sets_planned: number | null;
  reps_min: number | null;
  reps_max: number | null;
  rest_sec: number | null;
  rest_sec_min: number | null;
  rest_sec_max: number | null;
  warmup_sets_min: number | null;
  warmup_sets_max: number | null;
  rpe_early_min: number | null;
  rpe_early_max: number | null;
  rpe_last_min: number | null;
  rpe_last_max: number | null;
  last_set_technique: string | null;
  substitutions: SubstitutionView[] | null;
  is_bodyweight: boolean;
  is_timed: boolean;
  per_side: boolean;
  /** Planned seconds for a timed exercise. */
  duration_sec?: number | null;
  /** The block it belongs to (migration 238), or null. */
  block_key?: string | null;
  target_weight_lbs: number | null;
  exercises: { video_url: string | null; media_url: string | null; instructions: string | null; form_cues: string | null } | null;
  sets: SetView[];
  last: LastSession | null;
}

export interface SessionLogView {
  id: string;
  name: string;
  date: string;
  started_at: string | null;
  finished_at: string | null;
  duration_min?: number | null;
  notes: string | null;
  overall_feeling: number | null;
  /** The template's blocks, copied when the workout started (migration 238). */
  blocks?: unknown;
}

export interface SessionView {
  log: SessionLogView;
  unit: WeightUnit;
  progression_percent?: number;
  exercises: SessionExerciseView[];
  /** Where the workout's template comes from, with a link (migration 239). */
  source?: { template_id: string; source_label: string | null; source_url: string | null } | null;
}

/** What the screen sends for one set. Weight is in the unit shown. */
export interface SetEntry {
  weight: number | null;
  reps: number | null;
  duration_sec: number | null;
  rpe: number | null;
  extra_reps: number | null;
}

export type SaveResult =
  | { state: 'saved' }
  | { state: 'queued' }
  | { state: 'error'; message: string };
