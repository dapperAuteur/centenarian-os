// app/api/academy/courses/[id]/lessons/[lessonId]/progress/route.ts
// POST: upsert lesson progress for the current user

import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { getCourseAccess, lessonInCourse } from '@/lib/academy/access';

function getDb() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

type Params = { params: Promise<{ id: string; lessonId: string }> };

export async function GET(_req: NextRequest, { params }: Params) {
  const { lessonId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const db = getDb();
  const { data } = await db
    .from('lesson_progress')
    .select('completed_at, watch_seconds, tour_progress')
    .eq('user_id', user.id)
    .eq('lesson_id', lessonId)
    .maybeSingle();

  return NextResponse.json(data ?? { completed_at: null, watch_seconds: 0, tour_progress: null });
}

export async function POST(request: NextRequest, { params }: Params) {
  const { id: courseId, lessonId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const db = getDb();

  // The lesson must belong to the course in the URL. Otherwise enrolling in one
  // (free) course would let a user mark any other course's lessons complete
  // and read its quiz explanations.
  const lesson = await lessonInCourse<{ id: string; is_published: boolean | null }>(db, courseId, lessonId);
  if (!lesson) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Active enrollment, or the course's teacher / admin.
  const access = await getCourseAccess(db, courseId, user);
  if (!access.course) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!access.isStaff && !access.enrolled) {
    return NextResponse.json({ error: 'Not enrolled' }, { status: 403 });
  }
  if (!access.isStaff && lesson.is_published === false) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const body = await request.json();
  const { completed = false, watch_seconds = 0, quiz_answers, tour_progress } = body;

  // Quiz scoring: if quiz_answers provided, fetch lesson quiz_content and auto-score
  if (quiz_answers && Array.isArray(quiz_answers)) {
    const { data: lesson } = await db
      .from('lessons')
      .select('quiz_content, lesson_type')
      .eq('id', lessonId)
      .eq('course_id', courseId)
      .maybeSingle();

    if (!lesson?.quiz_content || lesson.lesson_type !== 'quiz') {
      return NextResponse.json({ error: 'Not a quiz lesson' }, { status: 400 });
    }

    const quizData = lesson.quiz_content as {
      questions: Array<{ id: string; correctOptionId: string; explanation: string; citation?: string }>;
      passingScore: number;
      attemptsAllowed: number;
    };

    // Check attempt limit
    if (quizData.attemptsAllowed > 0) {
      const { data: existing } = await db
        .from('lesson_progress')
        .select('quiz_answers')
        .eq('user_id', user.id)
        .eq('lesson_id', lessonId)
        .maybeSingle();

      const previousAttempts = existing?.quiz_answers?.attempts ?? 0;
      if (previousAttempts >= quizData.attemptsAllowed) {
        return NextResponse.json({ error: 'No attempts remaining' }, { status: 400 });
      }
    }

    // Score over the questions actually served this attempt (quiz_answers), not
    // the full pool. Quizzes may draw a random subset from a larger pool
    // (questionsPerAttempt), so the denominator is the number answered, and each
    // answer's correctness is looked up in the pool by question id. When the
    // whole pool is served, this is identical to the previous behavior.
    const poolById = new Map(quizData.questions.map((q) => [q.id, q]));
    let correct = 0;
    // correctOptionId goes back for the answered questions only: the review screen
    // marks the right option, and students no longer receive quiz answers up front.
    const explanations: Array<{ questionId: string; correct: boolean; correctOptionId: string; explanation: string; citation?: string }> = [];

    for (const answer of quiz_answers as Array<{ questionId: string; selectedOptionId: string }>) {
      const question = poolById.get(answer.questionId);
      if (!question) continue; // ignore answers that don't match a pool question
      const isCorrect = answer.selectedOptionId === question.correctOptionId;
      if (isCorrect) correct++;
      explanations.push({
        questionId: question.id,
        correct: isCorrect,
        correctOptionId: question.correctOptionId,
        explanation: question.explanation,
        citation: question.citation,
      });
    }

    const answeredCount = explanations.length;
    const score = answeredCount > 0
      ? Math.round((correct / answeredCount) * 100 * 100) / 100
      : 0;
    const passed = score >= quizData.passingScore;

    // Get previous attempt count
    const { data: prev } = await db
      .from('lesson_progress')
      .select('quiz_answers')
      .eq('user_id', user.id)
      .eq('lesson_id', lessonId)
      .maybeSingle();

    const attempts = (prev?.quiz_answers?.attempts ?? 0) + 1;

    const { error } = await db
      .from('lesson_progress')
      .upsert({
        user_id: user.id,
        lesson_id: lessonId,
        watch_seconds: 0,
        quiz_score: score,
        quiz_answers: { answers: quiz_answers, attempts },
        completed_at: passed ? new Date().toISOString() : null,
      }, { onConflict: 'user_id,lesson_id' });

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json({ score, passed, explanations, attempts });
  }

  // Tour progress: merge visited hotspot ids without overwriting prior state
  if (tour_progress && typeof tour_progress === 'object') {
    const newVisited: string[] = Array.isArray(tour_progress.visited_hotspot_ids)
      ? tour_progress.visited_hotspot_ids
      : [];

    // Fetch existing tour_progress to merge (don't lose hotspots visited in
    // an earlier session that weren't re-sent in this payload).
    const { data: existing } = await db
      .from('lesson_progress')
      .select('tour_progress')
      .eq('user_id', user.id)
      .eq('lesson_id', lessonId)
      .maybeSingle();

    const previousVisited: string[] =
      Array.isArray(existing?.tour_progress?.visited_hotspot_ids)
        ? existing.tour_progress.visited_hotspot_ids
        : [];

    const mergedVisited = [...new Set([...previousVisited, ...newVisited])];

    const { error } = await db
      .from('lesson_progress')
      .upsert({
        user_id: user.id,
        lesson_id: lessonId,
        watch_seconds,
        tour_progress: { visited_hotspot_ids: mergedVisited },
        completed_at: completed ? new Date().toISOString() : null,
      }, { onConflict: 'user_id,lesson_id' });

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json({ ok: true, tour_progress: { visited_hotspot_ids: mergedVisited } });
  }

  // Standard (non-quiz) progress tracking
  const { error } = await db
    .from('lesson_progress')
    .upsert({
      user_id: user.id,
      lesson_id: lessonId,
      watch_seconds,
      completed_at: completed ? new Date().toISOString() : null,
    }, { onConflict: 'user_id,lesson_id' });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
