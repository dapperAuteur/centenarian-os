// lib/academy/lesson-embeddings.ts
// Lesson embeddings for CYOA ("Adventure") courses: one Gemini embedding per lesson in
// lesson_embeddings (migration 039), read by the crossroads route through match_lessons and
// match_lessons_global. Runs from syncAllKnowledge (lib/admin/syncKnowledge.ts: nightly demo reset
// and the admin Refresh knowledge button) and from a course's own "generate embeddings" button
// (app/api/academy/courses/[id]/generate-embeddings/route.ts).
//
// SCOPE. `courses` and `lessons` are SHARED with Work.WitUS (contractor-os) while the two apps use
// one Supabase project, and `courses` has no app or owner column. Work.WitUS's only known writes to
// `courses` are its imported tutorial series, category 'Platform Guide' (contractor-os
// app/api/admin/content-library/route.ts; its import is turned off now, but the rows stay). CentOS
// imports its own series with the same category. So: a course is CentOS's unless it is a Platform
// Guide whose title is not one of CentOS's series titles (lib/academy/tutorial-series.ts). That
// excludes 'Getting Started with Work.WitUS', 'Contractor Work.WitUS Guide', 'Lister & Crew
// Coordinator Guide' and 'Navigating the Work.WitUS Academy'. Limit: a course a Work.WitUS teacher
// created by hand in another category cannot be told apart without a new column; none is known.
// Shared-title Platform Guides (for example 'Mastering the Planner') are one row that both apps'
// import pages treat as imported; CentOS embeds them.
//
// UNCHANGED LESSONS ARE SKIPPED without a new column: each upsert stamps lesson_embeddings.created_at
// with the run's start time, so the column means "embedded at". A lesson is re-embedded only when it
// has no embedding row, or its updated_at is later than that stamp, or the run is forced. Rows
// written before this change carry their first-embed time, so a lesson edited since then is
// re-embedded once. Writers that change text_content without bumping lessons.updated_at (one-off
// scripts in scripts/) need a forced run.
//
// PACE. Every Gemini call goes through the EmbedPacer it is given (lib/embeddings/paced-embed.ts);
// syncAllKnowledge passes the same pacer it gives the help sync, and runs the two in sequence.
//
// No '@/' imports, so it loads under `node --test --experimental-strip-types`.

import type { EmbedPacer } from '../embeddings/paced-embed.ts';
import { PLATFORM_GUIDE_CATEGORY } from './tutorial-series.ts';

export type CourseLike = { id: string; title: string; category: string | null };

/** True when the course is CentenarianOS's to embed (see SCOPE above). */
export function isCentosCourse(course: Pick<CourseLike, 'title' | 'category'>, centosGuideTitles: ReadonlySet<string>): boolean {
  return course.category !== PLATFORM_GUIDE_CATEGORY || centosGuideTitles.has(course.title);
}

type LessonRow = { id: string; title: string | null; text_content: string | null; updated_at: string | null };
type EmbeddingRow = { lesson_id: string; created_at: string | null };

/**
 * The slice of the Supabase client used here: courses select/eq, lessons select/eq,
 * lesson_embeddings select/in and upsert(onConflict). A real SupabaseClient satisfies it.
 */
export interface LessonEmbeddingsDb {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from(table: 'courses' | 'lessons' | 'lesson_embeddings'): any;
}

export interface SyncLessonsDeps {
  db: LessonEmbeddingsDb;
  embed: (text: string) => Promise<number[]>;
  pacer: EmbedPacer;
  centosGuideTitles: ReadonlySet<string>;
  /** One course (the per-course button). Unset means every published CYOA course. */
  courseId?: string;
  /** Re-embed every lesson in scope, changed or not. */
  force?: boolean;
  /** Test hook for the run's stamp. */
  now?: () => Date;
}

export interface SyncLessonsResult {
  /** Lessons embedded and written this run. */
  succeeded: number;
  /** Lessons whose embedding is newer than their last edit, so not re-embedded. */
  skipped: number;
  /** Lessons whose embed or write failed (an existing embedding is left as it was), plus courses whose lessons could not be read. */
  failed: number;
  /** Lessons in scope with text to embed. */
  total: number;
  /** Courses in scope. */
  courses: number;
  /** Titles of courses left out because they belong to Work.WitUS. */
  excludedCourses: string[];
  failedTitles: { title: string; error: string }[];
}

const CHUNK = 100;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Embed the new and changed lessons of CentOS's CYOA courses. Never writes another app's courses. */
export async function syncLessonEmbeddingsWith(deps: SyncLessonsDeps): Promise<SyncLessonsResult> {
  const { db, embed, pacer, centosGuideTitles, courseId, force = false } = deps;
  // Taken before any lesson is read: a lesson edited during the run has a later updated_at than this
  // stamp, so the next run picks it up again.
  const stamp = (deps.now ?? (() => new Date()))().toISOString();

  const courseQuery = courseId
    ? db.from('courses').select('id, title, category').eq('id', courseId)
    : db.from('courses').select('id, title, category').eq('is_published', true).eq('navigation_mode', 'cyoa');
  const { data: courseRows, error: courseError } = (await courseQuery) as { data: CourseLike[] | null; error: { message: string } | null };
  if (courseError) throw new Error(`Could not read courses: ${courseError.message}`);

  const excludedCourses: string[] = [];
  const own: CourseLike[] = [];
  for (const c of courseRows ?? []) {
    if (isCentosCourse(c, centosGuideTitles)) own.push(c);
    else excludedCourses.push(c.title);
  }

  let succeeded = 0;
  let skipped = 0;
  let total = 0;
  const failedTitles: { title: string; error: string }[] = [];

  for (const course of own) {
    // Per course, as before: one course's lessons stay well under PostgREST's default row cap.
    const { data: lessonRows, error: lessonError } = (await db
      .from('lessons')
      .select('id, title, text_content, updated_at')
      .eq('course_id', course.id)) as { data: LessonRow[] | null; error: { message: string } | null };
    if (lessonError) {
      failedTitles.push({ title: `${course.title} (lessons could not be read)`, error: lessonError.message });
      continue;
    }

    const lessons = (lessonRows ?? [])
      .map((l) => ({ ...l, text: [l.title, l.text_content].filter(Boolean).join('\n\n') }))
      .filter((l) => l.text.trim());
    total += lessons.length;
    if (!lessons.length) continue;

    const embeddedAt = new Map<string, string | null>();
    if (!force) {
      let readError: string | undefined;
      for (let i = 0; i < lessons.length && !readError; i += CHUNK) {
        const ids = lessons.slice(i, i + CHUNK).map((l) => l.id);
        const { data, error } = (await db
          .from('lesson_embeddings')
          .select('lesson_id, created_at')
          .in('lesson_id', ids)) as { data: EmbeddingRow[] | null; error: { message: string } | null };
        if (error) readError = error.message;
        for (const r of data ?? []) embeddedAt.set(r.lesson_id, r.created_at);
      }
      // Cannot tell what changed: embed the whole course rather than skip something stale.
      if (readError) embeddedAt.clear();
    }

    const todo = lessons.filter((l) => {
      if (force || !embeddedAt.has(l.id)) return true;
      const at = Date.parse(embeddedAt.get(l.id) ?? '');
      const edited = Date.parse(l.updated_at ?? '');
      if (Number.isNaN(at)) return true;
      return !Number.isNaN(edited) && edited > at;
    });
    skipped += lessons.length - todo.length;

    for (const lesson of todo) {
      try {
        const embedding = await pacer(() => embed(lesson.text));
        if (!embedding.length) throw new Error('Empty embedding');
        const { error } = (await db
          .from('lesson_embeddings')
          .upsert(
            { lesson_id: lesson.id, embedding: `[${embedding.join(',')}]`, created_at: stamp },
            { onConflict: 'lesson_id' },
          )) as { error: { message: string } | null };
        if (error) throw new Error(error.message);
        succeeded++;
      } catch (err) {
        failedTitles.push({ title: `${course.title}: ${lesson.title ?? lesson.id}`, error: errorText(err) });
      }
    }
  }

  return { succeeded, skipped, failed: failedTitles.length, total, courses: own.length, excludedCourses, failedTitles };
}
