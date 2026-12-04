'use client';

// app/dashboard/shared-training/[ownerId]/page.tsx
// One client's training as shared with you (plan 77): their programs and
// recent workouts. A Trainer also leaves notes, sends one of their own programs,
// and edits the client's programs. Read only for a Viewer.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle2, ChevronRight, CircleDot, Pencil, Send, Trash2 } from 'lucide-react';
import { useTrackPageView } from '@/lib/hooks/useTrackPageView';
import BulkConfirmDialog from '@/components/ui/BulkConfirmDialog';
import TrainerNoteForm from '@/components/workouts/sharing/TrainerNoteForm';
import { ROLE_LABELS, formatDay } from '@/components/workouts/sharing/labels';
import type { ClientOverview } from '@/lib/workouts/sharing-server';
import type { ProgramView } from '@/lib/workouts/program-server';

const CARD = 'bg-white border border-gray-200 rounded-2xl p-4 sm:p-6 space-y-4';
const INPUT = 'w-full min-h-11 px-3 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500';

const errorOf = async (res: Response, fallback: string) => {
  const data = await res.json().catch(() => null);
  return typeof data?.error === 'string' ? data.error : fallback;
};

export default function SharedClientPage() {
  const { ownerId } = useParams<{ ownerId: string }>();
  const router = useRouter();
  useTrackPageView('workouts', '/dashboard/shared-training/client');
  const [data, setData] = useState<ClientOverview | null>(null);
  const [error, setError] = useState('');
  const [myPrograms, setMyPrograms] = useState<ProgramView[]>([]);
  const [sendId, setSendId] = useState('');
  const [sending, setSending] = useState(false);
  const [sendMessage, setSendMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [leaving, setLeaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/workouts/clients/${ownerId}`);
      if (!res.ok) {
        setError(await errorOf(res, 'This page could not be loaded.'));
        return;
      }
      const overview = (await res.json()) as ClientOverview;
      setData(overview);
      if (overview.role === 'trainer') {
        const mine = await fetch('/api/workouts/programs').then((r) => (r.ok ? r.json() : null)).catch(() => null);
        setMyPrograms(((mine?.programs ?? []) as ProgramView[]));
      }
    } catch {
      setError('This page could not be loaded. Check your connection and try again.');
    }
  }, [ownerId]);

  useEffect(() => { void load(); }, [load]);

  const send = async () => {
    if (!sendId) return;
    setSending(true);
    setSendMessage(null);
    try {
      const res = await fetch(`/api/workouts/clients/${ownerId}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ program_id: sendId }),
      });
      if (!res.ok) {
        setSendMessage({ text: await errorOf(res, 'The program was not sent. Try again.'), error: true });
        return;
      }
      setSendMessage({ text: `Sent. ${data?.client.name ?? 'Your client'} accepts it on their Share your training page.`, error: false });
      setSendId('');
    } catch {
      setSendMessage({ text: 'The program was not sent. Check your connection and try again.', error: true });
    } finally {
      setSending(false);
    }
  };

  const deleteNote = async (noteId: string) => {
    const res = await fetch(`/api/workouts/clients/${ownerId}/notes/${noteId}`, { method: 'DELETE' }).catch(() => null);
    if (res?.ok) await load();
  };

  const stopSeeing = async () => {
    setLeaving(false);
    if (!data) return;
    const res = await fetch(`/api/workouts/sharing/${data.share_id}`, { method: 'DELETE' }).catch(() => null);
    if (res?.ok) router.push('/dashboard/shared-training');
    else setError(res ? await errorOf(res, 'That did not work.') : 'That did not work. Check your connection.');
  };

  if (error && !data) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <p role="alert" className="text-gray-900">{error}</p>
        <Link href="/dashboard/shared-training" className="min-h-11 inline-flex items-center px-4 rounded-lg border border-gray-300 text-sm font-semibold text-gray-800 hover:bg-gray-50">Back to Shared with you</Link>
      </div>
    );
  }
  if (!data) return <p role="status" className="max-w-3xl mx-auto px-4 py-16 text-center text-gray-600">Loading...</p>;

  const trainer = data.role === 'trainer';
  const name = data.client.name;
  const ownPrograms = myPrograms.filter((p) => p.ownership === 'own');
  const workoutOptions = data.workouts.slice(0, 15).map((w) => ({ id: w.id, label: `${w.name}, ${formatDay(w.date)}` }));

  return (
    <div className="max-w-3xl mx-auto px-4 pt-8 pb-24 space-y-6">
      <div className="flex items-start gap-2">
        <Link href="/dashboard/shared-training" aria-label="Back to Shared with you" className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </Link>
        <div className="min-w-0">
          <p className="text-xs font-medium text-fuchsia-700">Shared with you · You are their {ROLE_LABELS[data.role]}</p>
          <h1 className="text-2xl font-bold text-gray-900 leading-tight truncate">{name}</h1>
          <p className="text-sm text-gray-600 mt-1">
            {data.visible_from ? `${name} shares workouts from ${formatDay(data.visible_from)} on.` : `${name} shares all their workout history.`}
            {trainer ? '' : ' As a Viewer you can look but not change anything.'}
          </p>
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

      <section aria-labelledby="client-programs" className={CARD}>
        <h2 id="client-programs" className="text-base font-semibold text-gray-900">Programs</h2>
        {data.programs.length === 0 && <p className="text-sm text-gray-600">{name} has no programs.</p>}
        <ul className="space-y-3">
          {data.programs.map((p) => {
            const next = p.days.find((d) => d.id === p.next_day_id);
            return (
              <li key={p.id} className="border border-gray-200 rounded-xl p-3 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-start gap-2">
                  <div className="sm:mr-auto min-w-0">
                    <p className="font-semibold text-gray-900">{p.name}</p>
                    <p className="text-xs text-gray-600">
                      {p.done} of {p.days.length} days done
                      {p.paused_at ? ' · Paused' : ''}
                      {next ? ` · Next: week ${next.week_number}, day ${next.day_number}${next.label || next.template_name ? ` (${next.label || next.template_name})` : ''}` : ''}
                    </p>
                  </div>
                  {trainer && (
                    <Link
                      href={`/dashboard/shared-training/${ownerId}/programs/${p.id}/edit?name=${encodeURIComponent(name)}`}
                      className="min-h-11 px-3 inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-300 text-sm font-medium text-gray-800 hover:bg-gray-50"
                    >
                      <Pencil className="w-4 h-4" aria-hidden="true" /> Edit schedule
                    </Link>
                  )}
                </div>
                <details className="rounded-lg bg-gray-50 px-3">
                  <summary className="min-h-11 flex items-center cursor-pointer text-sm font-medium text-gray-900">Every day</summary>
                  <ol className="pb-3 space-y-1">
                    {p.days.map((d) => (
                      <li key={d.id} className="flex items-center gap-2 text-sm text-gray-800">
                        {d.status === 'done' ? (
                          <CheckCircle2 className="w-4 h-4 text-lime-700 shrink-0" aria-label="Done" />
                        ) : d.status === 'in_progress' ? (
                          <CircleDot className="w-4 h-4 text-amber-600 shrink-0" aria-label="Started" />
                        ) : (
                          <span className="w-4 h-4 rounded-full border border-gray-300 shrink-0" aria-label="Not done" />
                        )}
                        <span className="min-w-0 truncate">
                          Week {d.week_number}, day {d.day_number}: {d.label || d.template_name || 'Not set'}
                        </span>
                        {d.log_id && (
                          <Link href={`/dashboard/shared-training/${ownerId}/sessions/${d.log_id}`} className="ml-auto shrink-0 min-h-11 inline-flex items-center text-xs font-medium text-sky-700 hover:underline">
                            {formatDay(d.log_date)}
                          </Link>
                        )}
                      </li>
                    ))}
                  </ol>
                </details>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="client-workouts" className={CARD}>
        <h2 id="client-workouts" className="text-base font-semibold text-gray-900">Recent workouts</h2>
        {data.workouts.length === 0 ? (
          <p className="text-sm text-gray-600">No workouts to show yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {data.workouts.map((w) => (
              <li key={w.id}>
                <Link href={`/dashboard/shared-training/${ownerId}/sessions/${w.id}`} className="min-h-11 py-2 flex items-center gap-3 hover:bg-gray-50 rounded-lg px-1">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-gray-900 truncate">{w.name}</span>
                    <span className="block text-xs text-gray-600">
                      {formatDay(w.date)}
                      {w.duration_min ? ` · ${w.duration_min} min` : ''}
                      {w.finished ? '' : ' · Not finished'}
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {trainer && (
        <section aria-labelledby="client-note" className={CARD}>
          <h2 id="client-note" className="text-base font-semibold text-gray-900">Leave {name} a note</h2>
          <p className="text-sm text-gray-600">{name} sees it on their Workouts page. Notes only; there is no chat.</p>
          <TrainerNoteForm ownerId={ownerId} clientName={name} workouts={workoutOptions} onSaved={load} />
          {data.notes.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-gray-900">Your notes</h3>
              <ul className="space-y-2">
                {data.notes.map((n) => (
                  <li key={n.id} className="border border-gray-200 rounded-xl p-3 flex gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs text-gray-600">
                        {formatDay(n.created_at)}
                        {n.about ? `, about ${n.about}` : ''}
                        {n.exercise_name ? `: ${n.exercise_name}` : ''}
                        {n.seen_at ? ' · Read' : ' · Not read yet'}
                      </p>
                      <p className="text-sm text-gray-900 whitespace-pre-line">{n.body}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteNote(n.id)}
                      aria-label="Delete this note"
                      className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-gray-500 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {trainer && (
        <section aria-labelledby="client-send" className={CARD}>
          <h2 id="client-send" className="text-base font-semibold text-gray-900">Send {name} a program</h2>
          <p className="text-sm text-gray-600">
            {name} gets their own copy when they accept it. Only a program you own or wrote can be sent; one you bought or
            copied cannot, so {name} imports their own copy of it.
          </p>
          {ownPrograms.length === 0 ? (
            <p className="text-sm text-gray-700 bg-gray-50 rounded-lg px-3 py-2">
              None of your programs is marked as your own. Open one of your programs, choose Edit, and tick &quot;I own this
              program or wrote it&quot; if that is true.
            </p>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
              <div className="flex-1">
                <label htmlFor="send-program" className="block text-xs font-medium text-gray-700 mb-1">Your program</label>
                <select id="send-program" value={sendId} onChange={(e) => setSendId(e.target.value)} className={INPUT}>
                  <option value="">Choose a program</option>
                  {ownPrograms.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <button
                type="button"
                onClick={send}
                disabled={!sendId || sending}
                className="min-h-11 px-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700 disabled:opacity-50"
              >
                <Send className="w-4 h-4" aria-hidden="true" /> {sending ? 'Sending...' : 'Send'}
              </button>
            </div>
          )}
          {sendMessage && (
            <p role={sendMessage.error ? 'alert' : 'status'} className={`text-sm ${sendMessage.error ? 'text-red-700' : 'text-gray-700'}`}>
              {sendMessage.text}
            </p>
          )}
        </section>
      )}

      <div className="text-center">
        <button type="button" onClick={() => setLeaving(true)} className="min-h-11 px-4 rounded-lg text-sm font-medium text-red-700 hover:bg-red-50">
          Stop seeing {name}&apos;s training
        </button>
      </div>

      <BulkConfirmDialog
        isOpen={leaving}
        title={`Stop seeing ${name}'s training?`}
        confirmLabel="Stop seeing it"
        onConfirm={stopSeeing}
        onCancel={() => setLeaving(false)}
      >
        <p className="text-sm text-gray-700">
          {name} keeps everything. To see it again, {name} has to add you again.
        </p>
      </BulkConfirmDialog>
    </div>
  );
}
