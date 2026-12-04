// app/api/workouts/export/route.ts
// GET ?template=<id> or ?program=<id>: that workout template, or the program
// with its schedule and workouts, as an import file { file, filename }. The
// file imports into any account (Workouts → Import a program).

import { NextRequest } from 'next/server';
import { exportWorkouts } from '@/lib/workouts/export-server';
import { currentUserId, getDb, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function GET(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const params = request.nextUrl.searchParams;
  return respond(await exportWorkouts(getDb(), userId, { template: params.get('template'), program: params.get('program') }));
}
