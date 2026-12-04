// app/api/admin/workout-links/route.ts
// GET: per source link on workouts (migration 239), how many templates carry
// it, how many workouts were started from them, and how often the link was
// clicked (last 30 days, all time, and where it was pressed). Admin only.

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getDb } from '@/lib/workouts/route-helpers';
import { loadSourceLinkStats } from '@/lib/workouts/source-server';

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.email !== process.env.ADMIN_EMAIL) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  return NextResponse.json(await loadSourceLinkStats(getDb()));
}
