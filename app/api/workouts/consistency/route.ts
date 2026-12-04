// app/api/workouts/consistency/route.ts
// GET ?today=YYYY-MM-DD[&program=<id> | &template=<id>]: days trained this week
//     and month against your usual and your weekly goal, a 12-week strip and
//     the streak of weeks that met the goal. Any logged workout counts.
// PUT { weekly_goal_days: 1-7 | null }: set the weekly goal, or clear it to
//     follow the suggestion (the program's days a week, or 3). Migration 240.

import { NextRequest } from 'next/server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';
import { loadConsistency, saveWeeklyGoal } from '@/lib/workouts/consistency-server';

export async function GET(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const p = request.nextUrl.searchParams;
  return respond(await loadConsistency(getDb(), userId, { today: p.get('today'), program: p.get('program'), template: p.get('template') }));
}

export async function PUT(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const body = await readJson(request);
  return respond(await saveWeeklyGoal(getDb(), userId, body.weekly_goal_days));
}
