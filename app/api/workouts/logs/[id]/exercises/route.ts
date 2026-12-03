// app/api/workouts/logs/[id]/exercises/route.ts
// POST: add an exercise to the end of a workout in progress.
// Body: { name, exercise_id?, sets_planned? }

import { NextRequest } from 'next/server';
import { addSessionExercise } from '@/lib/workouts/session-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return respond(await addSessionExercise(getDb(), userId, id, await readJson(request)), 201);
}
