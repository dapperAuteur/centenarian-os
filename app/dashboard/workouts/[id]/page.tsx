'use client';

import { Fragment, useEffect, useState, useCallback } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft, Calendar, Clock, Dumbbell, Copy, Trash2, Loader2, Pencil, Play, ListChecks,
} from 'lucide-react';
import Link from 'next/link';
import { offlineFetch } from '@/lib/offline/offline-fetch';
import VideoEmbed from '@/components/ui/VideoEmbed';
import ActivityLinker from '@/components/ui/ActivityLinker';
import LifeCategoryTagger from '@/components/ui/LifeCategoryTagger';
import WorkoutLogForm from '@/components/workouts/WorkoutLogForm';
import SourceLink from '@/components/workouts/SourceLink';
import MuscleDiagram from '@/components/ui/MuscleDiagram';
import { formatSet } from '@/lib/workouts/format';
import { amrapScore, amrapScoreText, blockSummary, cleanBlocks, exerciseLabels, orderForSave } from '@/lib/workouts/blocks';
import type { WeightUnit } from '@/lib/workouts/prescription';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyExercise = any;

interface WorkoutLog {
  id: string;
  name: string;
  date: string;
  template_id: string | null;
  started_at: string | null;
  finished_at: string | null;
  duration_min: number | null;
  notes: string | null;
  purpose?: string[];
  overall_feeling?: number | null;
  warmup_notes?: string | null;
  cooldown_notes?: string | null;
  workout_log_exercises: AnyExercise[];
}

const FEELING_LABELS = ['', 'Awful', 'Hard', 'OK', 'Good', 'Great'];

interface LoggedSetRow {
  kind: 'warmup' | 'working';
  set_number: number;
  weight: number | null;
  weight_unit: WeightUnit;
  reps: number | null;
  duration_sec: number | null;
  extra_reps: number | null;
}

/**
 * The sets of one exercise as text, in the unit they were logged in:
 * "185 × 10", "185 × 9" for the working sets, and the same for warm-ups.
 * The unit is empty when no set has a weight (bodyweight, timed).
 */
function setLines(ex: AnyExercise): { unit: string; warmup: string[]; working: string[] } | null {
  const sets: LoggedSetRow[] = [...(ex.workout_log_sets ?? [])].sort((a, b) => a.set_number - b.set_number);
  if (sets.length === 0) return null;
  const weighted = sets.find((s) => s.weight != null && Number(s.weight) > 0);
  const unit: WeightUnit = weighted?.weight_unit === 'kg' ? 'kg' : 'lb';
  const line = (kind: LoggedSetRow['kind']) =>
    sets.filter((s) => s.kind === kind && (s.reps != null || s.duration_sec != null)).map((s) => formatSet(s, unit, { bodyweight: !!ex.is_bodyweight }));
  const warmup = line('warmup');
  const working = line('working');
  return warmup.length > 0 || working.length > 0 ? { unit: weighted ? ` (${unit})` : '', warmup, working } : null;
}

/** Each set stays whole when the line wraps: "100 × 12," never breaks at the ×. */
function SetList({ sets }: { sets: string[] }) {
  return (
    <>
      {sets.map((text, i) => (
        <span key={i} className="whitespace-nowrap">
          {text}
          {i < sets.length - 1 ? ', ' : ''}
        </span>
      ))}
    </>
  );
}

const SUPERSET_COLORS = [
  'border-l-blue-500', 'border-l-purple-500', 'border-l-emerald-500',
  'border-l-amber-500', 'border-l-rose-500', 'border-l-cyan-500',
];

function fmtDate(d: string | null) {
  if (!d) return '—';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function fmtDuration(min: number | null) {
  if (min == null) return '—';
  if (min >= 60) return `${Math.floor(min / 60)}h ${min % 60}m`;
  return `${min}m`;
}

export default function WorkoutDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [workout, setWorkout] = useState<WorkoutLog | null>(null);
  // True once the database has per-set logging (migration 235).
  const [perSet, setPerSet] = useState(false);
  // Where its template comes from, with a link (migration 239).
  const [source, setSource] = useState<{ template_id: string; source_label: string | null; source_url: string | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [showEdit, setShowEdit] = useState(false);
  const [expandedVideos, setExpandedVideos] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await offlineFetch(`/api/workouts/logs/${id}`);
      if (res.ok) {
        const data = await res.json();
        setWorkout(data.workout || null);
        setPerSet(data.per_set === true);
        setSource(data.source ?? null);
      }
    } catch { /* handled */ }
    finally { setLoading(false); }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  // Auto-open edit modal when ?edit=1 is in URL (e.g. after duplicate)
  useEffect(() => {
    if (searchParams.get('edit') === '1' && workout && !loading) {
      setShowEdit(true);
      router.replace(`/dashboard/workouts/${id}`, { scroll: false });
    }
  }, [searchParams, workout, loading, id, router]);

  const handleDuplicate = async () => {
    setActionLoading('duplicate');
    try {
      const res = await offlineFetch(`/api/workouts/logs/${id}/duplicate`, { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        router.push(`/dashboard/workouts/${data.id}?edit=1`);
      }
    } finally { setActionLoading(null); }
  };

  const handleDelete = async () => {
    if (!confirm('Delete this workout?')) return;
    setActionLoading('delete');
    try {
      const res = await offlineFetch(`/api/workouts/logs/${id}`, { method: 'DELETE' });
      if (res.ok) router.push('/dashboard/workouts');
    } finally { setActionLoading(null); }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="animate-spin h-8 w-8 text-orange-600" />
      </div>
    );
  }

  if (!workout) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-10 text-center text-gray-400">
        <p>Workout not found.</p>
        <Link href="/dashboard/workouts" className="text-orange-600 hover:underline mt-2 inline-block">Back to workouts</Link>
      </div>
    );
  }

  const hasSets = workout.workout_log_exercises.some((ex: AnyExercise) => (ex.workout_log_sets ?? []).length > 0);
  const inProgress = hasSets && !!workout.started_at && !workout.finished_at;

  // Blocks (migration 238): a block's exercises together, labeled A1, A2, B1.
  const blocks = cleanBlocks((workout as { blocks?: unknown }).blocks);
  const shownExercises: AnyExercise[] = orderForSave(workout.workout_log_exercises as AnyExercise[], blocks);
  const labels = blocks.length > 0 ? exerciseLabels(shownExercises, blocks) : [];
  const blockFirstRow = new Map<string, string>();
  for (const ex of shownExercises) {
    if (ex.block_key && blocks.some((b) => b.key === ex.block_key) && !blockFirstRow.has(ex.block_key)) blockFirstRow.set(ex.block_key, ex.id);
  }

  // Build superset group color map
  const supersetGroups = new Map<number, number>();
  let groupIdx = 0;
  for (const ex of workout.workout_log_exercises) {
    if (ex.is_superset && ex.superset_group != null && !supersetGroups.has(ex.superset_group)) {
      supersetGroups.set(ex.superset_group, groupIdx++);
    }
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-10 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <Link href="/dashboard/workouts" className="p-2 rounded-lg hover:bg-gray-100 transition">
            <ArrowLeft className="w-4 h-4 text-gray-600" />
          </Link>
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-orange-100 text-orange-700">
                <Dumbbell className="w-3 h-3" />
                Workout
              </span>
              {workout.overall_feeling != null && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-fuchsia-50 text-fuchsia-700">
                  Feeling: {workout.overall_feeling}/5 {FEELING_LABELS[workout.overall_feeling]}
                </span>
              )}
            </div>
            <h1 className="text-2xl font-bold text-gray-900">{workout.name}</h1>
            <p className="text-gray-500 text-sm">{fmtDate(workout.date)}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {workout.duration_min != null && (
            <div className="text-2xl font-bold text-gray-900 flex items-center gap-1">
              <Clock className="w-5 h-5 text-gray-400" />
              {fmtDuration(workout.duration_min)}
            </div>
          )}
        </div>
      </div>

      {/* A finished workout from a course or program invites the user to learn more. */}
      {source && workout.finished_at && (
        <SourceLink
          label={source.source_label}
          url={source.source_url}
          templateId={source.template_id}
          placement="finish"
          invite
        />
      )}

      {/* Purpose badges */}
      {workout.purpose && workout.purpose.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {workout.purpose.map((p) => (
            <span key={p} className="text-xs px-2.5 py-1 bg-fuchsia-50 text-fuchsia-700 rounded-full font-medium">{p}</span>
          ))}
        </div>
      )}

      {/* Details Card */}
      <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div>
            <span className="text-gray-400 text-xs block">Date</span>
            <span className="text-gray-900 font-medium flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-gray-400" />
              {fmtDate(workout.date)}
            </span>
          </div>
          {workout.duration_min != null && (
            <div>
              <span className="text-gray-400 text-xs block">Duration</span>
              <span className="text-gray-900 font-medium flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-gray-400" />
                {fmtDuration(workout.duration_min)}
              </span>
            </div>
          )}
          <div>
            <span className="text-gray-400 text-xs block">Exercises</span>
            <span className="text-gray-900 font-medium">{workout.workout_log_exercises.length}</span>
          </div>
        </div>

        {workout.notes && (
          <div className="text-sm text-gray-600 bg-gray-50 rounded-lg p-3">{workout.notes}</div>
        )}

        {/* Warmup / Cooldown notes */}
        {(workout.warmup_notes || workout.cooldown_notes) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {workout.warmup_notes && (
              <div className="bg-green-50 rounded-lg p-3">
                <p className="text-xs font-semibold text-green-700 mb-1">Warmup</p>
                <p className="text-sm text-green-800">{workout.warmup_notes}</p>
              </div>
            )}
            {workout.cooldown_notes && (
              <div className="bg-blue-50 rounded-lg p-3">
                <p className="text-xs font-semibold text-blue-700 mb-1">Cooldown</p>
                <p className="text-sm text-blue-800">{workout.cooldown_notes}</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Muscle Diagram */}
      {(() => {
        const allMuscles = Array.from(new Set(
          workout.workout_log_exercises
            .flatMap((ex: AnyExercise) => ex.primary_muscles ?? [])
            .filter(Boolean),
        ));
        return allMuscles.length > 0 ? (
          <div className="bg-white border border-gray-200 rounded-2xl p-6">
            <h2 className="text-sm font-semibold text-gray-900 mb-4">Muscles Worked This Session</h2>
            <MuscleDiagram primaryMuscles={allMuscles} size="md" />
          </div>
        ) : null;
      })()}

      {/* Exercises Table */}
      {workout.workout_log_exercises.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-100">
            <h2 className="text-sm font-semibold text-gray-900">Exercises</h2>
          </div>
          <div className="divide-y divide-gray-50">
            {shownExercises.map((ex: AnyExercise, rowIndex: number) => {
              const block = ex.block_key ? blocks.find((b) => b.key === ex.block_key) : undefined;
              const supersetColor = block
                ? 'border-fuchsia-300'
                : ex.is_superset && ex.superset_group != null
                  ? SUPERSET_COLORS[supersetGroups.get(ex.superset_group)! % SUPERSET_COLORS.length]
                  : '';
              const blockMembers = block ? shownExercises.filter((m) => m.block_key === block.key) : [];
              const score = block?.kind === 'amrap'
                ? amrapScore(blockMembers.map((m) => (m.workout_log_sets ?? []) as { kind?: string; set_number: number; reps: number | null }[]))
                : null;
              // Logged set by set: the sets are listed, so the one-line total is left out.
              const lines = setLines(ex);

              return (
                <Fragment key={ex.id}>
                {block && blockFirstRow.get(block.key) === ex.id && (
                  <div className="px-6 pt-4 pb-2 bg-fuchsia-50/60 border-l-4 border-fuchsia-300">
                    <p className="text-xs font-semibold text-fuchsia-800">Block {(labels[rowIndex] ?? '').replace(/\d+$/, '')}</p>
                    <p className="text-sm font-semibold text-gray-900">{block.label ?? blockSummary(block).split(' · ')[0]}</p>
                    <p className="text-xs text-gray-700">{blockSummary(block)}</p>
                    {score && <p className="text-sm text-gray-900 mt-0.5">Score: {amrapScoreText(score)}</p>}
                  </div>
                )}
                <div className={`px-6 py-4 ${supersetColor ? `border-l-4 ${supersetColor}` : ''}`}>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium text-gray-900">
                        {labels[rowIndex] && <span className="mr-2 text-xs font-bold text-fuchsia-700">{labels[rowIndex]}</span>}
                        {ex.exercise_id ? (
                          <Link href={`/dashboard/exercises/${ex.exercise_id}`} className="hover:text-fuchsia-600 transition">
                            {ex.name}
                          </Link>
                        ) : ex.name}
                      </p>
                      {ex.notes && <p className="text-xs text-gray-400 mt-0.5">{ex.notes}</p>}
                      {lines && (
                        <dl className="mt-1.5 text-sm text-gray-700 space-y-0.5">
                          {lines.warmup.length > 0 && (
                            <div className="flex gap-2">
                              <dt className="text-gray-600 shrink-0">Warm-up{lines.unit}</dt>
                              <dd className="tabular-nums"><SetList sets={lines.warmup} /></dd>
                            </div>
                          )}
                          {lines.working.length > 0 && (
                            <div className="flex gap-2">
                              <dt className="text-gray-600 shrink-0">Sets{lines.unit}</dt>
                              <dd className="tabular-nums font-medium text-gray-900"><SetList sets={lines.working} /></dd>
                            </div>
                          )}
                        </dl>
                      )}
                    </div>
                    <div className={`text-right text-sm text-gray-600 space-x-4 ${lines ? 'hidden' : ''}`}>
                      {ex.sets_completed != null && <span>{ex.sets_completed} sets</span>}
                      {ex.is_timed ? (
                        ex.duration_sec != null && <span>{ex.duration_sec}s</span>
                      ) : (
                        ex.reps_completed != null && <span>{ex.reps_completed} reps{ex.per_side ? '/side' : ''}</span>
                      )}
                      {ex.is_bodyweight ? (
                        <span className="text-fuchsia-600 font-medium">BW</span>
                      ) : (
                        ex.weight_lbs != null && <span>{ex.weight_lbs} lbs</span>
                      )}
                      {!ex.is_timed && ex.duration_sec != null && <span>{ex.duration_sec}s</span>}
                    </div>
                  </div>

                  {/* Flag badges + advanced metrics */}
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {ex.phase && (
                      <span className={`text-xs px-1.5 py-0.5 rounded-full font-medium ${
                        ex.phase === 'warmup' ? 'bg-green-50 text-green-700'
                        : ex.phase === 'cooldown' ? 'bg-blue-50 text-blue-700'
                        : 'bg-gray-100 text-gray-700'
                      }`}>{ex.phase}</span>
                    )}
                    {ex.is_circuit && <span className="text-xs px-1.5 py-0.5 bg-amber-50 text-amber-700 rounded-full">Circuit</span>}
                    {ex.is_negative && <span className="text-xs px-1.5 py-0.5 bg-purple-50 text-purple-700 rounded-full">Negatives</span>}
                    {ex.is_isometric && <span className="text-xs px-1.5 py-0.5 bg-cyan-50 text-cyan-700 rounded-full">Isometric</span>}
                    {ex.to_failure && <span className="text-xs px-1.5 py-0.5 bg-red-50 text-red-700 rounded-full">To Failure</span>}
                    {ex.is_superset && <span className="text-xs px-1.5 py-0.5 bg-indigo-50 text-indigo-700 rounded-full">Superset {ex.superset_group != null ? `#${ex.superset_group}` : ''}</span>}
                    {ex.is_balance && <span className="text-xs px-1.5 py-0.5 bg-emerald-50 text-emerald-700 rounded-full">Balance</span>}
                    {ex.is_unilateral && <span className="text-xs px-1.5 py-0.5 bg-sky-50 text-sky-700 rounded-full">Unilateral{ex.side ? ` (${ex.side})` : ''}</span>}
                    {ex.is_bodyweight && <span className="text-xs px-1.5 py-0.5 bg-lime-50 text-lime-700 rounded-full">Bodyweight</span>}
                    {ex.is_timed && <span className="text-xs px-1.5 py-0.5 bg-violet-50 text-violet-700 rounded-full">Timed</span>}
                    {ex.per_side && <span className="text-xs px-1.5 py-0.5 bg-teal-50 text-teal-700 rounded-full">Per Side</span>}
                    {ex.rpe != null && <span className="text-xs px-1.5 py-0.5 bg-orange-50 text-orange-700 rounded-full">RPE {ex.rpe}</span>}
                    {ex.tempo && <span className="text-xs px-1.5 py-0.5 bg-gray-100 text-gray-700 rounded-full">Tempo {ex.tempo}</span>}
                    {ex.percent_of_max != null && <span className="text-xs px-1.5 py-0.5 bg-gray-100 text-gray-700 rounded-full">{ex.percent_of_max}% max</span>}
                    {ex.distance_miles != null && <span className="text-xs px-1.5 py-0.5 bg-gray-100 text-gray-700 rounded-full">{ex.distance_miles} mi</span>}
                    {ex.hold_sec != null && <span className="text-xs px-1.5 py-0.5 bg-gray-100 text-gray-700 rounded-full">Hold {ex.hold_sec}s</span>}
                    {ex.rest_sec != null && <span className="text-xs px-1.5 py-0.5 bg-gray-100 text-gray-600 rounded-full">Rest {ex.rest_sec}s</span>}
                    {ex.feeling != null && <span className="text-xs px-1.5 py-0.5 bg-fuchsia-50 text-fuchsia-700 rounded-full">{FEELING_LABELS[ex.feeling]}</span>}
                  </div>

                  {/* Exercise video */}
                  {ex.exercises?.video_url && (
                    expandedVideos.has(ex.id) ? (
                      <div className="mt-3">
                        <VideoEmbed url={ex.exercises.video_url} title={`${ex.name} form video`} />
                      </div>
                    ) : (
                      <button
                        onClick={() => setExpandedVideos((prev) => new Set(prev).add(ex.id))}
                        className="mt-2 inline-flex items-center gap-1.5 text-xs text-sky-600 hover:text-sky-700 transition"
                      >
                        <Play className="w-3.5 h-3.5" aria-hidden="true" /> Watch form video
                      </button>
                    )
                  )}
                </div>
                </Fragment>
              );
            })}
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="bg-white border border-gray-200 rounded-2xl p-4">
        <h3 className="text-sm font-medium text-gray-700 mb-3">Actions</h3>
        <div className="flex flex-wrap gap-2">
          {perSet && (
            <Link
              href={`/dashboard/workouts/${workout.id}/session`}
              className="min-h-11 flex items-center gap-1.5 px-3 py-2 bg-sky-600 text-white rounded-lg text-sm font-medium hover:bg-sky-700 transition"
            >
              <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
              {inProgress ? 'Resume workout' : hasSets ? 'Edit sets' : 'Log set by set'}
            </Link>
          )}
          <button
            onClick={() => setShowEdit(true)}
            disabled={!!actionLoading}
            className="min-h-11 flex items-center gap-1.5 px-3 py-2 bg-sky-50 text-sky-700 rounded-lg text-sm font-medium hover:bg-sky-100 disabled:opacity-50 transition"
          >
            <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> {hasSets ? 'Edit details' : 'Edit'}
          </button>
          <button
            onClick={handleDuplicate}
            disabled={!!actionLoading}
            className="min-h-11 flex items-center gap-1.5 px-3 py-2 bg-orange-50 text-orange-700 rounded-lg text-sm font-medium hover:bg-orange-100 disabled:opacity-50 transition"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" /> Duplicate
          </button>
          <button
            onClick={handleDelete}
            disabled={!!actionLoading}
            className="min-h-11 flex items-center gap-1.5 px-3 py-2 bg-red-50 text-red-700 rounded-lg text-sm font-medium hover:bg-red-100 disabled:opacity-50 transition"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Delete
          </button>
          {actionLoading && <Loader2 className="w-4 h-4 animate-spin text-gray-400 self-center" />}
        </div>
        {hasSets && (
          <p className="mt-3 text-xs text-gray-600">
            This workout was logged set by set. Edit sets changes the weight and reps of each set. Edit details changes
            the name, date, notes and feeling, and leaves the sets as they are.
          </p>
        )}
      </div>

      {/* Activity Links + Life Categories */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white border border-gray-200 rounded-2xl p-5">
          <ActivityLinker entityType="workout" entityId={workout.id} />
        </div>
        <div className="bg-white border border-gray-200 rounded-2xl p-5">
          <LifeCategoryTagger entityType="workout" entityId={workout.id} />
        </div>
      </div>

      {/* Edit Log Modal */}
      <WorkoutLogForm
        isOpen={showEdit}
        onClose={() => setShowEdit(false)}
        onSaved={load}
        existingLog={workout}
      />
    </div>
  );
}
