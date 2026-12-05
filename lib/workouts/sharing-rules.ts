// lib/workouts/sharing-rules.ts
// The pure rules of workout sharing (plan 77): what "from today only" hides,
// how a trainer's program edit is described to the client, and the roster's
// week counts. lib/workouts/sharing-server.ts does the database work.
//
// Relative imports keep their ".ts" extension so this file loads under
// `node --test --experimental-strip-types`.

import { weekStart } from './session-shape.ts';

export const ROLES = ['viewer', 'trainer'] as const;
export type ShareRole = (typeof ROLES)[number];
export const isRole = (v: unknown): v is ShareRole => v === 'viewer' || v === 'trainer';

export interface MaskableDay {
  log_id: string | null;
  log_date: string | null;
}

/**
 * A program's days as a member with "from today only" may see them: a day
 * logged before visibleFrom keeps its status (done or started) but loses the
 * workout's link and date.
 */
export function maskDays<D extends MaskableDay>(days: readonly D[], visibleFrom: string | null): D[] {
  if (!visibleFrom) return [...days];
  return days.map((d) => (d.log_date && d.log_date < visibleFrom ? { ...d, log_id: null, log_date: null } : d));
}

export interface ChangeDay {
  week_number: number;
  day_number: number;
  label: string | null;
  template_name: string | null;
}

export interface ChangeProgram {
  name: string;
  progression_percent: number;
  days: readonly ChangeDay[];
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One line for the client: what a trainer's save changed in their program. */
export function describeProgramChange(before: ChangeProgram, after: ChangeProgram): string {
  const parts: string[] = [];
  if (after.name !== before.name) parts.push(`renamed it from "${before.name}"`);
  if (after.progression_percent !== before.progression_percent) {
    parts.push(`changed the suggested increase from ${before.progression_percent}% to ${after.progression_percent}%`);
  }
  const slot = (d: ChangeDay) => `${d.week_number}-${d.day_number}`;
  const beforeDays = new Map(before.days.map((d) => [slot(d), d]));
  const afterSlots = new Set(after.days.map(slot));
  let changed = 0;
  let added = 0;
  for (const d of after.days) {
    const old = beforeDays.get(slot(d));
    if (!old) added += 1;
    else if (old.template_name !== d.template_name || (old.label ?? '') !== (d.label ?? '')) changed += 1;
  }
  const removed = before.days.filter((d) => !afterSlots.has(slot(d))).length;
  if (changed > 0) parts.push(`changed ${count(changed, 'day', 'days')}`);
  if (added > 0) parts.push(`added ${count(added, 'day', 'days')}`);
  if (removed > 0) parts.push(`removed ${count(removed, 'day', 'days')}`);
  return parts.length > 0 ? `Edited "${after.name}": ${parts.join(', ')}.` : `Saved "${after.name}" without changes.`;
}

/** The Monday of last week, for a YYYY-MM-DD today. */
export function lastWeekStart(today: string): string {
  const d = new Date(`${weekStart(today)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 7);
  return d.toISOString().slice(0, 10);
}

/** Days with a workout this week (Monday on) and last week. Dates after today are not counted. */
export function weekCounts(dates: readonly string[], today: string): { this_week: number; last_week: number } {
  const thisWeek = weekStart(today);
  const lastWeek = lastWeekStart(today);
  const days = new Set(dates.map((d) => d.slice(0, 10)).filter((d) => d <= today));
  let thisCount = 0;
  let lastCount = 0;
  for (const d of days) {
    if (d >= thisWeek) thisCount += 1;
    else if (d >= lastWeek) lastCount += 1;
  }
  return { this_week: thisCount, last_week: lastCount };
}

// ── Adding someone, and the emails (plan 79) ───────────────────────────────────────

/**
 * The choices under Share training → Add someone. Viewer and Trainer share
 * your training with them. Trainee is the other way round: you coach them, so
 * they share their training with you as your Trainer once they accept.
 */
export const ADD_CHOICES = ['trainer', 'viewer', 'trainee'] as const;
export type AddChoice = (typeof ADD_CHOICES)[number];
export const isAddChoice = (v: unknown): v is AddChoice => v === 'trainer' || v === 'viewer' || v === 'trainee';

/** Invites one account may send in 24 hours, and how many of them to emails with no account yet. */
export const INVITE_DAILY_LIMIT = 30;
export const INVITE_DAILY_NEW_EMAIL_LIMIT = 10;

export interface ShareEmailInput {
  choice: AddChoice;
  /** The person who added them. */
  senderName: string;
  /** The recipient's email, and whether an account uses it. */
  to: string;
  hasAccount: boolean;
  /** The app's address, such as https://www.centenarianos.com. */
  baseUrl: string;
}

const ROLE_POWERS: Record<ShareRole, string> = {
  viewer: 'you can see their workouts and programs',
  trainer: 'you can see their workouts and programs, leave them notes, and send and change their programs',
};

/** The email for a new share or a Trainee invite: subject and plain text. */
export function shareEmail(n: ShareEmailInput): { subject: string; text: string } {
  const base = n.baseUrl.replace(/\/$/, '');
  const page = `${base}/dashboard/shared-training`;
  const signUp = `Sign up for a free CentenarianOS account with this email address (${n.to}): ${base}/signup`;
  const lines: string[] = [];
  let subject: string;
  if (n.choice === 'trainee') {
    subject = `${n.senderName} invited you to train with them on CentenarianOS`;
    lines.push(
      `${n.senderName} wants to coach you on CentenarianOS.`,
      '',
      `If you accept, ${n.senderName} can see your workouts and programs, leave you notes, and send and change your programs. You see every change they make, and you can stop sharing at any time.`,
      'Tracking your workouts and seeing your history and progress is free while you train with them: you do not need a paid plan.',
      '',
    );
    if (!n.hasAccount) lines.push(signUp);
    lines.push(`${n.hasAccount ? 'Open' : 'Then open'} ${page} and choose Accept.`);
  } else {
    const role = n.choice;
    subject = `${n.senderName} shared their training with you on CentenarianOS`;
    lines.push(
      `${n.senderName} shared their workouts and programs with you on CentenarianOS as their ${role === 'trainer' ? 'Trainer' : 'Viewer'}: ${ROLE_POWERS[role]}.`,
      '',
    );
    if (!n.hasAccount) lines.push(signUp, `Then open ${page} to see it. A free account is enough.`);
    else lines.push(`Open ${page} to see it. A free account is enough.`);
  }
  lines.push('', `If you do not know ${n.senderName}, ignore this email. Nothing is shared from your account unless you accept.`);
  return { subject: subject.slice(0, 200), text: lines.join('\n') };
}

/** True when an account counts as coached: free use of Workouts and Exercises (plan 79). */
export function isCoached(input: { acceptedCopies: number; activeTrainers: number }): boolean {
  return input.acceptedCopies > 0 || input.activeTrainers > 0;
}

/** The dashboard sections a coached account may use without a paid plan. */
export const COACHED_PREFIXES = ['/dashboard/workouts', '/dashboard/exercises'] as const;

/** Where a signed-in account lands when it has no home page of its own, or its home page needs a plan it does not have. */
export function freeHome(input: { coached: boolean; waiting: number }): string {
  if (input.coached) return '/dashboard/workouts';
  if (input.waiting > 0) return '/dashboard/shared-training';
  return '/dashboard/blog';
}
