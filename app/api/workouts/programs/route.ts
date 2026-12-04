// app/api/workouts/programs/route.ts
// GET: the caller's workout programs, each with its schedule and what is done.
// { programs, ready } — ready is false until migration 237 is applied.
// POST: a new program from the builder { name, description, progression_percent,
// days: [{ week, day, label, block_label, template_id, rest_day_after }] }.
// Each chosen template is copied into the program.

import { NextRequest } from 'next/server';
import { listPrograms, saveProgram } from '@/lib/workouts/program-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return respond(await listPrograms(getDb(), userId));
}

export async function POST(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return respond(await saveProgram(getDb(), userId, await readJson(request)), 201);
}
