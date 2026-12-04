// app/api/workouts/out/route.ts
// GET ?template=<id> | ?program=<id>, &from=<placement>
// A click on a workout's or program's source link (migration 239): records the
// click in workout_link_clicks, then sends the browser to the source. The link
// is looked up by id, among the caller's own templates and programs or public
// templates, so this route can never be used to send someone to a URL of an
// attacker's choosing. Anything it cannot find goes back to Workouts.

import { NextRequest, NextResponse } from 'next/server';
import { isUuid } from '@/lib/auth/ownership';
import { currentUserId, getDb } from '@/lib/workouts/route-helpers';
import { SOURCE_PLACEMENTS, type SourcePlacement } from '@/lib/workouts/source-link';

type Row = { source_url?: string | null; source_label?: string | null };

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const templateId = params.get('template');
  const programId = params.get('program');
  const fromParam = params.get('from') ?? 'card';
  const placement: SourcePlacement = (SOURCE_PLACEMENTS as readonly string[]).includes(fromParam) ? (fromParam as SourcePlacement) : 'card';
  const back = NextResponse.redirect(new URL('/dashboard/workouts', request.url));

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
  if (!url || !/^https:\/\//.test(url)) return back;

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

  return NextResponse.redirect(url, 302);
}
