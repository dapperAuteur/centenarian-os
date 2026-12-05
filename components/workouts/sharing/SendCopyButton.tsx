'use client';

// Send a copy (plan 78): send a workout, a collection or a program to anyone by
// email, in the app, without a file. They get an email (through Resend, when
// it is set up) and find it under Sent to you; someone without an account gets it when
// they sign up with that email. Export and import stay beside this button.

import { useState } from 'react';
import { Send } from 'lucide-react';
import Modal from '@/components/ui/Modal';

interface Props {
  kind: 'workout' | 'collection' | 'program';
  /** The template or program id. */
  id?: string;
  /** The collection's name. */
  collection?: string;
  /** "Leg day", "the Hotel collection": used in the title. */
  what: string;
  className?: string;
}

const LABEL = 'block text-xs font-medium text-gray-700 mb-1';
const INPUT = 'w-full min-h-11 px-3 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500';

export default function SendCopyButton({ kind, id, collection, what, className = '' }: Props) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [owns, setOwns] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const start = () => {
    setEmail('');
    setMessage('');
    setOwns(false);
    setError('');
    setDone('');
    setOpen(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError('');
    try {
      const res = await fetch('/api/workouts/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, id, collection, email, message, owns }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(typeof data?.error === 'string' ? data.error : 'It was not sent. Try again.');
        return;
      }
      const lines = [
        data.has_account
          ? 'Sent. They accept it under Sent to you in CentenarianOS.'
          : 'Sent. No account uses that email yet: it waits for them, and they get it when they sign up with that email.',
        data.emailed
          ? 'They were emailed too.'
          : data.mail_configured
            ? 'The email to them did not go out; they still see it in the app.'
            : 'Emails are not switched on yet, so tell them it is waiting.',
      ];
      setDone(lines.join(' '));
    } catch {
      setError('It was not sent. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={start}
        className={`min-h-11 px-3 inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-white text-sm font-medium text-sky-700 hover:bg-sky-50 ${className}`}
      >
        <Send className="w-4 h-4" aria-hidden="true" /> Send a copy
      </button>
      <Modal isOpen={open} onClose={() => setOpen(false)} title={`Send a copy of ${what}`} size="md">
        {done ? (
          <div className="p-4 sm:p-6 space-y-4">
            <p role="status" className="text-sm text-gray-800">{done}</p>
            <p className="text-xs text-gray-600">Share training → What you sent shows whether they accepted it, and lets you take it back until they do.</p>
            <button type="button" onClick={() => setOpen(false)} className="w-full sm:w-auto min-h-11 px-4 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700">
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="p-4 sm:p-6 space-y-4">
            <p className="text-sm text-gray-600">
              They get their own copy to change as they like; yours stays as it is. To send a file instead, use Export.
            </p>
            <div>
              <label htmlFor={`send-email-${kind}`} className={LABEL}>Their email</label>
              <input
                id={`send-email-${kind}`}
                type="email"
                inputMode="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                aria-describedby={`send-email-hint-${kind}`}
                className={INPUT}
              />
              <p id={`send-email-hint-${kind}`} className="text-xs text-gray-600 mt-1">
                Anyone, with or without a CentenarianOS account. Without one, it waits until they sign up with this email.
              </p>
            </div>
            <div>
              <label htmlFor={`send-message-${kind}`} className={LABEL}>Message (optional)</label>
              <textarea
                id={`send-message-${kind}`}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={2}
                maxLength={500}
                placeholder="e.g. Start this on Monday."
                className={`${INPUT} py-2`}
              />
            </div>
            <label htmlFor={`send-owns-${kind}`} className="min-h-11 flex items-start gap-3 text-sm text-gray-900 cursor-pointer">
              <input
                id={`send-owns-${kind}`}
                type="checkbox"
                checked={owns}
                onChange={(e) => setOwns(e.target.checked)}
                className="mt-0.5 w-5 h-5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
              />
              <span>
                <span className="font-medium">I own this or wrote it</span>
                <span className="block text-xs text-gray-600">
                  Something you bought or copied cannot be sent: the other person gets their own copy where you got yours.
                </span>
              </span>
            </label>
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="min-h-11 px-4 rounded-lg border border-gray-300 text-sm font-medium text-gray-800 hover:bg-gray-50">
                Cancel
              </button>
              <button
                type="submit"
                disabled={sending || !email.trim() || !owns}
                className="min-h-11 px-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                <Send className="w-4 h-4" aria-hidden="true" /> {sending ? 'Sending...' : 'Send'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
