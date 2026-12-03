// app/api/workouts/history/route.ts
// GET ?exercise_id=&name=            every recorded session of one exercise, oldest first
// GET ?workout=<key>&from=&to=       every session of one workout (a template id, or
//                                    "name:<name>" for one logged without a template)
// GET ?from=&to=                     totals per week (up to 26 weeks) or per month, and the
//                                    exercises and workouts done in that time. No `from`
//                                    means all time, from the first workout.
// GET ?weeks=12&today=YYYY-MM-DD     the same, for the last N weeks (older clients)
// `to` and `today` are the user's local date. Workouts logged as one line per
// exercise are included, read as equal sets.

import { NextRequest, NextResponse } from 'next/server';
import { loadExerciseHistory, loadHistorySummary, loadWorkoutSessions } from '@/lib/workouts/session-server';
import { weekStart } from '@/lib/workouts/session-shape';
import { currentUserId, getDb, unauthorized } from '@/lib/workouts/route-helpers';

const isDate = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function GET(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();

  const sp = request.nextUrl.searchParams;
  const exerciseId = sp.get('exercise_id');
  const name = sp.get('name');
  if (exerciseId || name) {
    return NextResponse.json(await loadExerciseHistory(getDb(), userId, { exercise_id: exerciseId, name }));
  }

  const todayParam = sp.get('to') ?? sp.get('today');
  const to = isDate(todayParam) ? todayParam : new Date().toISOString().slice(0, 10);
  let from: string | null = isDate(sp.get('from')) ? sp.get('from') : null;
  if (!from && sp.get('weeks')) {
    const weeks = Math.min(Math.max(Number(sp.get('weeks')) || 12, 1), 520);
    const start = new Date(`${weekStart(to)}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - 7 * (weeks - 1));
    from = start.toISOString().slice(0, 10);
  }
  if (from && from > to) {
    return NextResponse.json({ error: 'The start date is after the end date.' }, { status: 400 });
  }

  const workout = sp.get('workout');
  if (workout) {
    return NextResponse.json(await loadWorkoutSessions(getDb(), userId, workout, { from, to }));
  }
  return NextResponse.json(await loadHistorySummary(getDb(), userId, { from, to }));
}
