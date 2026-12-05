// lib/workouts/send-copy-server.ts
// Send a copy of a workout, a collection or a program to anyone by email, in
// the app, without a file (plan 78; migrations 242 and 243). The person gets an
// email (through Resend, when it is set up) and sees it under Sent to you. An email with
// no account yet keeps the copy until someone signs up with it.
//
// Only what the sender owns or wrote can be sent (plan 72 Q11): the sender
// ticks "I own this or wrote it", and a program marked as bought or copied
// (third_party) cannot be sent at all. Export and import stay as they are.

import type { SupabaseClient } from '@supabase/supabase-js';
import { isUuid } from '@/lib/auth/ownership';
import { mailConfigured, sendMail } from '@/lib/email/send-mail';
import { exportWorkouts } from './export-server';
import { people } from './people-server';
import { claimByEmail } from './share-invites-server';
import { DAILY_LIMIT, DAILY_NEW_EMAIL_LIMIT, checkSendRequest, noticeEmail, type SendKind } from './send-copy-rules';
import type { Outcome } from './session-server';

type Row = Record<string, unknown>;

const fail = <T>(status: 400 | 404 | 409 | 500, error: string, code?: string): Outcome<T> => ({ ok: false, status, error, code });
const str = (v: unknown) => (typeof v === 'string' ? v : null);

export const SEND_NOT_READY =
  'Sending a copy is not switched on yet: its database update (migration 243) has not been applied. Export the file and send it instead, or try again once it is applied.';

/** True once migration 243 is applied. */
export async function sendReady(db: SupabaseClient): Promise<boolean> {
  const { error } = await db.from('workout_program_offers').select('kind').limit(1);
  return !error;
}

export const THIRD_PARTY_PROGRAM =
  'This program is marked as bought or copied, so it cannot be sent: the other person gets their own copy where you got yours. If you own it or wrote it, open it, choose Edit program, and tick "I own this program or wrote it".';

export const THIRD_PARTY_WORKOUT =
  'This workout belongs to a program marked as bought or copied, so it cannot be sent: the other person gets their own copy where you got yours.';

/** The app's address for links in emails. Fallback when NEXT_PUBLIC_BASE_URL is not set. */
const baseUrl = () => process.env.NEXT_PUBLIC_BASE_URL || 'https://www.centenarianos.com';

/** The program a template belongs to may not be marked third_party. */
async function checkProgramOwnership(db: SupabaseClient, senderId: string, programId: string): Promise<Outcome<{ name: string }>> {
  const { data } = await db.from('workout_programs').select('id, name, ownership').eq('id', programId).eq('user_id', senderId).maybeSingle();
  if (!data) return fail(404, 'That program was not found.');
  if ((data as Row).ownership === 'third_party') return fail(409, THIRD_PARTY_PROGRAM, 'third_party');
  return { ok: true, value: { name: String((data as Row).name) } };
}

export interface SentResult {
  id: string;
  /** False when no account uses the email yet: they get it when they sign up. */
  has_account: boolean;
  emailed: boolean;
  /** False when Resend is not set up, so no email could go. */
  mail_configured: boolean;
}

/** Body: { kind: 'workout' | 'collection' | 'program', id | collection, email, message?, owns: true }. */
export async function sendCopy(db: SupabaseClient, senderId: string, body: Row): Promise<Outcome<SentResult>> {
  if (!(await sendReady(db))) return fail(409, SEND_NOT_READY, 'send_not_ready');
  const checked = checkSendRequest(body);
  if (!checked.ok) return fail(400, checked.error);
  const { kind, target, email, message } = checked.value;

  // What is sent, as the sender's own, and its file.
  let name: string;
  if (kind === 'program') {
    if (!isUuid(target)) return fail(404, 'That program was not found.');
    const owned = await checkProgramOwnership(db, senderId, target);
    if (!owned.ok) return owned;
    name = owned.value.name;
    // Not marked either way until now: the sender just said it is theirs.
    await db.from('workout_programs').update({ ownership: 'own' }).eq('id', target).eq('user_id', senderId).is('ownership', null);
  } else if (kind === 'workout') {
    if (!isUuid(target)) return fail(404, 'That workout was not found.');
    const { data } = await db.from('workout_templates').select('id, name, program_id').eq('id', target).eq('user_id', senderId).maybeSingle();
    if (!data) return fail(404, 'That workout was not found.');
    const programId = str((data as Row).program_id);
    if (programId) {
      const owned = await checkProgramOwnership(db, senderId, programId);
      if (!owned.ok) return owned.code === 'third_party' ? fail(409, THIRD_PARTY_WORKOUT, 'third_party') : owned;
    }
    name = String((data as Row).name);
  } else {
    name = target;
  }
  const exported = await exportWorkouts(db, senderId, kind === 'program' ? { program: target } : kind === 'workout' ? { template: target } : { collection: target });
  if (!exported.ok) return exported;

  // Who gets it.
  const { data: recipientId, error: lookupError } = await db.rpc('workout_find_user_by_email', { p_email: email });
  if (lookupError) return fail(500, 'Could not look up that email. Try again.');
  if (recipientId === senderId) return fail(400, 'That is your own email. Type the email of the person to send it to.');
  const hasAccount = typeof recipientId === 'string' && isUuid(recipientId);

  // Daily limits, so the app cannot be used to send mass email.
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { data: recent } = await db.from('workout_program_offers').select('to_user_id').eq('from_user_id', senderId).gte('created_at', since).limit(DAILY_LIMIT + 1);
  const sentToday = (recent ?? []) as Row[];
  if (sentToday.length >= DAILY_LIMIT) return fail(409, `You sent ${DAILY_LIMIT} copies in the last 24 hours, the most for one day. Try again tomorrow.`, 'daily_limit');
  if (!hasAccount && sentToday.filter((r) => !r.to_user_id).length >= DAILY_NEW_EMAIL_LIMIT) {
    return fail(409, `You sent ${DAILY_NEW_EMAIL_LIMIT} copies to people without an account in the last 24 hours, the most for one day. Try again tomorrow.`, 'daily_limit');
  }

  const { data, error } = await db
    .from('workout_program_offers')
    .insert({
      kind,
      from_user_id: senderId,
      to_user_id: hasAccount ? recipientId : null,
      to_email: hasAccount ? null : email,
      program_name: name.slice(0, 200),
      snapshot: exported.value.file,
      message,
    })
    .select('id')
    .maybeSingle();
  if (error || !data) return fail(500, 'Could not send it. Try again.');
  const id = String((data as Row).id);

  const emailed = await notifyOffer(db, id);
  return { ok: true, value: { id, has_account: hasAccount, emailed, mail_configured: mailConfigured() } };
}

/** Emails the person an offer is for, once. True when the email went. */
export async function notifyOffer(db: SupabaseClient, offerId: string): Promise<boolean> {
  if (!mailConfigured()) return false;
  const { data } = await db.from('workout_program_offers').select('*').eq('id', offerId).maybeSingle();
  if (!data) return false;
  const offer = data as Row;
  if (offer.emailed_at) return false;
  const ids = [str(offer.from_user_id), str(offer.to_user_id)].filter((v): v is string => !!v);
  const names = await people(db, ids);
  const sender = names.get(String(offer.from_user_id));
  const recipient = offer.to_user_id ? names.get(String(offer.to_user_id)) : undefined;
  const to = recipient?.email ?? str(offer.to_email);
  if (!to) return false;
  const kind: SendKind = offer.kind === 'workout' || offer.kind === 'collection' ? offer.kind : 'program';
  const mail = noticeEmail({
    kind,
    name: String(offer.program_name),
    senderName: sender?.name ?? 'A CentenarianOS member',
    message: str(offer.message),
    to,
    hasAccount: !!offer.to_user_id,
    baseUrl: baseUrl(),
  });
  const sent = await sendMail({ to, ...mail });
  if (!sent.ok) {
    console.error('[send-copy] notice email not sent', { offer: offerId, detail: sent.detail });
    return false;
  }
  await db.from('workout_program_offers').update({ emailed_at: new Date().toISOString() }).eq('id', offerId);
  return true;
}

/**
 * Copies sent to the user's email before they had an account become theirs,
 * once their email is confirmed. Run before listing what was sent to them.
 */
export async function claimOffersByEmail(db: SupabaseClient, userId: string): Promise<void> {
  const { data } = await db.auth.admin.getUserById(userId).catch(() => ({ data: null }));
  const user = data?.user;
  if (!user?.email || !user.email_confirmed_at) return;
  // Copies (migration 243), and shares and Trainee invites (migration 244, plan 79).
  await claimByEmail(db, userId, user.email);
}

export interface SentView {
  id: string;
  kind: SendKind;
  name: string;
  status: 'pending' | 'accepted' | 'declined';
  /** The person's name, or the email when no account uses it yet. */
  to: string;
  has_account: boolean;
  emailed: boolean;
  created_at: string;
}

/** What the user sent, newest first. */
export async function listSent(db: SupabaseClient, senderId: string): Promise<Outcome<{ ready: boolean; sent: SentView[] }>> {
  const { data, error } = await db
    .from('workout_program_offers')
    .select('id, kind, program_name, status, to_user_id, to_email, emailed_at, created_at')
    .eq('from_user_id', senderId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) return (await sendReady(db)) ? fail(500, 'Could not load what you sent') : { ok: true, value: { ready: false, sent: [] } };
  const rows = (data ?? []) as Row[];
  const names = await people(db, rows.map((r) => str(r.to_user_id)).filter((v): v is string => !!v));
  return {
    ok: true,
    value: {
      ready: true,
      sent: rows.map((r) => {
        const kind: SendKind = r.kind === 'workout' || r.kind === 'collection' ? r.kind : 'program';
        const person = r.to_user_id ? names.get(String(r.to_user_id)) : undefined;
        return {
          id: String(r.id),
          kind,
          name: String(r.program_name),
          status: r.status === 'accepted' || r.status === 'declined' ? r.status : 'pending',
          to: person?.name ?? str(r.to_email) ?? 'Someone',
          has_account: !!r.to_user_id,
          emailed: !!r.emailed_at,
          created_at: String(r.created_at),
        };
      }),
    },
  };
}

/** The sender takes back a copy nobody has accepted or declined yet. */
export async function cancelSent(db: SupabaseClient, senderId: string, offerId: string): Promise<Outcome<{ cancelled: true }>> {
  if (!isUuid(offerId)) return fail(404, 'That was not found.');
  const { data, error } = await db
    .from('workout_program_offers')
    .delete()
    .eq('id', offerId)
    .eq('from_user_id', senderId)
    .eq('status', 'pending')
    .select('id');
  if (error) return fail(500, 'Could not take it back');
  if (!data || data.length === 0) return fail(409, `It was already accepted or declined, so it cannot be taken back.`);
  return { ok: true, value: { cancelled: true } };
}

