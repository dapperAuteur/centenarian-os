'use client';

// A line on the Workouts page when someone sent a copy to accept (plan 78), or
// a trainer left a note or changed a program the user has not seen yet (plan 77). Shows nothing
// otherwise, and nothing before migration 242.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Inbox } from 'lucide-react';
import type { TrainerInbox } from '@/lib/workouts/sharing-server';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default function TrainerInboxBanner() {
  const [inbox, setInbox] = useState<TrainerInbox | null>(null);

  useEffect(() => {
    fetch('/api/workouts/inbox')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setInbox(data))
      .catch(() => {});
  }, []);

  if (!inbox || !inbox.ready || inbox.unseen === 0) return null;
  const programs = inbox.offers.filter((o) => o.status === 'pending').length;
  const notes = inbox.notes.filter((n) => !n.seen_at).length;
  const changes = inbox.changes.filter((c) => !c.seen_at).length;
  const parts = [
    programs > 0 ? plural(programs, 'copy to accept', 'copies to accept') : '',
    notes > 0 ? plural(notes, 'new note', 'new notes') : '',
    changes > 0 ? plural(changes, 'change to a program', 'changes to programs') : '',
  ].filter(Boolean);

  return (
    <Link
      href="/dashboard/workouts/sharing#from-trainers"
      className="min-h-11 flex items-center gap-3 rounded-xl border border-fuchsia-200 bg-fuchsia-50 px-4 py-3 text-sm text-fuchsia-900 hover:bg-fuchsia-100 transition"
    >
      <Inbox className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span>
        <span className="font-semibold">Sent to you:</span> {parts.join(', ')}. <span className="underline">Open</span>
      </span>
    </Link>
  );
}
