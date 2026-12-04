-- 240_workout_program_schedule_and_goal.sql
-- Plan 76, part 2: where a program stands against its calendar, a pause for a
-- rest week or a trip, and a weekly training goal.
--
-- 1. workout_programs.started_on: the date of the first workout started from
--    the program. Set by the app; filled in below for programs already started.
-- 2. workout_programs.paused_at and paused_days: Pause stops the count of weeks,
--    Resume adds the paused days to paused_days, so a paused week never shows
--    as behind.
-- 3. workout_settings: one row per user, with the weekly goal (training days a
--    week). Empty until the user changes it; until then the app suggests the
--    program's days a week, or 3. Kept out of profiles, which is shared with
--    Work.WitUS.
--
-- ADDITIVE AND SAFE TO RUN TWICE: ADD COLUMN IF NOT EXISTS, CREATE TABLE IF NOT
-- EXISTS; the fill-in only touches programs whose started_on is empty. Nothing
-- is dropped, renamed or tightened. These tables belong to CentenarianOS only.

BEGIN;

ALTER TABLE workout_programs
  ADD COLUMN IF NOT EXISTS started_on  DATE,
  ADD COLUMN IF NOT EXISTS paused_at   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS paused_days INT NOT NULL DEFAULT 0 CHECK (paused_days >= 0);

-- Programs already under way start on the date of their first logged day.
UPDATE workout_programs p
SET started_on = first_log.first_date
FROM (
  SELECT d.program_id, MIN(l.date) AS first_date
  FROM workout_program_days d
  JOIN workout_logs l ON l.program_day_id = d.id
  GROUP BY d.program_id
) AS first_log
WHERE first_log.program_id = p.id
  AND p.started_on IS NULL;

CREATE TABLE IF NOT EXISTS workout_settings (
  user_id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  weekly_goal_days SMALLINT CHECK (weekly_goal_days IS NULL OR weekly_goal_days BETWEEN 1 AND 7),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Read and written only by the server (service role), always filtered by user.
ALTER TABLE workout_settings ENABLE ROW LEVEL SECURITY;

COMMIT;
