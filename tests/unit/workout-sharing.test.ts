// tests/unit/workout-sharing.test.ts
// Run: npm run test:unit
//
// The pure rules of workout sharing (lib/workouts/sharing-rules.ts, plan 77).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADD_CHOICES,
  COACHED_PREFIXES,
  describeProgramChange,
  freeHome,
  isAddChoice,
  isCoached,
  isRole,
  lastWeekStart,
  maskDays,
  shareEmail,
  weekCounts,
} from '../../lib/workouts/sharing-rules.ts';

test('only viewer and trainer are roles', () => {
  assert.equal(isRole('viewer'), true);
  assert.equal(isRole('trainer'), true);
  assert.equal(isRole('admin'), false);
  assert.equal(isRole(undefined), false);
});

test('"from today only" hides the link and date of days logged before it, and keeps the status', () => {
  const days = [
    { id: 'a', status: 'done', log_id: 'l1', log_date: '2026-11-30' },
    { id: 'b', status: 'done', log_id: 'l2', log_date: '2026-12-04' },
    { id: 'c', status: 'not_started', log_id: null, log_date: null },
  ];
  const masked = maskDays(days, '2026-12-01');
  assert.deepEqual(masked[0], { id: 'a', status: 'done', log_id: null, log_date: null });
  assert.deepEqual(masked[1], days[1]);
  assert.deepEqual(masked[2], days[2]);
  // All history: nothing changes.
  assert.deepEqual(maskDays(days, null), days);
});

const day = (week_number: number, day_number: number, template_name: string, label: string | null = null) => ({
  week_number, day_number, template_name, label,
});

test('a trainer edit is described in one line for the client', () => {
  const before = { name: 'Strength', progression_percent: 10, days: [day(1, 1, 'Upper'), day(1, 2, 'Lower'), day(1, 3, 'Full')] };
  const after = { name: 'Strength block', progression_percent: 5, days: [day(1, 1, 'Upper'), day(1, 2, 'Legs'), day(2, 1, 'Upper')] };
  assert.equal(
    describeProgramChange(before, after),
    'Edited "Strength block": renamed it from "Strength", changed the suggested increase from 10% to 5%, changed 1 day, added 1 day, removed 1 day.',
  );
});

test('a label change counts as a changed day; an empty label equals no label', () => {
  const before = { name: 'P', progression_percent: 10, days: [day(1, 1, 'Upper', null), day(1, 2, 'Lower', 'Legs')] };
  const after = { name: 'P', progression_percent: 10, days: [day(1, 1, 'Upper', ''), day(1, 2, 'Lower', 'Heavy legs')] };
  assert.equal(describeProgramChange(before, after), 'Edited "P": changed 1 day.');
  assert.equal(describeProgramChange(before, before), 'Saved "P" without changes.');
});

test('week counts: days with a workout this week and last week, not workouts, not the future', () => {
  // 2026-12-04 is a Friday; the week starts Monday 2026-11-30.
  assert.equal(lastWeekStart('2026-12-04'), '2026-11-23');
  const dates = ['2026-12-01', '2026-12-01', '2026-12-03', '2026-11-29', '2026-11-23', '2026-11-22', '2026-12-05'];
  assert.deepEqual(weekCounts(dates, '2026-12-04'), { this_week: 2, last_week: 2 });
  assert.deepEqual(weekCounts([], '2026-12-04'), { this_week: 0, last_week: 0 });
});

// ── Plan 79: invites, Trainee, coached access ──────────────────────────────────────

test('Add someone offers Trainer, Viewer and Trainee', () => {
  assert.deepEqual([...ADD_CHOICES], ['trainer', 'viewer', 'trainee']);
  assert.equal(isAddChoice('trainee'), true);
  assert.equal(isAddChoice('owner'), false);
});

test('the share email tells an account where to look, and invites an email with no account to sign up', () => {
  const base = { senderName: 'Bam', to: 'pat@example.com', baseUrl: 'https://www.centenarianos.com/' };
  const shared = shareEmail({ ...base, choice: 'trainer', hasAccount: true });
  assert.match(shared.subject, /Bam shared their training with you/);
  assert.match(shared.text, /as their Trainer/);
  assert.match(shared.text, /Open https:\/\/www\.centenarianos\.com\/dashboard\/shared-training/);
  assert.doesNotMatch(shared.text, /\/signup/);

  const invite = shareEmail({ ...base, choice: 'viewer', hasAccount: false });
  assert.match(invite.text, /as their Viewer/);
  assert.match(invite.text, /free CentenarianOS account with this email address \(pat@example\.com\): https:\/\/www\.centenarianos\.com\/signup/);

  const trainee = shareEmail({ ...base, choice: 'trainee', hasAccount: false });
  assert.match(trainee.subject, /Bam invited you to train with them/);
  assert.match(trainee.text, /wants to coach you/);
  assert.match(trainee.text, /do not need a paid plan/);
  assert.match(trainee.text, /\/signup/);
  assert.match(trainee.text, /choose Accept/);
});

test('an account is coached once it accepts a copy or has an active Trainer, and lands somewhere it can open', () => {
  assert.equal(isCoached({ acceptedCopies: 0, activeTrainers: 0 }), false);
  assert.equal(isCoached({ acceptedCopies: 1, activeTrainers: 0 }), true);
  assert.equal(isCoached({ acceptedCopies: 0, activeTrainers: 1 }), true);
  assert.equal(freeHome({ coached: true, waiting: 3 }), '/dashboard/workouts');
  assert.equal(freeHome({ coached: false, waiting: 1 }), '/dashboard/shared-training');
  assert.equal(freeHome({ coached: false, waiting: 0 }), '/dashboard/blog');
  assert.ok(COACHED_PREFIXES.includes('/dashboard/workouts'));
});
