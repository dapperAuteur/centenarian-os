-- 236_system_exercise_single_leg_squat.sql
-- Adds Single-Leg Squat to the shared system exercise library.
--
-- Additive and safe to run twice: the insert skips a name that is already
-- there (ON CONFLICT on the unique name).

BEGIN;

INSERT INTO system_exercises
  (name, category, instructions, form_cues, primary_muscles, difficulty, equipment_needed, aliases)
VALUES
('Single-Leg Squat', 'Legs',
 'Stand on one leg with the other leg held off the floor in front of you. Sit your hips back and bend the standing knee to lower yourself as far as you can control, then press through the whole foot to stand back up. Hold a support or squat to a box or bench to make it easier; go all the way down with the free leg straight out in front to make it harder.',
 'Keep the standing knee in line with your toes rather than letting it fall inward. Keep your heel down and your chest up.',
 ARRAY['quadriceps','glutes','adductors','core'], 'advanced', 'none',
 ARRAY['Pistol Squat','One-Leg Squat','Single Leg Squat','Box Pistol Squat'])
ON CONFLICT (name) DO NOTHING;

COMMIT;

NOTIFY pgrst, 'reload schema';
