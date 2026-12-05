// Words and small helpers shared by the sharing pages (plan 77).

import { parseLocalDate } from '@/lib/dates/local';

export type ShareRole = 'viewer' | 'trainer';

export const ROLE_LABELS: Record<ShareRole, string> = { viewer: 'Viewer', trainer: 'Trainer' };

export const ROLE_HINTS: Record<ShareRole, string> = {
  viewer: 'Sees your workouts and programs. Cannot change anything.',
  trainer: 'Sees your workouts and programs, leaves you notes, sends you programs and can change your programs. You see every change.',
};

/** The choices under Add someone (plan 79): Trainee is the other way round, you coach them. */
export type AddChoice = ShareRole | 'trainee';

export const ADD_LABELS: Record<AddChoice, string> = { trainer: 'Trainer', viewer: 'Viewer', trainee: 'Trainee' };

export const ADD_HINTS: Record<AddChoice, string> = {
  ...ROLE_HINTS,
  trainee:
    'You coach them. They get an invite to share their workouts and programs with you as their Trainer. They track their workouts free, without a paid plan.',
};

/** Matches the server's limit (lib/workouts/sharing-server.ts NOTE_MAX). */
export const NOTE_MAX_CLIENT = 2000;

/** "Dec 4, 2026" from YYYY-MM-DD or a timestamp. */
export function formatDay(value: string | null | undefined): string {
  if (!value) return '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? parseLocalDate(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
