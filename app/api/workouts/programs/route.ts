// app/api/workouts/programs/route.ts
// GET: the caller's workout programs, each with its schedule and what is done.
// { programs, ready } — ready is false until migration 237 is applied.

import { listPrograms } from '@/lib/workouts/program-server';
import { currentUserId, getDb, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return respond(await listPrograms(getDb(), userId));
}
