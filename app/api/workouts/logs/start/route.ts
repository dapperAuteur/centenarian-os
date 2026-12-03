// app/api/workouts/logs/start/route.ts
// POST: start a workout to log set by set, from a template or empty.
// Body: { template_id?, program_day_id?, name?, date? (YYYY-MM-DD, the user's local date) }
// With program_day_id the day's template is used and the log is linked to the day.

import { NextRequest } from 'next/server';
import { startSession } from '@/lib/workouts/session-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function POST(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const body = await readJson(request);
  return respond(await startSession(getDb(), userId, body ?? {}), 201);
}
