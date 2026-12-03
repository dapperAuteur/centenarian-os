'use client';

import { useState, useEffect, useRef } from 'react';
import { Search, ChevronDown, Dumbbell, Plus } from 'lucide-react';
import { offlineFetch, isQueuedResponse } from '@/lib/offline/offline-fetch';
import { matchesExerciseSearch, normalizeExerciseSearch, rankExerciseMatches } from '@/lib/exercises/search';

interface Exercise {
  id: string;
  name: string;
  category_id: string | null;
  exercise_categories: { id: string; name: string; color: string | null } | null;
  default_sets: number | null;
  default_reps: number | null;
  default_weight_lbs: number | null;
  default_duration_sec: number | null;
  default_rest_sec: number | null;
  is_bodyweight_default?: boolean;
  is_timed_default?: boolean;
  per_side_default?: boolean;
}

interface SystemExercise {
  id: string;
  name: string;
  category: string;
  aliases?: string[] | null;
}

// System exercises shown before the user types anything.
const SYSTEM_PREVIEW = 30;

interface Props {
  value: string; // exercise name (free text or from library)
  exerciseId?: string | null;
  onChange: (name: string, exerciseId: string | null, defaults?: {
    sets?: number | null;
    reps?: number | null;
    weight_lbs?: number | null;
    duration_sec?: number | null;
    rest_sec?: number | null;
    is_bodyweight_default?: boolean | null;
    is_timed_default?: boolean | null;
    per_side_default?: boolean | null;
  }) => void;
  placeholder?: string;
}

export default function ExercisePicker({ value, exerciseId, onChange, placeholder }: Props) {
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [systemExercises, setSystemExercises] = useState<SystemExercise[]>([]);
  const [systemLoaded, setSystemLoaded] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    offlineFetch('/api/exercises?sort=use_count&dir=desc')
      .then((r) => r.json())
      .then((d) => setExercises(d.exercises || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // The shared system library is loaded the first time the list opens.
  useEffect(() => {
    if (!open || systemLoaded) return;
    setSystemLoaded(true);
    offlineFetch('/api/exercises/system')
      .then((r) => (r.ok ? r.json() : { exercises: [] }))
      .then((d) => setSystemExercises(d.exercises || []))
      .catch(() => {});
  }, [open, systemLoaded]);

  const filtered = search
    ? exercises.filter((e) => matchesExerciseSearch(e, search))
    : exercises;

  // System exercises the user does not have yet, by name.
  const ownNames = new Set(exercises.map((e) => e.name.toLowerCase()));
  const systemAvailable = systemExercises.filter((e) => !ownNames.has(e.name.toLowerCase()));
  const systemMatches = search ? rankExerciseMatches(systemAvailable, search) : systemAvailable;
  const systemShown = search ? systemMatches : systemMatches.slice(0, SYSTEM_PREVIEW);

  // Offer the typed text as a name of its own unless an exercise already has it.
  const typed = search.trim();
  const typedKey = normalizeExerciseSearch(typed);
  const typedIsListed = [...exercises, ...systemExercises].some(
    (e) => normalizeExerciseSearch(e.name) === typedKey,
  );
  const useTypedName = () => {
    onChange(typed, null);
    setNotice('');
    setOpen(false);
    setSearch('');
  };

  /** The other name that matched, when the search did not match the listed name. */
  const matchedAlias = (ex: SystemExercise): string | null => {
    if (!search || matchesExerciseSearch({ name: ex.name }, search)) return null;
    return (ex.aliases ?? []).find((alias) => matchesExerciseSearch({ name: alias }, search)) ?? null;
  };

  /** Copy a system exercise into the user's library, then select it. */
  const selectSystemExercise = async (ex: SystemExercise) => {
    setAddingId(ex.id);
    setNotice('');
    let copied: Exercise | null = null;
    let queued = false;
    try {
      const res = await offlineFetch(`/api/exercises/system/${ex.id}`, { method: 'POST' });
      queued = isQueuedResponse(res);
      if (res.ok && !queued) {
        const data = await res.json();
        if (data?.item?.id) copied = data.item as Exercise;
      }
    } catch {
      // handled below: the name is still used
    }
    if (copied) {
      const added = copied;
      setExercises((prev) => (prev.some((p) => p.id === added.id) ? prev : [...prev, added]));
      onChange(added.name, added.id);
    } else {
      onChange(ex.name, null);
      setNotice(queued
        ? 'You are offline. The name is used now, and the exercise is added to your library when you reconnect.'
        : 'Added by name only. It could not be copied to your library, so it is not linked to it.');
    }
    setAddingId(null);
    setOpen(false);
    setSearch('');
  };

  const selectExercise = (ex: Exercise) => {
    onChange(ex.name, ex.id, {
      sets: ex.default_sets,
      reps: ex.default_reps,
      weight_lbs: ex.default_weight_lbs,
      duration_sec: ex.default_duration_sec,
      rest_sec: ex.default_rest_sec,
      is_bodyweight_default: ex.is_bodyweight_default ?? null,
      is_timed_default: ex.is_timed_default ?? null,
      per_side_default: ex.per_side_default ?? null,
    });
    setOpen(false);
    setSearch('');
  };

  return (
    <div ref={wrapperRef} className="relative">
      <div className="flex gap-1">
        <input
          value={value}
          onChange={(e) => onChange(e.target.value, null)}
          onFocus={() => setOpen(true)}
          className="flex-1 px-2 py-1.5 border border-gray-300 rounded text-sm min-w-0 min-h-11"
          placeholder={placeholder || 'Exercise name'}
          aria-label="Exercise name"
        />
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="min-h-11 min-w-11 flex items-center justify-center border border-gray-300 rounded hover:bg-gray-50"
          aria-label="Browse exercise library"
          aria-expanded={open}
        >
          <ChevronDown className="w-3.5 h-3.5 text-gray-500" aria-hidden="true" />
        </button>
      </div>

      {notice && (
        <p role="status" className="mt-1 text-xs text-amber-700">{notice}</p>
      )}

      {exerciseId && (
        <div className="mt-0.5">
          <span className="inline-flex items-center gap-1 text-[10px] text-fuchsia-600">
            <Dumbbell className="w-2.5 h-2.5" aria-hidden="true" /> From library
          </span>
        </div>
      )}

      {open && (
        <div className="absolute z-30 top-full left-0 mt-1 w-72 bg-white border border-gray-200 rounded-lg shadow-lg max-h-64 overflow-hidden" role="listbox">
          <div className="p-2 border-b border-gray-100">
            <div className="relative">
              <Search className="absolute left-2 top-2 w-3.5 h-3.5 text-gray-400" aria-hidden="true" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-7 pr-2 py-1.5 border border-gray-200 rounded text-sm"
                placeholder="Search exercises..."
                aria-label="Search exercises"
                autoFocus
              />
            </div>
          </div>
          <div className="overflow-y-auto max-h-48">
            {filtered.length === 0 && systemShown.length === 0 && (
              <p className="text-sm text-gray-500 p-3 text-center">
                {search ? 'No exercises found' : 'No exercises yet'}
              </p>
            )}
            {filtered.length > 0 && systemShown.length > 0 && (
              <p className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500" role="presentation">
                Your library
              </p>
            )}
            {filtered.length > 0 && (
              filtered.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => selectExercise(ex)}
                  className="w-full min-h-11 text-left px-3 py-2 hover:bg-gray-50 flex items-center gap-2 text-sm"
                >
                  <div className="flex-1 min-w-0">
                    <span className="font-medium text-gray-900 truncate block">{ex.name}</span>
                    {ex.exercise_categories && (
                      <span className="text-xs text-gray-500">{ex.exercise_categories.name}</span>
                    )}
                  </div>
                  {(ex.default_sets || ex.default_reps) && (
                    <span className="text-xs text-gray-400 shrink-0">
                      {ex.default_sets && `${ex.default_sets}×`}{ex.default_reps}
                    </span>
                  )}
                </button>
              ))
            )}
            {systemShown.length > 0 && (
              <>
                <p className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500" role="presentation">
                  System library
                </p>
                {systemShown.map((ex) => {
                  const alias = matchedAlias(ex);
                  return (
                    <button
                      key={ex.id}
                      type="button"
                      role="option"
                      aria-selected={false}
                      disabled={addingId !== null}
                      onClick={() => selectSystemExercise(ex)}
                      className="w-full min-h-11 text-left px-3 py-2 hover:bg-gray-50 flex items-center gap-2 text-sm disabled:opacity-60"
                    >
                      <div className="flex-1 min-w-0">
                        <span className="font-medium text-gray-900 truncate block">{ex.name}</span>
                        <span className="text-xs text-gray-500 truncate block">
                          {ex.category}{alias ? `, also called ${alias}` : ''}
                        </span>
                      </div>
                      <span className="text-xs text-sky-700 shrink-0 inline-flex items-center gap-0.5">
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        {addingId === ex.id ? 'Adding...' : 'Add'}
                      </span>
                    </button>
                  );
                })}
                {!search && systemMatches.length > systemShown.length && (
                  <p className="px-3 py-2 text-xs text-gray-500">
                    Search to see {systemMatches.length - systemShown.length} more.
                  </p>
                )}
              </>
            )}
            {typed && !typedIsListed && (
              <button
                type="button"
                role="option"
                aria-selected={false}
                onClick={useTypedName}
                className="w-full min-h-11 text-left px-3 py-2 hover:bg-gray-50 border-t border-gray-100 text-sm"
              >
                <span className="font-medium text-gray-900 truncate block">Use &ldquo;{typed}&rdquo;</span>
                <span className="text-xs text-gray-500">A name of your own, not linked to a library exercise</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
