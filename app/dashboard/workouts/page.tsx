'use client';

// app/dashboard/workouts/page.tsx
// Workout templates + log history — refactored to use extracted form components

import { useEffect, useRef, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Plus, Play, Trash2, Edit3, Clock, Dumbbell, Copy,
  ChevronDown, ChevronUp, Upload, Download, Link2, Activity, MessageSquarePlus, Pencil,
  ListChecks, LineChart, BookOpen, Star, CheckSquare, UsersRound,
} from 'lucide-react';
import ActivityLinkModal from '@/components/ui/ActivityLinkModal';
import WorkoutTemplateForm from '@/components/workouts/WorkoutTemplateForm';
import ExportWorkoutButtons from '@/components/workouts/ExportWorkoutButtons';
import WorkoutPreview from '@/components/workouts/WorkoutPreview';
import ConsistencyCard from '@/components/workouts/ConsistencyCard';
import TrainerInboxBanner from '@/components/workouts/sharing/TrainerInboxBanner';
import SendCopyButton from '@/components/workouts/sharing/SendCopyButton';
import WorkoutLogForm from '@/components/workouts/WorkoutLogForm';
import SuggestWorkoutEditModal from '@/components/workouts/SuggestWorkoutEditModal';
import { useTrackPageView } from '@/lib/hooks/useTrackPageView';
import WorkoutFeedbackModal from '@/components/workouts/WorkoutFeedbackModal';
import { offlineFetch } from '@/lib/offline/offline-fetch';
import { todayLocal } from '@/lib/dates/local';
import PeriodFilter, { resolvePeriod, type PeriodChoice } from '@/components/workouts/history/PeriodFilter';
import LibraryToolbar from '@/components/workouts/LibraryToolbar';
import {
  GROUP_BY, NOT_GROUPED, SORTS, filterChips, filterLibrary, groupLibrary, sortLibrary,
  type GroupBy, type LibraryItem, type LibrarySort,
} from '@/lib/workouts/library-view';
import type { LibraryInfo } from '@/lib/workouts/library-server';
import BulkBar from '@/components/ui/BulkBar';
import BulkConfirmDialog from '@/components/ui/BulkConfirmDialog';
import { ProgramBulkEditModal, WorkoutBulkEditModal, type WorkoutBulkChange } from '@/components/workouts/BulkEditWorkouts';
import { useBulkSelection } from '@/lib/hooks/useBulkSelection';
import { changeTags, countOf, fetchOrThrow, type BulkResult } from '@/lib/bulk/run-bulk';

/** Workouts read per page on the History tab. */
const HISTORY_PAGE = 50;

interface Exercise {
  id?: string;
  name: string;
  exercise_id?: string | null;
  sets: number | null;
  reps: number | null;
  weight_lbs: number | null;
  duration_sec: number | null;
  rest_sec: number | null;
  notes: string | null;
  sort_order: number;
  equipment_id?: string | null;
  is_circuit?: boolean;
  is_negative?: boolean;
  is_isometric?: boolean;
  to_failure?: boolean;
  is_superset?: boolean;
  superset_group?: number | null;
  is_balance?: boolean;
  is_unilateral?: boolean;
  percent_of_max?: number | null;
  rpe?: number | null;
  tempo?: string;
  distance_miles?: number | null;
  hold_sec?: number | null;
  phase?: string | null;
}

interface Template {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  estimated_duration_min: number | null;
  use_count: number;
  purpose?: string[];
  visibility?: 'public' | 'private';
  /** Set when the template belongs to a program: it is listed under the program. */
  program_id?: string | null;
  /** Migration 241: the user's tags, favorite mark and collection. */
  tags?: string[];
  is_favorite?: boolean;
  collection?: string | null;
  created_at?: string;
  workout_template_exercises: Exercise[];
}

/** A template with the groups the app works out for it (plan 76). */
type LibraryTemplate = Template & LibraryItem;

const GROUP_BY_KEY = 'workouts.library.groupBy';
const SORT_KEY = 'workouts.library.sort';

interface ProgramSummary {
  id: string;
  name: string;
  done: number;
  next_day_id: string | null;
  days: { id: string; week_number: number; day_number: number; label: string | null; template_name: string | null }[];
}

interface LogExercise {
  name: string;
  exercise_id?: string | null;
  /** Set only when the workout was started set by set. */
  sets_planned?: number | null;
  sets_completed: number | null;
  reps_completed: number | null;
  weight_lbs: number | null;
  duration_sec: number | null;
  rest_sec?: number | null;
  notes: string | null;
  is_circuit?: boolean;
  is_negative?: boolean;
  is_isometric?: boolean;
  to_failure?: boolean;
  is_superset?: boolean;
  superset_group?: number | null;
  is_balance?: boolean;
  is_unilateral?: boolean;
  rpe?: number | null;
  tempo?: string;
  percent_of_max?: number | null;
  distance_miles?: number | null;
  hold_sec?: number | null;
  phase?: string | null;
  side?: string | null;
  feeling?: number | null;
}

interface WorkoutLog {
  id: string;
  name: string;
  date: string;
  started_at?: string | null;
  finished_at?: string | null;
  duration_min: number | null;
  notes: string | null;
  template_id: string | null;
  purpose?: string[];
  overall_feeling?: number | null;
  warmup_notes?: string | null;
  cooldown_notes?: string | null;
  workout_log_exercises: LogExercise[];
}

/** A workout started on the set-by-set screen: its exercises carry planned sets. */
const isSetBySet = (log: WorkoutLog) => log.workout_log_exercises.some((ex) => ex.sets_planned != null);
const isInProgress = (log: WorkoutLog) => isSetBySet(log) && !!log.started_at && !log.finished_at;

export default function WorkoutsPage() {
  useTrackPageView('workouts', '/dashboard/workouts');
  const router = useRouter();
  const [allTemplates, setTemplates] = useState<Template[]>([]);
  // A program's templates are reached through the program.
  const templates = allTemplates.filter((t) => !t.program_id);
  const [programs, setPrograms] = useState<ProgramSummary[]>([]);
  // Search, filters, Group by and Sort for the templates (plan 76).
  const [library, setLibrary] = useState<LibraryInfo | null>(null);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<string[]>([]);
  const [groupBy, setGroupByState] = useState<GroupBy>('none');
  const [sort, setSortState] = useState<LibrarySort>('most_used');
  const [openSections, setOpenSections] = useState<Set<string>>(() => new Set());
  const [favoriteError, setFavoriteError] = useState<string | null>(null);
  // Bulk edit and delete: templates or programs, one kind at a time.
  const bulk = useBulkSelection();
  const [bulkKind, setBulkKind] = useState<'templates' | 'programs'>('templates');
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [logs, setLogs] = useState<WorkoutLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'templates' | 'history'>('templates');

  // Template form state
  const [showTemplateForm, setShowTemplateForm] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<Template | null>(null);

  // Log form state
  const [logTemplate, setLogTemplate] = useState<Template | null>(null);
  const [showQuickLog, setShowQuickLog] = useState(false);

  const [linkingLogId, setLinkingLogId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [suggestTemplate, setSuggestTemplate] = useState<Template | null>(null);
  const [editingLog, setEditingLog] = useState<WorkoutLog | null>(null);

  // Post-workout feedback state
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackLogId, setFeedbackLogId] = useState<string | undefined>();
  const [feedbackWorkoutName, setFeedbackWorkoutName] = useState<string | undefined>();

  // Starting a workout to log set by set: the id of the template being started, or 'empty'.
  const [starting, setStarting] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  // History tab window: all time by default, newest first, a page at a time.
  const [today] = useState(() => todayLocal());
  const [historyPeriod, setHistoryPeriod] = useState<PeriodChoice>({ preset: 'all', from: '', to: '' });
  const historyRange = resolvePeriod(historyPeriod, today);
  const [hasMoreLogs, setHasMoreLogs] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const logsUrl = useCallback((offset: number) => {
    const params = new URLSearchParams({ limit: String(HISTORY_PAGE), offset: String(offset) });
    if (historyRange.from) params.set('from', historyRange.from);
    if (historyPeriod.preset !== 'all') params.set('to', historyRange.to);
    return `/api/workouts/logs?${params.toString()}`;
  }, [historyRange.from, historyRange.to, historyPeriod.preset]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [tmplRes, logsRes, programsRes] = await Promise.all([
        offlineFetch('/api/workouts'),
        offlineFetch(logsUrl(0)),
        offlineFetch('/api/workouts/programs').catch(() => null),
      ]);
      if (tmplRes.ok) setTemplates(await tmplRes.json());
      // The groups load after the list, so a slow one never holds the page up.
      offlineFetch('/api/workouts/library')
        .then(async (r) => { if (r.ok) setLibrary(await r.json()); })
        .catch(() => {});
      if (programsRes?.ok) setPrograms((await programsRes.json()).programs ?? []);
      if (logsRes.ok) {
        const page = await logsRes.json();
        setLogs(page);
        setHasMoreLogs(Array.isArray(page) && page.length === HISTORY_PAGE);
      }
    } finally {
      setLoading(false);
    }
  // The window is applied by reloadLogs; this first load uses the default.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { load(); }, [load]);

  // Group by and Sort are remembered on this device.
  useEffect(() => {
    try {
      const g = window.localStorage.getItem(GROUP_BY_KEY);
      const o = window.localStorage.getItem(SORT_KEY);
      if (g && (GROUP_BY as readonly string[]).includes(g)) setGroupByState(g as GroupBy);
      if (o && (SORTS as readonly string[]).includes(o)) setSortState(o as LibrarySort);
    } catch { /* storage blocked: use the defaults */ }
  }, []);
  const setGroupBy = (g: GroupBy) => {
    setGroupByState(g);
    try { window.localStorage.setItem(GROUP_BY_KEY, g); } catch { /* ignore */ }
  };
  const setSort = (o: LibrarySort) => {
    setSortState(o);
    try { window.localStorage.setItem(SORT_KEY, o); } catch { /* ignore */ }
  };

  // A new window reloads the list from its first page.
  const reloadLogs = useCallback(async () => {
    if (historyRange.error) return;
    const res = await offlineFetch(logsUrl(0));
    if (res.ok) {
      const page = await res.json();
      setLogs(page);
      setHasMoreLogs(Array.isArray(page) && page.length === HISTORY_PAGE);
    }
  }, [logsUrl, historyRange.error]);
  const firstWindow = useRef(true);
  useEffect(() => {
    if (firstWindow.current) {
      firstWindow.current = false;
      return;
    }
    reloadLogs();
  }, [reloadLogs]);

  const loadMoreLogs = async () => {
    setLoadingMore(true);
    try {
      const res = await offlineFetch(logsUrl(logs.length));
      if (res.ok) {
        const page = await res.json();
        setLogs((prev) => [...prev, ...page]);
        setHasMoreLogs(Array.isArray(page) && page.length === HISTORY_PAGE);
      }
    } finally {
      setLoadingMore(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this workout template?')) return;
    await offlineFetch(`/api/workouts/${id}`, { method: 'DELETE' });
    load();
  };

  const handleDeleteLog = async (id: string) => {
    if (!confirm('Delete this workout log?')) return;
    await offlineFetch(`/api/workouts/logs/${id}`, { method: 'DELETE' });
    load();
  };

  const handleDuplicateTemplate = async (t: Template) => {
    const res = await offlineFetch(`/api/workouts/${t.id}/duplicate`, { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      await load();
      if (data.template) {
        setEditingTemplate(data.template);
        setShowTemplateForm(true);
      }
    }
  };

  // ── Bulk edit and delete ──────────────────────────────────────────────────────
  // Each item goes through its own route, as a one-at-a-time edit or delete does.
  const startSelecting = (kind: 'templates' | 'programs') => {
    setBulkKind(kind);
    setExpandedId(null);
    bulk.stop();
    bulk.start();
  };
  const bulkNameOf = (id: string) =>
    (bulkKind === 'programs' ? programs.find((p) => p.id === id)?.name : allTemplates.find((t) => t.id === id)?.name) ?? 'One of them';
  const bulkSummary = (verb: string, one: string, many: string) => <R,>(r: BulkResult<R>) => {
    if (r.failed.length === 0) return { text: `${verb} ${countOf(r.done.length, one, many)}.`, error: false };
    const listed = r.failed.slice(0, 5).map((f) => `${bulkNameOf(f.id)} (${f.error})`).join('; ');
    const more = r.failed.length > 5 ? `; and ${r.failed.length - 5} more` : '';
    return {
      text: `${verb} ${countOf(r.done.length, one, many)}. Not done: ${listed}${more}. Those are still selected, so you can try again.`,
      error: true,
    };
  };
  const handleBulkDelete = async () => {
    setBulkDeleteOpen(false);
    const programsKind = bulkKind === 'programs';
    await bulk.run(
      [...bulk.selected],
      'Deleting',
      (id) => fetchOrThrow(programsKind ? `/api/workouts/programs/${id}` : `/api/workouts/${id}`, { method: 'DELETE' }),
      bulkSummary('Deleted', programsKind ? 'program' : 'workout', programsKind ? 'programs' : 'workouts'),
    );
    load();
  };
  const handleBulkEditTemplates = async (change: WorkoutBulkChange) => {
    setBulkEditOpen(false);
    await bulk.run(
      [...bulk.selected],
      'Saving',
      (id) => {
        const t = allTemplates.find((x) => x.id === id);
        const body: Record<string, unknown> = {};
        if (change.collection) body.collection = 'set' in change.collection ? change.collection.set : null;
        if (change.addTags.length > 0 || change.removeTags.length > 0) body.tags = changeTags(t?.tags ?? [], change.addTags, change.removeTags);
        if (change.visibility) body.visibility = change.visibility;
        if (change.favorite !== undefined) body.is_favorite = change.favorite;
        return fetchOrThrow(`/api/workouts/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      },
      bulkSummary('Saved', 'workout', 'workouts'),
    );
    load();
  };
  const handleBulkPause = async (paused: boolean) => {
    setBulkEditOpen(false);
    await bulk.run(
      [...bulk.selected],
      paused ? 'Pausing' : 'Resuming',
      (id) => fetchOrThrow(`/api/workouts/programs/${id}/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused }),
      }),
      bulkSummary(paused ? 'Paused' : 'Resumed', 'program', 'programs'),
    );
    load();
  };
  const selectingTemplates = bulk.selecting && bulkKind === 'templates';
  const selectingPrograms = bulk.selecting && bulkKind === 'programs';
  const selectButton = 'min-h-11 inline-flex items-center gap-1.5 px-3 text-sm font-medium text-sky-700 hover:text-sky-800';

  // Plain fetch: a favorite mark queued offline would flip back on the next load.
  const handleToggleFavorite = async (t: Template) => {
    const next = !t.is_favorite;
    setFavoriteError(null);
    setTemplates((list) => list.map((x) => (x.id === t.id ? { ...x, is_favorite: next } : x)));
    try {
      const res = await fetch(`/api/workouts/${t.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_favorite: next }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setTemplates((list) => list.map((x) => (x.id === t.id ? { ...x, is_favorite: !next } : x)));
      setFavoriteError(`${t.name} was not ${next ? 'added to' : 'taken off'} your favorites. Check your connection and try again.`);
    }
  };

  const handleToggleVisibility = async (t: Template, next: 'public' | 'private') => {
    await offlineFetch(`/api/workouts/${t.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: next }),
    });
    load();
  };

  // Plain fetch, not offlineFetch: a queued start would have no workout to open
  // and would leave an empty one behind when the queue synced.
  const handleStart = async (t?: Template) => {
    setStartError(null);
    setStarting(t?.id ?? 'empty');
    try {
      const res = await fetch('/api/workouts/logs/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ template_id: t?.id ?? null, date: todayLocal() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.id) {
        router.push(`/dashboard/workouts/${data.id}/session`);
        return;
      }
      setStartError(data.error || 'The workout could not be started. Try again.');
    } catch {
      setStartError('Starting a workout set by set needs a connection. Use Log to record it now and it saves when you are back online.');
    }
    setStarting(null);
  };

  const handleEditLog = async (logId: string) => {
    const res = await offlineFetch(`/api/workouts/logs/${logId}`);
    if (res.ok) {
      const data = await res.json();
      setEditingLog(data.workout ?? data);
    }
  };

  const handleDuplicateLog = async (logId: string) => {
    const res = await offlineFetch(`/api/workouts/logs/${logId}/duplicate`, { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      router.push(`/dashboard/workouts/${data.id}?edit=1`);
    }
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-10 flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-lime-600 border-t-transparent rounded-full" />
      </div>
    );
  }


  // The template list: groups from /api/workouts/library, then search, filters, sort and Group by.
  const infoById = new Map((library?.templates ?? []).map((info) => [info.id, info]));
  const items: LibraryTemplate[] = templates.map((t) => {
    const info = infoById.get(t.id);
    return { ...t, groups: info?.groups ?? [], last_used: info?.last_used ?? null, exercise_names: info?.exercise_names ?? t.workout_template_exercises.map((e) => e.name) };
  });
  const filtering = query.trim() !== '' || filters.length > 0;
  const chips = filterChips(items);
  const visible = sortLibrary(filterLibrary(items, query, filters), sort);
  const sections = groupLibrary(visible, groupBy);

  /** One template's card. A template listed in two groups gets its own expand key in each. */
  const renderTemplate = (t: LibraryTemplate, expandKey: string) => {
    if (selectingTemplates) {
      const checked = bulk.selected.has(t.id);
      return (
        <label className={`flex items-center gap-3 min-h-11 p-4 rounded-2xl border cursor-pointer transition ${checked ? 'border-sky-500 bg-sky-50' : 'border-gray-200 bg-white hover:bg-gray-50'}`}>
          <input type="checkbox" checked={checked} onChange={() => bulk.toggle(t.id)} className="w-5 h-5 shrink-0 accent-sky-600" />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-gray-900 truncate">{t.name}</span>
            <span className="block text-xs text-gray-600">
              {t.workout_template_exercises.length} exercises
              {t.collection ? ` · ${t.collection}` : ''}
              {t.tags && t.tags.length > 0 ? ` · ${t.tags.map((tag) => `#${tag}`).join(' ')}` : ''}
              {t.visibility === 'public' ? ' · Public' : ''}
            </span>
          </span>
        </label>
      );
    }
    const isExpanded = expandedId === expandKey;
    return (
              <div key={t.id} className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
                <div
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-4 cursor-pointer hover:bg-gray-50 transition"
                  onClick={() => setExpandedId(isExpanded ? null : expandKey)}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1 basis-48">
                    <div className="w-10 h-10 bg-lime-50 rounded-xl flex items-center justify-center shrink-0">
                      <Dumbbell className="w-5 h-5 text-lime-600" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900 truncate">{t.name}</p>
                      <p className="text-xs text-gray-500">
                        {t.workout_template_exercises.length} exercises
                        {t.estimated_duration_min ? ` · ~${t.estimated_duration_min} min` : ''}
                        {t.category ? ` · ${t.category}` : ''}
                        {t.use_count > 0 ? ` · Used ${t.use_count}x` : ''}
                        {t.collection ? ` · ${t.collection}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 max-w-full">
                    {library?.ready && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handleToggleFavorite(t); }}
                        aria-pressed={!!t.is_favorite}
                        aria-label={t.is_favorite ? `Take ${t.name} off your favorites` : `Add ${t.name} to your favorites, listed first`}
                        className="min-h-11 min-w-11 flex items-center justify-center rounded-lg hover:bg-gray-100 transition"
                      >
                        <Star className={`w-5 h-5 ${t.is_favorite ? 'fill-amber-400 text-amber-500' : 'text-gray-400'}`} aria-hidden="true" />
                      </button>
                    )}
                    {t.visibility === 'public' ? (
                      <button
                        onClick={(e) => { e.stopPropagation(); handleToggleVisibility(t, 'private'); }}
                        className="min-h-11 inline-flex items-center text-xs font-medium text-green-700 bg-green-50 border border-green-200 px-3 rounded-full hover:bg-green-100 transition"
                        aria-label={`${t.name} is public. Click to make private.`}
                      >
                        Public
                      </button>
                    ) : (
                      <button
                        onClick={(e) => { e.stopPropagation(); handleToggleVisibility(t, 'public'); }}
                        className="min-h-11 inline-flex items-center text-xs font-medium text-gray-700 bg-gray-100 border border-gray-200 px-3 rounded-full hover:bg-gray-200 transition"
                        aria-label={`${t.name} is private. Click to make public.`}
                      >
                        Private
                      </button>
                    )}
                    <button
                      onClick={(e) => { e.stopPropagation(); handleStart(t); }}
                      disabled={starting !== null}
                      aria-label={`Start ${t.name} and log it set by set`}
                      className="min-h-11 flex items-center gap-1 px-3 bg-sky-600 text-white rounded-lg text-xs font-medium hover:bg-sky-700 disabled:opacity-60 transition"
                    >
                      <ListChecks className="w-3.5 h-3.5" aria-hidden="true" /> {starting === t.id ? 'Starting...' : 'Start'}
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); setLogTemplate(t); }}
                      aria-label={`Log ${t.name} after the fact, one line per exercise`}
                      className="min-h-11 flex items-center gap-1 px-3 bg-lime-600 text-white rounded-lg text-xs font-medium hover:bg-lime-700 transition"
                    >
                      <Play className="w-3 h-3" aria-hidden="true" /> Log
                    </button>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setExpandedId(isExpanded ? null : expandKey); }}
                      aria-expanded={isExpanded}
                      aria-label={`${isExpanded ? 'Hide' : 'See'} the exercises in ${t.name}`}
                      className="min-h-11 flex items-center gap-1 px-2 rounded-lg text-xs font-medium text-gray-700 hover:bg-gray-100 transition"
                    >
                      {isExpanded ? 'Hide' : 'Exercises'}
                      {isExpanded ? <ChevronUp className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-gray-100 p-4 bg-gray-50">
                    {t.description && <p className="text-sm text-gray-600 mb-3">{t.description}</p>}
                    {t.purpose && t.purpose.length > 0 && (
                      <div className="flex flex-wrap gap-1 mb-3">
                        {t.purpose.map((p) => (
                          <span key={p} className="text-xs px-2 py-0.5 bg-fuchsia-50 text-fuchsia-700 rounded-full">{p}</span>
                        ))}
                      </div>
                    )}
                    {t.groups.length > 0 && (
                      <p className="text-xs text-gray-600 mb-3">
                        {t.groups.filter((g) => g.kind !== 'collection').map((g) => (g.kind === 'tag' ? `#${g.name}` : g.name)).join(' · ')}
                      </p>
                    )}
                    <WorkoutPreview templateId={t.id} />
                    <div className="flex flex-wrap gap-2 mt-3">
                      {t.visibility === 'public' ? (
                        <button onClick={() => setSuggestTemplate(t)}
                          className="text-xs text-fuchsia-600 hover:text-fuchsia-700 flex items-center gap-1" aria-label={`Suggest edit for ${t.name}`}>
                          <MessageSquarePlus className="w-3 h-3" /> Suggest Edit
                        </button>
                      ) : (
                        <button onClick={() => { setEditingTemplate(t); setShowTemplateForm(true); }}
                          className="text-xs text-sky-600 hover:text-sky-700 flex items-center gap-1" aria-label={`Edit ${t.name}`}>
                          <Edit3 className="w-3 h-3" /> Edit
                        </button>
                      )}
                      <button onClick={() => handleDuplicateTemplate(t)}
                        className="text-xs text-indigo-600 hover:text-indigo-700 flex items-center gap-1" aria-label={`Duplicate ${t.name} as private copy`}>
                        <Copy className="w-3 h-3" /> Duplicate
                      </button>
                      <button onClick={() => handleDelete(t.id)}
                        className="text-xs text-red-500 hover:text-red-600 flex items-center gap-1" aria-label={`Delete ${t.name}`}>
                        <Trash2 className="w-3 h-3" /> Delete
                      </button>
                    </div>
                    <ExportWorkoutButtons templateId={t.id} what={t.name} className="mt-3" />
                    <SendCopyButton kind="workout" id={t.id} what={t.name} className="mt-2" />
                  </div>
                )}
              </div>
    );
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Workouts</h1>
          <p className="text-sm text-gray-500 mt-0.5">Build templates & log your sessions</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => handleStart()}
            disabled={starting !== null}
            className="min-h-11 flex items-center gap-1.5 px-3 py-2 bg-sky-600 text-white rounded-xl text-sm font-medium hover:bg-sky-700 disabled:opacity-60 transition"
          >
            <ListChecks className="w-4 h-4" aria-hidden="true" />
            {starting === 'empty' ? 'Starting...' : 'Start Workout'}
          </button>
          <button
            onClick={() => setShowQuickLog(true)}
            className="min-h-11 flex items-center gap-1.5 px-3 py-2 bg-lime-600 text-white rounded-xl text-sm font-medium hover:bg-lime-700 transition"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            Quick Log
          </button>
          <button
            onClick={() => { setEditingTemplate(null); setShowTemplateForm(true); }}
            className="min-h-11 flex items-center gap-1.5 px-3 py-2 bg-gray-900 text-white rounded-xl text-sm font-medium hover:bg-gray-800 transition"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            New Template
          </button>
          <Link
            href="/dashboard/exercises"
            className="min-h-11 flex items-center gap-1.5 px-3 py-2 bg-fuchsia-50 text-fuchsia-700 rounded-xl text-sm font-medium hover:bg-fuchsia-100 transition"
          >
            <BookOpen className="w-4 h-4" aria-hidden="true" />
            Exercises
          </Link>
          <Link
            href="/dashboard/workouts/progress"
            className="min-h-11 flex items-center gap-1.5 px-3 py-2 bg-sky-50 text-sky-700 rounded-xl text-sm font-medium hover:bg-sky-100 transition"
          >
            <LineChart className="w-4 h-4" aria-hidden="true" />
            Progress
          </Link>
          <Link
            href="/dashboard/workouts/sharing"
            className="min-h-11 flex items-center gap-1.5 px-3 py-2 bg-sky-50 text-sky-700 rounded-xl text-sm font-medium hover:bg-sky-100 transition"
          >
            <UsersRound className="w-4 h-4" aria-hidden="true" />
            Share training
          </Link>
          <Link
            href="/dashboard/data/import/workouts"
            className="min-h-11 flex items-center gap-1.5 px-3 py-2 bg-fuchsia-50 text-fuchsia-700 rounded-xl text-sm font-medium hover:bg-fuchsia-100 transition"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            Import
          </Link>
          <a
            href="/api/workouts/logs/export"
            download
            className="min-h-11 flex items-center gap-1.5 px-3 py-2 bg-gray-100 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-200 transition"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Export
          </a>
        </div>
      </div>

      {startError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex items-start justify-between gap-3">
          <p>{startError}</p>
          <button
            type="button"
            onClick={() => setStartError(null)}
            className="min-h-11 min-w-11 -my-2 -mr-2 shrink-0 text-sm font-medium text-red-800 hover:underline"
          >
            Close
          </button>
        </div>
      )}

      <TrainerInboxBanner />

      <ConsistencyCard />

      {/* Tabs */}
      <div role="tablist" className="flex border-b border-gray-200">
        <button
          role="tab"
          aria-selected={tab === 'templates'}
          onClick={() => setTab('templates')}
          className={`min-h-11 px-4 py-2.5 text-sm font-medium border-b-2 transition ${tab === 'templates' ? 'border-lime-600 text-lime-700' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
        >
          Templates ({templates.length})
        </button>
        <button
          role="tab"
          aria-selected={tab === 'history'}
          onClick={() => setTab('history')}
          className={`min-h-11 px-4 py-2.5 text-sm font-medium border-b-2 transition ${tab === 'history' ? 'border-lime-600 text-lime-700' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
        >
          History ({logs.length})
        </button>
      </div>

      {/* Templates tab */}
      {tab === 'templates' && (
        <div className="space-y-3">
          {/* Nomad Longevity OS program card */}
          <Link
            href="/dashboard/workouts/nomad"
            className="flex items-center gap-4 p-4 bg-linear-to-br from-gray-900 to-indigo-900 rounded-2xl text-white hover:opacity-95 transition group"
          >
            <div className="w-11 h-11 bg-indigo-600/40 rounded-xl flex items-center justify-center shrink-0">
              <Activity className="w-6 h-6 text-indigo-300" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-sm">Nomad Longevity OS</p>
              <p className="text-xs text-indigo-300 mt-0.5">Structured routines for travelers · AM · PM · Hotel · Gym</p>
            </div>
            <span className="text-xs font-bold bg-indigo-600 px-2 py-0.5 rounded-full shrink-0">v1.1</span>
          </Link>

          {/* Programs: multi-week schedules of workouts */}
          <section aria-labelledby="programs-heading" className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 id="programs-heading" className="text-sm font-semibold text-gray-900">Programs</h2>
              <div className="flex flex-wrap justify-end">
                {programs.length > 0 && !selectingPrograms && (
                  <button type="button" onClick={() => startSelecting('programs')} className={selectButton} aria-label="Select programs to edit or delete together">
                    <CheckSquare className="w-4 h-4" aria-hidden="true" /> Select
                  </button>
                )}
                <Link
                  href="/dashboard/workouts/programs/new"
                  className="min-h-11 inline-flex items-center gap-1.5 px-3 text-sm font-medium text-sky-700 hover:text-sky-800"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" /> New program
                </Link>
                <Link
                  href="/dashboard/workouts/import-file"
                  className="min-h-11 inline-flex items-center gap-1.5 px-3 text-sm font-medium text-sky-700 hover:text-sky-800"
                >
                  <Upload className="w-4 h-4" aria-hidden="true" /> Import a program
                </Link>
              </div>
            </div>
            {programs.length === 0 ? (
              <p className="text-sm text-gray-600 bg-white border border-dashed border-gray-300 rounded-2xl px-4 py-3">
                No programs yet. A program schedules workouts by week and day and shows what comes next. Build one from your
                templates with New program, or import one from a program file.
              </p>
            ) : (
              programs.map((p) => {
                const next = p.days.find((d) => d.id === p.next_day_id);
                if (selectingPrograms) {
                  const checked = bulk.selected.has(p.id);
                  return (
                    <label key={p.id} className={`flex items-center gap-3 min-h-11 p-4 rounded-2xl border cursor-pointer transition ${checked ? 'border-sky-500 bg-sky-50' : 'border-gray-200 bg-white hover:bg-gray-50'}`}>
                      <input type="checkbox" checked={checked} onChange={() => bulk.toggle(p.id)} className="w-5 h-5 shrink-0 accent-sky-600" />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-gray-900 truncate">{p.name}</span>
                        <span className="block text-xs text-gray-600">{p.done} of {p.days.length} days done</span>
                      </span>
                    </label>
                  );
                }
                return (
                  <Link
                    key={p.id}
                    href={`/dashboard/workouts/programs/${p.id}`}
                    className="block bg-white border border-gray-200 rounded-2xl p-4 hover:border-gray-300 transition"
                  >
                    <p className="text-sm font-semibold text-gray-900">{p.name}</p>
                    <p className="text-xs text-gray-600 mt-0.5">
                      {p.done} of {p.days.length} days done
                      {next ? ` · Up next: week ${next.week_number}, day ${next.day_number}${next.label || next.template_name ? `, ${next.label || next.template_name}` : ''}` : ' · Finished'}
                    </p>
                    <div className="mt-2 h-1.5 rounded-full bg-gray-200 overflow-hidden" aria-hidden="true">
                      <div className="h-full bg-sky-600" style={{ width: `${p.days.length ? (p.done / p.days.length) * 100 : 0}%` }} />
                    </div>
                  </Link>
                );
              })
            )}
          </section>

          <div className="flex items-center justify-between gap-2 pt-2">
            <h2 className="text-sm font-semibold text-gray-900">Templates</h2>
            {templates.length > 0 && !selectingTemplates && (
              <button type="button" onClick={() => startSelecting('templates')} className={selectButton} aria-label="Select workouts to edit or delete together">
                <CheckSquare className="w-4 h-4" aria-hidden="true" /> Select
              </button>
            )}
          </div>

          {templates.length === 0 && (
            <div className="text-center py-12">
              <Dumbbell className="w-10 h-10 text-gray-300 mx-auto mb-3" />
              <p className="text-sm text-gray-500">No workout templates yet.</p>
              <button onClick={() => { setEditingTemplate(null); setShowTemplateForm(true); }}
                className="mt-3 text-sm text-lime-600 font-medium hover:text-lime-700">
                Create your first template
              </button>
            </div>
          )}

          {templates.length > 0 && (
            <LibraryToolbar
              query={query}
              onQuery={setQuery}
              chips={chips}
              filters={filters}
              onFilters={setFilters}
              groupBy={groupBy}
              onGroupBy={setGroupBy}
              sort={sort}
              onSort={setSort}
              shown={visible.length}
              total={items.length}
            />
          )}
          {favoriteError && <p role="alert" className="text-sm text-red-700">{favoriteError}</p>}

          {templates.length > 0 && visible.length === 0 && (
            <p className="text-sm text-gray-600 bg-white border border-dashed border-gray-300 rounded-2xl px-4 py-3">
              No workouts match. Take a filter off, or clear the search.
            </p>
          )}

          {sections.map((section) => {
            if (section.name === null) {
              return <div key="all" className="space-y-3">{section.items.map((t) => <div key={t.id}>{renderTemplate(t, t.id)}</div>)}</div>;
            }
            const sectionKey = `${groupBy}:${section.name}`;
            const open = filtering || openSections.has(sectionKey);
            const headingId = `section-${sectionKey.replace(/[^a-z0-9]+/gi, '-')}`;
            return (
              <section key={sectionKey} aria-labelledby={headingId} className="space-y-2">
                <div className="flex items-stretch gap-2">
                <h3 id={headingId} className="flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => setOpenSections((prev) => {
                      const next = new Set(prev);
                      if (next.has(sectionKey)) next.delete(sectionKey); else next.add(sectionKey);
                      return next;
                    })}
                    aria-expanded={open}
                    disabled={filtering}
                    className="w-full min-h-11 flex items-center justify-between gap-2 px-4 bg-white border border-gray-200 rounded-2xl text-left hover:bg-gray-50 disabled:cursor-default transition"
                  >
                    <span className="text-sm font-semibold text-gray-900">
                      {section.name} <span className="font-normal text-gray-600">({section.items.length})</span>
                    </span>
                    {open ? <ChevronUp className="w-4 h-4 text-gray-600" aria-hidden="true" /> : <ChevronDown className="w-4 h-4 text-gray-600" aria-hidden="true" />}
                  </button>
                </h3>
                {selectingTemplates && (() => {
                  const ids = section.items.map((t) => t.id);
                  const all = ids.every((id) => bulk.selected.has(id));
                  return (
                    <button
                      type="button"
                      onClick={() => (all ? bulk.unselectMany(ids) : bulk.selectMany(ids))}
                      aria-label={`${all ? 'Unselect' : 'Select'} all ${ids.length} in ${section.name}`}
                      className="shrink-0 min-h-11 px-3 rounded-2xl border border-gray-300 bg-white text-sm font-medium text-sky-700 hover:bg-gray-50"
                    >
                      {all ? 'Unselect' : `Select ${ids.length}`}
                    </button>
                  );
                })()}
                </div>
                {open && (
                  <div className="space-y-3 sm:pl-3 sm:border-l-2 sm:border-gray-200">
                    {groupBy === 'collection' && section.name !== NOT_GROUPED.collection && (
                      <div className="flex flex-col gap-2">
                        <ExportWorkoutButtons collection={section.name} what={`the ${section.name} collection`} />
                        <SendCopyButton kind="collection" collection={section.name} what={`the ${section.name} collection`} className="self-start" />
                      </div>
                    )}
                    {section.items.map((t) => <div key={t.id}>{renderTemplate(t, `${sectionKey}:${t.id}`)}</div>)}
                  </div>
                )}
              </section>
            );
          })}

          {bulk.selecting && (
            <BulkBar
              one={selectingPrograms ? 'program' : 'workout'}
              many={selectingPrograms ? 'programs' : 'workouts'}
              selected={bulk.selected.size}
              shown={selectingPrograms ? programs.length : visible.length}
              onSelectAllShown={() => bulk.selectMany(selectingPrograms ? programs.map((p) => p.id) : visible.map((t) => t.id))}
              onClear={bulk.clear}
              onDone={bulk.stop}
              onEdit={() => setBulkEditOpen(true)}
              onDelete={() => setBulkDeleteOpen(true)}
              progress={bulk.progress}
              message={bulk.message?.text}
              messageIsError={bulk.message?.error}
            />
          )}
          <WorkoutBulkEditModal
            isOpen={bulkEditOpen && selectingTemplates}
            count={bulk.selected.size}
            libraryReady={!!library?.ready}
            collections={library?.collections ?? []}
            onCancel={() => setBulkEditOpen(false)}
            onApply={handleBulkEditTemplates}
          />
          <ProgramBulkEditModal
            isOpen={bulkEditOpen && selectingPrograms}
            count={bulk.selected.size}
            onCancel={() => setBulkEditOpen(false)}
            onApply={handleBulkPause}
          />
          <BulkConfirmDialog
            isOpen={bulkDeleteOpen}
            title={`Delete ${countOf(bulk.selected.size, selectingPrograms ? 'program' : 'workout', selectingPrograms ? 'programs' : 'workouts')}?`}
            confirmLabel="Delete"
            onCancel={() => setBulkDeleteOpen(false)}
            onConfirm={handleBulkDelete}
          >
            {selectingPrograms ? (
              <p>Each program&apos;s schedule and the workouts in it are deleted. Workouts you logged from them stay in your history.</p>
            ) : (
              <p>The selected workout templates are deleted. Workouts you logged from them stay in your history. This cannot be undone.</p>
            )}
          </BulkConfirmDialog>
        </div>
      )}

      {/* History tab */}
      {tab === 'history' && (
        <div className="space-y-3">
          <div className="sm:max-w-sm">
            <PeriodFilter value={historyPeriod} onChange={setHistoryPeriod} today={today} error={historyRange.error} />
          </div>
          {logs.length === 0 && (
            <div className="text-center py-12">
              <Clock className="w-10 h-10 text-gray-300 mx-auto mb-3" aria-hidden="true" />
              <p className="text-sm text-gray-600">
                {historyPeriod.preset === 'all' ? 'No workouts logged yet.' : 'No workouts in this period. Choose a longer one.'}
              </p>
            </div>
          )}
          {logs.map((log) => (
            <div key={log.id} className="bg-white border border-gray-200 rounded-2xl p-4 cursor-pointer hover:border-gray-300 transition" onClick={() => router.push(`/dashboard/workouts/${log.id}`)}>
              <div className="flex items-center justify-between mb-2">
                <div>
                  <p className="text-sm font-semibold text-gray-900">
                    {log.name}
                    {isInProgress(log) && (
                      <span className="ml-2 align-middle text-xs font-medium text-sky-800 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-full">In progress</span>
                    )}
                  </p>
                  <p className="text-xs text-gray-500">
                    {log.date}
                    {log.started_at ? ` · ${new Date(log.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                    {log.duration_min ? ` · ${log.duration_min} min` : ''}
                    {log.overall_feeling ? ` · Feeling: ${log.overall_feeling}/5` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  {isInProgress(log) && (
                    <Link
                      href={`/dashboard/workouts/${log.id}/session`}
                      className="min-h-11 flex items-center px-3 rounded-lg bg-sky-600 text-white text-xs font-medium hover:bg-sky-700 transition"
                      aria-label={`Resume ${log.name}`}
                    >
                      Resume
                    </Link>
                  )}
                  {/* A workout logged set by set is edited on its own screen, where each set can be changed. */}
                  <button
                    onClick={() => (isSetBySet(log) ? router.push(`/dashboard/workouts/${log.id}/session`) : handleEditLog(log.id))}
                    className="p-1 text-gray-400 hover:text-sky-600"
                    aria-label={`Edit ${log.name}`}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => handleDuplicateLog(log.id)} className="p-1 text-gray-400 hover:text-indigo-600" aria-label={`Duplicate ${log.name}`}>
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => setLinkingLogId(log.id)} className="p-1 text-gray-400 hover:text-sky-600" aria-label={`Link activities for ${log.name}`}>
                    <Link2 className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => handleDeleteLog(log.id)} className="p-1 text-red-400 hover:text-red-600" aria-label={`Delete ${log.name}`}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              {log.purpose && log.purpose.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-2">
                  {log.purpose.map((p) => (
                    <span key={p} className="text-xs px-1.5 py-0.5 bg-fuchsia-50 text-fuchsia-700 rounded-full">{p}</span>
                  ))}
                </div>
              )}
              {log.notes && <p className="text-xs text-gray-500 mb-2">{log.notes}</p>}
              {log.workout_log_exercises.length > 0 && (
                <div className="space-y-1">
                  {log.workout_log_exercises.map((ex, i) => (
                    <div key={i} className="flex items-center justify-between text-xs bg-gray-50 rounded-lg px-2.5 py-1.5">
                      <span className="text-gray-700 font-medium">{ex.name}</span>
                      <span className="text-gray-500">
                        {[
                          ex.sets_completed != null ? `${ex.sets_completed}s` : null,
                          ex.reps_completed != null ? `${ex.reps_completed}r` : null,
                          ex.weight_lbs != null ? `${ex.weight_lbs}lb` : null,
                          ex.rpe != null ? `RPE ${ex.rpe}` : null,
                        ].filter(Boolean).join(' × ') || '—'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
          {hasMoreLogs && (
            <button
              type="button"
              onClick={loadMoreLogs}
              disabled={loadingMore}
              className="w-full min-h-11 rounded-xl border border-gray-300 bg-white text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60"
            >
              {loadingMore ? 'Loading...' : 'Show more workouts'}
            </button>
          )}
        </div>
      )}

      {/* Template Form Modal */}
      <WorkoutTemplateForm
        isOpen={showTemplateForm}
        onClose={() => { setShowTemplateForm(false); setEditingTemplate(null); }}
        onSaved={load}
        initial={editingTemplate}
      />

      {/* Log from Template Modal */}
      <WorkoutLogForm
        isOpen={!!logTemplate}
        onClose={() => setLogTemplate(null)}
        onSaved={() => { setTab('history'); load(); }}
        onWorkoutLogged={(logId) => { setFeedbackLogId(logId); setFeedbackWorkoutName(logTemplate?.name); setFeedbackOpen(true); }}
        template={logTemplate}
      />

      {/* Quick Log Modal */}
      <WorkoutLogForm
        isOpen={showQuickLog}
        onClose={() => setShowQuickLog(false)}
        onSaved={() => { setTab('history'); load(); }}
        onWorkoutLogged={(logId) => { setFeedbackLogId(logId); setFeedbackWorkoutName(undefined); setFeedbackOpen(true); }}
        title="Log Workout"
      />

      <ActivityLinkModal
        isOpen={!!linkingLogId}
        onClose={() => setLinkingLogId(null)}
        entityType="workout"
        entityId={linkingLogId || ''}
        title="Link Workout"
      />

      <WorkoutFeedbackModal
        isOpen={feedbackOpen}
        onClose={() => { setFeedbackOpen(false); setFeedbackLogId(undefined); setFeedbackWorkoutName(undefined); }}
        workoutLogId={feedbackLogId}
        workoutName={feedbackWorkoutName}
      />

      {/* Edit existing log modal — conditionally mounted so form state initialises from existingLog */}
      {editingLog && (
        <WorkoutLogForm
          key={editingLog.id}
          isOpen
          onClose={() => setEditingLog(null)}
          onSaved={() => { setEditingLog(null); load(); }}
          existingLog={editingLog}
        />
      )}

      {suggestTemplate && (
        <SuggestWorkoutEditModal
          isOpen={!!suggestTemplate}
          onClose={() => setSuggestTemplate(null)}
          templateId={suggestTemplate.id}
          templateName={suggestTemplate.name}
        />
      )}
    </div>
  );
}
