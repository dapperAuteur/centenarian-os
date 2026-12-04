'use client';

// components/workouts/WorkoutPreview.tsx
// A workout before Start: each exercise with the plan (sets, reps or time,
// weight, rest), what was done last time, and today's suggestion, grouped
// into its blocks. The same suggestion the workout screen fills in, from
// lib/workouts/today-target. Loads when it is first shown; reads only.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import SourceLink from './SourceLink';
import { blockSummary, cleanBlocks, groupForDisplay } from '@/lib/workouts/blocks';
import { formatSetsLine } from '@/lib/workouts/format';
import { planLine, todayTarget } from '@/lib/workouts/today-target';
import type { WeightUnit } from '@/lib/workouts/prescription';
import type { LastSession } from '@/lib/workouts/session-shape';

interface PreviewExercise {
  id: string;
  name: string;
  exercise_id: string | null;
  block_key: string | null;
  sets_planned: number | null;
  reps_min: number | null;
  reps_max: number | null;
  rest_sec_min: number | null;
  rest_sec_max: number | null;
  duration_sec: number | null;
  target_weight_lbs: number | null;
  is_timed: boolean;
  is_bodyweight: boolean;
  per_side: boolean;
  phase: string | null;
  notes: string | null;
  last: LastSession | null;
}

interface Preview {
  template: { id: string; name: string; description: string | null; blocks: unknown; source_label?: string | null; source_url?: string | null };
  unit: WeightUnit;
  progression_percent: number;
  exercises: PreviewExercise[];
}

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; preview: Preview };

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const shortDate = (date: string) => DAY.format(new Date(`${date.slice(0, 10)}T12:00:00Z`));

// One fetch per template per page visit: opening and closing a preview does not reload it.
const cache = new Map<string, Preview>();

export default function WorkoutPreview({ templateId, showDescription = false }: { templateId: string; showDescription?: boolean }) {
  const [state, setState] = useState<State>(() => {
    const hit = cache.get(templateId);
    return hit ? { status: 'ready', preview: hit } : { status: 'loading' };
  });

  useEffect(() => {
    if (cache.has(templateId)) return;
    let live = true;
    (async () => {
      try {
        const res = await fetch(`/api/workouts/${templateId}/preview`);
        const body = await res.json().catch(() => ({}));
        if (!live) return;
        if (!res.ok) {
          setState({ status: 'error', message: body.error ?? 'The exercises could not be loaded. Try again.' });
          return;
        }
        cache.set(templateId, body as Preview);
        setState({ status: 'ready', preview: body as Preview });
      } catch {
        if (live) setState({ status: 'error', message: 'The exercises could not be loaded. Check your connection and try again.' });
      }
    })();
    return () => {
      live = false;
    };
  }, [templateId]);

  if (state.status === 'loading') {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-gray-600 py-2">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading the exercises...
      </p>
    );
  }
  if (state.status === 'error') {
    return <p role="alert" className="text-sm text-red-800 py-2">{state.message}</p>;
  }

  const { preview } = state;
  const { unit } = preview;
  if (preview.exercises.length === 0) {
    return <p className="text-sm text-gray-600 py-2">This workout has no exercises yet.</p>;
  }
  const blocks = cleanBlocks(preview.template.blocks);
  const items = groupForDisplay(preview.exercises, blocks);

  const row = (ex: PreviewExercise, label: string) => {
    const plan = planLine(ex, unit);
    const today = todayTarget(ex, unit, preview.progression_percent);
    const last = ex.last ? formatSetsLine(ex.last.sets, unit, { bodyweight: ex.is_bodyweight }) : '';
    const phase = ex.phase && ex.phase !== 'working' ? ex.phase : null;
    return (
      <li key={ex.id} className="bg-white rounded-lg border border-gray-200 px-3 py-2 space-y-0.5">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-xs font-semibold text-gray-600 w-6 shrink-0">{label}</span>
          {ex.exercise_id ? (
            <Link href={`/dashboard/exercises/${ex.exercise_id}`} className="text-sm font-semibold text-sky-800 hover:underline">
              {ex.name}
            </Link>
          ) : (
            <span className="text-sm font-semibold text-gray-900">{ex.name}</span>
          )}
          {phase && <span className="text-[11px] font-medium text-fuchsia-700 bg-fuchsia-50 px-1.5 rounded capitalize">{phase.replace(/_/g, ' ')}</span>}
        </p>
        {plan && <p className="text-sm text-gray-800 pl-8">{plan}</p>}
        <p className="text-xs text-gray-700 pl-8">
          <span className="font-medium">Last time: </span>
          {ex.last && last ? `${last} (${shortDate(ex.last.date)})` : 'not logged yet'}
        </p>
        {today.line && <p className="text-xs font-medium text-sky-800 pl-8">{today.line}</p>}
        {ex.notes && <p className="text-xs text-gray-600 pl-8">{ex.notes}</p>}
      </li>
    );
  };

  return (
    <div className="space-y-2">
      {showDescription && preview.template.description && (
        <p className="text-sm text-gray-700 whitespace-pre-line">{preview.template.description}</p>
      )}
      <SourceLink
        label={preview.template.source_label}
        url={preview.template.source_url}
        templateId={preview.template.id}
        placement="preview"
      />
      <ol className="space-y-2" aria-label={`Exercises in ${preview.template.name}`}>
        {items.map((item) =>
          item.type === 'single' ? (
            row(item.exercise, `${item.letter}1`)
          ) : (
            <li key={item.block.key} className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-2 space-y-2">
              <p className="text-xs font-semibold text-indigo-900 px-1">
                {item.letter}. {item.block.label ? `${item.block.label} · ` : ''}
                <span className="font-normal text-indigo-800">{blockSummary(item.block)}</span>
              </p>
              <ol className="space-y-2">{item.exercises.map((m, i) => row(m.exercise, `${item.letter}${i + 1}`))}</ol>
            </li>
          ),
        )}
      </ol>
    </div>
  );
}
