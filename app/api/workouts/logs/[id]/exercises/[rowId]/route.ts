// app/api/workouts/logs/[id]/exercises/[rowId]/route.ts
// PATCH: change one exercise of a workout: { sets_planned?, notes?, swap_to?: { name, exercise_id? } }
// DELETE: remove the exercise and its sets

import { NextRequest } from 'next/server';
import { removeSessionExercise, updateSessionExercise } from '@/lib/workouts/session-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

type Params = { params: Promise<{ id: string; rowId: string }> };

export async function PATCH(request: NextRequest, { params }: Params) {
  const { id, rowId } = await params;
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return respond(await updateSessionExercise(getDb(), userId, id, rowId, await readJson(request)));
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id, rowId } = await params;
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return respond(await removeSessionExercise(getDb(), userId, id, rowId));
}
