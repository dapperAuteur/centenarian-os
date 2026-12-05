'use client';

// Copies sent to you and waiting for an answer (plans 77, 78): a workout, a
// collection or a program from anyone, or a program from your trainer.
// Accept adds your own copy; Decline leaves it.

import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { formatDay } from './labels';
import type { OfferView } from '@/lib/workouts/sharing-server';

const KIND_WORDS = { workout: 'the workout', collection: 'the collection', program: 'the program' } as const;

interface Props {
  offers: OfferView[];
  /** Reload after an answer. */
  onChanged: () => void;
}

export default function ReceivedOffers({ offers, onChanged }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean; link?: string } | null>(null);

  const decide = async (offer: OfferView, action: 'accept' | 'decline') => {
    setBusy(offer.id);
    setMessage(null);
    try {
      const res = await fetch(`/api/workouts/inbox/offers/${offer.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setMessage({ text: typeof data?.error === 'string' ? data.error : 'That did not work. Try again.', error: true });
      } else if (action === 'accept') {
        setMessage({
          text: `${offer.program_name} is now in your account.`,
          error: false,
          link: data?.program_id ? `/dashboard/workouts/programs/${data.program_id}` : '/dashboard/workouts',
        });
      } else {
        setMessage({ text: `Declined ${offer.program_name}.`, error: false });
      }
      onChanged();
    } catch {
      setMessage({ text: 'That did not work. Check your connection and try again.', error: true });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-2">
      {message && (
        <p role={message.error ? 'alert' : 'status'} className={`text-sm ${message.error ? 'text-red-700' : 'text-gray-800'}`}>
          {message.text}{' '}
          {/* A full page load, so the dashboard picks up the free Workouts access an accepted copy gives (plan 79). */}
          {message.link && <a href={message.link} className="font-medium text-sky-700 hover:underline">Open it</a>}
        </p>
      )}
      {offers.length > 0 && (
        <ul className="space-y-2">
          {offers.map((o) => (
            <li key={o.id} className="border border-sky-200 bg-sky-50 rounded-xl p-3 space-y-2">
              <p className="text-sm text-gray-900">
                <span className="font-semibold">{o.from.name}</span> sent you {KIND_WORDS[o.kind] ?? 'the program'}{' '}
                <span className="font-semibold">{o.program_name}</span> on {formatDay(o.created_at)}.
              </p>
              {o.message && <p className="text-sm text-gray-800 whitespace-pre-line">&ldquo;{o.message}&rdquo;</p>}
              <p className="text-xs text-gray-700">
                Accept adds your own copy to your account. You can change or delete it any time, and track your workouts with it free.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => decide(o, 'accept')}
                  disabled={busy === o.id}
                  className="min-h-11 px-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700 disabled:opacity-50"
                >
                  <Check className="w-4 h-4" aria-hidden="true" /> {busy === o.id ? 'Working...' : 'Accept'}
                </button>
                <button
                  type="button"
                  onClick={() => decide(o, 'decline')}
                  disabled={busy === o.id}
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
