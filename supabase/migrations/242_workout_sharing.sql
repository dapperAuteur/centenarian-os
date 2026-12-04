-- 242_workout_sharing.sql
-- Workout sharing and the trainer side (plan 72 Phase 4, plan 77).
--
-- A client shares their workouts and programs with a named account as a
-- Viewer (read only) or a Trainer (read, add notes, send programs, edit the
-- client's programs). Every trainer change is recorded for the client.
--
-- ADDITIVE AND SAFE TO RUN TWICE: CREATE TABLE IF NOT EXISTS, ADD COLUMN IF NOT
-- EXISTS, CREATE INDEX IF NOT EXISTS, CREATE OR REPLACE FUNCTION, and each
-- policy is dropped before it is created. Nothing is dropped, renamed or
-- tightened. The owner-only rules on workout_logs, workout_programs and the
-- template tables are not touched: shared reads go through the server, which
-- checks the share first. These tables belong to CentenarianOS only.

BEGIN;

-- 1. Who can see whose training ---------------------------------------------------
CREATE TABLE IF NOT EXISTS workout_shares (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The client: the account whose workouts are shared.
  owner_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- The Viewer or Trainer.
  member_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role         TEXT NOT NULL CHECK (role IN ('viewer', 'trainer')),
  -- Null: all history. A date: only workouts on or after it ("from today only").
  visible_from DATE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT workout_shares_one_per_pair UNIQUE (owner_id, member_id),
  CONSTRAINT workout_shares_not_self CHECK (owner_id <> member_id)
);

CREATE INDEX IF NOT EXISTS idx_workout_shares_member ON workout_shares (member_id);

-- 2. Trainer notes the client sees ---------------------------------------------------
CREATE TABLE IF NOT EXISTS workout_trainer_notes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id      UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  trainer_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- What the note is about: a session, a workout, or neither (a general note).
  log_id        UUID REFERENCES workout_logs(id) ON DELETE SET NULL,
  template_id   UUID REFERENCES workout_templates(id) ON DELETE SET NULL,
  exercise_name TEXT CHECK (exercise_name IS NULL OR char_length(exercise_name) <= 200),
  body          TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  seen_at       TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workout_trainer_notes_owner ON workout_trainer_notes (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_workout_trainer_notes_log ON workout_trainer_notes (log_id);

-- 3. The record of trainer changes ---------------------------------------------------
CREATE TABLE IF NOT EXISTS workout_trainer_changes (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  trainer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  program_id UUID REFERENCES workout_programs(id) ON DELETE SET NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('program_edited', 'program_sent')),
  summary    TEXT NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 1000),
  seen_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workout_trainer_changes_owner ON workout_trainer_changes (owner_id, created_at DESC);

-- 4. Programs a trainer sent -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS workout_program_offers (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  to_user_id   UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  program_name TEXT NOT NULL CHECK (char_length(program_name) BETWEEN 1 AND 200),
  -- The program as it was when sent, in the workout export format.
  snapshot     JSONB NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  -- The client's copy, once accepted.
  program_id   UUID REFERENCES workout_programs(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_workout_program_offers_to ON workout_program_offers (to_user_id, created_at DESC);

-- 5. Who a program belongs to (plan 72 Q11) ------------------------------------------------
-- 'own': the user owns it or wrote it, so it may be sent to another account.
-- 'third_party': bought or copied; it may not be sent. Null: not said, treated as third_party.
ALTER TABLE workout_programs
  ADD COLUMN IF NOT EXISTS ownership TEXT CHECK (ownership IS NULL OR ownership IN ('own', 'third_party'));

-- 6. Find an account by email (server only) -------------------------------------------------
CREATE OR REPLACE FUNCTION workout_find_user_by_email(p_email TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT id FROM auth.users WHERE lower(email) = lower(trim(p_email)) LIMIT 1;
$$;

REVOKE ALL ON FUNCTION workout_find_user_by_email(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION workout_find_user_by_email(TEXT) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION workout_find_user_by_email(TEXT) TO service_role;

-- 7. Row-level security: read your own rows; every write goes through the server ---------
ALTER TABLE workout_shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE workout_trainer_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE workout_trainer_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE workout_program_offers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workout_shares_read ON workout_shares;
CREATE POLICY workout_shares_read ON workout_shares
  FOR SELECT USING (auth.uid() = owner_id OR auth.uid() = member_id);

DROP POLICY IF EXISTS workout_trainer_notes_read ON workout_trainer_notes;
CREATE POLICY workout_trainer_notes_read ON workout_trainer_notes
  FOR SELECT USING (auth.uid() = owner_id OR auth.uid() = trainer_id);

DROP POLICY IF EXISTS workout_trainer_changes_read ON workout_trainer_changes;
CREATE POLICY workout_trainer_changes_read ON workout_trainer_changes
  FOR SELECT USING (auth.uid() = owner_id OR auth.uid() = trainer_id);

DROP POLICY IF EXISTS workout_program_offers_read ON workout_program_offers;
CREATE POLICY workout_program_offers_read ON workout_program_offers
  FOR SELECT USING (auth.uid() = to_user_id OR auth.uid() = from_user_id);

COMMIT;

NOTIFY pgrst, 'reload schema';
