// app/api/workouts/route.ts
// GET: list workout templates with exercises
// POST: create workout template with exercises

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { checkReferences, invalidReferenceMessage, ownedIds } from '@/lib/auth/ownership';
import { insertChildRows, referencedExerciseIds, templateExerciseColumns } from '@/lib/workouts/exercise-rows';
import { prepareTemplateBlocks } from '@/lib/workouts/blocks-server';
import { prepareSource } from '@/lib/workouts/source-server';
import { prepareLibrary } from '@/lib/workouts/library-server';

function getDb() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const db = getDb();
  const { data, error } = await db
    .from('workout_templates')
    .select('*, workout_template_exercises(*)')
    .eq('user_id', user.id)
    .order('use_count', { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Sort exercises within each template
  const templates = (data ?? []).map((t) => ({
    ...t,
    workout_template_exercises: (t.workout_template_exercises ?? []).sort(
      (a: { sort_order: number }, b: { sort_order: number }) => a.sort_order - b.sort_order
    ),
  }));

  return NextResponse.json(templates);
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json();
  const { name, description, category, category_id, estimated_duration_min, purpose, visibility, exercises = [] } = body;

  if (!name?.trim()) {
    return NextResponse.json({ error: 'name is required' }, { status: 400 });
  }

  const db = getDb();
  // The category must be the caller's own or a global one; each exercise and
  // piece of equipment is kept only when the caller may reference it (their
  // own, or public), as in POST /api/workouts/logs.
  // Blocks (migration 238): each row's block_key names a real block, a block
  // sets its exercises' planned sets, and its rows sit together.
  const prepared = await prepareTemplateBlocks(db, body.blocks, Array.isArray(exercises) ? exercises : []);
  if (!prepared.ok) return NextResponse.json({ error: prepared.error, code: prepared.code }, { status: prepared.status });
  // Where it comes from, with a link (migration 239).
  const source = await prepareSource(db, body);
  if (!source.ok) return NextResponse.json({ error: source.error, code: source.code }, { status: source.status });
  // Tags, favorite and collection (migration 241).
  const library = await prepareLibrary(db, body);
  if (!library.ok) return NextResponse.json({ error: library.error, code: library.code }, { status: library.status });
  const exerciseList: unknown[] = prepared.exercises;
  const idsOf = (key: 'exercise_id' | 'equipment_id') =>
    exerciseList.map((ex) => (ex && typeof ex === 'object' ? (ex as Record<string, unknown>)[key] : null));
  const [categoryRefs, exerciseRefs, equipmentRefs] = await Promise.all([
    checkReferences(db, user.id, [{ field: 'category_id', table: 'workout_categories', id: category_id, allowPublic: true }]),
    ownedIds(db, user.id, 'exercises', referencedExerciseIds(exerciseList), { allowPublic: true }),
    ownedIds(db, user.id, 'equipment', idsOf('equipment_id'), { allowPublic: true }),
  ]);
  if (categoryRefs.failed || exerciseRefs.failed || equipmentRefs.failed) {
    return NextResponse.json({ error: 'Could not save the workout' }, { status: 500 });
  }
  if (!categoryRefs.ok) return NextResponse.json({ error: invalidReferenceMessage(categoryRefs.invalid) }, { status: 400 });

  const { data: template, error } = await db
    .from('workout_templates')
    .insert({
      user_id: user.id,
      name: name.trim(),
      description: description ?? null,
      category: category ?? null,
      category_id: category_id || null,
      estimated_duration_min: estimated_duration_min ? Number(estimated_duration_min) : null,
      purpose: Array.isArray(purpose) ? purpose : [],
      visibility: visibility === 'public' ? 'public' : 'private',
      ...(prepared.blocks !== undefined ? { blocks: prepared.blocks } : {}),
      ...source.columns,
      ...library.columns,
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Insert exercises
  if (exerciseList.length > 0) {
    const refs = { exercises: exerciseRefs, equipment: equipmentRefs };
    const rows = exerciseList.map((ex, i) => ({
      ...templateExerciseColumns(ex, refs),
      template_id: template.id,
      sort_order: i,
    }));

    const insertError = await insertChildRows(db, 'workout_template_exercises', rows);
    if (insertError) {
      return NextResponse.json({ error: 'The template was saved, but its exercises were not. Open it and add them again.' }, { status: 500 });
    }
  }

  // Return with exercises
  const { data: full } = await db
    .from('workout_templates')
    .select('*, workout_template_exercises(*)')
    .eq('id', template.id)
    .single();

  return NextResponse.json(full, { status: 201 });
}
