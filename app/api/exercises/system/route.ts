// app/api/exercises/system/route.ts
// GET: browse the shared system exercise library

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { rankExerciseMatches } from '@/lib/exercises/search';

interface SystemExerciseRow {
  id: string;
  name: string;
  category: string;
  instructions: string | null;
  form_cues: string | null;
  primary_muscles: string[] | null;
  difficulty: string;
  equipment_needed: string;
  aliases?: string[] | null;
  video_url?: string | null;
}

const BASE_COLUMNS = 'id, name, category, instructions, form_cues, primary_muscles, difficulty, equipment_needed';
// Added by migration 234. Until it is applied the columns do not exist.
const LIBRARY_COLUMNS = `${BASE_COLUMNS}, aliases, video_url`;
const UNDEFINED_COLUMN = '42703';

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const sp = request.nextUrl.searchParams;
  const search   = sp.get('search')?.trim();
  const category = sp.get('category')?.trim();
  const equipment = sp.get('equipment_needed')?.trim();

  const load = (columns: string) => {
    let query = supabase
      .from('system_exercises')
      .select(columns)
      .eq('is_active', true)
      .order('category', { ascending: true })
      .order('name',     { ascending: true });
    if (category)  query = query.eq('category', category);
    if (equipment) query = query.eq('equipment_needed', equipment);
    return query;
  };

  let { data, error } = await load(LIBRARY_COLUMNS);
  if (error?.code === UNDEFINED_COLUMN) {
    // Migration 234 not applied yet: serve the library without other names.
    ({ data, error } = await load(BASE_COLUMNS));
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = (data ?? []) as unknown as SystemExerciseRow[];
  // The library is a few hundred rows, so the search runs here. That lets it
  // match other names (aliases) and ignore hyphens, which a column filter cannot.
  const exercises = search ? rankExerciseMatches(rows, search) : rows;

  return NextResponse.json({ exercises });
}
