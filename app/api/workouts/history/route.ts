// app/api/workouts/history/route.ts
// GET ?exercise_id=&name=  every recorded session of one exercise, oldest first
// GET ?weeks=12&today=YYYY-MM-DD  weekly totals and the exercises done in that time
// Workouts logged as one line per exercise are included, read as equal sets.

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { loadExerciseHistory, loadHistorySummary } from '@/lib/workouts/session-server';

function getDb() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const sp = request.nextUrl.searchParams;
  const exerciseId = sp.get('exercise_id');
  const name = sp.get('name');
  if (exerciseId || name) {
    return NextResponse.json(await loadExerciseHistory(getDb(), user.id, { exercise_id: exerciseId, name }));
  }

  const weeks = Math.min(Math.max(Number(sp.get('weeks')) || 12, 4), 52);
  const todayParam = sp.get('today');
  const today = todayParam && /^\d{4}-\d{2}-\d{2}$/.test(todayParam) ? todayParam : new Date().toISOString().slice(0, 10);
  return NextResponse.json(await loadHistorySummary(getDb(), user.id, weeks, today));
}
