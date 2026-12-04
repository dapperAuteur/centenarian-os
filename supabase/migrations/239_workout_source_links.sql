-- 239_workout_source_links.sql
-- Where a workout or program comes from, with a link (plan 76, part 3): "From
-- Speedway S1E7, The Driver's Body" linking to the course, or "Based on the
-- NASM Corrective Exercise Specialization (CES)" linking to NASM's page. The
-- link shows on the template card, the preview before Start, the workout
-- screen and the finish screen.
--
-- Every click goes through GET /api/workouts/out, which looks the link up by
-- template or program id (it never redirects to a URL it was handed), records
-- the click in workout_link_clicks and sends the user on. The admin dashboard
-- counts clicks and workouts started per link.
--
-- ADDITIVE AND SAFE TO RUN TWICE: ADD COLUMN IF NOT EXISTS, CREATE TABLE IF NOT
-- EXISTS, CREATE INDEX IF NOT EXISTS. Nothing is dropped, renamed or tightened.
-- These tables belong to CentenarianOS only.

BEGIN;

ALTER TABLE workout_templates
  ADD COLUMN IF NOT EXISTS source_label TEXT CHECK (source_label IS NULL OR char_length(source_label) BETWEEN 1 AND 200),
  ADD COLUMN IF NOT EXISTS source_url   TEXT CHECK (source_url IS NULL OR (char_length(source_url) <= 500 AND source_url ~ '^https://'));

ALTER TABLE workout_programs
  ADD COLUMN IF NOT EXISTS source_label TEXT CHECK (source_label IS NULL OR char_length(source_label) BETWEEN 1 AND 200),
  ADD COLUMN IF NOT EXISTS source_url   TEXT CHECK (source_url IS NULL OR (char_length(source_url) <= 500 AND source_url ~ '^https://'));

-- One row per click on a source link. The url and label are copied at click
-- time, so the count survives a template being deleted or its link changed.
CREATE TABLE IF NOT EXISTS workout_link_clicks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  template_id UUID REFERENCES workout_templates(id) ON DELETE SET NULL,
  program_id  UUID REFERENCES workout_programs(id) ON DELETE SET NULL,
  url         TEXT NOT NULL,
  label       TEXT,
  -- Where the link was pressed: card, preview, session, finish, program.
  placement   TEXT NOT NULL DEFAULT 'card' CHECK (placement IN ('card', 'preview', 'session', 'finish', 'program')),
  clicked_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workout_link_clicks_url ON workout_link_clicks (url, clicked_at);

-- Written and read only by the server (service role). No policy: signed-in
-- users can neither read nor write it directly.
ALTER TABLE workout_link_clicks ENABLE ROW LEVEL SECURITY;

COMMIT;
