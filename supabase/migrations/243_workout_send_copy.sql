-- 243_workout_send_copy.sql
-- Send a copy of a workout, a collection or a program to anyone by email
-- (plan 78). Builds on migration 242's workout_program_offers: the same table
-- now holds every copy sent, to a current account or to an email that has no
-- account yet (claimed when that person signs up with it).
--
-- ADDITIVE AND SAFE TO RUN TWICE: ADD COLUMN IF NOT EXISTS, CREATE INDEX IF NOT
-- EXISTS, a constraint added only when missing, and to_user_id loses its NOT
-- NULL (a loosening: an offer to an email has no account yet). Nothing is
-- dropped, renamed or tightened. These tables belong to CentenarianOS only.

BEGIN;

ALTER TABLE workout_program_offers
  -- What was sent: a program (as in 242), one workout, or a collection of workouts.
  ADD COLUMN IF NOT EXISTS kind       TEXT NOT NULL DEFAULT 'program',
  -- Set when sent to an email with no account yet; to_user_id is filled in when someone signs up with it.
  ADD COLUMN IF NOT EXISTS to_email   TEXT,
  -- An optional line from the sender.
  ADD COLUMN IF NOT EXISTS message    TEXT,
  -- When the notice email went out (null: not sent, such as before Mailgun is set up).
  ADD COLUMN IF NOT EXISTS emailed_at TIMESTAMPTZ;

ALTER TABLE workout_program_offers ALTER COLUMN to_user_id DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workout_program_offers_kind_check') THEN
    ALTER TABLE workout_program_offers
      ADD CONSTRAINT workout_program_offers_kind_check CHECK (kind IN ('program', 'workout', 'collection'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workout_program_offers_has_recipient') THEN
    ALTER TABLE workout_program_offers
      ADD CONSTRAINT workout_program_offers_has_recipient CHECK (to_user_id IS NOT NULL OR to_email IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workout_program_offers_message_length') THEN
    ALTER TABLE workout_program_offers
      ADD CONSTRAINT workout_program_offers_message_length CHECK (message IS NULL OR char_length(message) <= 500);
  END IF;
END $$;

-- Offers waiting for someone to sign up with that email.
CREATE INDEX IF NOT EXISTS idx_workout_program_offers_to_email
  ON workout_program_offers (lower(to_email)) WHERE to_user_id IS NULL;
-- What a sender sent, newest first; also the daily sending limit.
CREATE INDEX IF NOT EXISTS idx_workout_program_offers_from
  ON workout_program_offers (from_user_id, created_at DESC);

COMMIT;

NOTIFY pgrst, 'reload schema';
