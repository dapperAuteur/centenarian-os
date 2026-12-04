// app/api/workouts/logs/[id]/route.ts
// GET: fetch single workout log with exercises
// DELETE: remove a workout log and its exercises

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { checkOwned, ownedIds } from '@/lib/auth/ownership';
import { ROLLUP_KEYS, logExerciseColumns, referencedExerciseIds, syncChildRows } from '@/lib/workouts/exercise-rows';
import { loadTemplateSource } from '@/lib/workouts/source-server';

function getDb() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const db = getDb();
  const read = (exerciseColumns: string) => db
    .from('workout_logs')
    .select(`*, workout_log_exercises(${exerciseColumns})`)
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();

  // Each exercise comes with its per-set rows. Before migration 235 that table
  // does not exist and the read fails, so it is read again without them.
  const BASE = '*, exercises(video_url, media_url)';
  let perSet = true;
  let { data, error } = await read(`${BASE}, workout_log_sets(*)`);
  if (error) {
    perSet = false;
    ({ data, error } = await read(BASE));
  }

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Sort exercises by sort_order
  const workout = data as unknown as { workout_log_exercises?: { sort_order: number }[] };
  if (workout.workout_log_exercises) {
    workout.workout_log_exercises.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  }

  // source: where its template comes from, with a link (migration 239), for the finish screen's invitation.
  const source = await loadTemplateSource(db, user.id, (data as { template_id?: unknown }).template_id);
  // per_set: whether this workout can be opened on the set-by-set screen.
  return NextResponse.json({ workout, per_set: perSet, source });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const db = getDb();

  // Ownership first: the exercises below are replaced by log_id, and the
  // response re-reads the log.
  const owned = await checkOwned(db, user.id, 'workout_logs', id);
  if (owned.failed) return NextResponse.json({ error: 'Could not save the workout' }, { status: 500 });
  if (!owned.allowed) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const body = await request.json();

  // Update log fields
  const allowed = ['name', 'date', 'started_at', 'finished_at', 'duration_min', 'notes', 'purpose', 'overall_feeling', 'warmup_notes', 'cooldown_notes'];
  const updates: Record<string, unknown> = {};
  for (const key of allowed) {
    if (key in body) updates[key] = body[key];
  }

  if (Object.keys(updates).length > 0) {
    const { error } = await db
      .from('workout_logs')
      .update(updates)
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Save the exercises if provided. Rows are updated in place by id, never
  // deleted and re-inserted: a logged exercise owns its per-set rows.
  if (Array.isArray(body.exercises)) {
    // Each exercise and piece of equipment is kept only when the caller may
    // reference it (their own, or public), as in POST /api/workouts/logs.
    const exerciseList: unknown[] = body.exercises;
    const equipmentIds = exerciseList.map((ex) =>
      ex && typeof ex === 'object' ? (ex as Record<string, unknown>).equipment_id : null);
    const [exerciseRefs, equipmentRefs] = await Promise.all([
      ownedIds(db, user.id, 'exercises', referencedExerciseIds(exerciseList), { allowPublic: true }),
      ownedIds(db, user.id, 'equipment', equipmentIds, { allowPublic: true }),
    ]);
    if (exerciseRefs.failed || equipmentRefs.failed) {
      return NextResponse.json({ error: 'Could not save the workout' }, { status: 500 });
    }

    // An exercise that has per-set rows keeps the summary derived from them.
    // Before migration 235 the table does not exist: the read fails and no row is protected.
    const { data: existingRows } = await db.from('workout_log_exercises').select('id').eq('log_id', id);
    const existingIds = (existingRows ?? []).map((r: { id: string }) => r.id);
    const withSets = new Set<string>();
    if (existingIds.length > 0) {
      const { data: setRows } = await db.from('workout_log_sets').select('log_exercise_id').in('log_exercise_id', existingIds);
      for (const row of setRows ?? []) withSets.add((row as { log_exercise_id: string }).log_exercise_id);
    }

    const refs = { exercises: exerciseRefs, equipment: equipmentRefs };
    const result = await syncChildRows(
      db, 'workout_log_exercises', 'log_id', id,
      exerciseList.map((ex) => ({
        id: ex && typeof ex === 'object' ? (ex as Record<string, unknown>).id : undefined,
        columns: logExerciseColumns(ex, refs),
      })),
      { ids: withSets, keys: ROLLUP_KEYS },
    );
    if (!result.ok) return NextResponse.json({ error: 'Could not save the exercises' }, { status: 500 });
  }

  const { data } = await db
    .from('workout_logs')
    .select('*, workout_log_exercises(*, exercises(video_url, media_url))')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();

  return NextResponse.json({ workout: data });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const db = getDb();
  // Exercises cascade-delete via FK
  const { error } = await db
    .from('workout_logs')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
