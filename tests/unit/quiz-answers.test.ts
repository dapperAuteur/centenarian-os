// tests/unit/quiz-answers.test.ts
// Quiz answers stay on the server (lib/academy/quiz.ts, plans/bugs/04).
// The lesson routes sent quiz_content whole, so any reader of a quiz lesson
// could read every correct option from the API response.
// Run: npm run test:unit
//
// Every question and id here is made up. Nothing touches a database.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { QUIZ_ANSWER_FIELDS, checkQuizAnswer, lessonForViewer, stripQuizAnswers } from '../../lib/academy/quiz.ts';

const quiz = () => ({
  passingScore: 70,
  attemptsAllowed: 3,
  questionsPerAttempt: 2,
  shuffleOptions: true,
  questions: [
    {
      id: 'q1',
      questionText: 'Which is a vegetable?',
      questionType: 'multiple_choice',
      options: [{ id: 'a', text: 'Carrot' }, { id: 'b', text: 'Pebble' }],
      correctOptionId: 'a',
      explanation: 'A carrot is a root vegetable.',
      citation: 'Example, A. (2020). Vegetables.',
      imageUrl: 'https://example.com/fig.png',
      lessonRef: { title: 'Lesson 2', href: '/academy/x/lesson/2' },
    },
    {
      id: 'q2',
      questionText: 'The sky is green.',
      questionType: 'true_false',
      options: [{ id: 't', text: 'True' }, { id: 'f', text: 'False' }],
      correctOptionId: 'f',
      explanation: 'It is usually blue.',
    },
  ],
});

const loc = (path: string) => new URL(`../../${path}`, import.meta.url);
const read = (path: string) => readFileSync(loc(path), 'utf8');

test('stripQuizAnswers removes every answer field from every question', () => {
  const stripped = stripQuizAnswers(quiz());
  const json = JSON.stringify(stripped);
  for (const field of QUIZ_ANSWER_FIELDS) assert.ok(!json.includes(`"${field}"`), `${field} removed`);
  assert.ok(!json.includes('root vegetable'));
});

test('stripQuizAnswers keeps the questions, options and quiz settings', () => {
  const stripped = stripQuizAnswers(quiz());
  assert.equal(stripped.passingScore, 70);
  assert.equal(stripped.attemptsAllowed, 3);
  assert.equal(stripped.questionsPerAttempt, 2);
  assert.equal(stripped.shuffleOptions, true);
  assert.equal(stripped.questions.length, 2);
  assert.equal(stripped.questions[0].questionText, 'Which is a vegetable?');
  assert.deepEqual(stripped.questions[0].options, [{ id: 'a', text: 'Carrot' }, { id: 'b', text: 'Pebble' }]);
  assert.equal(stripped.questions[0].imageUrl, 'https://example.com/fig.png');
  assert.deepEqual(stripped.questions[0].lessonRef, { title: 'Lesson 2', href: '/academy/x/lesson/2' });
});

test('stripQuizAnswers does not change the stored quiz', () => {
  const original = quiz();
  stripQuizAnswers(original);
  assert.equal(original.questions[0].correctOptionId, 'a');
});

test('stripQuizAnswers passes anything that is not a quiz through', () => {
  assert.equal(stripQuizAnswers(null), null);
  assert.equal(stripQuizAnswers('text'), 'text');
  assert.deepEqual(stripQuizAnswers({ passingScore: 50 }), { passingScore: 50 });
});

test('lessonForViewer: staff get the quiz whole, everyone else without answers', () => {
  const lesson = { id: 'l1', title: 'Quiz', quiz_content: quiz() };
  assert.equal(lessonForViewer(lesson, true).quiz_content.questions[0].correctOptionId, 'a');
  const student = lessonForViewer(lesson, false);
  assert.ok(!JSON.stringify(student).includes('correctOptionId'));
  assert.equal(student.title, 'Quiz');
  assert.deepEqual(lessonForViewer({ id: 'l2', quiz_content: null }, false), { id: 'l2', quiz_content: null });
});

test('checkQuizAnswer says whether an answer is right and explains that question only', () => {
  assert.deepEqual(checkQuizAnswer(quiz(), 'q1', 'a'), {
    correct: true,
    correctOptionId: 'a',
    explanation: 'A carrot is a root vegetable.',
    citation: 'Example, A. (2020). Vegetables.',
  });
  assert.deepEqual(checkQuizAnswer(quiz(), 'q2', 't'), {
    correct: false,
    correctOptionId: 'f',
    explanation: 'It is usually blue.',
  });
});

test('checkQuizAnswer refuses unknown questions, unknown options and bad input', () => {
  assert.equal(checkQuizAnswer(quiz(), 'q9', 'a'), null);
  assert.equal(checkQuizAnswer(quiz(), 'q1', 'f'), null);
  assert.equal(checkQuizAnswer(quiz(), 1, 'a'), null);
  assert.equal(checkQuizAnswer(quiz(), 'q1', undefined), null);
  assert.equal(checkQuizAnswer(null, 'q1', 'a'), null);
});

test('the single-lesson route sends quiz answers to staff only', () => {
  const route = read('app/api/academy/courses/[id]/lessons/[lessonId]/route.ts');
  assert.match(route, /NextResponse\.json\(lessonForViewer\(lesson, isOwner\)\)/);
  assert.doesNotMatch(route, /NextResponse\.json\(lesson\)/);
});

test('the lesson list route sends quiz answers to staff only', () => {
  const route = read('app/api/academy/courses/[id]/lessons/route.ts');
  assert.match(route, /quiz_content: canAccess \? \(isOwner \? lesson\.quiz_content : stripQuizAnswers\(lesson\.quiz_content\)\) : null/);
});

test('the quiz player checks answers on the server', () => {
  const player = read('components/academy/QuizPlayer.tsx');
  assert.match(player, /\/quiz\/check/);
  assert.doesNotMatch(player, /currentQuestion\.correctOptionId/);
  const check = read('app/api/academy/courses/[id]/lessons/[lessonId]/quiz/check/route.ts');
  assert.match(check, /canReadLesson\(/);
  assert.match(check, /lessonInCourse</);
  assert.match(check, /checkQuizAnswer\(/);
});

test('a scored attempt returns the correct option for the answered questions', () => {
  const progress = read('app/api/academy/courses/[id]/lessons/[lessonId]/progress/route.ts');
  assert.match(progress, /correctOptionId: question\.correctOptionId/);
});
