-- 237_workout_programs.sql
-- Multi-week workout programs (plan 72 Phase 3): a program is a schedule of
-- weeks and days, each day pointing at one of the user's workout templates.
-- Starting a day's workout links the log to that day, so the program knows
-- what is done and what comes next.
--
-- ADDITIVE AND SAFE TO RUN TWICE: CREATE TABLE IF NOT EXISTS, ADD COLUMN IF NOT
-- EXISTS, CREATE INDEX IF NOT EXISTS, and each policy is dropped before it is
-- created. Nothing is dropped, renamed or tightened. These tables belong to
-- CentenarianOS only.
--
-- Program content (which exercises, sets, reps and notes) is never seeded
-- here: a program is loaded into one account through the workout import.

BEGIN;

-- 1. Programs ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS workout_programs (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name                TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  description         TEXT,
  -- Where the program came from, in the user's words ("From my coach's PDF").
  source_note         TEXT,
  -- The suggested-next rule: percent more weight (or reps) after a session
  -- that reached the top of the range. Default 10, BAM's rule.
  progression_percent NUMERIC(4,1) NOT NULL DEFAULT 10 CHECK (progression_percent > 0 AND progression_percent <= 50),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workout_programs_user ON workout_programs (user_id);

-- 2. The schedule: one row per training day -------------------------------------
CREATE TABLE IF NOT EXISTS workout_program_days (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id     UUID NOT NULL REFERENCES workout_programs(id) ON DELETE CASCADE,
  week_number    SMALLINT NOT NULL CHECK (week_number BETWEEN 1 AND 104),
  day_number     SMALLINT NOT NULL CHECK (day_number BETWEEN 1 AND 14),
  -- "Upper (Strength Focus)"
  label          TEXT,
  -- The phase or block the week belongs to: "Foundation", "Ramping".
  block_label    TEXT,
  template_id    UUID REFERENCES workout_templates(id) ON DELETE SET NULL,
  rest_day_after BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT workout_program_days_one_per_slot UNIQUE (program_id, week_number, day_number)
);

CREATE INDEX IF NOT EXISTS idx_workout_program_days_template ON workout_program_days (template_id);

-- 3. Templates made for a program belong to it -----------------------------------
-- A program's templates are listed under the program, not in the Templates tab,
-- and are removed with it. A log keeps its numbers: workout_logs.template_id is
-- ON DELETE SET NULL.
ALTER TABLE workout_templates
  ADD COLUMN IF NOT EXISTS program_id UUID REFERENCES workout_programs(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_workout_templates_program ON workout_templates (program_id);

-- 4. A log started from a program day ---------------------------------------------
ALTER TABLE workout_logs
  ADD COLUMN IF NOT EXISTS program_day_id UUID REFERENCES workout_program_days(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_workout_logs_program_day ON workout_logs (program_day_id);

-- 5. Row-level security: owners only -------------------------------------------------
-- The app's routes use the service-role client and filter by user; these
-- policies cover any direct client access.
ALTER TABLE workout_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE workout_program_days ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workout_programs_owner ON workout_programs;
CREATE POLICY workout_programs_owner ON workout_programs
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS workout_program_days_owner ON workout_program_days;
CREATE POLICY workout_program_days_owner ON workout_program_days
  FOR ALL USING (
    EXISTS (SELECT 1 FROM workout_programs p WHERE p.id = program_id AND p.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM workout_programs p WHERE p.id = program_id AND p.user_id = auth.uid())
  );

COMMIT;

NOTIFY pgrst, 'reload schema';
