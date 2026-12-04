// app/api/workouts/out/route.ts
// A click on a workout's or program's source link (migration 239), counted in
// workout_link_clicks for the admin dashboard's Workout links card.
//
// POST ?template=<id> | ?program=<id>, &from=<placement>: the beacon the app's
//   Learn more link sends when tapped. The link itself points at the source, so
//   it opens without signing in; this only counts. Answers 204 either way.
// GET (same query): counts, then redirects to the source. Kept for links saved
//   before the link pointed at the source directly.
//
// The source is looked up by id, among the caller's own templates and programs
// or public templates, so this route never sends anyone to a URL of an
// attacker's choosing, and a click on a template it cannot find is not counted.

import { NextRequest, NextResponse } from 'next/server';
import { isUuid } from '@/lib/auth/ownership';
import { currentUserId, getDb } from '@/lib/workouts/route-helpers';
import { SOURCE_PLACEMENTS, type SourcePlacement } from '@/lib/workouts/source-link';

type Row = { source_url?: string | null; source_label?: string | null };

/** Look the source up, record the click, and return its URL (null when there is none to go to). */
async function recordClick(request: NextRequest): Promise<string | null> {
  const params = request.nextUrl.searchParams;
  const templateId = params.get('template');
  const programId = params.get('program');
  const fromParam = params.get('from') ?? 'card';
  const placement: SourcePlacement = (SOURCE_PLACEMENTS as readonly string[]).includes(fromParam) ? (fromParam as SourcePlacement) : 'card';

  const userId = await currentUserId();
  const db = getDb();
  let row: Row | null = null;
  if (isUuid(templateId)) {
    const { data } = await db
      .from('workout_templates')
      .select('source_url, source_label, user_id, visibility')
      .eq('id', templateId)
      .maybeSingle();
    const t = data as (Row & { user_id?: string; visibility?: string }) | null;
    if (t && (t.user_id === userId || t.visibility === 'public')) row = t;
  } else if (isUuid(programId) && userId) {
    const { data } = await db.from('workout_programs').select('source_url, source_label').eq('id', programId).eq('user_id', userId).maybeSingle();
    row = data as Row | null;
  }
  const url = row?.source_url;
  if (!url || !/^https:\/\//.test(url)) return null;

  // The count never stops the user getting to the page.
  await db
    .from('workout_link_clicks')
    .insert({
      user_id: userId,
      template_id: isUuid(templateId) ? templateId : null,
      program_id: !isUuid(templateId) && isUuid(programId) ? programId : null,
      url,
      label: row?.source_label ?? null,
      placement,
    })
    .then(() => undefined, () => undefined);
  return url;
}

export async function POST(request: NextRequest) {
  await recordClick(request).catch(() => null);
  return new NextResponse(null, { status: 204 });
}

export async function GET(request: NextRequest) {
  const url = await recordClick(request).catch(() => null);
  return url ? NextResponse.redirect(url, 302) : NextResponse.redirect(new URL('/dashboard/workouts', request.url));
}
