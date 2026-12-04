'use client';

// Export a workout template, a program or a collection as a file someone else can import
// (Workouts → Import a program): .json, or a spreadsheet (.csv) that opens in
// Excel or Google Sheets and imports back the same way.

import { useState } from 'react';
import Papa from 'papaparse';
import { Download } from 'lucide-react';
import { importFileToSheetRows } from '@/lib/workouts/sheet-import';

interface Props {
  /** One of the three. */
  templateId?: string;
  programId?: string;
  /** A collection's name: every template in it (plan 76). */
  collection?: string;
  /** "this workout" or "this program", for the button names. */
  what: string;
  className?: string;
}

function save(content: string, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ExportWorkoutButtons({ templateId, programId, collection, what, className = '' }: Props) {
  const [busy, setBusy] = useState<'json' | 'csv' | null>(null);
  const [error, setError] = useState('');

  const run = async (kind: 'json' | 'csv') => {
    setBusy(kind);
    setError('');
    try {
      const query = templateId
        ? `template=${encodeURIComponent(templateId)}`
        : collection
          ? `collection=${encodeURIComponent(collection)}`
          : `program=${encodeURIComponent(programId ?? '')}`;
      const res = await fetch(`/api/workouts/export?${query}`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.file) {
        setError(typeof data?.error === 'string' ? data.error : 'The export did not finish. Check your connection and try again.');
        return;
      }
      if (kind === 'json') save(JSON.stringify(data.file, null, 2), 'application/json', `${data.filename}.json`);
      else save(Papa.unparse(importFileToSheetRows(data.file)), 'text/csv', `${data.filename}.csv`);
    } catch {
      setError('Exporting needs a connection. Check it and try again.');
    } finally {
      setBusy(null);
    }
  };

  const button = 'min-h-11 px-3 inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-60';
  return (
    <div className={className}>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => run('json')} disabled={busy !== null} aria-label={`Export ${what} as an import file (.json)`} className={button}>
          <Download className="w-4 h-4" aria-hidden="true" /> {busy === 'json' ? 'Exporting...' : 'Export (.json)'}
        </button>
        <button type="button" onClick={() => run('csv')} disabled={busy !== null} aria-label={`Export ${what} as a spreadsheet (.csv)`} className={button}>
          <Download className="w-4 h-4" aria-hidden="true" /> {busy === 'csv' ? 'Exporting...' : 'Export spreadsheet (.csv)'}
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700 mt-1">{error}</p>}
    </div>
  );
}
