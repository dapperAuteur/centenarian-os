// app/api/workouts/[id]/preview/route.ts
// GET: a template's exercises with the plan, what was done last time and the
// weight unit, for the preview before Start (components/workouts/WorkoutPreview).
// Reads only.

import { currentUserId, getDb, respond, unauthorized } from '@/lib/workouts/route-helpers';
import { loadWorkoutPreview } from '@/lib/workouts/session-server';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { id } = await params;
  return respond(await loadWorkoutPreview(getDb(), userId, id));
}
