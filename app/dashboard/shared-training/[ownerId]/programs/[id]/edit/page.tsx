'use client';

// app/dashboard/shared-training/[ownerId]/programs/[id]/edit/page.tsx
// A Trainer edits a client's program schedule (plan 72 Q4c, plan 77). The
// server checks the Trainer role, saves the change as the client's, and
// records it for the client to see.

import { useParams, useSearchParams } from 'next/navigation';
import ProgramBuilder from '@/components/workouts/ProgramBuilder';
import { useTrackPageView } from '@/lib/hooks/useTrackPageView';

export default function EditClientProgramPage() {
  const { ownerId, id } = useParams<{ ownerId: string; id: string }>();
  const name = useSearchParams().get('name')?.trim() || 'your client';
  useTrackPageView('workouts', '/dashboard/shared-training/program-edit');
  return <ProgramBuilder programId={id} client={{ ownerId, name }} />;
}
