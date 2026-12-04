'use client';

// app/dashboard/shared-training/[ownerId]/sessions/[logId]/page.tsx
// One of a client's workouts, read only (plan 77): each exercise with its sets.
// A Trainer leaves a note about the workout or one exercise in it.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { useTrackPageView } from '@/lib/hooks/useTrackPageView';
import { formatSet } from '@/lib/workouts/format';
import TrainerNoteForm from '@/components/workouts/sharing/TrainerNoteForm';
import { formatDay } from '@/components/workouts/sharing/labels';
import type { SessionView } from '@/components/workouts/session/types';
import type { TrainerNoteView } from '@/lib/workouts/sharing-server';

type SharedSession = SessionView & { role: 'viewer' | 'trainer'; notes: TrainerNoteView[] };

export default function SharedSessionPage() {
  const { ownerId, logId } = useParams<{ ownerId: string; logId: string }>();
  useTrackPageView('workouts', '/dashboard/shared-training/session');
  const [data, setData] = useState<SharedSession | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/workouts/clients/${ownerId}/sessions/${logId}`);
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(typeof body?.error === 'string' ? body.error : 'This workout could not be loaded.');
        return;
      }
      setData(body as SharedSession);
    } catch {
      setError('This workout could not be loaded. Check your connection and try again.');
    }
  }, [ownerId, logId]);

  useEffect(() => { void load(); }, [load]);

  const back = `/dashboard/shared-training/${ownerId}`;
  if (error) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <p role="alert" className="text-gray-900">{error}</p>
        <Link href={back} className="min-h-11 inline-flex items-center px-4 rounded-lg border border-gray-300 text-sm font-semibold text-gray-800 hover:bg-gray-50">Back</Link>
      </div>
    );
  }
  if (!data) return <p role="status" className="max-w-3xl mx-auto px-4 py-16 text-center text-gray-600">Loading...</p>;

  const { log, unit, exercises } = data;
  return (
    <div className="max-w-3xl mx-auto px-4 pt-8 pb-24 space-y-6">
      <div className="flex items-start gap-2">
        <Link href={back} aria-label="Back to the client" className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </Link>
        <div className="min-w-0">
          <p className="text-xs font-medium text-fuchsia-700">Shared with you · Read only</p>
          <h1 className="text-2xl font-bold text-gray-900 leading-tight">{log.name}</h1>
          <p className="text-sm text-gray-600 mt-1">
            {formatDay(log.date)}
            {log.duration_min ? ` · ${log.duration_min} min` : ''}
            {log.finished_at ? '' : ' · Not finished'}
          </p>
        </div>
      </div>

      {log.notes && (
        <p className="text-sm text-gray-800 bg-white border border-gray-200 rounded-2xl px-4 py-3 whitespace-pre-line">
          <span className="block text-xs font-medium text-gray-600 mb-1">Their notes</span>
          {log.notes}
        </p>
      )}

      <section aria-labelledby="session-exercises" className="space-y-3">
        <h2 id="session-exercises" className="sr-only">Exercises</h2>
        {exercises.length === 0 && <p className="text-sm text-gray-600">No exercises were recorded.</p>}
        {exercises.map((ex) => {
          const done = ex.sets.filter((s) => s.reps !== null || s.duration_sec !== null || s.weight !== null);
          return (
            <article key={ex.id} className="bg-white border border-gray-200 rounded-2xl p-4 space-y-2">
              <h3 className="font-semibold text-gray-900">
                {ex.name}
                {ex.substituted_for ? <span className="text-xs font-normal text-gray-600"> (in place of {ex.substituted_for})</span> : null}
              </h3>
              {done.length === 0 ? (
                <p className="text-sm text-gray-600">No sets recorded.</p>
              ) : (
                <ol className="text-sm text-gray-800 space-y-0.5">
                  {done.map((s, i) => (
                    <li key={s.id ?? i}>
                      <span className="text-gray-600">{s.kind === 'warmup' ? 'Warm-up' : `Set ${s.set_number}`}: </span>
                      {formatSet(s, unit, { bodyweight: ex.is_bodyweight })}
                      {s.rpe !== null ? ` · RPE ${s.rpe}` : ''}
                    </li>
                  ))}
                </ol>
              )}
              {ex.notes && <p className="text-xs text-gray-700 whitespace-pre-line">{ex.notes}</p>}
            </article>
          );
        })}
      </section>

      {data.role === 'trainer' && (
        <section aria-labelledby="session-note" className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-6 space-y-4">
          <h2 id="session-note" className="text-base font-semibold text-gray-900">Leave a note about this workout</h2>
          <TrainerNoteForm
            ownerId={ownerId}
            clientName="Your client"
            logId={logId}
            exercises={[...new Set(exercises.map((e) => e.name))]}
            onSaved={load}
          />
          {data.notes.length > 0 && (
            <ul className="space-y-2">
              {data.notes.map((n) => (
                <li key={n.id} className="border border-gray-200 rounded-xl p-3 space-y-1">
                  <p className="text-xs text-gray-600">
                    {formatDay(n.created_at)}
                    {n.exercise_name ? `, ${n.exercise_name}` : ''}
                    {n.seen_at ? ' · Read' : ' · Not read yet'}
                  </p>
                  <p className="text-sm text-gray-900 whitespace-pre-line">{n.body}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
