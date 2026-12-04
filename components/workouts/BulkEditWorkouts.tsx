'use client';

// Bulk edit on the Workouts page: for the selected templates, set or clear the
// collection, add or remove tags, mark or unmark favorites (migration 241) and
// change who can see them; for the selected programs, pause or resume. Each
// field starts at "Leave as it is", so only what is chosen changes.

import { useEffect, useState } from 'react';
import Modal from '@/components/ui/Modal';
import { cleanTags } from '@/lib/workouts/library-groups';

export interface WorkoutBulkChange {
  collection?: { set: string } | { clear: true };
  addTags: string[];
  removeTags: string[];
  visibility?: 'private' | 'public';
  favorite?: boolean;
}

const isEmptyChange = (c: WorkoutBulkChange) =>
  !c.collection && c.addTags.length === 0 && c.removeTags.length === 0 && !c.visibility && c.favorite === undefined;

interface WorkoutProps {
  isOpen: boolean;
  count: number;
  /** Migration 241 applied: collection, tags and favorites can be saved. */
  libraryReady: boolean;
  collections: string[];
  onCancel: () => void;
  onApply: (change: WorkoutBulkChange) => void;
}

const select = 'w-full min-h-11 border border-gray-300 rounded-lg px-3 text-sm bg-white';
const input = 'w-full min-h-11 border border-gray-300 rounded-lg px-3 text-sm';
const label = 'block text-xs font-medium text-gray-600 mb-1';

export function WorkoutBulkEditModal({ isOpen, count, libraryReady, collections, onCancel, onApply }: WorkoutProps) {
  const [collectionMode, setCollectionMode] = useState<'leave' | 'set' | 'clear'>('leave');
  const [collectionName, setCollectionName] = useState('');
  const [addTags, setAddTags] = useState('');
  const [removeTags, setRemoveTags] = useState('');
  const [visibility, setVisibility] = useState<'leave' | 'private' | 'public'>('leave');
  const [favorite, setFavorite] = useState<'leave' | 'yes' | 'no'>('leave');
  const [error, setError] = useState<string | null>(null);

  // Each opening starts from "Leave as it is".
  useEffect(() => {
    if (!isOpen) return;
    setCollectionMode('leave');
    setCollectionName('');
    setAddTags('');
    setRemoveTags('');
    setVisibility('leave');
    setFavorite('leave');
    setError(null);
  }, [isOpen]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (collectionMode === 'set' && !collectionName.trim()) {
      setError('Type the collection name, or choose Leave as it is.');
      return;
    }
    const change: WorkoutBulkChange = {
      ...(collectionMode === 'set' ? { collection: { set: collectionName.trim() } } : {}),
      ...(collectionMode === 'clear' ? { collection: { clear: true as const } } : {}),
      addTags: cleanTags(addTags),
      removeTags: cleanTags(removeTags),
      ...(visibility !== 'leave' ? { visibility } : {}),
      ...(favorite !== 'leave' ? { favorite: favorite === 'yes' } : {}),
    };
    if (isEmptyChange(change)) {
      setError('Nothing is set to change. Choose at least one change.');
      return;
    }
    onApply(change);
  };

  return (
    <Modal isOpen={isOpen} onClose={onCancel} title={`Edit ${count} ${count === 1 ? 'workout' : 'workouts'}`} size="md">
      <form onSubmit={submit} className="p-4 sm:p-6 space-y-4">
        <p className="text-sm text-gray-600">Only what you change here is saved. Everything else on each workout stays as it is.</p>
        {libraryReady && (
          <>
            <div>
              <label htmlFor="bulk-collection-mode" className={label}>Collection</label>
              <select id="bulk-collection-mode" value={collectionMode} onChange={(e) => setCollectionMode(e.target.value as typeof collectionMode)} className={select}>
                <option value="leave">Leave as it is</option>
                <option value="set">Put them in a collection</option>
                <option value="clear">Take them out of their collection</option>
              </select>
              {collectionMode === 'set' && (
                <div className="mt-2">
                  <label htmlFor="bulk-collection-name" className={label}>Collection name</label>
                  <input id="bulk-collection-name" list="bulk-collection-names" value={collectionName} onChange={(e) => setCollectionName(e.target.value)} maxLength={100} className={input} />
                  <datalist id="bulk-collection-names">{collections.map((c) => <option key={c} value={c} />)}</datalist>
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="bulk-add-tags" className={label}>Add tags</label>
                <input id="bulk-add-tags" value={addTags} onChange={(e) => setAddTags(e.target.value)} placeholder="morning, knee friendly" className={input} />
              </div>
              <div>
                <label htmlFor="bulk-remove-tags" className={label}>Remove tags</label>
                <input id="bulk-remove-tags" value={removeTags} onChange={(e) => setRemoveTags(e.target.value)} placeholder="old tag" className={input} />
              </div>
            </div>
            <p className="text-xs text-gray-600 -mt-2">Separate tags with commas.</p>
            <div>
              <label htmlFor="bulk-favorite" className={label}>Favorites</label>
              <select id="bulk-favorite" value={favorite} onChange={(e) => setFavorite(e.target.value as typeof favorite)} className={select}>
                <option value="leave">Leave as it is</option>
                <option value="yes">Make them favorites</option>
                <option value="no">Take them off favorites</option>
              </select>
            </div>
          </>
        )}
        <div>
          <label htmlFor="bulk-visibility" className={label}>Who can see them</label>
          <select id="bulk-visibility" value={visibility} onChange={(e) => setVisibility(e.target.value as typeof visibility)} className={select}>
            <option value="leave">Leave as it is</option>
            <option value="private">Private (only you)</option>
            <option value="public">Public (anyone can find and copy them)</option>
          </select>
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button type="button" onClick={onCancel} className="min-h-11 px-4 rounded-lg border border-gray-300 text-sm font-medium text-gray-800 hover:bg-gray-50">
            Cancel
          </button>
          <button type="submit" className="min-h-11 px-4 rounded-lg bg-sky-600 text-sm font-medium text-white hover:bg-sky-700">
            Save changes
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface ProgramProps {
  isOpen: boolean;
  count: number;
  onCancel: () => void;
  onApply: (paused: boolean) => void;
}

export function ProgramBulkEditModal({ isOpen, count, onCancel, onApply }: ProgramProps) {
  return (
    <Modal isOpen={isOpen} onClose={onCancel} title={`Edit ${count} ${count === 1 ? 'program' : 'programs'}`} size="sm">
      <div className="p-4 sm:p-6 space-y-4">
        <p className="text-sm text-gray-600">
          Pausing stops the schedule count for a rest week or a trip, so a paused program is not shown as behind. Resume
          carries on from where you were.
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <button type="button" onClick={() => onApply(true)} className="flex-1 min-h-11 px-4 rounded-lg bg-sky-600 text-sm font-medium text-white hover:bg-sky-700">
            Pause them
          </button>
          <button type="button" onClick={() => onApply(false)} className="flex-1 min-h-11 px-4 rounded-lg border border-gray-300 text-sm font-medium text-gray-800 hover:bg-gray-50">
            Resume them
          </button>
        </div>
        <button type="button" onClick={onCancel} className="w-full min-h-11 px-4 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-100">
          Cancel
        </button>
      </div>
    </Modal>
  );
}
