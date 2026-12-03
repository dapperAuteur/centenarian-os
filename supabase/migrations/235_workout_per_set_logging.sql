-- 235_workout_per_set_logging.sql
-- Per-set workout logging, prescription ranges, and a weight unit preference.
--
--   1. profiles.weight_unit            'lb' or 'kg', the unit a user enters and sees
--   2. workout_template_exercises      what a workout prescribes: rep range, rest range,
--                                      warm-up sets, effort (RPE) for early sets and the
--                                      last set, a last-set technique, substitutions
--   3. workout_log_exercises           the same fields, copied when a workout starts so a
--                                      log keeps the target it was done against, plus the
--                                      planned set count and what was swapped out
--   4. workout_log_sets                one row per set performed
--
-- Additive only. Safe to run more than once. Nothing is backfilled: older logs keep
-- their one line per exercise (sets_completed, reps_completed, weight_lbs), and those
-- three columns are still written for every new log so existing readers keep working.
--
-- profiles is shared with Work.WitUS. It gains one column with a default; no column,
-- constraint or policy that app uses is changed.

BEGIN;

-- ── 1. Weight unit preference ──────────────────────────────────────────
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS weight_unit TEXT NOT NULL DEFAULT 'lb'
    CHECK (weight_unit IN ('lb', 'kg'));

-- ── 2. Prescription fields on template exercises ───────────────────────
-- last_set_technique values are checked in the app (lib/workouts/prescription.ts),
-- not by a constraint, so adding a technique later needs no migration.
-- substitutions is a list of {"name": text, "exercise_id": uuid or null}.
ALTER TABLE workout_template_exercises
  ADD COLUMN IF NOT EXISTS reps_min           SMALLINT CHECK (reps_min >= 0),
  ADD COLUMN IF NOT EXISTS reps_max           SMALLINT CHECK (reps_max >= 0),
  ADD COLUMN IF NOT EXISTS rest_sec_min       INT CHECK (rest_sec_min >= 0),
  ADD COLUMN IF NOT EXISTS rest_sec_max       INT CHECK (rest_sec_max >= 0),
  ADD COLUMN IF NOT EXISTS warmup_sets_min    SMALLINT CHECK (warmup_sets_min >= 0),
  ADD COLUMN IF NOT EXISTS warmup_sets_max    SMALLINT CHECK (warmup_sets_max >= 0),
  ADD COLUMN IF NOT EXISTS rpe_early_min      NUMERIC(3,1) CHECK (rpe_early_min BETWEEN 1 AND 10),
  ADD COLUMN IF NOT EXISTS rpe_early_max      NUMERIC(3,1) CHECK (rpe_early_max BETWEEN 1 AND 10),
  ADD COLUMN IF NOT EXISTS rpe_last_min       NUMERIC(3,1) CHECK (rpe_last_min BETWEEN 1 AND 10),
  ADD COLUMN IF NOT EXISTS rpe_last_max       NUMERIC(3,1) CHECK (rpe_last_max BETWEEN 1 AND 10),
  ADD COLUMN IF NOT EXISTS last_set_technique TEXT,
  ADD COLUMN IF NOT EXISTS substitutions      JSONB NOT NULL DEFAULT '[]'::jsonb;

-- ── 3. The same fields on logged exercises, plus what the log needs ────
ALTER TABLE workout_log_exercises
  ADD COLUMN IF NOT EXISTS reps_min           SMALLINT CHECK (reps_min >= 0),
  ADD COLUMN IF NOT EXISTS reps_max           SMALLINT CHECK (reps_max >= 0),
  ADD COLUMN IF NOT EXISTS rest_sec_min       INT CHECK (rest_sec_min >= 0),
  ADD COLUMN IF NOT EXISTS rest_sec_max       INT CHECK (rest_sec_max >= 0),
  ADD COLUMN IF NOT EXISTS warmup_sets_min    SMALLINT CHECK (warmup_sets_min >= 0),
  ADD COLUMN IF NOT EXISTS warmup_sets_max    SMALLINT CHECK (warmup_sets_max >= 0),
  ADD COLUMN IF NOT EXISTS rpe_early_min      NUMERIC(3,1) CHECK (rpe_early_min BETWEEN 1 AND 10),
  ADD COLUMN IF NOT EXISTS rpe_early_max      NUMERIC(3,1) CHECK (rpe_early_max BETWEEN 1 AND 10),
  ADD COLUMN IF NOT EXISTS rpe_last_min       NUMERIC(3,1) CHECK (rpe_last_min BETWEEN 1 AND 10),
  ADD COLUMN IF NOT EXISTS rpe_last_max       NUMERIC(3,1) CHECK (rpe_last_max BETWEEN 1 AND 10),
  ADD COLUMN IF NOT EXISTS last_set_technique TEXT,
  ADD COLUMN IF NOT EXISTS substitutions      JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS sets_planned       SMALLINT CHECK (sets_planned >= 0),
  ADD COLUMN IF NOT EXISTS substituted_for    TEXT,
  ADD COLUMN IF NOT EXISTS template_exercise_id UUID
    REFERENCES workout_template_exercises(id) ON DELETE SET NULL;

COMMENT ON COLUMN workout_log_exercises.substituted_for IS
  'Name of the prescribed exercise when the user swapped in a substitution for this session.';

-- History ("last time", graphs) looks logged exercises up by library exercise.
CREATE INDEX IF NOT EXISTS idx_workout_log_exercises_exercise
  ON workout_log_exercises (exercise_id) WHERE exercise_id IS NOT NULL;

-- ── 4. One row per set ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS workout_log_sets (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  log_exercise_id UUID NOT NULL REFERENCES workout_log_exercises(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL DEFAULT 'working' CHECK (kind IN ('warmup', 'working')),
  set_number      SMALLINT NOT NULL CHECK (set_number >= 1),
  weight          NUMERIC(7,2) CHECK (weight >= 0),
  weight_unit     TEXT NOT NULL DEFAULT 'lb' CHECK (weight_unit IN ('lb', 'kg')),
  reps            SMALLINT CHECK (reps >= 0),
  duration_sec    INT CHECK (duration_sec >= 0),
  rpe             NUMERIC(3,1) CHECK (rpe BETWEEN 1 AND 10),
  technique       TEXT,
  extra_reps      SMALLINT CHECK (extra_reps >= 0),
  notes           TEXT,
  completed_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- A set saved twice (a retry, or an offline queue replay) stays one row.
  CONSTRAINT workout_log_sets_one_per_slot UNIQUE (log_exercise_id, kind, set_number)
);

COMMENT ON TABLE workout_log_sets IS
  'One row per set performed in a logged workout. weight is in weight_unit, as entered.';
COMMENT ON COLUMN workout_log_sets.extra_reps IS
  'Reps beyond the main count on a set taken past it: partial reps or mini-set reps.';

CREATE INDEX IF NOT EXISTS idx_workout_log_sets_user ON workout_log_sets (user_id);

ALTER TABLE workout_log_sets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workout_log_sets_owner ON workout_log_sets;
CREATE POLICY workout_log_sets_owner ON workout_log_sets
  FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND log_exercise_id IN (
      SELECT e.id
      FROM workout_log_exercises e
      JOIN workout_logs l ON l.id = e.log_id
      WHERE l.user_id = auth.uid()
    )
  );

COMMIT;

NOTIFY pgrst, 'reload schema';
