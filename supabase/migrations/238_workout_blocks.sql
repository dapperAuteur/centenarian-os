-- 238_workout_blocks.sql
-- Workout blocks (plan 75): supersets, circuits, intervals, EMOM and AMRAP.
--
-- A template keeps its list of blocks (kind, rounds, rests, timers) in
-- workout_templates.blocks; each exercise row names its block in block_key.
-- A workout log copies the template's blocks when it starts, in
-- workout_logs.blocks, so later edits to the template do not change it. An
-- exercise in no block is done as straight sets on its own. The block list is
-- checked by lib/workouts/blocks.ts (cleanBlocks) before it is saved.
--
-- ADDITIVE AND SAFE TO RUN TWICE: ADD COLUMN IF NOT EXISTS, and the one-time
-- conversion below only touches rows that have no block yet. Nothing is
-- dropped, renamed or tightened. The old flags (is_superset, superset_group,
-- is_circuit) stay as they are. These tables belong to CentenarianOS only.

BEGIN;

ALTER TABLE workout_templates
  ADD COLUMN IF NOT EXISTS blocks JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE workout_logs
  ADD COLUMN IF NOT EXISTS blocks JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE workout_template_exercises
  ADD COLUMN IF NOT EXISTS block_key TEXT CHECK (block_key IS NULL OR char_length(block_key) BETWEEN 1 AND 24);
ALTER TABLE workout_log_exercises
  ADD COLUMN IF NOT EXISTS block_key TEXT CHECK (block_key IS NULL OR char_length(block_key) BETWEEN 1 AND 24);

-- One-time conversion: each superset_group number of a template becomes a
-- block "g<number>". A group with any exercise marked as a circuit becomes a
-- circuit; otherwise a superset. Its rounds are the most sets any of its
-- exercises had. Only templates whose rows have no block_key yet are touched,
-- so running this again changes nothing.
WITH groups AS (
  SELECT e.template_id,
         e.superset_group AS grp,
         bool_or(e.is_circuit) AS any_circuit,
         GREATEST(1, LEAST(50, COALESCE(max(e.sets), 3))) AS rounds
  FROM workout_template_exercises e
  WHERE e.superset_group IS NOT NULL
    AND e.block_key IS NULL
  GROUP BY e.template_id, e.superset_group
),
new_blocks AS (
  SELECT template_id,
         jsonb_agg(
           jsonb_build_object(
             'key', 'g' || grp,
             'label', NULL,
             'kind', CASE WHEN any_circuit THEN 'circuit' ELSE 'superset' END,
             'rounds', rounds,
             'rest_between_exercises_sec', CASE WHEN any_circuit THEN 30 ELSE NULL END,
             'rest_between_rounds_sec', CASE WHEN any_circuit THEN 120 ELSE 90 END,
             'work_sec', NULL, 'rest_sec', NULL, 'interval_sec', NULL, 'time_cap_sec', NULL,
             'notes', NULL
           ) ORDER BY grp
         ) AS blocks
  FROM groups
  GROUP BY template_id
)
UPDATE workout_templates t
SET blocks = t.blocks || nb.blocks
FROM new_blocks nb
WHERE t.id = nb.template_id
  AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(t.blocks) b
    WHERE b->>'key' IN (SELECT elem->>'key' FROM jsonb_array_elements(nb.blocks) elem)
  );

UPDATE workout_template_exercises e
SET block_key = 'g' || e.superset_group
WHERE e.superset_group IS NOT NULL
  AND e.block_key IS NULL
  AND EXISTS (
    SELECT 1 FROM workout_templates t, jsonb_array_elements(t.blocks) b
    WHERE t.id = e.template_id AND b->>'key' = 'g' || e.superset_group
  );

COMMIT;

NOTIFY pgrst, 'reload schema';
