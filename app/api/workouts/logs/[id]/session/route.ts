// app/api/workouts/logs/[id]/session/route.ts
// GET: one workout for the set-by-set screen: its exercises, their sets, the
// plan they came from, what was done last time, and the user's weight unit.

import { NextRequest } from 'next/server';
import { loadSession } from '@/lib/workouts/session-server';
import { currentUserId, getDb, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return respond(await loadSession(getDb(), userId, id));
}
