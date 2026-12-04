-- 241_workout_template_tags.sql
-- Organizing the workout library (plan 76, part 1, BAM chose option B): the
-- app works out most groups on its own (format, equipment, body area, source,
-- length) from what a template already stores; these columns hold the rest.
--
--   tags        the user's own words for a workout ("Morning", "Knee-friendly").
--   is_favorite pinned to the top of the list.
--   collection  a named set of workouts that travel together, such as
--               "Fit T. Cent CES pack": exported as one file and imported into
--               another account with the same collection name.
--
-- ADDITIVE AND SAFE TO RUN TWICE: ADD COLUMN IF NOT EXISTS, CREATE INDEX IF NOT
-- EXISTS. Nothing is dropped, renamed or tightened. workout_templates belongs to
-- CentenarianOS only.

BEGIN;

ALTER TABLE workout_templates
  ADD COLUMN IF NOT EXISTS tags        TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS collection  TEXT CHECK (collection IS NULL OR char_length(collection) BETWEEN 1 AND 100);

CREATE INDEX IF NOT EXISTS idx_workout_templates_collection ON workout_templates (user_id, collection) WHERE collection IS NOT NULL;

COMMIT;
