'use client';

// app/dashboard/workouts/programs/new/page.tsx
// Build a program from your workout templates (plan 75).

import ProgramBuilder from '@/components/workouts/ProgramBuilder';
import { useTrackPageView } from '@/lib/hooks/useTrackPageView';

export default function NewProgramPage() {
  useTrackPageView('workouts', '/dashboard/workouts/programs/new');
  return <ProgramBuilder />;
}
