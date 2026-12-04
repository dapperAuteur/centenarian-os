// app/api/workouts/[id]/route.ts
// PATCH: update workout template + exercises  |  DELETE: remove template

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { checkOwned, checkReferences, invalidReferenceMessage, ownedIds } from '@/lib/auth/ownership';
import { referencedExerciseIds, syncChildRows, templateExerciseColumns } from '@/lib/workouts/exercise-rows';
import { prepareTemplateBlocks } from '@/lib/workouts/blocks-server';
import { prepareSource } from '@/lib/workouts/source-server';
import { prepareLibrary } from '@/lib/workouts/library-server';

function getDb() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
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

  // Ownership first: the exercises below are replaced by template_id, and the
  // response re-reads the template.
  const owned = await checkOwned(db, user.id, 'workout_templates', id);
  if (owned.failed) return NextResponse.json({ error: 'Could not save the workout' }, { status: 500 });
  if (!owned.allowed) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const body = await request.json();
  // The category must be the caller's own or a global one; each exercise and
  // piece of equipment is kept only when the caller may reference it (their
  // own, or public), as in POST /api/workouts/logs.
  // Blocks (migration 238): sent with the exercises. Each row's block_key names
  // a real block, a block sets its exercises' planned sets, and its rows sit together.
  const prepared = await prepareTemplateBlocks(db, Array.isArray(body.exercises) ? body.blocks : undefined, Array.isArray(body.exercises) ? body.exercises : []);
  if (!prepared.ok) return NextResponse.json({ error: prepared.error, code: prepared.code }, { status: prepared.status });
  // Where it comes from, with a link (migration 239); left alone when not sent.
  const source = await prepareSource(db, body);
  if (!source.ok) return NextResponse.json({ error: source.error, code: source.code }, { status: source.status });
  // Tags, favorite and collection (migration 241); left alone when not sent.
  const library = await prepareLibrary(db, body);
  if (!library.ok) return NextResponse.json({ error: library.error, code: library.code }, { status: library.status });
  const exerciseList: unknown[] = prepared.exercises;
  const idsOf = (key: 'exercise_id' | 'equipment_id') =>
    exerciseList.map((ex) => (ex && typeof ex === 'object' ? (ex as Record<string, unknown>)[key] : null));
  const [categoryRefs, exerciseRefs, equipmentRefs] = await Promise.all([
    checkReferences(db, user.id, [{ field: 'category_id', table: 'workout_categories', id: body.category_id, allowPublic: true }]),
    ownedIds(db, user.id, 'exercises', referencedExerciseIds(exerciseList), { allowPublic: true }),
    ownedIds(db, user.id, 'equipment', idsOf('equipment_id'), { allowPublic: true }),
  ]);
  if (categoryRefs.failed || exerciseRefs.failed || equipmentRefs.failed) {
    return NextResponse.json({ error: 'Could not save the workout' }, { status: 500 });
  }
  if (!categoryRefs.ok) return NextResponse.json({ error: invalidReferenceMessage(categoryRefs.invalid) }, { status: 400 });

  // Update template fields
  const allowed = ['name', 'description', 'category', 'category_id', 'estimated_duration_min', 'purpose', 'visibility'];
  const updates: Record<string, unknown> = {};
  for (const key of allowed) {
    if (key in body) updates[key] = body[key];
  }
  if (prepared.blocks !== undefined) updates.blocks = prepared.blocks;
  Object.assign(updates, source.columns, library.columns);

  if (Object.keys(updates).length > 0) {
    const { error } = await db
      .from('workout_templates')
      .update(updates)
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Save the exercises if provided. Rows are updated in place by id, so a
  // logged exercise that points at a template row keeps its link.
  if (Array.isArray(body.exercises)) {
    const refs = { exercises: exerciseRefs, equipment: equipmentRefs };
    const result = await syncChildRows(
      db, 'workout_template_exercises', 'template_id', id,
      exerciseList.map((ex) => ({
        id: ex && typeof ex === 'object' ? (ex as Record<string, unknown>).id : undefined,
        columns: templateExerciseColumns(ex, refs),
      })),
    );
    if (!result.ok) return NextResponse.json({ error: 'Could not save the exercises' }, { status: 500 });
  }

  const { data } = await db
    .from('workout_templates')
    .select('*, workout_template_exercises(*)')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();

  return NextResponse.json(data);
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
  const { error } = await db
    .from('workout_templates')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
