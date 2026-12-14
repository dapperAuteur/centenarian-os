// lib/academy/quiz.ts
// Quiz answers stay on the server.
//
// WHY THIS EXISTS
// The lesson routes returned quiz_content whole, so anyone allowed to read a
// quiz lesson (an enrolled student, a free-preview reader, a visitor on a free
// course) could read every question's correct option and explanation from the
// API response without answering. Students now get the questions without the
// answer fields, and the quiz player asks the server about one answer at a
// time (POST .../lessons/[lessonId]/quiz/check). The course's teacher and the
// admin still get quiz_content whole, because the editor needs it.
//
// No '@/' imports, so node --test can load it (tests/unit/quiz-answers.test.ts).

/** Fields of a quiz question that give the answer away. */
export const QUIZ_ANSWER_FIELDS = ['correctOptionId', 'explanation', 'citation'] as const;

type QuizQuestionLike = Record<string, unknown> & { id?: unknown };

function questionsOf(quiz: unknown): QuizQuestionLike[] | null {
  if (!quiz || typeof quiz !== 'object') return null;
  const questions = (quiz as { questions?: unknown }).questions;
  return Array.isArray(questions) ? (questions as QuizQuestionLike[]) : null;
}

/**
 * A copy of quiz_content without any question's answer fields. Everything else
 * (question text, options, images, passing score, attempts, pool settings) is
 * kept. Anything that is not a quiz object is returned as is.
 */
export function stripQuizAnswers<T>(quiz: T): T {
  const questions = questionsOf(quiz);
  if (!questions) return quiz;
  return {
    ...(quiz as Record<string, unknown>),
    questions: questions.map((q) => {
      if (!q || typeof q !== 'object') return q;
      const out: Record<string, unknown> = { ...q };
      for (const field of QUIZ_ANSWER_FIELDS) delete out[field];
      return out;
    }),
  } as T;
}

/**
 * The lesson as a viewer may receive it: whole for staff (the course's teacher
 * or the admin), otherwise with quiz answers removed.
 */
export function lessonForViewer<T extends { quiz_content?: unknown }>(lesson: T, isStaff: boolean): T {
  if (isStaff || lesson.quiz_content == null) return lesson;
  return { ...lesson, quiz_content: stripQuizAnswers(lesson.quiz_content) };
}

export interface QuizCheckResult {
  correct: boolean;
  correctOptionId: string;
  explanation: string;
  citation?: string;
}

/**
 * Checks one answer against the stored quiz. Returns null when the question is
 * not in this quiz or the option is not one of its options, so a caller cannot
 * use the check to probe ids from another quiz.
 */
export function checkQuizAnswer(quiz: unknown, questionId: unknown, selectedOptionId: unknown): QuizCheckResult | null {
  if (typeof questionId !== 'string' || typeof selectedOptionId !== 'string') return null;
  const question = questionsOf(quiz)?.find((q) => q && q.id === questionId);
  if (!question) return null;
  const options = Array.isArray(question.options) ? (question.options as Array<{ id?: unknown }>) : [];
  if (!options.some((o) => o && o.id === selectedOptionId)) return null;
  const correctOptionId = typeof question.correctOptionId === 'string' ? question.correctOptionId : '';
  const result: QuizCheckResult = {
    correct: correctOptionId !== '' && selectedOptionId === correctOptionId,
    correctOptionId,
    explanation: typeof question.explanation === 'string' ? question.explanation : '',
  };
  if (typeof question.citation === 'string' && question.citation) result.citation = question.citation;
  return result;
}
