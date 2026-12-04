// app/api/workouts/clients/route.ts
// GET ?today=YYYY-MM-DD  everyone who shares their workouts with the caller,
// with their last workout, this week and last week, and their current program.
// Open to free accounts: a Viewer needs no plan (plan 72 Q5).

import { NextRequest } from 'next/server';
import { listClients } from '@/lib/workouts/sharing-server';
import { currentUserId, getDb, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function GET(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return respond(await listClients(getDb(), userId, request.nextUrl.searchParams.get('today')));
}
