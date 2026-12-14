// app/api/academy/courses/[id]/lessons/[lessonId]/quiz/check/route.ts
// POST { questionId, selectedOptionId }: is this answer right? Returns the
// correct option, the explanation and the citation for that one question.
//
// The lesson routes no longer send quiz answers to students (lib/academy/quiz.ts),
// so the quiz player asks here after each answer. Anyone who may read the lesson
// may check an answer; a signed-in student who has used every allowed attempt
// may not, matching the progress route's attempt limit. Scoring and saving an
// attempt stay in .../progress.

import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { canReadLesson, getCourseAccess, lessonInCourse, modulePublished } from '@/lib/academy/access';
import { checkQuizAnswer } from '@/lib/academy/quiz';

function getDb() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

type Params = { params: Promise<{ id: string; lessonId: string }> };

interface QuizLessonRow {
  id: string;
  module_id: string | null;
  is_free_preview: boolean | null;
  is_published: boolean | null;
  lesson_type: string | null;
  quiz_content: { attemptsAllowed?: number } | null;
}

export async function POST(request: NextRequest, { params }: Params) {
  const { id: courseId, lessonId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const db = getDb();

  // The lesson must belong to the course in the URL, or the course check proves nothing.
  const lesson = await lessonInCourse<QuizLessonRow>(
    db,
    courseId,
    lessonId,
    'id, module_id, is_free_preview, is_published, lesson_type, quiz_content',
  );
  if (!lesson) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const access = await getCourseAccess(db, courseId, user);
  if (!access.course) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!access.isStaff && !access.visible) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const canRead = canReadLesson({
    course: access.course,
    lesson,
    modulePublished: await modulePublished(db, lesson.module_id),
    viewer: user,
    enrolled: access.enrolled,
    adminEmail: process.env.ADMIN_EMAIL,
  });
  if (!canRead) return NextResponse.json({ error: 'Enroll to access this lesson', locked: true }, { status: 403 });

  if (lesson.lesson_type !== 'quiz' || !lesson.quiz_content) {
    return NextResponse.json({ error: 'Not a quiz lesson' }, { status: 400 });
  }

  let body: { questionId?: unknown; selectedOptionId?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  // Same limit as scoring in .../progress: no answers once every attempt is used.
  const attemptsAllowed = Number(lesson.quiz_content.attemptsAllowed ?? -1);
  if (user && !access.isStaff && attemptsAllowed > 0) {
    const { data: progress } = await db
      .from('lesson_progress')
      .select('quiz_answers')
      .eq('user_id', user.id)
      .eq('lesson_id', lessonId)
      .maybeSingle();
    const used = Number(progress?.quiz_answers?.attempts ?? 0);
    if (used >= attemptsAllowed) {
      return NextResponse.json({ error: 'No attempts remaining' }, { status: 400 });
    }
  }

  const result = checkQuizAnswer(lesson.quiz_content, body?.questionId, body?.selectedOptionId);
  if (!result) return NextResponse.json({ error: 'Unknown question or option' }, { status: 400 });

  return NextResponse.json(result);
}
