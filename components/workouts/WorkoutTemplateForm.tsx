'use client';

import { useState, useEffect } from 'react';
import { Plus } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import TemplateExerciseRow, { TemplateExercise } from './TemplateExerciseRow';
import WorkoutPurposeSelect from './WorkoutPurposeSelect';
import { offlineFetch } from '@/lib/offline/offline-fetch';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import DiscardChangesPrompt from '@/components/ui/DiscardChangesPrompt';

const SAVE_FAILED = 'This template was not saved. Your entries are still here. Check your connection and try again.';

/** Everything the user can change in this form. Key order matters: it is compared as JSON. */
interface FormSnapshot {
  form: { name: string; description: string; category_id: string; estimated_duration_min: string; visibility: Visibility };
  purpose: string[];
  exercises: TemplateExercise[];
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
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  initial?: TemplateData | null;
}

export default function WorkoutTemplateForm({ isOpen, onClose, onSaved, initial }: Props) {
  const [form, setForm] = useState<FormSnapshot['form']>({ name: '', description: '', category_id: '', estimated_duration_min: '', visibility: 'private' });
  const [purpose, setPurpose] = useState<string[]>([]);
  const [exercises, setExercises] = useState<TemplateExercise[]>([]);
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
            },
            purpose: initial.purpose ?? [],
            exercises: initial.workout_template_exercises?.map((ex) => ({ ...ex })) ?? [],
          }
        : {
            form: { name: '', description: '', category_id: '', estimated_duration_min: '', visibility: 'private' },
            purpose: [],
            exercises: [{ ...BLANK_EXERCISE }],
          };
      setForm(init.form);
      setPurpose(init.purpose);
      setExercises(init.exercises);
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
        if (r.ok) setShowPlan((await r.json()).per_set_ready === true);
      }).catch(() => {});
    }
  }, [isOpen, initial, markClean]);

  const addExercise = () => {
    setExercises((prev) => [...prev, { ...BLANK_EXERCISE }]);
  };

  // Cancel, the close button, Escape and a tap outside the modal all come here.
  // With nothing entered the form closes; otherwise it asks before discarding.
  const handleRequestClose = () => {
    if (saving) return;
    const current: FormSnapshot = { form, purpose, exercises };
    requestClose(current);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    try {
      const payload = {
        name: form.name,
        description: form.description || null,
        category_id: form.category_id || null,
        estimated_duration_min: form.estimated_duration_min ? Number(form.estimated_duration_min) : null,
        purpose,
        visibility: form.visibility,
        exercises: exercises.filter((ex) => ex.name.trim()),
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
        setSaveError(SAVE_FAILED);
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

          {/* Exercises */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-gray-600">Exercises</label>
              <button type="button" onClick={addExercise}
                className="text-xs text-lime-600 font-medium hover:text-lime-700 flex items-center gap-1">
                <Plus className="w-3 h-3" /> Add exercise
              </button>
            </div>
            <div className="space-y-2 max-h-[45vh] overflow-y-auto">
              {exercises.map((ex, i) => (
                <TemplateExerciseRow
                  key={i}
                  exercise={ex}
                  equipment={equipment}
                  showPlan={showPlan}
                  onChange={(updated) => setExercises((prev) => prev.map((p, j) => j === i ? updated : p))}
                  onRemove={() => setExercises((prev) => prev.filter((_, j) => j !== i))}
                />
              ))}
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
