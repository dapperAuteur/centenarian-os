// lib/workouts/consistency.ts
// How often you train, against your own past and your weekly goal, and where a
// program stands against its calendar (plan 76, part 2).
//
// A day trained is any date with a logged workout (BAM's answer: any workout,
// Garmin runs and rides included). Weeks run Monday to Sunday, as on the
// Progress page.
//
// Pure. Relative imports keep their ".ts" extension so this file loads under
// `node --test --experimental-strip-types`.

import { weekStart } from './session-shape.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const toTime = (date: string) => Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
const toDate = (time: number) => new Date(time).toISOString().slice(0, 10);
const addDays = (date: string, days: number) => toDate(toTime(date) + days * DAY_MS);
export const daysBetween = (from: string, to: string) => Math.round((toTime(to) - toTime(from)) / DAY_MS);

/** Weeks in the strip, and the weeks and months "your usual" is averaged over. */
export const STRIP_WEEKS = 12;
export const USUAL_WEEKS = 13;
export const USUAL_MONTHS = 3;
export const DEFAULT_WEEKLY_GOAL = 3;

export interface WeekCount {
  week_start: string;
  days: number;
  met_goal: boolean;
}

export interface Consistency {
  goal: number;
  this_week: number;
  this_month: number;
  /** Average days a week over the 13 full weeks before this one, to one decimal. */
  usual_week: number;
  /** Average days a month over the 3 full months before this one, to one decimal. */
  usual_month: number;
  /** The last 12 weeks, oldest first, this week last. */
  weeks: WeekCount[];
  /** Weeks in a row that met the goal, ending with last week, plus this week once it has met it. */
  streak_weeks: number;
  /** "4 days this week, your usual is 3": more, fewer or the same as usual. */
  compared: 'more' | 'fewer' | 'same';
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The consistency numbers from the dates of logged workouts (any order, repeats allowed). */
export function consistency(dates: readonly string[], today: string, goal: number): Consistency {
  const days = new Set(dates.map((d) => d.slice(0, 10)).filter((d) => d <= today));
  const thisWeekStart = weekStart(today);
  const monthStart = `${today.slice(0, 7)}-01`;

  const countBetween = (from: string, toExclusive: string) => {
    let n = 0;
    for (const d of days) if (d >= from && d < toExclusive) n += 1;
    return n;
  };

  const weekCount = (start: string): WeekCount => {
    const n = countBetween(start, addDays(start, 7));
    return { week_start: start, days: n, met_goal: n >= goal };
  };

  const weeks: WeekCount[] = [];
  for (let i = STRIP_WEEKS - 1; i >= 0; i--) weeks.push(weekCount(addDays(thisWeekStart, -7 * i)));

  let usualWeekTotal = 0;
  for (let i = 1; i <= USUAL_WEEKS; i++) usualWeekTotal += weekCount(addDays(thisWeekStart, -7 * i)).days;

  let usualMonthTotal = 0;
  let cursor = monthStart;
  for (let i = 0; i < USUAL_MONTHS; i++) {
    const prev = previousMonth(cursor);
    usualMonthTotal += countBetween(prev, cursor);
    cursor = prev;
  }

  let streak = 0;
  for (let i = 1; ; i++) {
    if (!weekCount(addDays(thisWeekStart, -7 * i)).met_goal) break;
    streak += 1;
    if (i > 520) break;
  }
  const thisWeek = weekCount(thisWeekStart);
  if (thisWeek.met_goal) streak += 1;

  const usualWeek = round1(usualWeekTotal / USUAL_WEEKS);
  return {
    goal,
    this_week: thisWeek.days,
    this_month: countBetween(monthStart, addDays(today, 1)),
    usual_week: usualWeek,
    usual_month: round1(usualMonthTotal / USUAL_MONTHS),
    weeks,
    streak_weeks: streak,
    compared: thisWeek.days > Math.round(usualWeek) ? 'more' : thisWeek.days < Math.round(usualWeek) ? 'fewer' : 'same',
  };
}

function previousMonth(firstOfMonth: string): string {
  const y = Number(firstOfMonth.slice(0, 4));
  const m = Number(firstOfMonth.slice(5, 7));
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, '0')}-01`;
}

/** The earliest date the numbers need: 13 full weeks or 3 full months back, whichever is earlier. */
export function consistencySince(today: string): string {
  const weeksBack = addDays(weekStart(today), -7 * Math.max(USUAL_WEEKS, STRIP_WEEKS));
  let month = `${today.slice(0, 7)}-01`;
  for (let i = 0; i < USUAL_MONTHS; i++) month = previousMonth(month);
  return weeksBack < month ? weeksBack : month;
}

// ── A program against its calendar ───────────────────────────────────────────────

export interface ScheduleInput {
  started_on: string | null;
  paused_at: string | null;
  paused_days: number;
  /** Training days a week: the most days any week of the program has. */
  days_per_week: number;
  weeks: number;
  total_days: number;
  done: number;
  today: string;
}

export type ScheduleState = 'not_started' | 'on_schedule' | 'behind' | 'ahead' | 'paused' | 'complete';

export interface ProgramSchedule {
  state: ScheduleState;
  /** The week of the program the calendar is in now, 1 to weeks. Null before the start. */
  week_now: number | null;
  weeks: number;
  /** Days behind or ahead; 0 otherwise. */
  by: number;
  /** How many days the current pause has lasted. */
  paused_for: number;
}

/**
 * Where a program stands. Week 1 starts on the day the first workout was
 * started; paused days do not count. Behind means last week's training days
 * are not all done by the end of that week; ahead means days of a later week
 * are already done. Inside the current week you are on schedule.
 */
export function programSchedule(input: ScheduleInput): ProgramSchedule {
  const { started_on, paused_at, paused_days, weeks, total_days, done, today } = input;
  const perWeek = Math.max(1, input.days_per_week);
  const pausedFor = paused_at ? Math.max(0, daysBetween(paused_at.slice(0, 10), today)) : 0;
  if (total_days > 0 && done >= total_days) return { state: 'complete', week_now: weeks, weeks, by: 0, paused_for: 0 };
  if (!started_on) return { state: 'not_started', week_now: null, weeks, by: 0, paused_for: 0 };

  const elapsed = Math.max(0, daysBetween(started_on, today) - paused_days - pausedFor);
  const weekNow = Math.min(weeks, Math.floor(elapsed / 7) + 1);
  if (paused_at) return { state: 'paused', week_now: weekNow, weeks, by: 0, paused_for: pausedFor };

  const expectedByLastWeek = Math.min(total_days, (weekNow - 1) * perWeek);
  const expectedByThisWeek = Math.min(total_days, weekNow * perWeek);
  if (done < expectedByLastWeek) return { state: 'behind', week_now: weekNow, weeks, by: expectedByLastWeek - done, paused_for: 0 };
  if (done > expectedByThisWeek) return { state: 'ahead', week_now: weekNow, weeks, by: done - expectedByThisWeek, paused_for: 0 };
  return { state: 'on_schedule', week_now: weekNow, weeks, by: 0, paused_for: 0 };
}

/** The sentence under a program's progress bar. */
export function scheduleText(s: ProgramSchedule): string {
  const week = s.week_now != null ? `Week ${s.week_now} of ${s.weeks}` : '';
  const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
  switch (s.state) {
    case 'complete':
      return 'Program complete.';
    case 'not_started':
      return `${s.weeks} ${s.weeks === 1 ? 'week' : 'weeks'}. The count starts with your first workout.`;
    case 'paused':
      return `${week}. Paused${s.paused_for > 0 ? ` for ${days(s.paused_for)}` : ''}; the count waits until you resume.`;
    case 'behind':
      return `${week}. ${days(s.by)} behind.`;
    case 'ahead':
      return `${week}. ${days(s.by)} ahead.`;
    default:
      return `${week}. On schedule.`;
  }
}
