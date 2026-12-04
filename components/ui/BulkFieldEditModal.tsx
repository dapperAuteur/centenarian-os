'use client';

// A bulk edit dialog made of "Leave as it is" choices: each field is a select
// whose first option changes nothing. Used for exercises (category, equipment
// needed) and equipment (category, retired or in use).

import { useEffect, useState } from 'react';
import Modal from '@/components/ui/Modal';

export interface BulkField {
  key: string;
  label: string;
  /** value '' means "Leave as it is" and is added first. */
  options: { value: string; label: string }[];
}

interface Props {
  isOpen: boolean;
  title: string;
  fields: BulkField[];
  onCancel: () => void;
  /** Only the fields that were changed, by key. */
  onApply: (changes: Record<string, string>) => void;
}

export default function BulkFieldEditModal({ isOpen, title, fields, onCancel, onApply }: Props) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setValues({});
      setError(null);
    }
  }, [isOpen]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const changes = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''));
    if (Object.keys(changes).length === 0) {
      setError('Nothing is set to change. Choose at least one change.');
      return;
    }
    onApply(changes);
  };

  return (
    <Modal isOpen={isOpen} onClose={onCancel} title={title} size="md">
      <form onSubmit={submit} className="p-4 sm:p-6 space-y-4">
        <p className="text-sm text-gray-600">Only what you change here is saved. Everything else stays as it is.</p>
        {fields.map((f) => (
          <div key={f.key}>
            <label htmlFor={`bulk-field-${f.key}`} className="block text-xs font-medium text-gray-600 mb-1">{f.label}</label>
            <select
              id={`bulk-field-${f.key}`}
              value={values[f.key] ?? ''}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              className="w-full min-h-11 border border-gray-300 rounded-lg px-3 text-sm bg-white"
            >
              <option value="">Leave as it is</option>
              {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
        ))}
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
