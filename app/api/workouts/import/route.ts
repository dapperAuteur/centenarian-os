// app/api/workouts/import/route.ts
// POST: load workout templates and programs from an import file into the
// caller's account (lib/workouts/import-format.ts describes the file).
// Body: { file: <the parsed JSON>, dry_run?: boolean, owns_programs?: boolean }
// owns_programs: the user owns or wrote the file's programs (plan 72 Q11). Only
// a program marked as their own can be sent to another account.
// dry_run checks the file and says what would be created and how each exercise
// name would be linked, without saving or copying anything.

import { NextRequest, NextResponse } from 'next/server';
import { parseWorkoutImport } from '@/lib/workouts/import-format';
import { importWorkouts } from '@/lib/workouts/program-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function POST(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const body = await readJson(request);
  const parsed = parseWorkoutImport(body.file);
  if (!parsed.ok) {
    return NextResponse.json({ error: 'The file has problems. Fix them and try again.', problems: parsed.errors.slice(0, 50) }, { status: 400 });
  }
  const ownership = body.owns_programs === true ? 'own' : body.owns_programs === false ? 'third_party' : undefined;
  return respond(await importWorkouts(getDb(), userId, parsed.value, body.dry_run === true, { ownership }), body.dry_run === true ? 200 : 201);
}
