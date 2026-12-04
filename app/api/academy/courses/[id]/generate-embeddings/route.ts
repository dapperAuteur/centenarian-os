// app/api/academy/courses/[id]/generate-embeddings/route.ts
// POST: generate Gemini embeddings for the lessons of one CYOA course.
// Only the course's teacher or admin can trigger this.
//
// Runs the same code as the knowledge sync (syncCourseEmbeddings in lib/admin/syncKnowledge.ts,
// lib/academy/lesson-embeddings.ts): calls are paced and a 429 or 503 is retried with backoff (a
// per-day quota is not retried), lessons not edited since their last embedding are skipped, and a
// failed lesson keeps its old embedding. ?force=1 re-embeds every lesson.
// Work.WitUS's Platform Guide courses share the `courses` table and are refused here.
// The pacer is per request: two requests at once (or one during a nightly sync) are not paced
// against each other.

import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { syncCourseEmbeddings } from '@/lib/admin/syncKnowledge';
import { isCentosCourse } from '@/lib/academy/lesson-embeddings';
import { CENTOS_PLATFORM_GUIDE_TITLES } from '@/lib/academy/tutorial-series';

// Paced at about one call a second: a big course takes minutes. A run cut off by the limit keeps
// what it wrote; pressing the button again carries on with the rest.
export const maxDuration = 300;

function getDb() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  const { id: courseId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const db = getDb();

  const { data: course } = await db
    .from('courses')
    .select('teacher_id, navigation_mode, title, category')
    .eq('id', courseId)
    .single();

  if (!course) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (course.teacher_id !== user.id && user.email !== process.env.ADMIN_EMAIL) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (course.navigation_mode !== 'cyoa') {
    return NextResponse.json({ error: 'Course is not in CYOA mode' }, { status: 400 });
  }
  if (!isCentosCourse(course, CENTOS_PLATFORM_GUIDE_TITLES)) {
    return NextResponse.json({ error: 'This guide belongs to Work.WitUS; CentenarianOS does not embed it.' }, { status: 400 });
  }
  if (!process.env.GOOGLE_GEMINI_API_KEY) {
    return NextResponse.json({ error: 'GOOGLE_GEMINI_API_KEY is not set in environment variables.' }, { status: 500 });
  }

  const force = req.nextUrl.searchParams.get('force') === '1';
  try {
    const result = await syncCourseEmbeddings({ courseId, force });
    return NextResponse.json({
      succeeded: result.succeeded,
      skipped: result.skipped,
      failed: result.failed,
      total: result.total,
      failedTitles: result.failedTitles.length > 0 ? result.failedTitles : undefined,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Embedding failed' }, { status: 500 });
  }
}
