-- 244_workout_share_invites.sql
-- Share training with an email that has no account yet, and invite someone as
-- your Trainee (plan 79). Builds on migration 242's workout_shares:
--   * a share to an email with no account keeps the email in member_email (or
--     owner_email for a Trainee invite); the id is filled in when that person
--     signs up and confirms that email;
--   * a Trainee invite ("I coach them") is a share the trainee must accept, so
--     it starts as status 'pending'. Every other share is 'active', as before.
--
-- ADDITIVE AND SAFE TO RUN TWICE: ADD COLUMN IF NOT EXISTS, CREATE INDEX IF NOT
-- EXISTS, constraints added only when missing, and owner_id / member_id lose
-- their NOT NULL (a loosening: an invite to an email has no account yet).
-- Nothing is dropped, renamed or tightened. These tables belong to
-- CentenarianOS only.

BEGIN;

ALTER TABLE workout_shares
  -- Set when the client (owner) has no account yet: a Trainee invite to an email.
  ADD COLUMN IF NOT EXISTS owner_email  TEXT,
  -- Set when the Viewer or Trainer (member) has no account yet.
  ADD COLUMN IF NOT EXISTS member_email TEXT,
  -- 'pending': a Trainee invite not yet accepted; nothing is shared until it is.
  ADD COLUMN IF NOT EXISTS status       TEXT NOT NULL DEFAULT 'active',
  -- Who created the row (the owner for Viewer/Trainer, the trainer for a Trainee invite).
  ADD COLUMN IF NOT EXISTS invited_by   UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  -- When the notice or invite email went out (null: not sent).
  ADD COLUMN IF NOT EXISTS emailed_at   TIMESTAMPTZ;

ALTER TABLE workout_shares ALTER COLUMN owner_id  DROP NOT NULL;
ALTER TABLE workout_shares ALTER COLUMN member_id DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workout_shares_status_check') THEN
    ALTER TABLE workout_shares ADD CONSTRAINT workout_shares_status_check CHECK (status IN ('active', 'pending'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workout_shares_has_owner') THEN
    ALTER TABLE workout_shares ADD CONSTRAINT workout_shares_has_owner CHECK (owner_id IS NOT NULL OR owner_email IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workout_shares_has_member') THEN
    ALTER TABLE workout_shares ADD CONSTRAINT workout_shares_has_member CHECK (member_id IS NOT NULL OR member_email IS NOT NULL);
  END IF;
END $$;

-- One waiting invite per pair, the same as UNIQUE (owner_id, member_id) does for accounts.
CREATE UNIQUE INDEX IF NOT EXISTS uq_workout_shares_member_email
  ON workout_shares (owner_id, lower(member_email)) WHERE member_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_workout_shares_owner_email
  ON workout_shares (member_id, lower(owner_email)) WHERE owner_id IS NULL;

-- Claiming on sign-up looks rows up by email.
CREATE INDEX IF NOT EXISTS idx_workout_shares_member_email
  ON workout_shares (lower(member_email)) WHERE member_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_workout_shares_owner_email
  ON workout_shares (lower(owner_email)) WHERE owner_id IS NULL;
-- The 24-hour invite limit counts rows by who created them.
CREATE INDEX IF NOT EXISTS idx_workout_shares_invited_by
  ON workout_shares (invited_by, created_at DESC);

COMMIT;

-- Checks (read only). Expect: 5, YES, YES, 3.
-- SELECT count(*) AS new_columns FROM information_schema.columns
--   WHERE table_name = 'workout_shares' AND column_name IN ('owner_email','member_email','status','invited_by','emailed_at');
-- SELECT is_nullable AS owner_id_nullable FROM information_schema.columns WHERE table_name = 'workout_shares' AND column_name = 'owner_id';
-- SELECT is_nullable AS member_id_nullable FROM information_schema.columns WHERE table_name = 'workout_shares' AND column_name = 'member_id';
-- SELECT count(*) AS new_checks FROM pg_constraint
--   WHERE conname IN ('workout_shares_status_check','workout_shares_has_owner','workout_shares_has_member');
