'use client';

// app/dashboard/shared-training/page.tsx
// Shared with you (plan 77): everyone who shares their workouts with you, as
// their Viewer or Trainer, with their last workout, this week and last week,
// and their current program. A free account can open this page (plan 72 Q5).

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Users } from 'lucide-react';
import { todayLocal } from '@/lib/dates/local';
import { useTrackPageView } from '@/lib/hooks/useTrackPageView';
import { ROLE_LABELS, formatDay } from '@/components/workouts/sharing/labels';
import type { ClientSummary } from '@/lib/workouts/sharing-server';

export default function SharedTrainingPage() {
  useTrackPageView('workouts', '/dashboard/shared-training');
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(true);
  const [error, setError] = useState('');
  const [clients, setClients] = useState<ClientSummary[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/workouts/clients?today=${todayLocal()}`);
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setError(typeof data?.error === 'string' ? data.error : 'This page could not be loaded.');
          return;
        }
        setReady(data.ready !== false);
        setClients(data.clients ?? []);
      } catch {
        setError('This page could not be loaded. Check your connection and try again.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div className="max-w-3xl mx-auto px-4 pt-8 pb-24 space-y-6">
      <div>
        <p className="text-xs font-medium text-fuchsia-700">Training</p>
        <h1 className="text-2xl font-bold text-gray-900 leading-tight">Shared with you</h1>
        <p className="text-sm text-gray-600 mt-1">
          People who share their workouts and programs with you. As a Trainer you can leave notes, send programs and change
          their programs; they see every change.
        </p>
      </div>

      {loading && <p role="status" className="text-center text-gray-600 py-8">Loading...</p>}
      {error && <p role="alert" className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}
      {!loading && !ready && (
        <p role="status" className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
          Sharing is not switched on yet: its database update (migration 242) has not been applied.
        </p>
      )}

      {!loading && ready && !error && clients.length === 0 && (
        <div className="bg-white border border-dashed border-gray-300 rounded-2xl p-6 text-center space-y-2">
          <Users className="w-8 h-8 mx-auto text-gray-400" aria-hidden="true" />
          <p className="text-sm text-gray-800">No one shares their training with you yet.</p>
          <p className="text-xs text-gray-600">
            When someone adds your email on their Share your training page (Workouts, then Share training), they show up here.
          </p>
        </div>
      )}

      {clients.length > 0 && (
        <ul className="space-y-3">
          {clients.map((c) => {
            const behind = c.goal !== null && c.last_week < c.goal;
            return (
              <li key={c.share_id}>
                <Link
                  href={`/dashboard/shared-training/${c.client.id}`}
                  className="block bg-white border border-gray-200 rounded-2xl p-4 hover:border-sky-300 hover:shadow-sm transition"
                >
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-gray-900 truncate">{c.client.name}</p>
                        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">You are their {ROLE_LABELS[c.role]}</span>
                      </div>
                      <p className="text-sm text-gray-700">
                        {c.last_workout ? `Last workout ${formatDay(c.last_workout)}` : 'No workouts yet'}
                        {' · '}
                        This week {c.this_week}{c.goal !== null ? ` of ${c.goal}` : ''}
                        {' · '}
                        <span className={behind ? 'text-amber-800 font-medium' : ''}>
                          Last week {c.last_week}{c.goal !== null ? ` of ${c.goal}` : ''}
                        </span>
                      </p>
                      {c.program && (
                        <p className="text-xs text-gray-600">
                          {c.program.name}: {c.program.done} of {c.program.total} days done
                        </p>
                      )}
                    </div>
                    <ChevronRight className="w-5 h-5 text-gray-400 shrink-0 mt-1" aria-hidden="true" />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
