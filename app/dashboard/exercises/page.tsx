'use client';

import { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { ListChecks, Plus, Download, Upload, Search, Loader2, Copy, Trash2, Pencil, BookOpen, Check, ChevronDown, ChevronUp, Info, Dumbbell, CheckSquare } from 'lucide-react';
import BulkBar from '@/components/ui/BulkBar';
import BulkConfirmDialog from '@/components/ui/BulkConfirmDialog';
import BulkFieldEditModal from '@/components/ui/BulkFieldEditModal';
import { useBulkSelection } from '@/lib/hooks/useBulkSelection';
import { countOf, fetchOrThrow, type BulkResult } from '@/lib/bulk/run-bulk';
import { offlineFetch } from '@/lib/offline/offline-fetch';
import ExerciseFormModal from '@/components/exercises/ExerciseFormModal';
import { matchesExerciseSearch, rankExerciseMatches } from '@/lib/exercises/search';
import Link from 'next/link';

interface Category {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
}

interface Exercise {
  id: string;
  name: string;
  category_id: string | null;
  difficulty: string | null;
  exercise_categories: Category | null;
  primary_muscles: string[] | null;
  instructions: string | null;
  media_url: string | null;
  use_count: number;
  is_active: boolean;
  equipment_needed: string | null;
}

interface SystemExercise {
  id: string;
  name: string;
  category: string;
  instructions: string | null;
  form_cues: string | null;
  primary_muscles: string[] | null;
  difficulty: string;
  equipment_needed: string;
  /** Other common names: "DB RDL" for Dumbbell Romanian Deadlift. */
  aliases?: string[] | null;
}

const EQUIPMENT_LABELS: Record<string, string> = {
  none: 'No Equipment',
  minimal: 'Minimal Equipment',
  gym: 'Gym',
};

const DIFFICULTY_COLORS: Record<string, string> = {
  beginner:     'bg-green-50 text-green-700',
  intermediate: 'bg-amber-50 text-amber-700',
  advanced:     'bg-red-50 text-red-700',
};

const SYS_CATEGORIES = ['Push', 'Pull', 'Legs', 'Core', 'Cardio', 'Flexibility', 'Full Body'];

export default function ExerciseLibraryPage() {
  const searchParams = useSearchParams();
  const initialSearch = searchParams.get('search') ?? '';
  const initialTab = (searchParams.get('tab') === 'system' ? 'system' : 'mine') as 'mine' | 'system';

  const [tab, setTab] = useState<'mine' | 'system'>(initialTab);

  // My Library state
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(initialSearch);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [showForm, setShowForm] = useState(false);
  const [editExercise, setEditExercise] = useState<Exercise | null>(null);
  const [showCatManager, setShowCatManager] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  // My Library equipment filter
  const [equipmentFilter, setEquipmentFilter] = useState<string>('all');

  // System Library state
  const [sysExercises, setSysExercises] = useState<SystemExercise[]>([]);
  const [sysLoading, setSysLoading] = useState(false);
  const [sysSearch, setSysSearch] = useState(initialTab === 'system' ? initialSearch : '');
  const [sysEquipment, setSysEquipment] = useState<string>('all');
  const [sysCategory, setSysCategory] = useState<string>('all');
  const [sysCopying, setSysCopying] = useState<Set<string>>(new Set());
  const [sysCopied, setSysCopied] = useState<Set<string>>(new Set());
  const [sysLoaded, setSysLoaded] = useState(false);
  const [expandedSysId, setExpandedSysId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [exRes, catRes] = await Promise.all([
      offlineFetch('/api/exercises?sort=name&dir=asc'),
      offlineFetch('/api/exercises/categories'),
    ]);
    const exData = await exRes.json();
    const catData = await catRes.json();
    setExercises(exData.exercises || []);
    setCategories(catData.categories || []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const loadSystemLibrary = useCallback(async () => {
    if (sysLoaded) return;
    setSysLoading(true);
    const res = await offlineFetch('/api/exercises/system');
    if (res.ok) {
      const d = await res.json();
      setSysExercises(d.exercises || []);
    }
    setSysLoading(false);
    setSysLoaded(true);
  }, [sysLoaded]);

  useEffect(() => {
    if (tab === 'system') loadSystemLibrary();
  }, [tab, loadSystemLibrary]);

  // Mark system exercises the user already has
  useEffect(() => {
    if (sysExercises.length === 0 || exercises.length === 0) return;
    const userNames = new Set(exercises.map((e) => e.name.toLowerCase()));
    const alreadyHave = new Set(
      sysExercises
        .filter((se) => userNames.has(se.name.toLowerCase()))
        .map((se) => se.id),
    );
    setSysCopied(alreadyHave);
  }, [sysExercises, exercises]);

  const filtered = exercises.filter((ex) => {
    if (categoryFilter !== 'all' && ex.category_id !== categoryFilter) return false;
    if (equipmentFilter !== 'all') {
      // null equipment_needed is treated as 'none' (bodyweight / unspecified)
      const eq = ex.equipment_needed ?? 'none';
      if (eq !== equipmentFilter) return false;
    }
    if (search && !matchesExerciseSearch(ex, search)) return false;
    return true;
  });

  // Search matches the name or any other common name, best matches first.
  const sysInScope = sysExercises.filter((ex) => {
    if (sysCategory !== 'all' && ex.category !== sysCategory) return false;
    if (sysEquipment !== 'all' && ex.equipment_needed !== sysEquipment) return false;
    return true;
  });
  const sysFiltered = sysSearch.trim() ? rankExerciseMatches(sysInScope, sysSearch) : sysInScope;
  /** The other name that matched, when the search did not match the listed name. */
  const sysMatchedAlias = (ex: SystemExercise): string | null => {
    if (!sysSearch.trim() || matchesExerciseSearch({ name: ex.name }, sysSearch)) return null;
    return (ex.aliases ?? []).find((alias) => matchesExerciseSearch({ name: alias }, sysSearch)) ?? null;
  };

  const handleDuplicate = async (id: string) => {
    const res = await offlineFetch(`/api/exercises/${id}/duplicate`, { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      await load();
      if (data.exercise) {
        setEditExercise(data.exercise);
        setShowForm(true);
      }
    }
  };

  const handleDelete = async (id: string) => {
    await offlineFetch(`/api/exercises/${id}`, { method: 'DELETE' });
    load();
  };

  // ── Bulk edit and delete ──────────────────────────────────────────────────────
  // Each exercise goes through its own route: one used in a workout or a log is
  // retired (kept for its history, hidden from the library) instead of deleted.
  const bulk = useBulkSelection();
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const nameOf = (id: string) => exercises.find((e) => e.id === id)?.name ?? 'One of them';
  const failures = <R,>(r: BulkResult<R>) => {
    if (r.failed.length === 0) return '';
    const listed = r.failed.slice(0, 5).map((f) => `${nameOf(f.id)} (${f.error})`).join('; ');
    return ` Not done: ${listed}${r.failed.length > 5 ? `; and ${r.failed.length - 5} more` : ''}. Those are still selected, so you can try again.`;
  };
  const handleBulkDelete = async () => {
    setBulkDeleteOpen(false);
    await bulk.run(
      [...bulk.selected],
      'Deleting',
      (id) => fetchOrThrow(`/api/exercises/${id}`, { method: 'DELETE' }),
      (r) => {
        const retired = r.done.filter((d) => d.value.soft_deleted === true).length;
        const deleted = r.done.length - retired;
        const parts = [`Deleted ${countOf(deleted, 'exercise', 'exercises')}.`];
        if (retired > 0) parts.push(`${countOf(retired, 'exercise was', 'exercises were')} used in a workout or a log, so ${retired === 1 ? 'it was' : 'they were'} retired instead: hidden from your library, kept in your history.`);
        return { text: parts.join(' ') + failures(r), error: r.failed.length > 0 };
      },
    );
    load();
  };
  const handleBulkEdit = async (changes: Record<string, string>) => {
    setBulkEditOpen(false);
    const body: Record<string, unknown> = {};
    if (changes.category_id) body.category_id = changes.category_id === 'none' ? null : changes.category_id;
    if (changes.equipment_needed) body.equipment_needed = changes.equipment_needed;
    await bulk.run(
      [...bulk.selected],
      'Saving',
      (id) => fetchOrThrow(`/api/exercises/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      (r) => ({ text: `Saved ${countOf(r.done.length, 'exercise', 'exercises')}.${failures(r)}`, error: r.failed.length > 0 }),
    );
    load();
  };

  const handleAddCategory = async () => {
    if (!newCatName.trim()) return;
    await offlineFetch('/api/exercises/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newCatName.trim() }),
    });
    setNewCatName('');
    const catRes = await offlineFetch('/api/exercises/categories');
    const catData = await catRes.json();
    setCategories(catData.categories || []);
  };

  const handleDeleteCategory = async (id: string) => {
    const res = await offlineFetch(`/api/exercises/categories/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setCategories((prev) => prev.filter((c) => c.id !== id));
      if (categoryFilter === id) setCategoryFilter('all');
    }
  };

  const handleAddToLibrary = async (sysEx: SystemExercise) => {
    if (sysCopied.has(sysEx.id) || sysCopying.has(sysEx.id)) return;
    setSysCopying((prev) => new Set(prev).add(sysEx.id));
    try {
      const res = await fetch(`/api/exercises/system/${sysEx.id}`, { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setSysCopied((prev) => new Set(prev).add(sysEx.id));
        await load();
        if (!data.already_exists && data.item) {
          // Switch to My Library tab and open edit modal for the new copy
          setTab('mine');
          setEditExercise(data.item);
          setShowForm(true);
        } else if (data.already_exists) {
          setTab('mine');
        }
      }
    } finally {
      setSysCopying((prev) => { const next = new Set(prev); next.delete(sysEx.id); return next; });
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 sm:py-10 space-y-6">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 flex items-center gap-3">
            <ListChecks className="w-7 h-7 text-fuchsia-600 shrink-0" />
            Exercise Library
          </h1>
          <p className="text-gray-600 text-sm mt-1">
            {exercises.length} exercise{exercises.length !== 1 ? 's' : ''} across {categories.length} categories
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => { setEditExercise(null); setShowForm(true); }}
            className="px-4 py-2 bg-fuchsia-600 text-white rounded-lg text-sm font-medium hover:bg-fuchsia-700 flex items-center gap-2"
          >
            <Plus className="w-4 h-4" /> New Exercise
          </button>
          <Link href="/dashboard/data/import/exercises"
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-1.5">
            <Upload className="w-4 h-4" /> Import
          </Link>
          <a href="/api/exercises/export" download
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-1.5">
            <Download className="w-4 h-4" /> Export
          </a>
          <Link href="/dashboard/workouts"
            className="min-h-11 px-3 py-2 bg-lime-50 text-lime-800 rounded-lg text-sm font-medium hover:bg-lime-100 flex items-center gap-1.5">
            <Dumbbell className="w-4 h-4" aria-hidden="true" /> Workouts
          </Link>
        </div>
      </header>

      {/* Tab toggle */}
      <div className="flex gap-1 bg-gray-100 p-1 rounded-lg w-fit">
        <button
          onClick={() => setTab('mine')}
          className={`px-4 py-1.5 rounded text-sm font-medium transition ${
            tab === 'mine' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-600 hover:text-gray-800'
          }`}
        >
          My Library
        </button>
        <button
          onClick={() => setTab('system')}
          className={`px-4 py-1.5 rounded text-sm font-medium transition flex items-center gap-1.5 ${
            tab === 'system' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-600 hover:text-gray-800'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
          System Library
        </button>
      </div>

      {tab === 'mine' && (
        <>
          {/* Category filter */}
          <div className="flex gap-1.5 flex-wrap">
            <button
              onClick={() => setCategoryFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition border ${
                categoryFilter === 'all'
                  ? 'bg-fuchsia-600 text-white border-fuchsia-600'
                  : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400'
              }`}
            >
              All
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                onClick={() => setCategoryFilter(c.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition border ${
                  categoryFilter === c.id
                    ? 'bg-fuchsia-600 text-white border-fuchsia-600'
                    : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400'
                }`}
              >
                {c.name}
              </button>
            ))}
            <button
              onClick={() => setShowCatManager(!showCatManager)}
              className="px-2 py-1.5 rounded-lg text-xs text-gray-500 border border-dashed border-gray-300 hover:border-gray-400"
            >
              + Manage
            </button>
          </div>

          {/* Equipment filter + search */}
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex gap-1.5 flex-wrap flex-1">
              {(['all', 'none', 'minimal', 'gym'] as const).map((eq) => (
                <button
                  key={eq}
                  onClick={() => setEquipmentFilter(eq)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition border ${
                    equipmentFilter === eq
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400'
                  }`}
                >
                  {eq === 'all' ? 'All Equipment' : EQUIPMENT_LABELS[eq]}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-2.5 w-4 h-4 text-gray-400" aria-hidden="true" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg text-sm"
                placeholder="Search exercises..."
              />
            </div>
          </div>

          {/* Category manager */}
          {showCatManager && (
            <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-semibold text-gray-700">Manage Categories</h3>
              <div className="flex flex-wrap gap-2">
                {categories.map((c) => (
                  <span key={c.id} className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 rounded text-xs text-gray-700">
                    {c.name}
                    <button onClick={() => handleDeleteCategory(c.id)}
                      className="text-gray-400 hover:text-red-500" aria-label={`Delete ${c.name} category`}>
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-2">
                <input value={newCatName} onChange={(e) => setNewCatName(e.target.value)}
                  className="px-3 py-1.5 border border-gray-300 rounded text-sm flex-1"
                  placeholder="New category name" onKeyDown={(e) => e.key === 'Enter' && handleAddCategory()} />
                <button onClick={handleAddCategory}
                  className="px-3 py-1.5 bg-fuchsia-600 text-white rounded text-sm font-medium hover:bg-fuchsia-700">
                  Add
                </button>
              </div>
            </div>
          )}

          {!loading && filtered.length > 0 && !bulk.selecting && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={bulk.start}
                aria-label="Select exercises to edit or delete together"
                className="min-h-11 inline-flex items-center gap-1.5 px-3 text-sm font-medium text-fuchsia-700 hover:text-fuchsia-800"
              >
                <CheckSquare className="w-4 h-4" aria-hidden="true" /> Select
              </button>
            </div>
          )}

          {/* Exercise grid */}
          {loading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="w-8 h-8 animate-spin text-fuchsia-600" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-12 space-y-3">
              <p className="text-gray-500">
                {search || categoryFilter !== 'all'
                  ? 'No exercises match your filters.'
                  : 'No exercises yet. Create your first one or browse the System Library.'}
              </p>
              {!search && categoryFilter === 'all' && (
                <button
                  onClick={() => setTab('system')}
                  className="px-4 py-2 text-sm bg-fuchsia-600 text-white rounded-lg hover:bg-fuchsia-700 font-medium"
                >
                  Browse System Library
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtered.map((ex) => bulk.selecting ? (
                <label
                  key={ex.id}
                  className={`flex items-center gap-3 min-h-11 p-4 rounded-xl border cursor-pointer transition ${bulk.selected.has(ex.id) ? 'border-sky-500 bg-sky-50' : 'border-gray-200 bg-white hover:bg-gray-50'}`}
                >
                  <input type="checkbox" checked={bulk.selected.has(ex.id)} onChange={() => bulk.toggle(ex.id)} className="w-5 h-5 shrink-0 accent-sky-600" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-gray-900 truncate">{ex.name}</span>
                    <span className="block text-xs text-gray-600">
                      {[ex.exercise_categories?.name, ex.equipment_needed ? EQUIPMENT_LABELS[ex.equipment_needed] ?? ex.equipment_needed : null, `used ${ex.use_count} time${ex.use_count !== 1 ? 's' : ''}`].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </label>
              ) : (
                <div key={ex.id} className="bg-white border border-gray-200 rounded-xl p-4 hover:shadow-sm transition group flex flex-col gap-3">
                  <Link href={`/dashboard/exercises/${ex.id}`} className="block flex-1">
                    <div className="flex items-start justify-between mb-1.5 gap-2">
                      <h3 className="font-semibold text-gray-900 text-sm group-hover:text-fuchsia-700 transition">
                        {ex.name}
                      </h3>
                      {ex.difficulty && (
                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0 ${DIFFICULTY_COLORS[ex.difficulty] || 'bg-gray-100 text-gray-600'}`}>
                          {ex.difficulty}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1 mb-2">
                      {ex.exercise_categories && (
                        <span className="text-[10px] px-1.5 py-0.5 bg-gray-100 text-gray-600 rounded">
                          {ex.exercise_categories.name}
                        </span>
                      )}
                      {ex.equipment_needed && (
                        <span className="text-[10px] px-1.5 py-0.5 bg-indigo-50 text-indigo-600 rounded">
                          {EQUIPMENT_LABELS[ex.equipment_needed] || ex.equipment_needed}
                        </span>
                      )}
                    </div>
                    {ex.primary_muscles && ex.primary_muscles.length > 0 && (
                      <div className="flex flex-wrap gap-1 mb-2">
                        {ex.primary_muscles.slice(0, 3).map((m) => (
                          <span key={m} className="text-[10px] px-1.5 py-0.5 bg-fuchsia-50 text-fuchsia-700 rounded">
                            {m}
                          </span>
                        ))}
                        {ex.primary_muscles.length > 3 && (
                          <span className="text-[10px] text-gray-400">+{ex.primary_muscles.length - 3}</span>
                        )}
                      </div>
                    )}
                    {ex.instructions && (
                      <p className="text-xs text-gray-500 line-clamp-2 mb-2">{ex.instructions}</p>
                    )}
                    <p className="text-xs text-gray-400">Used {ex.use_count} time{ex.use_count !== 1 ? 's' : ''}</p>
                  </Link>
                  <div className="flex items-center gap-1 pt-2 border-t border-gray-100">
                    <button onClick={() => { setEditExercise(ex); setShowForm(true); }}
                      className="p-1.5 rounded text-gray-400 hover:text-fuchsia-600 hover:bg-fuchsia-50" aria-label={`Edit ${ex.name}`}>
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => handleDuplicate(ex.id)}
                      className="p-1.5 rounded text-gray-400 hover:text-indigo-600 hover:bg-indigo-50" aria-label={`Duplicate ${ex.name}`}>
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => handleDelete(ex.id)}
                      className="p-1.5 rounded text-gray-400 hover:text-red-600 hover:bg-red-50" aria-label={`Delete ${ex.name}`}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {bulk.selecting && (
            <BulkBar
              one="exercise"
              many="exercises"
              selected={bulk.selected.size}
              shown={filtered.length}
              onSelectAllShown={() => bulk.selectMany(filtered.map((ex) => ex.id))}
              onClear={bulk.clear}
              onDone={bulk.stop}
              onEdit={() => setBulkEditOpen(true)}
              onDelete={() => setBulkDeleteOpen(true)}
              progress={bulk.progress}
              message={bulk.message?.text}
              messageIsError={bulk.message?.error}
            />
          )}
          <BulkFieldEditModal
            isOpen={bulkEditOpen}
            title={`Edit ${countOf(bulk.selected.size, 'exercise', 'exercises')}`}
            fields={[
              { key: 'category_id', label: 'Category', options: [...categories.map((c) => ({ value: c.id, label: c.name })), { value: 'none', label: 'No category' }] },
              { key: 'equipment_needed', label: 'Equipment needed', options: Object.entries(EQUIPMENT_LABELS).map(([value, label]) => ({ value, label })) },
            ]}
            onCancel={() => setBulkEditOpen(false)}
            onApply={handleBulkEdit}
          />
          <BulkConfirmDialog
            isOpen={bulkDeleteOpen}
            title={`Delete ${countOf(bulk.selected.size, 'exercise', 'exercises')}?`}
            confirmLabel="Delete"
            onCancel={() => setBulkDeleteOpen(false)}
            onConfirm={handleBulkDelete}
          >
            <p>Exercises no workout or log uses are deleted, with their photos and audio.</p>
            <p>An exercise a workout template or a logged workout uses is retired instead: it leaves your library and pickers, and your history keeps it.</p>
          </BulkConfirmDialog>
        </>
      )}

      {tab === 'system' && (
        <>
          <div className="bg-sky-50 border border-sky-200 rounded-xl px-4 py-3 text-sm text-sky-700">
            Browse 100+ exercises for home (bodyweight and equipment) and gym use. Click <strong>Add to My Library</strong> to copy any exercise into your personal library.
          </div>

          {/* Category filter */}
          <div className="flex gap-1.5 flex-wrap">
            <button
              onClick={() => setSysCategory('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition border ${
                sysCategory === 'all'
                  ? 'bg-fuchsia-600 text-white border-fuchsia-600'
                  : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400'
              }`}
            >
              All
            </button>
            {SYS_CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => setSysCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition border ${
                  sysCategory === cat
                    ? 'bg-fuchsia-600 text-white border-fuchsia-600'
                    : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Equipment filter + search */}
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex gap-1.5 flex-wrap flex-1">
              {(['all', 'none', 'minimal', 'gym'] as const).map((eq) => (
                <button
                  key={eq}
                  onClick={() => setSysEquipment(eq)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition border ${
                    sysEquipment === eq
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400'
                  }`}
                >
                  {eq === 'all' ? 'All Equipment' : EQUIPMENT_LABELS[eq]}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-2.5 w-4 h-4 text-gray-400" aria-hidden="true" />
              <input
                value={sysSearch}
                onChange={(e) => setSysSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg text-sm"
                placeholder="Search system exercises..."
                aria-label="Search system exercises"
              />
            </div>
          </div>

          {sysLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="w-8 h-8 animate-spin text-fuchsia-600" />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {sysFiltered.map((ex) => {
                const added    = sysCopied.has(ex.id);
                const copying  = sysCopying.has(ex.id);
                const isExpanded = expandedSysId === ex.id;
                return (
                  <div key={ex.id} className="bg-white border border-gray-200 rounded-xl overflow-hidden flex flex-col">
                    {/* Card header — click to expand */}
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedSysId(isExpanded ? null : ex.id)}
                      className="w-full text-left p-4 hover:bg-gray-50 transition-colors"
                    >
                      <div className="flex items-start justify-between mb-1.5 gap-2">
                        <h3 className="font-semibold text-gray-900 text-sm">
                          {ex.name}
                          {sysMatchedAlias(ex) && (
                            <span className="block text-xs font-normal text-gray-600">also called {sysMatchedAlias(ex)}</span>
                          )}
                        </h3>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${DIFFICULTY_COLORS[ex.difficulty] || 'bg-gray-100 text-gray-600'}`}>
                            {ex.difficulty}
                          </span>
                          {isExpanded
                            ? <ChevronUp className="w-3.5 h-3.5 text-gray-400" aria-hidden="true" />
                            : <ChevronDown className="w-3.5 h-3.5 text-gray-400" aria-hidden="true" />}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1 mb-2">
                        <span className="text-[10px] px-1.5 py-0.5 bg-gray-100 text-gray-600 rounded">{ex.category}</span>
                        <span className="text-[10px] px-1.5 py-0.5 bg-indigo-50 text-indigo-600 rounded">
                          {EQUIPMENT_LABELS[ex.equipment_needed] || ex.equipment_needed}
                        </span>
                      </div>
                      {ex.primary_muscles && ex.primary_muscles.length > 0 && (
                        <div className="flex flex-wrap gap-1 mb-2">
                          {(isExpanded ? ex.primary_muscles : ex.primary_muscles.slice(0, 3)).map((m) => (
                            <span key={m} className="text-[10px] px-1.5 py-0.5 bg-fuchsia-50 text-fuchsia-700 rounded">{m}</span>
                          ))}
                          {!isExpanded && ex.primary_muscles.length > 3 && (
                            <span className="text-[10px] text-gray-400">+{ex.primary_muscles.length - 3} more</span>
                          )}
                        </div>
                      )}
                      {ex.instructions && !isExpanded && (
                        <p className="text-xs text-gray-500 line-clamp-2">{ex.instructions}</p>
                      )}
                    </button>

                    {/* Expanded detail panel */}
                    {isExpanded && (
                      <div className="border-t border-gray-100 bg-gray-50 px-4 pb-3 space-y-3">
                        {ex.instructions && (
                          <div className="pt-3">
                            <p className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide mb-1">Instructions</p>
                            <p className="text-xs text-gray-700 leading-relaxed whitespace-pre-wrap">{ex.instructions}</p>
                          </div>
                        )}
                        {ex.form_cues && (
                          <div className="bg-amber-50 border border-amber-100 rounded-lg p-2.5">
                            <p className="text-[10px] font-semibold text-amber-700 uppercase tracking-wide mb-1 flex items-center gap-1">
                              <Info className="w-3 h-3" aria-hidden="true" /> Things to Watch For
                            </p>
                            <p className="text-xs text-amber-900 leading-relaxed">{ex.form_cues}</p>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Add to Library button */}
                    <div className="p-4 pt-0 mt-auto">
                      <button
                        onClick={() => handleAddToLibrary(ex)}
                        disabled={added || copying}
                        className={`w-full py-2 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                          added
                            ? 'bg-green-50 text-green-700 border border-green-200 cursor-default'
                            : 'bg-fuchsia-600 text-white hover:bg-fuchsia-700 disabled:opacity-50'
                        }`}
                      >
                        {copying ? (
                          <><Loader2 className="w-3 h-3 animate-spin" /> Adding...</>
                        ) : added ? (
                          <><Check className="w-3 h-3" /> Added — Edit in My Library</>
                        ) : (
                          <>+ Add to My Library &amp; Edit</>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
              {sysFiltered.length === 0 && (
                <div className="col-span-full text-center py-10 text-gray-500 text-sm">
                  No exercises match your filters.
                </div>
              )}
            </div>
          )}
        </>
      )}

      <ExerciseFormModal
        isOpen={showForm}
        onClose={() => { setShowForm(false); setEditExercise(null); }}
        onSaved={load}
        initial={editExercise ? { ...editExercise, exercise_equipment: [] } : undefined}
        categories={categories}
      />
    </div>
  );
}
