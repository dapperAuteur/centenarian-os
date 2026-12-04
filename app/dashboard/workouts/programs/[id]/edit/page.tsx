'use client';

// app/dashboard/workouts/programs/[id]/edit/page.tsx
// Edit a program's schedule, its days' workouts and its own workout copies (plan 75).

import { useParams } from 'next/navigation';
import ProgramBuilder from '@/components/workouts/ProgramBuilder';
import { useTrackPageView } from '@/lib/hooks/useTrackPageView';

export default function EditProgramPage() {
  const { id } = useParams<{ id: string }>();
  useTrackPageView('workouts', '/dashboard/workouts/programs/edit');
  return <ProgramBuilder programId={id} />;
}
