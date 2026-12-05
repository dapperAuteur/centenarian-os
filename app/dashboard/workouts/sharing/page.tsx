'use client';

// app/dashboard/workouts/sharing/page.tsx
// Share your training (plan 77): who can see your workouts and programs, as a
// Viewer or a Trainer; Trainee invites, for someone you coach (plan 79); what
// was sent to you (plan 78) and what your trainers noted and changed; and the
// copies you sent, with Take back. Anyone added is emailed (plan 79), and an
// email with no account yet waits until they sign up with it.
// Metrics, food and sleep are never shared here.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Inbox, Send, UserPlus } from 'lucide-react';
import { todayLocal } from '@/lib/dates/local';
import { useTrackPageView } from '@/lib/hooks/useTrackPageView';
import BulkConfirmDialog from '@/components/ui/BulkConfirmDialog';
import { ADD_HINTS, ADD_LABELS, ROLE_LABELS, formatDay, type AddChoice, type ShareRole } from '@/components/workouts/sharing/labels';
import ReceivedOffers from '@/components/workouts/sharing/ReceivedOffers';
import TraineeInvites from '@/components/workouts/sharing/TraineeInvites';
import type { AddResult, ShareView, TraineeInviteView, TrainerInbox } from '@/lib/workouts/sharing-server';
import type { SentView } from '@/lib/workouts/send-copy-server';

const LABEL = 'block text-xs font-medium text-gray-700 mb-1';
const INPUT = 'w-full min-h-11 px-3 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500';
const CARD = 'bg-white border border-gray-200 rounded-2xl p-4 sm:p-6 space-y-4';

const errorOf = async (res: Response, fallback: string) => {
  const data = await res.json().catch(() => null);
  return typeof data?.error === 'string' ? data.error : fallback;
};

export default function WorkoutSharingPage() {
  useTrackPageView('workouts', '/dashboard/workouts/sharing');
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [shares, setShares] = useState<ShareView[]>([]);
  const [inbox, setInbox] = useState<TrainerInbox | null>(null);

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AddChoice>('trainer');
  const [traineeInvites, setTraineeInvites] = useState<TraineeInviteView[]>([]);
  const [cancelling, setCancelling] = useState<TraineeInviteView | null>(null);
  const [fromToday, setFromToday] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');
  const [message, setMessage] = useState('');
  const [removing, setRemoving] = useState<ShareView | null>(null);
  const [sent, setSent] = useState<SentView[]>([]);
  const [sentReady, setSentReady] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, i, o] = await Promise.all([fetch('/api/workouts/sharing'), fetch('/api/workouts/inbox'), fetch('/api/workouts/send')]);
      if (!s.ok) {
        setLoadError(await errorOf(s, 'This page could not be loaded.'));
        return;
      }
      const sd = await s.json();
      setReady(sd.ready !== false);
      setShares(sd.shares ?? []);
      setTraineeInvites(sd.trainee_invites ?? []);
      if (i.ok) setInbox(await i.json());
      if (o.ok) {
        const od = await o.json();
        setSentReady(od.ready !== false);
        setSent(od.sent ?? []);
      }
    } catch {
      setLoadError('This page could not be loaded. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdding(true);
    setAddError('');
    setMessage('');
    try {
      const res = await fetch('/api/workouts/sharing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, role, from_today: role !== 'trainee' && fromToday, today: todayLocal() }),
      });
      if (!res.ok) {
        setAddError(await errorOf(res, 'They were not added. Try again.'));
        return;
      }
      const data = (await res.json().catch(() => null)) as AddResult | null;
      const first =
        role === 'trainee'
          ? data?.has_account === false
            ? 'Invited as your Trainee. No account uses that email yet: the invite waits until they sign up with it, then they accept it under "Shared with you".'
            : 'Invited as your Trainee. Once they accept under "Shared with you", their training shows in your list there.'
          : data?.has_account === false
            ? `Added as ${ROLE_LABELS[role]}. No account uses that email yet: they see your training once they sign up with it (a free account is enough).`
            : `Added as ${ROLE_LABELS[role]}. They find your training under "Shared with you".`;
      const second = data?.emailed
        ? 'They were emailed.'
        : data?.mail_configured
          ? 'The email to them did not go out, so tell them yourself.'
          : 'Emails are not switched on yet, so tell them yourself.';
      setMessage(`${first} ${second}`);
      setEmail('');
      setFromToday(false);
      await load();
    } catch {
      setAddError('They were not added. Check your connection and try again.');
    } finally {
      setAdding(false);
    }
  };

  const changeRole = async (share: ShareView, next: ShareRole) => {
    setMessage('');
    const res = await fetch(`/api/workouts/sharing/${share.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: next }),
    }).catch(() => null);
    if (!res?.ok) {
      setMessage(res ? await errorOf(res, 'The role was not changed.') : 'The role was not changed. Check your connection.');
      return;
    }
    setMessage(`${share.member.name} is now a ${ROLE_LABELS[next]}.`);
    await load();
  };

  const remove = async () => {
    const share = removing;
    setRemoving(null);
    if (!share) return;
    const res = await fetch(`/api/workouts/sharing/${share.id}`, { method: 'DELETE' }).catch(() => null);
    if (!res?.ok) {
      setMessage(res ? await errorOf(res, 'They were not removed.') : 'They were not removed. Check your connection.');
      return;
    }
    setMessage(`${share.member.name} can no longer see your training.`);
    await load();
  };

  const cancelInvite = async () => {
    const invite = cancelling;
    setCancelling(null);
    if (!invite) return;
    const res = await fetch(`/api/workouts/sharing/${invite.id}`, { method: 'DELETE' }).catch(() => null);
    setMessage(res?.ok ? `Took back the invite to ${invite.trainee.name}.` : res ? await errorOf(res, 'The invite was not taken back.') : 'The invite was not taken back. Check your connection.');
    await load();
  };

  const takeBack = async (item: SentView) => {
    setMessage('');
    const res = await fetch(`/api/workouts/send/${item.id}`, { method: 'DELETE' }).catch(() => null);
    setMessage(res?.ok ? `Took back ${item.name}.` : res ? await errorOf(res, 'It was not taken back.') : 'It was not taken back. Check your connection.');
    await load();
  };

  const markSeen = async () => {
    const res = await fetch('/api/workouts/inbox', { method: 'POST' }).catch(() => null);
    if (res?.ok) await load();
  };

  if (loading) return <p role="status" className="max-w-3xl mx-auto px-4 py-16 text-center text-gray-600">Loading...</p>;

  const pending = inbox?.offers.filter((o) => o.status === 'pending') ?? [];
  const decided = inbox?.offers.filter((o) => o.status !== 'pending') ?? [];
  const unseenNotes = inbox?.notes.filter((n) => !n.seen_at).length ?? 0;
  const unseenChanges = inbox?.changes.filter((c) => !c.seen_at).length ?? 0;

  return (
    <div className="max-w-3xl mx-auto px-4 pt-8 pb-24 space-y-6">
      <div className="flex items-start gap-2">
        <Link href="/dashboard/workouts" aria-label="Back to workouts" className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </Link>
        <div>
          <p className="text-xs font-medium text-fuchsia-700">Workouts</p>
          <h1 className="text-2xl font-bold text-gray-900 leading-tight">Share your training</h1>
          <p className="text-sm text-gray-600 mt-1">
            Let a trainer, coach or friend see your workouts and programs. Your health metrics, food and sleep stay private.
          </p>
        </div>
      </div>

      {loadError && <p role="alert" className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{loadError}</p>}
      {!ready && (
        <p role="status" className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
          Sharing is not switched on yet: its database update (migration 242) has not been applied.
        </p>
      )}
      {message && <p role="status" className="text-sm text-gray-800 bg-sky-50 border border-sky-200 rounded-xl px-3 py-2">{message}</p>}

      {ready && (
        <section aria-labelledby="from-trainers-heading" id="from-trainers" className={CARD}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="from-trainers-heading" className="text-base font-semibold text-gray-900 flex items-center gap-2">
              <Inbox className="w-4 h-4 text-fuchsia-700" aria-hidden="true" /> Sent to you
            </h2>
            {unseenNotes + unseenChanges > 0 && (
              <button type="button" onClick={markSeen} className="min-h-11 px-3 rounded-lg text-sm font-medium text-sky-700 hover:bg-sky-50">
                Mark all as read
              </button>
            )}
          </div>
          {inbox && inbox.offers.length === 0 && inbox.notes.length === 0 && inbox.changes.length === 0 && (inbox.invites ?? []).length === 0 && (
            <p className="text-sm text-gray-600">
              Nothing yet. Workouts and programs people send you, invites from someone who wants to coach you, and notes and changes from a
              Trainer show up here.
            </p>
          )}

          <TraineeInvites invites={inbox?.invites ?? []} onChanged={load} />
          <ReceivedOffers offers={pending} onChanged={load} />

          {inbox && inbox.notes.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-gray-900">Notes</h3>
              <ul className="space-y-2">
                {inbox.notes.map((n) => (
                  <li key={n.id} className="border border-gray-200 rounded-xl p-3 space-y-1">
                    <p className="text-xs text-gray-600">
                      {!n.seen_at && <span className="mr-1.5 rounded-full bg-fuchsia-100 px-2 py-0.5 font-semibold text-fuchsia-800">New</span>}
                      {n.trainer.name}, {formatDay(n.created_at)}
                      {n.about ? `, about ${n.about}` : ''}
                      {n.exercise_name ? `: ${n.exercise_name}` : ''}
                    </p>
                    <p className="text-sm text-gray-900 whitespace-pre-line">{n.body}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {inbox && (inbox.changes.length > 0 || decided.length > 0) && (
            <details className="rounded-xl bg-gray-50 px-3">
              <summary className="min-h-11 flex items-center cursor-pointer text-sm font-semibold text-gray-900">
                Earlier: what your trainers changed and what you accepted {unseenChanges > 0 ? `(${unseenChanges} new)` : ''}
              </summary>
              <ul className="space-y-2 pb-3">
                {inbox.changes.map((c) => (
                  <li key={c.id} className="text-sm text-gray-800">
                    <span className="text-xs text-gray-600">{formatDay(c.created_at)}, {c.trainer?.name ?? 'A former trainer'}: </span>
                    {c.summary}
                    {c.program_id && (
                      <>
                        {' '}
                        <Link href={`/dashboard/workouts/programs/${c.program_id}`} className="font-medium text-sky-700 hover:underline">Open the program</Link>
                      </>
                    )}
                  </li>
                ))}
                {decided.map((o) => (
                  <li key={o.id} className="text-sm text-gray-800">
                    <span className="text-xs text-gray-600">{formatDay(o.created_at)}, {o.from.name}: </span>
                    {o.program_name}, {o.status === 'accepted' ? 'accepted' : 'declined'}.
                    {o.program_id && (
                      <>
                        {' '}
                        <Link href={`/dashboard/workouts/programs/${o.program_id}`} className="font-medium text-sky-700 hover:underline">Open your copy</Link>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {ready && (
        <section aria-labelledby="share-add" className={CARD}>
          <h2 id="share-add" className="text-base font-semibold text-gray-900">Add someone</h2>
          <form onSubmit={add} className="space-y-4">
            <div>
              <label htmlFor="share-email" className={LABEL}>Their email</label>
              <input
                id="share-email"
                type="email"
                inputMode="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                aria-describedby="share-email-hint"
                placeholder="name@example.com"
                className={INPUT}
              />
              <p id="share-email-hint" className="text-xs text-gray-600 mt-1">
                Anyone, with or without a CentenarianOS account. They get an email; without an account, it invites them to sign up free.
              </p>
            </div>
            <fieldset>
              <legend className={LABEL}>Who they are to you</legend>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(['trainer', 'viewer', 'trainee'] as const).map((r) => (
                  <label
                    key={r}
                    htmlFor={`share-role-${r}`}
                    className={`min-h-11 flex gap-3 rounded-xl border p-3 cursor-pointer ${role === r ? 'border-sky-500 bg-sky-50' : 'border-gray-200 bg-white'}`}
                  >
                    <input
                      id={`share-role-${r}`}
                      type="radio"
                      name="share-role"
                      value={r}
                      checked={role === r}
                      onChange={() => setRole(r)}
                      className="mt-0.5 w-5 h-5 text-sky-600 focus:ring-sky-500"
                    />
                    <span>
                      <span className="block text-sm font-semibold text-gray-900">{ADD_LABELS[r]}</span>
                      <span className="block text-xs text-gray-600">{ADD_HINTS[r]}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            {role !== 'trainee' && (
            <label htmlFor="share-from-today" className="min-h-11 flex items-center gap-3 text-sm text-gray-900 cursor-pointer">
              <input
                id="share-from-today"
                type="checkbox"
                checked={fromToday}
                onChange={(e) => setFromToday(e.target.checked)}
                className="w-5 h-5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
              />
              Only from today: they do not see workouts before today
            </label>
            )}
            {addError && <p role="alert" className="text-sm text-red-700">{addError}</p>}
            <button
              type="submit"
              disabled={adding || !email.trim()}
              className="w-full sm:w-auto min-h-11 px-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700 disabled:opacity-50"
            >
              <UserPlus className="w-4 h-4" aria-hidden="true" /> {adding ? 'Adding...' : role === 'trainee' ? 'Invite' : 'Add'}
            </button>
          </form>
        </section>
      )}

      {ready && traineeInvites.length > 0 && (
        <section aria-labelledby="share-trainees" className={CARD}>
          <h2 id="share-trainees" className="text-base font-semibold text-gray-900">Trainees you invited</h2>
          <p className="text-sm text-gray-600">Once they accept, their training shows under Shared with you.</p>
          <ul className="divide-y divide-gray-100">
            {traineeInvites.map((t) => (
              <li key={t.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="sm:mr-auto min-w-0">
                  <p className="text-sm font-semibold text-gray-900 truncate">{t.trainee.name}</p>
                  <p className="text-xs text-gray-600">
                    {formatDay(t.created_at)} · {t.has_account ? 'Waiting for them to accept' : 'Waiting for them to sign up'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCancelling(t)}
                  className="min-h-11 px-3 rounded-lg border border-gray-300 text-sm font-medium text-gray-800 hover:bg-gray-50"
                >
                  Take back
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {sentReady && sent.length > 0 && (
        <section aria-labelledby="share-sent" className={CARD}>
          <h2 id="share-sent" className="text-base font-semibold text-gray-900 flex items-center gap-2">
            <Send className="w-4 h-4 text-sky-700" aria-hidden="true" /> What you sent
          </h2>
          <p className="text-sm text-gray-600">Copies you sent with Send a copy. Take one back until it is accepted or declined.</p>
          <ul className="divide-y divide-gray-100">
            {sent.map((item) => (
              <li key={item.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="sm:mr-auto min-w-0">
                  <p className="text-sm font-semibold text-gray-900 truncate">{item.name}</p>
                  <p className="text-xs text-gray-600">
                    To {item.to}, {formatDay(item.created_at)} ·{' '}
                    {item.status === 'accepted' ? 'Accepted' : item.status === 'declined' ? 'Declined' : item.has_account ? 'Waiting for them to accept' : 'Waiting for them to sign up'}
                    {item.emailed ? ' · Emailed' : ''}
                  </p>
                </div>
                {item.status === 'pending' && (
                  <button
                    type="button"
                    onClick={() => takeBack(item)}
                    className="min-h-11 px-3 rounded-lg border border-gray-300 text-sm font-medium text-gray-800 hover:bg-gray-50"
                  >
                    Take back
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {ready && (
        <section aria-labelledby="share-list" className={CARD}>
          <h2 id="share-list" className="text-base font-semibold text-gray-900">Who can see your training</h2>
          {shares.length === 0 ? (
            <p className="text-sm text-gray-600">No one yet.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {shares.map((s) => (
                <li key={s.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="sm:mr-auto min-w-0">
                    <p className="text-sm font-semibold text-gray-900 truncate">{s.member.name}</p>
                    <p className="text-xs text-gray-600 truncate">
                      {s.waiting_signup ? 'Waiting for them to sign up. ' : ''}
                      {s.member.email && s.member.email !== s.member.name ? `${s.member.email}. ` : ''}
                      {s.visible_from ? `Sees workouts from ${formatDay(s.visible_from)} on.` : 'Sees all your history.'}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <label htmlFor={`share-role-of-${s.id}`} className="sr-only">Role of {s.member.name}</label>
                    <select
                      id={`share-role-of-${s.id}`}
                      value={s.role}
                      onChange={(e) => changeRole(s, e.target.value as ShareRole)}
                      className="min-h-11 border border-gray-300 rounded-lg px-3 text-sm bg-white"
                    >
                      <option value="trainer">Trainer</option>
                      <option value="viewer">Viewer</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setRemoving(s)}
                      className="min-h-11 px-3 rounded-lg border border-red-200 text-sm font-medium text-red-700 hover:bg-red-50"
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <BulkConfirmDialog
        isOpen={cancelling !== null}
        title={`Take back the invite to ${cancelling?.trainee.name ?? ''}?`}
        confirmLabel="Take back"
        onConfirm={cancelInvite}
        onCancel={() => setCancelling(null)}
      >
        <p className="text-sm text-gray-700">The invite is removed. Nothing was shared yet. You can invite them again later.</p>
      </BulkConfirmDialog>

      <BulkConfirmDialog
        isOpen={removing !== null}
        title={`Remove ${removing?.member.name ?? ''}?`}
        confirmLabel="Remove"
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      >
        <p className="text-sm text-gray-700">
          They stop seeing your workouts and programs right away. You keep every program and workout, including any a trainer
          sent or changed.
        </p>
      </BulkConfirmDialog>
    </div>
  );
}
