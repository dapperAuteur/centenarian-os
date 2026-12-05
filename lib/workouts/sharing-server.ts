// lib/workouts/sharing-server.ts
// Workout sharing and the trainer side (plan 72 Phase 4, plan 77; migration 242).
//
// A client shares their workouts and programs with another account as a Viewer
// (read only) or a Trainer (read, notes, send programs, edit programs). The
// routes use the service-role client, so every function here checks the share
// before it reads or writes another person's data. Metrics, nutrition and
// sleep are never read here (plan 72 Q3).
//
// "From today only" (visible_from): workouts before that date are not listed
// or opened. A program day done before it still shows as done, without the
// workout's link or date, so a trainer knows where the client is.

import type { SupabaseClient } from '@supabase/supabase-js';
import { isUuid } from '@/lib/auth/ownership';
import { exportWorkouts } from './export-server';
import { parseWorkoutImport } from './import-format';
import { importWorkouts, listPrograms, loadProgram, saveProgram, type ProgramView, type SavedProgram } from './program-server';
import { loadSession, type Outcome, type SessionView } from './session-server';
import {
  INVITE_DAILY_LIMIT,
  INVITE_DAILY_NEW_EMAIL_LIMIT,
  describeProgramChange,
  isAddChoice,
  isRole,
  lastWeekStart,
  maskDays,
  weekCounts,
  type AddChoice,
  type ShareRole,
} from './sharing-rules';
import { SHARING_NOT_READY, sharingReady } from './sharing-ready';
import { people, type Person } from './people-server';
import { claimOffersByEmail, notifyOffer } from './send-copy-server';
import { INVITES_NOT_READY, incomingInvites, invitesReady, notifyShare, shareStatus, type InviteView } from './share-invites-server';
import { mailConfigured } from '@/lib/email/send-mail';
import type { SendKind } from './send-copy-rules';

type Row = Record<string, unknown>;

const fail = <T>(status: 400 | 404 | 409 | 500, error: string, code?: string): Outcome<T> => ({ ok: false, status, error, code });
const notReady = <T>(): Outcome<T> => fail(409, SHARING_NOT_READY, 'sharing_not_ready');
const forbidden = <T>(error: string): Outcome<T> => ({ ok: false, status: 403, error, code: 'forbidden' });
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const todayOf = (v: unknown) => (isDate(v) ? v : new Date().toISOString().slice(0, 10));

export type { ShareRole } from './sharing-rules';
export type { Person } from './people-server';
export type { InviteView } from './share-invites-server';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const NOTE_MAX = 2000;

// ── The client's side: who can see my training ────────────────────────────────────

export interface ShareView {
  id: string;
  role: ShareRole;
  visible_from: string | null;
  created_at: string;
  member: Person;
  /** No account uses their email yet: it waits until they sign up with it (plan 79). */
  waiting_signup: boolean;
}

/** A Trainee invite you sent that has not been accepted yet (plan 79). */
export interface TraineeInviteView {
  id: string;
  trainee: Person;
  /** False when no account uses their email yet. */
  has_account: boolean;
  created_at: string;
}

export async function listShares(
  db: SupabaseClient,
  ownerId: string,
): Promise<Outcome<{ ready: boolean; invites_ready: boolean; shares: ShareView[]; trainee_invites: TraineeInviteView[] }>> {
  const { data, error } = await db.from('workout_shares').select('*').eq('owner_id', ownerId).order('created_at', { ascending: true });
  if (error) {
    return (await sharingReady(db))
      ? fail(500, 'Could not load who you share with')
      : { ok: true, value: { ready: false, invites_ready: false, shares: [], trainee_invites: [] } };
  }
  // Pending rows with you as owner are Trainee invites to you: they show under Shared with you, not here.
  const rows = ((data ?? []) as Row[]).filter((r) => shareStatus(r) === 'active');
  const ready = await invitesReady(db);
  const sent = ready
    ? ((await db.from('workout_shares').select('*').eq('member_id', ownerId).eq('status', 'pending').order('created_at', { ascending: true })).data ?? []) as Row[]
    : [];
  const names = await people(db, [...rows.map((r) => String(r.member_id)), ...sent.map((r) => String(r.owner_id))]);
  const personOf = (id: unknown, email: unknown): Person =>
    str(id) ? names.get(String(id)) ?? { id: String(id), name: 'A CentenarianOS member', email: null } : { id: '', name: str(email) ?? 'Someone', email: str(email) };
  return {
    ok: true,
    value: {
      ready: true,
      invites_ready: ready,
      shares: rows.map((r) => ({
        id: String(r.id),
        role: isRole(r.role) ? r.role : 'viewer',
        visible_from: str(r.visible_from),
        created_at: String(r.created_at),
        member: personOf(r.member_id, r.member_email),
        waiting_signup: !str(r.member_id),
      })),
      trainee_invites: sent.map((r) => ({
        id: String(r.id),
        trainee: personOf(r.owner_id, r.owner_email),
        has_account: !!str(r.owner_id),
        created_at: String(r.created_at),
      })),
    },
  };
}

export interface AddResult {
  id: string;
  choice: AddChoice;
  /** False when no account uses the email yet: it waits until they sign up with it. */
  has_account: boolean;
  emailed: boolean;
  /** False when Resend is not set up, so no email could go. */
  mail_configured: boolean;
}

/** How many rows this account created in the last 24 hours, and how many of them to emails with no account. */
async function invitesToday(db: SupabaseClient, userId: string): Promise<{ all: number; newEmails: number }> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data } = await db.from('workout_shares').select('*').eq('invited_by', userId).gte('created_at', since).limit(INVITE_DAILY_LIMIT + 1);
  const rows = (data ?? []) as Row[];
  return { all: rows.length, newEmails: rows.filter((r) => !str(r.owner_id) || !str(r.member_id)).length };
}

/**
 * Body: { email, role: 'trainer' | 'viewer' | 'trainee', from_today?: boolean, today?: YYYY-MM-DD }.
 * Trainer and Viewer share your training with them at once. Trainee invites
 * them to share theirs with you as their Trainer; nothing is shared until they
 * accept. An email with no account yet waits until someone signs up with it
 * (migration 244). Every choice emails them, through Resend when it is set up.
 */
export async function addShare(db: SupabaseClient, userId: string, body: Row): Promise<Outcome<AddResult>> {
  if (!(await sharingReady(db))) return notReady();
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL.test(email) || email.length > 254) return fail(400, 'Type their email address.');
  const choice = body.role;
  if (!isAddChoice(choice)) return fail(400, 'Choose Trainer, Viewer or Trainee.');
  const { data: found, error } = await db.rpc('workout_find_user_by_email', { p_email: email });
  if (error) return fail(500, 'Could not look up that email. Try again.');
  const otherId = typeof found === 'string' && found ? found : null;
  if (otherId === userId) return fail(400, 'That is your own email. Add the person you want to share with.');

  const ready = await invitesReady(db);
  if (!ready && (choice === 'trainee' || !otherId)) {
    return otherId ? fail(409, INVITES_NOT_READY, 'invites_not_ready') : fail(404, 'No CentenarianOS account uses that email yet, and inviting someone without one is not switched on yet (migration 244). Ask them to sign up, then add them again.', 'no_account');
  }
  if (ready) {
    const today = await invitesToday(db, userId);
    if (today.all >= INVITE_DAILY_LIMIT) return fail(409, `You can add up to ${INVITE_DAILY_LIMIT} people a day. Try again tomorrow.`, 'daily_limit');
    if (!otherId && today.newEmails >= INVITE_DAILY_NEW_EMAIL_LIMIT) {
      return fail(409, `You can invite up to ${INVITE_DAILY_NEW_EMAIL_LIMIT} emails without an account a day. Try again tomorrow.`, 'daily_limit');
    }
  }

  const trainee = choice === 'trainee';
  const row: Row = trainee
    ? { owner_id: otherId, owner_email: otherId ? null : email, member_id: userId, role: 'trainer', status: 'pending', visible_from: null }
    : { owner_id: userId, member_id: otherId, member_email: otherId ? null : email, role: choice, visible_from: body.from_today === true ? todayOf(body.today) : null };
  if (ready) row.invited_by = userId;
  else {
    delete row.member_email;
    delete row.owner_email;
  }
  const { data, error: insertError } = await db.from('workout_shares').insert(row).select('id').maybeSingle();
  if (insertError?.code === '23505') {
    return fail(
      409,
      trainee ? 'They already share their training with you, or an invite is waiting for them.' : 'You already share with them. Change their role in the list below.',
      'already_shared',
    );
  }
  if (insertError || !data) return fail(500, 'Could not add them. Try again.');
  const id = String((data as Row).id);
  const emailed = await notifyShare(db, { shareId: id, choice, senderId: userId, recipientId: otherId, recipientEmail: email });
  return { ok: true, value: { id, choice, has_account: !!otherId, emailed, mail_configured: mailConfigured() } };
}

/** The trainee accepts a Trainee invite: their training is shared with the trainer from now on. */
export async function acceptInvite(db: SupabaseClient, ownerId: string, shareId: string): Promise<Outcome<{ accepted: true }>> {
  if (!isUuid(shareId)) return fail(404, 'That invite was not found.');
  if (!(await invitesReady(db))) return fail(409, INVITES_NOT_READY, 'invites_not_ready');
  const { data, error } = await db
    .from('workout_shares')
    .update({ status: 'active', updated_at: new Date().toISOString() })
    .eq('id', shareId)
    .eq('owner_id', ownerId)
    .eq('status', 'pending')
    .select('id');
  if (error) return fail(500, 'Could not accept the invite. Try again.');
  if (!data || data.length === 0) return fail(404, 'That invite was not found, or you already answered it.');
  return { ok: true, value: { accepted: true } };
}

/** Body: { role }. */
export async function updateShare(db: SupabaseClient, ownerId: string, shareId: string, body: Row): Promise<Outcome<{ id: string }>> {
  if (!isUuid(shareId)) return fail(404, 'That share was not found.');
  if (!isRole(body.role)) return fail(400, 'Choose Viewer or Trainer.');
  const { data, error } = await db
    .from('workout_shares')
    .update({ role: body.role, updated_at: new Date().toISOString() })
    .eq('id', shareId)
    .eq('owner_id', ownerId)
    .select('id');
  if (error) return (await sharingReady(db)) ? fail(500, 'Could not change their role') : notReady();
  if (!data || data.length === 0) return fail(404, 'That share was not found.');
  return { ok: true, value: { id: shareId } };
}

/** Access ends at once; the client keeps everything (plan 72 Q10). Either side may end it. */
export async function removeShare(db: SupabaseClient, userId: string, shareId: string): Promise<Outcome<{ removed: true }>> {
  if (!isUuid(shareId)) return fail(404, 'That share was not found.');
  const { data, error } = await db
    .from('workout_shares')
    .delete()
    .eq('id', shareId)
    .or(`owner_id.eq.${userId},member_id.eq.${userId}`)
    .select('id');
  if (error) return (await sharingReady(db)) ? fail(500, 'Could not remove them') : notReady();
  if (!data || data.length === 0) return fail(404, 'That share was not found.');
  return { ok: true, value: { removed: true } };
}

// ── The member's side: access checks ───────────────────────────────────────────────

export interface Access {
  share_id: string;
  owner_id: string;
  role: ShareRole;
  visible_from: string | null;
}

/** The member's access to the client's training, or an Outcome to return as is. */
export async function accessTo(db: SupabaseClient, memberId: string, ownerId: string, need: 'read' | 'trainer'): Promise<Outcome<Access>> {
  if (!isUuid(ownerId)) return fail(404, 'Nothing is shared with you from that account.');
  const { data, error } = await db
    .from('workout_shares')
    // '*' so status (migration 244) comes along once it exists.
    .select('*')
    .eq('owner_id', ownerId)
    .eq('member_id', memberId)
    .maybeSingle();
  if (error) return (await sharingReady(db)) ? fail(500, 'Could not check what is shared with you') : notReady();
  // A Trainee invite not yet accepted shares nothing.
  if (!data || shareStatus(data as Row) !== 'active') return fail(404, 'Nothing is shared with you from that account.');
  const row = data as Row;
  const role = isRole(row.role) ? row.role : 'viewer';
  if (need === 'trainer' && role !== 'trainer') return forbidden('Only a Trainer can do this. Ask them to change your role to Trainer.');
  return { ok: true, value: { share_id: String(row.id), owner_id: ownerId, role, visible_from: str(row.visible_from) } };
}

/** A program as the member may see it: logs before visible_from lose their link and date. */
function maskProgram(program: ProgramView, visibleFrom: string | null): ProgramView {
  return visibleFrom ? { ...program, days: maskDays(program.days, visibleFrom) } : program;
}

// ── The member's side: the roster ("Shared with you") ─────────────────────────────

export interface ClientSummary {
  share_id: string;
  client: Person;
  role: ShareRole;
  visible_from: string | null;
  last_workout: string | null;
  this_week: number;
  last_week: number;
  /** The client's weekly goal, when they set one. */
  goal: number | null;
  /** The most recently started program that is not paused. */
  program: { id: string; name: string; done: number; total: number } | null;
}

export async function listClients(db: SupabaseClient, memberId: string, todayInput?: unknown): Promise<Outcome<{ ready: boolean; clients: ClientSummary[] }>> {
  const { data, error } = await db.from('workout_shares').select('*').eq('member_id', memberId).order('created_at', { ascending: true });
  if (error) return (await sharingReady(db)) ? fail(500, 'Could not load what is shared with you') : { ok: true, value: { ready: false, clients: [] } };
  // A Trainee invite not yet accepted shares nothing (plan 79).
  const shares = ((data ?? []) as Row[]).filter((r) => shareStatus(r) === 'active' && str(r.owner_id));
  const today = todayOf(todayInput);
  const lastWeek = lastWeekStart(today);
  const names = await people(db, shares.map((s) => String(s.owner_id)));

  const clients = await Promise.all(shares.map(async (s): Promise<ClientSummary> => {
    const ownerId = String(s.owner_id);
    const visibleFrom = str(s.visible_from);
    const since = visibleFrom && visibleFrom > lastWeek ? visibleFrom : lastWeek;
    const lastBase = db.from('workout_logs').select('date').eq('user_id', ownerId).lte('date', today);
    const lastQuery = (visibleFrom ? lastBase.gte('date', visibleFrom) : lastBase).order('date', { ascending: false }).limit(1);
    const [recent, last, settings, programs] = await Promise.all([
      db.from('workout_logs').select('date').eq('user_id', ownerId).gte('date', since).lte('date', today).limit(200),
      lastQuery,
      db.from('workout_settings').select('weekly_goal_days').eq('user_id', ownerId).maybeSingle(),
      listPrograms(db, ownerId),
    ]);
    const weeks = weekCounts(((recent.data ?? []) as Row[]).map((r) => String(r.date)), today);
    const active = programs.ok
      ? programs.value.programs.filter((p) => !p.paused_at).sort((a, b) => (b.started_on ?? '').localeCompare(a.started_on ?? ''))[0]
      : undefined;
    return {
      share_id: String(s.id),
      client: names.get(ownerId) ?? { id: ownerId, name: 'A CentenarianOS member', email: null },
      role: isRole(s.role) ? s.role : 'viewer',
      visible_from: visibleFrom,
      last_workout: str(((last.data ?? []) as Row[])[0]?.date),
      this_week: weeks.this_week,
      last_week: weeks.last_week,
      goal: typeof (settings.data as Row | null)?.weekly_goal_days === 'number' ? Number((settings.data as Row).weekly_goal_days) : null,
      program: active ? { id: active.id, name: active.name, done: active.done, total: active.days.length } : null,
    };
  }));
  return { ok: true, value: { ready: true, clients } };
}

// ── The member's side: one client ──────────────────────────────────────────────────

export interface ClientWorkout {
  id: string;
  name: string;
  date: string;
  finished: boolean;
  duration_min: number | null;
  program_day_id: string | null;
}

export interface TrainerNoteView {
  id: string;
  body: string;
  exercise_name: string | null;
  log_id: string | null;
  template_id: string | null;
  /** The workout the note is about, when there is one. */
  about: string | null;
  seen_at: string | null;
  created_at: string;
  trainer: Person;
}

export interface ClientOverview {
  /** The share, so the member can stop seeing this client's training. */
  share_id: string;
  client: Person;
  role: ShareRole;
  visible_from: string | null;
  programs: ProgramView[];
  workouts: ClientWorkout[];
  /** Notes this member wrote for the client. */
  notes: TrainerNoteView[];
}

async function notesFor(db: SupabaseClient, filter: { owner_id: string; trainer_id?: string; log_id?: string }, limit = 50): Promise<TrainerNoteView[]> {
  let query = db.from('workout_trainer_notes').select('*').eq('owner_id', filter.owner_id);
  if (filter.trainer_id) query = query.eq('trainer_id', filter.trainer_id);
  if (filter.log_id) query = query.eq('log_id', filter.log_id);
  const { data } = await query.order('created_at', { ascending: false }).limit(limit);
  const rows = (data ?? []) as Row[];
  const names = await people(db, rows.map((r) => String(r.trainer_id)));
  const logIds = rows.map((r) => str(r.log_id)).filter((v): v is string => !!v);
  const templateIds = rows.map((r) => str(r.template_id)).filter((v): v is string => !!v);
  const [logs, templates] = await Promise.all([
    logIds.length ? db.from('workout_logs').select('id, name, date').in('id', logIds) : Promise.resolve({ data: [] }),
    templateIds.length ? db.from('workout_templates').select('id, name').in('id', templateIds) : Promise.resolve({ data: [] }),
  ]);
  const logName = new Map(((logs.data ?? []) as Row[]).map((l) => [String(l.id), `${l.name} on ${l.date}`]));
  const templateName = new Map(((templates.data ?? []) as Row[]).map((t) => [String(t.id), String(t.name)]));
  return rows.map((r) => ({
    id: String(r.id),
    body: String(r.body),
    exercise_name: str(r.exercise_name),
    log_id: str(r.log_id),
    template_id: str(r.template_id),
    about: (str(r.log_id) && logName.get(String(r.log_id))) || (str(r.template_id) && templateName.get(String(r.template_id))) || null,
    seen_at: str(r.seen_at),
    created_at: String(r.created_at),
    trainer: names.get(String(r.trainer_id)) ?? { id: String(r.trainer_id), name: 'Your trainer', email: null },
  }));
}

export async function loadClientOverview(db: SupabaseClient, memberId: string, ownerId: string): Promise<Outcome<ClientOverview>> {
  const access = await accessTo(db, memberId, ownerId, 'read');
  if (!access.ok) return access;
  const { role, visible_from, share_id } = access.value;
  let logFilter = db
    .from('workout_logs')
    .select('id, name, date, finished_at, duration_min, program_day_id')
    .eq('user_id', ownerId);
  if (visible_from) logFilter = logFilter.gte('date', visible_from);
  const logQuery = logFilter.order('date', { ascending: false }).order('created_at', { ascending: false }).limit(30);
  const [names, programs, logs, notes] = await Promise.all([
    people(db, [ownerId]),
    listPrograms(db, ownerId),
    logQuery,
    role === 'trainer' ? notesFor(db, { owner_id: ownerId, trainer_id: memberId }, 30) : Promise.resolve([]),
  ]);
  return {
    ok: true,
    value: {
      share_id,
      client: names.get(ownerId) ?? { id: ownerId, name: 'A CentenarianOS member', email: null },
      role,
      visible_from,
      programs: programs.ok ? programs.value.programs.map((p) => maskProgram(p, visible_from)) : [],
      workouts: ((logs.data ?? []) as Row[]).map((l) => ({
        id: String(l.id),
        name: String(l.name ?? 'Workout'),
        date: String(l.date),
        finished: !!l.finished_at,
        duration_min: typeof l.duration_min === 'number' ? l.duration_min : null,
        program_day_id: str(l.program_day_id),
      })),
      notes,
    },
  };
}

export async function loadClientSession(
  db: SupabaseClient,
  memberId: string,
  ownerId: string,
  logId: string,
): Promise<Outcome<SessionView & { role: ShareRole; notes: TrainerNoteView[] }>> {
  const access = await accessTo(db, memberId, ownerId, 'read');
  if (!access.ok) return access;
  const session = await loadSession(db, ownerId, logId);
  if (!session.ok) return session;
  const { visible_from, role } = access.value;
  if (visible_from && String(session.value.log.date) < visible_from) return fail(404, 'Workout not found.');
  const notes = role === 'trainer' ? await notesFor(db, { owner_id: ownerId, trainer_id: memberId, log_id: logId }) : [];
  return {
    ok: true,
    value: {
      ...session.value,
      // "What you did last time" can come from before visible_from.
      exercises: visible_from ? session.value.exercises.map((e) => ({ ...e, last: null })) : session.value.exercises,
      role,
      notes,
    },
  };
}

export async function loadClientProgram(db: SupabaseClient, memberId: string, ownerId: string, programId: string): Promise<Outcome<ProgramView>> {
  const access = await accessTo(db, memberId, ownerId, 'read');
  if (!access.ok) return access;
  const program = await loadProgram(db, ownerId, programId);
  return program.ok ? { ok: true, value: maskProgram(program.value, access.value.visible_from) } : program;
}

/** The client's templates, for the program builder in trainer mode. */
export async function loadClientTemplates(db: SupabaseClient, trainerId: string, ownerId: string): Promise<Outcome<Row[]>> {
  const access = await accessTo(db, trainerId, ownerId, 'trainer');
  if (!access.ok) return access;
  const { data, error } = await db
    .from('workout_templates')
    .select('*, workout_template_exercises(*)')
    .eq('user_id', ownerId)
    .order('name', { ascending: true })
    .limit(2000);
  if (error) return fail(500, 'Could not load their workouts');
  return { ok: true, value: (data ?? []) as Row[] };
}

// ── Trainer actions ────────────────────────────────────────────────────────────────

async function recordChange(
  db: SupabaseClient,
  change: { owner_id: string; trainer_id: string; program_id: string | null; kind: 'program_edited' | 'program_sent'; summary: string },
) {
  await db.from('workout_trainer_changes').insert({ ...change, summary: change.summary.slice(0, 1000) });
}

/** A trainer edits the client's program (plan 72 Q4c). Saved as the client's, and recorded. */
export async function saveClientProgram(
  db: SupabaseClient,
  trainerId: string,
  ownerId: string,
  programId: string,
  body: unknown,
): Promise<Outcome<SavedProgram>> {
  const access = await accessTo(db, trainerId, ownerId, 'trainer');
  if (!access.ok) return access;
  const before = await loadProgram(db, ownerId, programId);
  if (!before.ok) return before;
  // A trainer never changes whether the program is the client's own.
  const input = body && typeof body === 'object' ? { ...(body as Row) } : {};
  delete input.ownership;
  const saved = await saveProgram(db, ownerId, input, programId);
  if (!saved.ok) return saved;

  const after = await loadProgram(db, ownerId, programId);
  await recordChange(db, {
    owner_id: ownerId,
    trainer_id: trainerId,
    program_id: programId,
    kind: 'program_edited',
    summary: describeProgramChange(before.value, after.ok ? after.value : before.value),
  });
  return saved;
}

/** Body: { body, log_id?, template_id?, exercise_name? }. */
export async function addNote(db: SupabaseClient, trainerId: string, ownerId: string, input: Row): Promise<Outcome<{ id: string }>> {
  const access = await accessTo(db, trainerId, ownerId, 'trainer');
  if (!access.ok) return access;
  const text = typeof input.body === 'string' ? input.body.trim() : '';
  if (!text) return fail(400, 'Write the note first.');
  if (text.length > NOTE_MAX) return fail(400, `Keep the note under ${NOTE_MAX} characters.`);
  const logId = input.log_id == null || input.log_id === '' ? null : input.log_id;
  const templateId = input.template_id == null || input.template_id === '' ? null : input.template_id;
  if (logId !== null) {
    if (!isUuid(logId)) return fail(404, 'Workout not found.');
    const { data } = await db.from('workout_logs').select('id, date').eq('id', logId).eq('user_id', ownerId).maybeSingle();
    const visibleFrom = access.value.visible_from;
    if (!data || (visibleFrom && String((data as Row).date) < visibleFrom)) return fail(404, 'Workout not found.');
  }
  if (templateId !== null) {
    if (!isUuid(templateId)) return fail(404, 'Workout not found.');
    const { data } = await db.from('workout_templates').select('id').eq('id', templateId).eq('user_id', ownerId).maybeSingle();
    if (!data) return fail(404, 'Workout not found.');
  }
  const exercise = typeof input.exercise_name === 'string' && input.exercise_name.trim() ? input.exercise_name.trim().slice(0, 200) : null;
  const { data, error } = await db
    .from('workout_trainer_notes')
    .insert({ owner_id: ownerId, trainer_id: trainerId, log_id: logId, template_id: templateId, exercise_name: exercise, body: text })
    .select('id')
    .maybeSingle();
  if (error || !data) return fail(500, 'Could not save the note. Try again.');
  return { ok: true, value: { id: String((data as Row).id) } };
}

/** A note the trainer wrote can be taken back. */
export async function deleteNote(db: SupabaseClient, trainerId: string, noteId: string): Promise<Outcome<{ deleted: true }>> {
  if (!isUuid(noteId)) return fail(404, 'That note was not found.');
  const { data, error } = await db.from('workout_trainer_notes').delete().eq('id', noteId).eq('trainer_id', trainerId).select('id');
  if (error) return fail(500, 'Could not delete the note');
  if (!data || data.length === 0) return fail(404, 'That note was not found.');
  return { ok: true, value: { deleted: true } };
}

export const NOT_YOURS_TO_SEND =
  'Only a program marked as your own can be sent. Open the program, choose Edit, and tick "I own this program or wrote it" if that is true. A program you bought or copied cannot be sent: your client imports their own copy.';

/** A trainer sends one of their own programs to the client, who accepts it as a copy (plan 72 Q4b, Q11). */
export async function sendProgram(db: SupabaseClient, trainerId: string, ownerId: string, input: Row): Promise<Outcome<{ id: string }>> {
  const access = await accessTo(db, trainerId, ownerId, 'trainer');
  if (!access.ok) return access;
  const programId = input.program_id;
  if (!isUuid(programId)) return fail(404, 'That program was not found.');
  const { data: program } = await db.from('workout_programs').select('id, name, ownership').eq('id', programId).eq('user_id', trainerId).maybeSingle();
  if (!program) return fail(404, 'That program was not found.');
  if ((program as Row).ownership !== 'own') return fail(409, NOT_YOURS_TO_SEND, 'not_own');
  const exported = await exportWorkouts(db, trainerId, { program: programId });
  if (!exported.ok) return exported;
  const name = String((program as Row).name);
  const { data, error } = await db
    .from('workout_program_offers')
    .insert({ from_user_id: trainerId, to_user_id: ownerId, program_name: name, snapshot: exported.value.file })
    .select('id')
    .maybeSingle();
  if (error || !data) return fail(500, 'Could not send the program. Try again.');
  await recordChange(db, { owner_id: ownerId, trainer_id: trainerId, program_id: null, kind: 'program_sent', summary: `Sent you the program "${name}".` });
  // An email too, through Resend (plan 78).
  await notifyOffer(db, String((data as Row).id));
  return { ok: true, value: { id: String((data as Row).id) } };
}

// ── The client's side: what trainers sent and changed ─────────────────────────────

export interface OfferView {
  id: string;
  /** What was sent (migration 243); 'program' before it. */
  kind: SendKind;
  program_name: string;
  /** The sender's line, when they wrote one. */
  message: string | null;
  status: 'pending' | 'accepted' | 'declined';
  program_id: string | null;
  created_at: string;
  from: Person;
}

export interface ChangeView {
  id: string;
  kind: 'program_edited' | 'program_sent';
  summary: string;
  program_id: string | null;
  seen_at: string | null;
  created_at: string;
  trainer: Person | null;
}

export interface TrainerInbox {
  ready: boolean;
  offers: OfferView[];
  notes: TrainerNoteView[];
  changes: ChangeView[];
  /** Trainee invites: people who want to coach you (plan 79). */
  invites: InviteView[];
  /** Pending programs and invites, and notes and changes not marked as seen. */
  unseen: number;
}

export async function loadInbox(db: SupabaseClient, ownerId: string): Promise<Outcome<TrainerInbox>> {
  // Copies sent to this email before the account existed (migration 243).
  await claimOffersByEmail(db, ownerId);
  const { data: offerRows, error } = await db
    .from('workout_program_offers')
    // '*' so kind and message (migration 243) come along once they exist.
    .select('*')
    .eq('to_user_id', ownerId)
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) {
    return (await sharingReady(db)) ? fail(500, 'Could not load what your trainers sent') : { ok: true, value: { ready: false, offers: [], notes: [], changes: [], invites: [], unseen: 0 } };
  }
  const [{ data: changeRows }, notes, invites] = await Promise.all([
    db.from('workout_trainer_changes').select('*').eq('owner_id', ownerId).order('created_at', { ascending: false }).limit(50),
    notesFor(db, { owner_id: ownerId }),
    incomingInvites(db, ownerId),
  ]);
  const offersRaw = (offerRows ?? []) as Row[];
  const changesRaw = (changeRows ?? []) as Row[];
  const names = await people(db, [...offersRaw.map((o) => String(o.from_user_id)), ...changesRaw.map((c) => String(c.trainer_id))]);
  const offers: OfferView[] = offersRaw.map((o) => ({
    id: String(o.id),
    kind: o.kind === 'workout' || o.kind === 'collection' ? o.kind : 'program',
    program_name: String(o.program_name),
    message: str(o.message),
    status: o.status === 'accepted' || o.status === 'declined' ? o.status : 'pending',
    program_id: str(o.program_id),
    created_at: String(o.created_at),
    from: names.get(String(o.from_user_id)) ?? { id: '', name: 'A former trainer', email: null },
  }));
  const changes: ChangeView[] = changesRaw.map((c) => ({
    id: String(c.id),
    kind: c.kind === 'program_sent' ? 'program_sent' : 'program_edited',
    summary: String(c.summary),
    program_id: str(c.program_id),
    seen_at: str(c.seen_at),
    created_at: String(c.created_at),
    trainer: names.get(String(c.trainer_id)) ?? null,
  }));
  const unseen =
    offers.filter((o) => o.status === 'pending').length +
    invites.length +
    notes.filter((n) => !n.seen_at).length +
    changes.filter((c) => !c.seen_at).length;
  return { ok: true, value: { ready: true, offers, notes, changes, invites, unseen } };
}

/** Marks every note and change as seen. Pending programs stay until accepted or declined. */
export async function markInboxSeen(db: SupabaseClient, ownerId: string): Promise<Outcome<{ seen: true }>> {
  if (!(await sharingReady(db))) return notReady();
  const now = new Date().toISOString();
  const [a, b] = await Promise.all([
    db.from('workout_trainer_notes').update({ seen_at: now }).eq('owner_id', ownerId).is('seen_at', null),
    db.from('workout_trainer_changes').update({ seen_at: now }).eq('owner_id', ownerId).is('seen_at', null),
  ]);
  if (a.error || b.error) return fail(500, 'Could not mark them as seen');
  return { ok: true, value: { seen: true } };
}

/** Body: { action: 'accept' | 'decline' }. Accepting imports the program as the client's copy. */
export async function decideOffer(db: SupabaseClient, ownerId: string, offerId: string, input: Row): Promise<Outcome<{ status: 'accepted' | 'declined'; program_id: string | null }>> {
  if (!isUuid(offerId)) return fail(404, 'That program was not found.');
  if (input.action !== 'accept' && input.action !== 'decline') return fail(400, 'Choose Accept or Decline.');
  const { data, error } = await db.from('workout_program_offers').select('*').eq('id', offerId).eq('to_user_id', ownerId).maybeSingle();
  if (error) return (await sharingReady(db)) ? fail(500, 'Could not load the program') : notReady();
  if (!data) return fail(404, 'That program was not found.');
  const offer = data as Row;
  if (offer.status !== 'pending') return fail(409, `You already ${offer.status} this program.`);

  // Claim the offer first, so two clicks cannot import it twice.
  const nextStatus = input.action === 'accept' ? 'accepted' : 'declined';
  const { data: claimed } = await db
    .from('workout_program_offers')
    .update({ status: nextStatus, decided_at: new Date().toISOString() })
    .eq('id', offerId)
    .eq('status', 'pending')
    .select('id');
  if (!claimed || claimed.length === 0) return fail(409, 'This program was already accepted or declined.');
  if (nextStatus === 'declined') return { ok: true, value: { status: 'declined', program_id: null } };

  const undo = () => db.from('workout_program_offers').update({ status: 'pending', decided_at: null }).eq('id', offerId);
  const parsed = parseWorkoutImport(offer.snapshot);
  if (!parsed.ok) {
    await undo();
    return fail(500, 'The program could not be read. Ask your trainer to send it again.');
  }
  const from = (await people(db, [String(offer.from_user_id)])).get(String(offer.from_user_id));
  const imported = await importWorkouts(db, ownerId, parsed.value, false, {
    ownership: 'third_party',
    sourceNote: from ? `Sent by ${from.name}` : 'Sent by a trainer',
  });
  if (!imported.ok) {
    await undo();
    return imported;
  }
  const programId = imported.value.programs[0]?.id ?? null;
  await db.from('workout_program_offers').update({ program_id: programId }).eq('id', offerId);
  return { ok: true, value: { status: 'accepted', program_id: programId } };
}
