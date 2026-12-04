'use client';

// A Trainer leaves a note the client sees on their Workouts page (plan 72 Q8).
// The note can be about one of the client's workouts and one exercise in it,
// or general. Notes only: there is no chat.

import { useState } from 'react';
import { NOTE_MAX_CLIENT } from './labels';

interface Option {
  id: string;
  label: string;
}

interface Props {
  ownerId: string;
  clientName: string;
  /** A fixed workout (the session page); otherwise `workouts` offers a choice. */
  logId?: string;
  workouts?: Option[];
  /** Exercise names to choose from, for a note about one exercise. */
  exercises?: string[];
  onSaved: () => void;
}

const LABEL = 'block text-xs font-medium text-gray-700 mb-1';
const INPUT = 'w-full min-h-11 px-3 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500';

export default function TrainerNoteForm({ ownerId, clientName, logId, workouts = [], exercises = [], onSaved }: Props) {
  const [about, setAbout] = useState(logId ?? '');
  const [exercise, setExercise] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) {
      setError('Write the note first.');
      return;
    }
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      const res = await fetch(`/api/workouts/clients/${ownerId}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body, log_id: about || null, exercise_name: exercise || null }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(typeof data?.error === 'string' ? data.error : 'The note was not saved. Try again.');
        return;
      }
      setBody('');
      setExercise('');
      setSaved(true);
      onSaved();
    } catch {
      setError('The note was not saved. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const id = logId ? `note-${logId}` : 'note-general';
  return (
    <form onSubmit={submit} className="space-y-3" aria-label={`Leave ${clientName} a note`}>
      {!logId && workouts.length > 0 && (
        <div>
          <label htmlFor={`${id}-about`} className={LABEL}>About</label>
          <select id={`${id}-about`} value={about} onChange={(e) => setAbout(e.target.value)} className={INPUT}>
            <option value="">Their training in general</option>
            {workouts.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
          </select>
        </div>
      )}
      {exercises.length > 0 && (
        <div>
          <label htmlFor={`${id}-exercise`} className={LABEL}>Exercise (optional)</label>
          <select id={`${id}-exercise`} value={exercise} onChange={(e) => setExercise(e.target.value)} className={INPUT}>
            <option value="">The whole workout</option>
            {exercises.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
      )}
      <div>
        <label htmlFor={`${id}-body`} className={LABEL}>Note</label>
        <textarea
          id={`${id}-body`}
          value={body}
          onChange={(e) => { setBody(e.target.value); setSaved(false); }}
          rows={3}
          maxLength={NOTE_MAX_CLIENT}
          placeholder="e.g. Great depth on the squats. Next time, add 5 lb and keep the same reps."
          className={`${INPUT} py-2`}
        />
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {saved && <p role="status" className="text-sm text-gray-700">Saved. {clientName} sees it on their Workouts page.</p>}
      <button
        type="submit"
        disabled={saving}
        className="w-full sm:w-auto min-h-11 px-4 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700 disabled:opacity-50"
      >
        {saving ? 'Saving...' : 'Save note'}
      </button>
    </form>
  );
}
