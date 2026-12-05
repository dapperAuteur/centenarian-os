'use client';

// Trainee invites waiting for your answer (plan 79): someone wants to coach
// you. Accept shares your workouts and programs with them as your Trainer and
// opens Workouts to you free; Decline removes the invite.

import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { formatDay } from './labels';
import type { InviteView } from '@/lib/workouts/share-invites-server';

interface Props {
  invites: InviteView[];
  /** Reload after an answer. */
  onChanged: () => void;
}

export default function TraineeInvites({ invites, onChanged }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean; accepted?: boolean } | null>(null);

  const answer = async (invite: InviteView, accept: boolean) => {
    setBusy(invite.id);
    setMessage(null);
    try {
      const res = accept
        ? await fetch(`/api/workouts/sharing/${invite.id}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'accept' }),
          })
        : await fetch(`/api/workouts/sharing/${invite.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setMessage({ text: typeof data?.error === 'string' ? data.error : 'That did not work. Try again.', error: true });
      } else if (accept) {
        setMessage({ text: `${invite.from.name} is now your Trainer. Track your workouts in Workouts, free.`, error: false, accepted: true });
      } else {
        setMessage({ text: `Declined ${invite.from.name}'s invite.`, error: false });
      }
      onChanged();
    } catch {
      setMessage({ text: 'That did not work. Check your connection and try again.', error: true });
    } finally {
      setBusy(null);
    }
  };

  if (invites.length === 0 && !message) return null;
  return (
    <div className="space-y-2">
      {message && (
        <p role={message.error ? 'alert' : 'status'} className={`text-sm ${message.error ? 'text-red-700' : 'text-gray-800'}`}>
          {message.text}{' '}
          {/* A full page load, so the dashboard picks up the free Workouts access. */}
          {message.accepted && (
            <button
              type="button"
              onClick={() => window.location.assign('/dashboard/workouts')}
              className="min-h-11 font-medium text-sky-700 hover:underline"
            >
              Open Workouts
            </button>
          )}
        </p>
      )}
      {invites.length > 0 && (
        <ul className="space-y-2">
          {invites.map((invite) => (
            <li key={invite.id} className="border border-fuchsia-200 bg-fuchsia-50 rounded-xl p-3 space-y-2">
              <p className="text-sm text-gray-900">
                <span className="font-semibold">{invite.from.name}</span> wants to coach you ({formatDay(invite.created_at)}).
              </p>
              <p className="text-xs text-gray-700">
                Accept shares your workouts and programs with them as your Trainer: they can leave you notes and send and change your
                programs, and you see every change. Your health metrics, food and sleep stay private. You can stop sharing at any time.
                Tracking your workouts is free while you train with them.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => answer(invite, true)}
                  disabled={busy === invite.id}
                  className="min-h-11 px-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700 disabled:opacity-50"
                >
                  <Check className="w-4 h-4" aria-hidden="true" /> {busy === invite.id ? 'Working...' : 'Accept'}
                </button>
                <button
                  type="button"
                  onClick={() => answer(invite, false)}
                  disabled={busy === invite.id}
                  className="min-h-11 px-4 inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50"
                >
                  <X className="w-4 h-4" aria-hidden="true" /> Decline
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
