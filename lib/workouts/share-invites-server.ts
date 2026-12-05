// lib/workouts/share-invites-server.ts
// Invites for workout sharing (plan 79; migration 244): the email someone gets
// when they are added under Share training, shares waiting for an email that
// has no account yet, Trainee invites that wait to be accepted, and whether an
// account is "coached" (free use of Workouts and Exercises).
//
// Kept apart from sharing-server.ts so /api/auth/me and the dashboard index can
// use it without loading the trainer side.

import type { SupabaseClient } from '@supabase/supabase-js';
import { mailConfigured, sendMail } from '@/lib/email/send-mail';
import { people } from './people-server';
import { freeHome, isCoached, shareEmail, type AddChoice } from './sharing-rules';

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : null);

export const INVITES_NOT_READY =
  'Inviting someone without an account, and Trainee invites, are not switched on yet: their database update (migration 244) has not been applied. Try again once it is.';

/** True once migration 244 is applied. */
export async function invitesReady(db: SupabaseClient): Promise<boolean> {
  const { error } = await db.from('workout_shares').select('status').limit(1);
  return !error;
}

/** The app's address for links in emails. Fallback when NEXT_PUBLIC_BASE_URL is not set. */
const baseUrl = () => process.env.NEXT_PUBLIC_BASE_URL || 'https://www.centenarianos.com';

/** A share row's status: 'active' before migration 244 (no column), as every share was then. */
export const shareStatus = (row: Row): 'active' | 'pending' => (row.status === 'pending' ? 'pending' : 'active');

/**
 * Emails the person a share or a Trainee invite is for. Returns true when the
 * email went out. Marks emailed_at when the column exists (migration 244).
 */
export async function notifyShare(
  db: SupabaseClient,
  input: { shareId: string; choice: AddChoice; senderId: string; recipientId: string | null; recipientEmail: string | null },
): Promise<boolean> {
  if (!mailConfigured()) return false;
  const names = await people(db, [input.senderId, ...(input.recipientId ? [input.recipientId] : [])]);
  const to = (input.recipientId ? names.get(input.recipientId)?.email : null) ?? input.recipientEmail;
  if (!to) return false;
  const mail = shareEmail({
    choice: input.choice,
    senderName: names.get(input.senderId)?.name ?? 'A CentenarianOS member',
    to,
    hasAccount: !!input.recipientId,
    baseUrl: baseUrl(),
  });
  const sent = await sendMail({ to, ...mail });
  if (!sent.ok) {
    console.error('[share-invites] email not sent', { share: input.shareId, detail: sent.detail });
    return false;
  }
  // No column before migration 244: the update fails quietly.
  await db.from('workout_shares').update({ emailed_at: new Date().toISOString() }).eq('id', input.shareId);
  return true;
}

/**
 * Gives a newly confirmed email what was waiting for it: copies sent to it
 * (migration 243) and shares and Trainee invites to it (migration 244). Only
 * call with an email the account has confirmed.
 */
export async function claimByEmail(db: SupabaseClient, userId: string, confirmedEmail: string): Promise<void> {
  const email = confirmedEmail.trim().toLowerCase();
  if (!email) return;
  await db.from('workout_program_offers').update({ to_user_id: userId }).is('to_user_id', null).eq('to_email', email);
  if (!(await invitesReady(db))) return;
  const [asMember, asOwner] = await Promise.all([
    db.from('workout_shares').select('id, owner_id').is('member_id', null).eq('member_email', email),
    db.from('workout_shares').select('id, member_id').is('owner_id', null).eq('owner_email', email),
  ]);
  // One row at a time: a row that would duplicate a share they already have, or
  // share with themselves, is removed instead of blocking the rest.
  for (const row of (asMember.data ?? []) as Row[]) {
    const self = row.owner_id === userId;
    const { error } = self ? { error: true } : await db.from('workout_shares').update({ member_id: userId, member_email: null }).eq('id', String(row.id));
    if (error) await db.from('workout_shares').delete().eq('id', String(row.id));
  }
  for (const row of (asOwner.data ?? []) as Row[]) {
    const self = row.member_id === userId;
    const { error } = self ? { error: true } : await db.from('workout_shares').update({ owner_id: userId, owner_email: null }).eq('id', String(row.id));
    if (error) await db.from('workout_shares').delete().eq('id', String(row.id));
  }
}

export interface CoachedStatus {
  /** Accepted a copy from someone, or has an active Trainer: Workouts and Exercises are free. */
  coached: boolean;
  /** Copies and Trainee invites waiting for an answer. */
  waiting: number;
}

/** Whether the account is coached, and how much waits for it under Shared with you. Tolerates missing migrations. */
export async function coachedStatus(db: SupabaseClient, userId: string): Promise<CoachedStatus> {
  const [accepted, waitingOffers, trainers] = await Promise.all([
    db.from('workout_program_offers').select('id', { count: 'exact', head: true }).eq('to_user_id', userId).eq('status', 'accepted'),
    db.from('workout_program_offers').select('id', { count: 'exact', head: true }).eq('to_user_id', userId).eq('status', 'pending'),
    // '*' so status (migration 244) comes along once it exists.
    db.from('workout_shares').select('*').eq('owner_id', userId).limit(50),
  ]);
  const rows = (trainers.data ?? []) as Row[];
  const activeTrainers = rows.filter((r) => r.role === 'trainer' && shareStatus(r) === 'active').length;
  const pendingInvites = rows.filter((r) => shareStatus(r) === 'pending').length;
  return {
    coached: isCoached({ acceptedCopies: accepted.count ?? 0, activeTrainers }),
    waiting: (waitingOffers.count ?? 0) + pendingInvites,
  };
}

/** The landing page for an account without a paid plan (plan 79): Workouts when coached, else what waits for it, else the blog. */
export async function freeHomeFor(db: SupabaseClient, userId: string): Promise<string> {
  return freeHome(await coachedStatus(db, userId));
}

export interface InviteView {
  id: string;
  /** The person who wants to coach you. */
  from: { id: string; name: string; email: string | null };
  created_at: string;
}

/** Trainee invites waiting for this account's answer. */
export async function incomingInvites(db: SupabaseClient, ownerId: string): Promise<InviteView[]> {
  const { data, error } = await db.from('workout_shares').select('*').eq('owner_id', ownerId).eq('status', 'pending').order('created_at', { ascending: false });
  if (error) return [];
  const rows = (data ?? []) as Row[];
  const names = await people(db, rows.map((r) => String(r.member_id)));
  return rows
    .filter((r) => str(r.member_id))
    .map((r) => ({
      id: String(r.id),
      from: names.get(String(r.member_id)) ?? { id: String(r.member_id), name: 'A CentenarianOS member', email: null },
      created_at: String(r.created_at),
    }));
}
