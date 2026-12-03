// app/api/workouts/logs/export/route.ts
// GET: export workout logs (denormalized with exercises) as CSV
// One row per exercise. A workout logged set by set also carries its sets in
// the last column, "Set Detail" (lib/workouts/csv-sets.ts); the Sets, Reps and
// Weight columns stay as the one-line summary. The workout's own notes and its
// warm-up and cool-down notes are on the first row of each workout. The import
// reads this file back.

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { buildCsvResponse } from '@/lib/csv/helpers';
import { WORKOUT_EXPORT_HEADERS, encodeSetDetail } from '@/lib/workouts/csv-sets';

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const params = request.nextUrl.searchParams;
  const from = params.get('from');
  const to = params.get('to');

  const read = (exerciseColumns: string) => {
    let query = supabase
      .from('workout_logs')
      .select(`*, workout_log_exercises(${exerciseColumns})`)
      .order('date', { ascending: true });
    if (from) query = query.gte('date', from);
    if (to) query = query.lte('date', to);
    return query;
  };

  // Before migration 235 there is no table of sets: that read fails, and the
  // export is written without the detail.
  let { data, error } = await read('*, workout_log_sets(*)');
  if (error) ({ data, error } = await read('*'));

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows: string[][] = [];
  const purposeStr = (p: unknown) => Array.isArray(p) ? (p as string[]).join(';') : '';

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const log of (data || []) as any[]) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const exercises = ((log as any).workout_log_exercises as any[] | null)
      ?.slice()
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)) ?? null;

    if (exercises && exercises.length > 0) {
      for (const [index, ex] of exercises.entries()) {
        const first = index === 0;
        rows.push([
          log.date || '',
          log.name || '',
          String(log.duration_min ?? ''),
          purposeStr(log.purpose),
          String(log.overall_feeling ?? ''),
          ex.name || '',
          String(ex.sets_completed ?? ''),
          String(ex.reps_completed ?? ''),
          String(ex.weight_lbs ?? ''),
          String(ex.duration_sec ?? ''),
          String(ex.rest_sec ?? ''),
          String(ex.rpe ?? ''),
          ex.tempo || '',
          String(ex.percent_of_max ?? ''),
          String(ex.distance_miles ?? ''),
          String(ex.hold_sec ?? ''),
          ex.phase || '',
          ex.side || '',
          String(ex.feeling ?? ''),
          ex.is_circuit ? 'true' : '',
          ex.is_negative ? 'true' : '',
          ex.is_isometric ? 'true' : '',
          ex.to_failure ? 'true' : '',
          ex.is_superset ? 'true' : '',
          String(ex.superset_group ?? ''),
          ex.is_balance ? 'true' : '',
          ex.is_unilateral ? 'true' : '',
          ex.notes || '',
          encodeSetDetail(ex.workout_log_sets ?? []),
          first ? log.notes || '' : '',
          first ? log.warmup_notes || '' : '',
          first ? log.cooldown_notes || '' : '',
        ]);
      }
    } else {
      rows.push([
        log.date || '',
        log.name || '',
        String(log.duration_min ?? ''),
        purposeStr(log.purpose),
        String(log.overall_feeling ?? ''),
        '', '', '', '', '', '', '', '', '', '', '', '', '', '',
        '', '', '', '', '', '', '', '',
        log.notes || '',
        '',
        log.notes || '',
        log.warmup_notes || '',
        log.cooldown_notes || '',
      ]);
    }
  }

  return buildCsvResponse(
    [...WORKOUT_EXPORT_HEADERS],
    rows,
    'centenarianos-workouts-export.csv',
  );
}
