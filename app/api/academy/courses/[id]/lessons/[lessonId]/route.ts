// app/api/academy/courses/[id]/lessons/[lessonId]/route.ts
// GET: single lesson (with access gating)
// PATCH: update lesson (teacher only)
// DELETE: delete lesson (teacher only)

import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { generateLessonSlug, isValidLessonSlug } from '@/lib/academy/slug';
import { uniqueLessonSlug } from '@/lib/academy/slug-server';
import { canReadLesson, getCourseAccess, modulePublished } from '@/lib/academy/access';
import { lessonForViewer } from '@/lib/academy/quiz';

function getDb() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

type Params = { params: Promise<{ id: string; lessonId: string }> };

export async function GET(_req: NextRequest, { params }: Params) {
  const { id: courseId, lessonId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const db = getDb();

  const { data: lesson, error } = await db
    .from('lessons')
    .select('*')
    .eq('id', lessonId)
    .eq('course_id', courseId)
    .single();

  if (error || !lesson) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Course visibility, draft lessons and modules, enrollment, free preview and
  // free course: one rule, in lib/academy/access.ts.
  const access = await getCourseAccess(db, courseId, user);
  if (!access.course) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const isOwner = access.isStaff;
  const enrolled = access.enrolled;
  const { data: courseFlags } = await db.from('courses').select('is_sequential').eq('id', courseId).maybeSingle();
  const course = { is_sequential: !!courseFlags?.is_sequential };

  if (!isOwner) {
    // A members-only course asks an anonymous visitor to sign in.
    if (!user && access.course.is_published && access.course.visibility === 'members') {
      return NextResponse.json({ error: 'Login required to access this lesson', locked: true, login_required: true }, { status: 403 });
    }
    // A draft course, lesson or module reads as missing, not as locked.
    const modPublished = await modulePublished(db, lesson.module_id);
    if (!access.visible || lesson.is_published === false || modPublished === false) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
  }

  const canAccess = canReadLesson({
    course: access.course,
    lesson,
    viewer: user,
    enrolled,
    adminEmail: process.env.ADMIN_EMAIL,
  });
  if (!canAccess) {
    if (!user) {
      return NextResponse.json({ error: 'Login required to access this lesson', locked: true, login_required: true }, { status: 403 });
    }
    return NextResponse.json({ error: 'Enroll to access this lesson', locked: true }, { status: 403 });
  }

  // Sequential module locking check
  if (course?.is_sequential && enrolled && user && !isOwner && !lesson.is_free_preview && lesson.module_id) {
    const { data: modules } = await db
      .from('course_modules')
      .select('id, order')
      .eq('course_id', courseId)
      .order('order', { ascending: true });

    const lessonModule = modules?.find((m) => m.id === lesson.module_id);
    if (lessonModule && modules) {
      const priorModules = modules.filter((m) => m.order < lessonModule.order);
      if (priorModules.length > 0) {
        // Get all non-free lessons in prior modules
        const { data: priorLessons } = await db
          .from('lessons')
          .select('id, is_free_preview, module_id')
          .eq('course_id', courseId)
          .in('module_id', priorModules.map((m) => m.id));
        const requiredIds = (priorLessons ?? []).filter((l) => !l.is_free_preview).map((l) => l.id);

        if (requiredIds.length > 0) {
          const { data: progress } = await db
            .from('lesson_progress')
            .select('lesson_id')
            .eq('user_id', user.id)
            .in('lesson_id', requiredIds)
            .not('completed_at', 'is', null);
          const completedIds = new Set((progress ?? []).map((p) => p.lesson_id));
          const allPriorComplete = requiredIds.every((id) => completedIds.has(id));
          if (!allPriorComplete) {
            return NextResponse.json({ error: 'Complete previous modules first', locked: true, module_locked: true }, { status: 403 });
          }
        }
      }
    }
  }

  // Quiz answers stay on the server for everyone but the teacher and the admin;
  // the quiz player checks each answer through .../quiz/check.
  return NextResponse.json(lessonForViewer(lesson, isOwner));
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { id: courseId, lessonId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const db = getDb();
  const { data: course } = await db.from('courses').select('teacher_id').eq('id', courseId).single();
  if (!course || (course.teacher_id !== user.id && user.email !== process.env.ADMIN_EMAIL)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = await request.json();
  const allowed = ['title', 'lesson_type', 'content_url', 'text_content', 'content_format', 'duration_seconds', 'order', 'is_free_preview', 'is_published', 'module_id', 'quiz_content', 'audio_chapters', 'transcript_content', 'map_content', 'documents', 'podcast_links', 'video_360_autoplay', 'video_360_poster_url'];
  const updates = Object.fromEntries(Object.entries(body).filter(([k]) => allowed.includes(k)));

  // Reject any document entry whose url isn't an absolute http(s) URL.
  // Previous CSV imports wrote local paths like "/docs/bvc/…" that 404
  // at the iframe viewer; guarding here prevents the same bad data from
  // being saved through the teacher editor going forward.
  if (Array.isArray(updates.documents)) {
    const bad = (updates.documents as Array<{ url?: unknown; title?: unknown }>)
      .map((d, i) => ({ i, url: typeof d?.url === 'string' ? d.url : '', title: typeof d?.title === 'string' ? d.title : '' }))
      .filter(({ url }) => {
        if (!url) return false;
        try {
          const u = new URL(url);
          return u.protocol !== 'http:' && u.protocol !== 'https:';
        } catch {
          return true;
        }
      });
    if (bad.length > 0) {
      return NextResponse.json(
        {
          error: 'Document URLs must be absolute http(s) links — e.g. https://res.cloudinary.com/… Use the upload widget to replace any local paths.',
          invalid: bad,
        },
        { status: 400 },
      );
    }
  }

  // Slug: accept an explicit slug (validated + uniquified within the course), or
  // backfill from the title if this lesson has none yet. A title change alone
  // does NOT rewrite an existing slug, so shared lesson links stay stable.
  if ('slug' in body || updates.title) {
    const { data: current } = await db
      .from('lessons')
      .select('slug, title')
      .eq('id', lessonId)
      .eq('course_id', courseId)
      .maybeSingle();
    if ('slug' in body) {
      const raw = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
      const base = raw && isValidLessonSlug(raw)
        ? raw
        : generateLessonSlug(String(updates.title ?? current?.title ?? ''));
      if (base !== current?.slug) {
        updates.slug = await uniqueLessonSlug(db, courseId, base, lessonId);
      }
    } else if (!current?.slug) {
      updates.slug = await uniqueLessonSlug(
        db,
        courseId,
        generateLessonSlug(String(updates.title ?? current?.title ?? '')),
        lessonId,
      );
    }
  }

  const { data, error } = await db
    .from('lessons')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', lessonId)
    .eq('course_id', courseId)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json(data);
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const { id: courseId, lessonId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const db = getDb();
  const { data: course } = await db.from('courses').select('teacher_id').eq('id', courseId).single();
  if (!course || (course.teacher_id !== user.id && user.email !== process.env.ADMIN_EMAIL)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { error } = await db.from('lessons').delete().eq('id', lessonId).eq('course_id', courseId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
