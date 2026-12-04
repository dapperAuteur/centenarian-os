'use client';

import { useState, useEffect } from 'react';
import { ArrowDown, ArrowUp, Layers, Plus } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import TemplateExerciseRow, { TemplateExercise } from './TemplateExerciseRow';
import WorkoutPurposeSelect from './WorkoutPurposeSelect';
import { offlineFetch } from '@/lib/offline/offline-fetch';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import DiscardChangesPrompt from '@/components/ui/DiscardChangesPrompt';
import BlockSettings from './BlockSettings';
import {
  KIND_LABELS,
  cleanBlocks,
  groupForDisplay,
  letterFor,
  newBlock,
  nextBlockKey,
  orderForSave,
  plannedSets,
  type WorkoutBlock,
} from '@/lib/workouts/blocks';

const SAVE_FAILED = 'This template was not saved. Your entries are still here. Check your connection and try again.';

/** Everything the user can change in this form. Key order matters: it is compared as JSON. */
interface FormSnapshot {
  form: { name: string; description: string; category_id: string; estimated_duration_min: string; visibility: Visibility; source_label: string; source_url: string; tags: string; collection: string };
  purpose: string[];
  exercises: TemplateExercise[];
  blocks: WorkoutBlock[];
}

const BLANK_EXERCISE: TemplateExercise = { name: '', sets: null, reps: null, weight_lbs: null, duration_sec: null, rest_sec: 60, notes: '', is_bodyweight: false, is_timed: false, per_side: false };

type Visibility = 'private' | 'public';

interface WorkoutCategory {
  id: string;
  name: string;
  is_global: boolean;
}

interface TemplateData {
  id?: string;
  name: string;
  description?: string | null;
  category?: string | null;
  category_id?: string | null;
  estimated_duration_min?: number | null;
  purpose?: string[];
  visibility?: Visibility;
  workout_template_exercises?: TemplateExercise[];
  blocks?: unknown;
  source_label?: string | null;
  source_url?: string | null;
  tags?: string[] | null;
  collection?: string | null;
}

/** What the Sets box says for a row whose block decides its sets. */
function setsFromBlock(block: WorkoutBlock, count: number, index: number): string | null {
  if (block.kind === 'amrap') return 'As many rounds as you can';
  const planned = plannedSets(block, count, index);
  if (planned == null) return null;
  if (block.kind === 'emom') return `${planned} (its turns in the EMOM)`;
  return `${planned} (the block's rounds)`;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  initial?: TemplateData | null;
}

export default function WorkoutTemplateForm({ isOpen, onClose, onSaved, initial }: Props) {
  const [form, setForm] = useState<FormSnapshot['form']>({ name: '', description: '', category_id: '', estimated_duration_min: '', visibility: 'private', source_label: '', source_url: '', tags: '', collection: '' });
  const [purpose, setPurpose] = useState<string[]>([]);
  const [exercises, setExercises] = useState<TemplateExercise[]>([]);
  const [blocks, setBlocks] = useState<WorkoutBlock[]>([]);
  // True once the database has the blocks columns (migration 238).
  const [blocksReady, setBlocksReady] = useState(false);
  // True once the database has the source link columns (migration 239).
  const [sourceReady, setSourceReady] = useState(false);
  // True once the database has tags and collections (migration 241); the names already used, for suggestions.
  const [libraryReady, setLibraryReady] = useState(false);
  const [knownCollections, setKnownCollections] = useState<string[]>([]);
  const [equipment, setEquipment] = useState<{ id: string; name: string }[]>([]);
  const [workoutCategories, setWorkoutCategories] = useState<WorkoutCategory[]>([]);
  // True once the database has the set-by-set plan columns (migration 235).
  const [showPlan, setShowPlan] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const { confirming, markClean, requestClose, keepEditing, discard } = useUnsavedChangesGuard(onClose);
  const editingId = initial?.id;

  useEffect(() => {
    if (isOpen) {
      const init: FormSnapshot = initial
        ? {
            form: {
              name: initial.name,
              description: initial.description ?? '',
              category_id: initial.category_id ?? '',
              estimated_duration_min: initial.estimated_duration_min != null ? String(initial.estimated_duration_min) : '',
              visibility: initial.visibility === 'public' ? 'public' : 'private',
              source_label: initial.source_label ?? '',
              source_url: initial.source_url ?? '',
              tags: (initial.tags ?? []).join(', '),
              collection: initial.collection ?? '',
            },
            purpose: initial.purpose ?? [],
            // Shown in the order the workout screen uses: a block's exercises together.
            exercises: orderForSave(
              (initial.workout_template_exercises ?? [])
                .slice()
                .sort((a, b) => Number((a as { sort_order?: number }).sort_order ?? 0) - Number((b as { sort_order?: number }).sort_order ?? 0))
                .map((ex) => ({ ...ex })),
              cleanBlocks(initial.blocks),
            ),
            blocks: cleanBlocks(initial.blocks),
          }
        : {
            form: { name: '', description: '', category_id: '', estimated_duration_min: '', visibility: 'private', source_label: '', source_url: '', tags: '', collection: '' },
            purpose: [],
            exercises: [{ ...BLANK_EXERCISE }],
            blocks: [],
          };
      setForm(init.form);
      setPurpose(init.purpose);
      setExercises(init.exercises);
      setBlocks(init.blocks);
      // Record the starting point, so closing can tell whether anything was entered.
      markClean(init);
      setSaveError(null);
      // Load equipment
      offlineFetch('/api/equipment?active=true').then(async (r) => {
        if (r.ok) {
          const data = await r.json();
          setEquipment((data ?? []).map((e: { id: string; name: string }) => ({ id: e.id, name: e.name })));
        }
      }).catch(() => {});
      // Load workout categories
      offlineFetch('/api/workouts/categories').then(async (r) => {
        if (r.ok) {
          const data = await r.json();
          setWorkoutCategories(data.categories ?? []);
        }
      }).catch(() => {});
      // The plan fields are offered only when the database can store them.
      offlineFetch('/api/workouts/preferences').then(async (r) => {
        if (r.ok) {
          const prefs = await r.json();
          setShowPlan(prefs.per_set_ready === true);
          setBlocksReady(prefs.blocks_ready === true);
          setSourceReady(prefs.source_ready === true);
          setLibraryReady(prefs.library_ready === true);
          if (prefs.library_ready === true) {
            offlineFetch('/api/workouts/library').then(async (lr) => {
              if (lr.ok) setKnownCollections((await lr.json()).collections ?? []);
            }).catch(() => {});
          }
        }
      }).catch(() => {});
    }
  }, [isOpen, initial, markClean]);

  const addExercise = () => {
    setExercises((prev) => [...prev, { ...BLANK_EXERCISE }]);
  };

  // ── Blocks ──────────────────────────────────────────────────────────────────
  // The exercise list is kept in display order: a block's exercises together.

  const addBlock = () => {
    const block = newBlock(nextBlockKey(blocks), 'circuit');
    setBlocks((prev) => [...prev, block]);
    setExercises((prev) => [...prev, { ...BLANK_EXERCISE, block_key: block.key }]);
  };

  const updateBlock = (key: string, next: WorkoutBlock) => {
    setBlocks((prev) => prev.map((b) => (b.key === key ? next : b)));
  };

  // The block goes; its exercises stay, as straight sets.
  const removeBlock = (key: string) => {
    setBlocks((prev) => prev.filter((b) => b.key !== key));
    setExercises((prev) => prev.map((ex) => (ex.block_key === key ? { ...ex, block_key: null } : ex)));
  };

  const addToBlock = (key: string) => {
    setExercises((prev) => {
      const last = prev.reduce((at, ex, i) => (ex.block_key === key ? i : at), -1);
      const next = [...prev];
      next.splice(last + 1, 0, { ...BLANK_EXERCISE, block_key: key });
      return next;
    });
  };

  const moveToBlock = (index: number, key: string | null) => {
    setExercises((prev) => orderForSave(prev.map((ex, i) => (i === index ? { ...ex, block_key: key } : ex)), blocks));
  };

  // Swaps the row with its neighbor in the order shown.
  const moveRow = (index: number, step: -1 | 1) => {
    setExercises((prev) => {
      const target = index + step;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return orderForSave(next, blocks);
    });
  };

  // Cancel, the close button, Escape and a tap outside the modal all come here.
  // With nothing entered the form closes; otherwise it asks before discarding.
  const handleRequestClose = () => {
    if (saving) return;
    const current: FormSnapshot = { form, purpose, exercises, blocks };
    requestClose(current);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    try {
      const named = exercises.filter((ex) => ex.name.trim());
      const payload = {
        name: form.name,
        description: form.description || null,
        category_id: form.category_id || null,
        estimated_duration_min: form.estimated_duration_min ? Number(form.estimated_duration_min) : null,
        purpose,
        visibility: form.visibility,
        // Blocks only once the database can store them (migration 238).
        ...(blocksReady ? { blocks } : {}),
        // Where it comes from, with a link (migration 239).
        ...(sourceReady ? { source_label: form.source_label.trim(), source_url: form.source_url.trim() } : {}),
        // Tags and collection (migration 241).
        ...(libraryReady ? { tags: form.tags, collection: form.collection } : {}),
        exercises: blocksReady
          ? named
          : named.map((ex) => {
              const rest = { ...ex };
              delete rest.block_key;
              return rest;
            }),
      };
      const url = editingId ? `/api/workouts/${editingId}` : '/api/workouts';
      const res = await offlineFetch(url, {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        onSaved();
        onClose();
      } else {
        // A refusal the server explains (blocks before migration 238) is shown as it is.
        let message = SAVE_FAILED;
        try {
          const data = await res.json();
          if ((res.status === 409 || res.status === 400) && typeof data?.error === 'string') message = data.error;
        } catch {
          // keep the general message
        }
        setSaveError(message);
      }
    } catch {
      setSaveError(SAVE_FAILED);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={handleRequestClose} title={editingId ? 'Edit Template' : 'New Workout Template'} size="lg">
      <form onSubmit={handleSave} className="flex flex-col">
        {/* Scrollable content */}
        <div className="space-y-4 flex-1 px-4 sm:px-6 pt-4">
          <div>
            <label htmlFor="wt-name" className="block text-xs font-medium text-gray-600 mb-1">Name *</label>
            <input
              id="wt-name"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Push Day, Morning HIIT"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
              required
              aria-required="true"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="wt-category" className="block text-xs font-medium text-gray-600 mb-1">Category</label>
              <select
                id="wt-category"
                value={form.category_id}
                onChange={(e) => setForm((f) => ({ ...f, category_id: e.target.value }))}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white"
              >
                <option value="">Select...</option>
                {workoutCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="wt-duration" className="block text-xs font-medium text-gray-600 mb-1">Est. duration (min)</label>
              <input
                id="wt-duration"
                type="number"
                value={form.estimated_duration_min}
                onChange={(e) => setForm((f) => ({ ...f, estimated_duration_min: e.target.value }))}
                placeholder="45"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label htmlFor="wt-desc" className="block text-xs font-medium text-gray-600 mb-1">Description</label>
            <input
              id="wt-desc"
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Optional notes about this workout"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
            />
          </div>

          <WorkoutPurposeSelect value={purpose} onChange={setPurpose} />

          {sourceReady && (
            <fieldset className="space-y-2">
              <legend className="block text-xs font-medium text-gray-600">Where it comes from (optional)</legend>
              <p className="text-xs text-gray-600">
                Shown on the workout with a Learn more link, for a course, a book or a coach&apos;s program it is based on.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="wt-source-label" className="block text-xs font-medium text-gray-600 mb-1">Source</label>
                  <input
                    id="wt-source-label"
                    value={form.source_label}
                    onChange={(e) => setForm((f) => ({ ...f, source_label: e.target.value }))}
                    placeholder="From Speedway S1E7, The Driver's Body"
                    maxLength={200}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wt-source-url" className="block text-xs font-medium text-gray-600 mb-1">Link (https://)</label>
                  <input
                    id="wt-source-url"
                    type="url"
                    inputMode="url"
                    value={form.source_url}
                    onChange={(e) => setForm((f) => ({ ...f, source_url: e.target.value }))}
                    placeholder="https://"
                    maxLength={500}
                    pattern="https://.*"
                    title="A link starting with https://"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </fieldset>
          )}

          {libraryReady && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="wt-collection" className="block text-xs font-medium text-gray-600 mb-1">Collection (optional)</label>
                <input
                  id="wt-collection"
                  list="wt-collection-names"
                  value={form.collection}
                  onChange={(e) => setForm((f) => ({ ...f, collection: e.target.value }))}
                  placeholder="CES pack"
                  maxLength={100}
                  aria-describedby="wt-collection-hint"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                />
                <datalist id="wt-collection-names">
                  {knownCollections.map((c) => <option key={c} value={c} />)}
                </datalist>
                <p id="wt-collection-hint" className="text-xs text-gray-600 mt-1">Workouts that belong together. You can export a collection as one file.</p>
              </div>
              <div>
                <label htmlFor="wt-tags" className="block text-xs font-medium text-gray-600 mb-1">Your tags (optional)</label>
                <input
                  id="wt-tags"
                  value={form.tags}
                  onChange={(e) => setForm((f) => ({ ...f, tags: e.target.value }))}
                  placeholder="morning, knee friendly"
                  aria-describedby="wt-tags-hint"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                />
                <p id="wt-tags-hint" className="text-xs text-gray-600 mt-1">
                  Separate with commas. Format, body area, equipment and length are worked out for you.
                </p>
              </div>
            </div>
          )}

          <fieldset>
            <legend className="block text-xs font-medium text-gray-600 mb-1">Who can see it</legend>
            <div className="flex flex-col sm:flex-row gap-2">
              {([
                { value: 'private', label: 'Private', hint: 'Only you' },
                { value: 'public', label: 'Public', hint: 'Anyone can find it on Discover and copy it' },
              ] as const).map((option) => (
                <label
                  key={option.value}
                  className={`flex-1 min-h-11 flex items-start gap-2 rounded-lg border px-3 py-2 cursor-pointer ${
                    form.visibility === option.value ? 'border-sky-500 bg-sky-50' : 'border-gray-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="wt-visibility"
                    value={option.value}
                    checked={form.visibility === option.value}
                    onChange={() => setForm((f) => ({ ...f, visibility: option.value }))}
                    className="mt-0.5 w-4 h-4 text-sky-600 focus:ring-sky-500"
                  />
                  <span className="text-sm">
                    <span className="font-medium text-gray-900">{option.label}</span>
                    <span className="block text-xs text-gray-600">{option.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {/* Exercises, and the blocks that group them */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h3 className="text-xs font-medium text-gray-600">Exercises</h3>
              <div className="flex gap-1">
                {blocksReady && (
                  <button type="button" onClick={addBlock}
                    className="min-h-11 px-2 text-xs text-fuchsia-700 font-medium hover:text-fuchsia-800 flex items-center gap-1">
                    <Layers className="w-3.5 h-3.5" aria-hidden="true" /> Add block
                  </button>
                )}
                <button type="button" onClick={addExercise}
                  className="min-h-11 px-2 text-xs text-lime-700 font-medium hover:text-lime-800 flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add exercise
                </button>
              </div>
            </div>
            {blocksReady && blocks.length === 0 && (
              <p className="text-xs text-gray-600 mb-2">
                Exercises are done one at a time, all their sets each. Add block groups exercises into a superset, circuit, intervals, EMOM or AMRAP.
              </p>
            )}
            <div className="space-y-2 max-h-[55vh] overflow-y-auto">
              {(() => {
                const items = groupForDisplay(exercises, blocks);
                const emptyBlocks = blocks.filter((b) => !exercises.some((ex) => ex.block_key === b.key));
                const blockLetter = new Map<string, string>();
                items.forEach((item) => { if (item.type === 'block') blockLetter.set(item.block.key, item.letter); });
                emptyBlocks.forEach((b, i) => blockLetter.set(b.key, letterFor(items.length + i)));
                const blockName = (b: WorkoutBlock) => `${blockLetter.get(b.key) ?? ''}: ${b.label ?? KIND_LABELS[b.kind]}`;

                const row = (ex: TemplateExercise, index: number, label: string, block: WorkoutBlock | null, members: number, position: number) => (
                  <TemplateExerciseRow
                    key={index}
                    exercise={ex}
                    equipment={equipment}
                    showPlan={showPlan}
                    label={blocksReady ? label : undefined}
                    hideGroupFlags={blocksReady}
                    setsFromBlock={block ? setsFromBlock(block, members, position) : null}
                    onChange={(updated) => setExercises((prev) => prev.map((p, j) => (j === index ? updated : p)))}
                    onRemove={() => setExercises((prev) => prev.filter((_, j) => j !== index))}
                    toolbar={blocksReady ? (
                      <div className="flex flex-wrap items-center gap-1 -mt-1">
                        <label htmlFor={`wt-block-${index}`} className="text-xs text-gray-700">Block</label>
                        <select
                          id={`wt-block-${index}`}
                          value={ex.block_key ?? ''}
                          onChange={(e) => moveToBlock(index, e.target.value || null)}
                          className="min-h-11 px-2 border border-gray-300 rounded-lg text-xs text-gray-900 bg-white"
                        >
                          <option value="">None: straight sets</option>
                          {blocks.map((b) => <option key={b.key} value={b.key}>{blockName(b)}</option>)}
                        </select>
                        <button type="button" onClick={() => moveRow(index, -1)} disabled={index === 0}
                          aria-label={`Move ${label} ${ex.name || 'exercise'} up`}
                          className="min-h-11 min-w-11 flex items-center justify-center rounded text-gray-600 hover:bg-gray-100 disabled:opacity-40">
                          <ArrowUp className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button type="button" onClick={() => moveRow(index, 1)} disabled={index === exercises.length - 1}
                          aria-label={`Move ${label} ${ex.name || 'exercise'} down`}
                          className="min-h-11 min-w-11 flex items-center justify-center rounded text-gray-600 hover:bg-gray-100 disabled:opacity-40">
                          <ArrowDown className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    ) : undefined}
                  />
                );

                const blockBox = (block: WorkoutBlock, letter: string, children: React.ReactNode) => (
                  <section key={`block-${block.key}`} aria-label={`Block ${letter}`} className="border-2 border-fuchsia-200 bg-fuchsia-50/40 rounded-xl p-3 space-y-2">
                    <BlockSettings
                      block={block}
                      letter={letter}
                      onChange={(next) => updateBlock(block.key, next)}
                      onRemove={() => removeBlock(block.key)}
                    />
                    {children}
                    <button type="button" onClick={() => addToBlock(block.key)}
                      className="min-h-11 px-2 text-xs text-fuchsia-700 font-medium hover:text-fuchsia-800 flex items-center gap-1">
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add exercise to block {letter}
                    </button>
                  </section>
                );

                return (
                  <>
                    {items.map((item) =>
                      item.type === 'single'
                        ? row(item.exercise, item.index, `${item.letter}1`, null, 1, 0)
                        : blockBox(item.block, item.letter, item.exercises.map((m, position) =>
                            row(m.exercise, m.index, `${item.letter}${position + 1}`, item.block, item.exercises.length, position))),
                    )}
                    {emptyBlocks.map((b) => blockBox(b, blockLetter.get(b.key) ?? '', (
                      <p className="text-xs text-gray-600 pl-8">No exercises yet.</p>
                    )))}
                  </>
                );
              })()}
            </div>
          </div>
        </div>

        {/* Sticky button bar */}
        <div className="sticky bottom-0 bg-white border-t border-gray-100 px-4 sm:px-6 pt-3 pb-4 mt-2"
          style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
          {confirming ? (
            <DiscardChangesPrompt subject={editingId ? 'your changes to this template' : 'this template'} onKeep={keepEditing} onDiscard={discard} />
          ) : (
            <>
              {saveError && (
                <p role="alert" className="text-sm text-red-700 mb-2">{saveError}</p>
              )}
              <div className="flex gap-3">
                <button type="button" onClick={handleRequestClose}
                  className="min-h-11 flex-1 border border-gray-200 rounded-xl py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition">
                  Cancel
                </button>
                <button type="submit" disabled={saving}
                  className="min-h-11 flex-1 bg-gray-900 text-white rounded-xl py-2 text-sm font-medium hover:bg-gray-800 transition disabled:opacity-50">
                  {saving ? 'Saving...' : editingId ? 'Update' : 'Create Template'}
                </button>
              </div>
            </>
          )}
        </div>
      </form>
    </Modal>
  );
}
