'use client';

// app/dashboard/workouts/import-file/page.tsx
// Load workout templates and programs from an import file (.json) or a
// spreadsheet (.csv or .xlsx, one row per exercise) into your account.
// The file is checked first and the page says what it will create and how each
// exercise name will be linked; nothing is saved until Import is pressed.

import { useState } from 'react';
import Link from 'next/link';
import Papa from 'papaparse';
import { ArrowLeft, Download, FileUp, Loader2 } from 'lucide-react';
import { useTrackPageView } from '@/lib/hooks/useTrackPageView';
import { sheetToImportFile } from '@/lib/workouts/sheet-import';

interface ImportSummary {
  dry_run: boolean;
  templates: number;
  blocks?: number;
  programs: { name: string; days: number; templates: number; id?: string }[];
  exercises: { own: number; from_system: { name: string; as: string }[]; typed: string[] };
}

type Phase =
  | { step: 'choose' }
  | { step: 'checking' }
  | { step: 'problems'; message: string; problems: string[] }
  | { step: 'preview'; summary: ImportSummary }
  | { step: 'importing'; summary: ImportSummary }
  | { step: 'done'; summary: ImportSummary };

const MAX_BYTES = 4_000_000;

export default function WorkoutImportFilePage() {
  useTrackPageView('workouts', '/dashboard/workouts/import-file');
  const [phase, setPhase] = useState<Phase>({ step: 'choose' });
  const [fileName, setFileName] = useState('');
  const [content, setContent] = useState<unknown>(null);
  // Plan 72 Q11: only a program the user owns or wrote may be sent to another account.
  const [ownsPrograms, setOwnsPrograms] = useState(false);

  async function send(file: unknown, dryRun: boolean): Promise<{ ok: true; summary: ImportSummary } | { ok: false; message: string; problems: string[] }> {
    try {
      const res = await fetch('/api/workouts/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file, dry_run: dryRun, owns_programs: ownsPrograms }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, message: body.error ?? `The import stopped (${res.status}).`, problems: Array.isArray(body.problems) ? body.problems : [] };
      }
      return { ok: true, summary: body as ImportSummary };
    } catch {
      return { ok: false, message: 'Importing needs a connection. Check it and try again.', problems: [] };
    }
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFileName(file.name);
    if (file.size > MAX_BYTES) {
      setPhase({ step: 'problems', message: 'That file is larger than 4 MB. Split it into smaller files.', problems: [] });
      return;
    }
    const lower = file.name.toLowerCase();
    let parsed: unknown;
    if (lower.endsWith('.csv') || lower.endsWith('.xlsx')) {
      // A spreadsheet: one row per exercise, turned into the same import file.
      let rows: unknown[][];
      try {
        if (lower.endsWith('.csv')) {
          rows = Papa.parse<unknown[]>(await file.text(), { skipEmptyLines: false }).data;
        } else {
          const { readSheet } = await import('read-excel-file/browser');
          rows = (await readSheet(file)) as unknown[][];
        }
      } catch {
        setPhase({ step: 'problems', message: 'That spreadsheet could not be read. Save it again as .csv or .xlsx and try once more.', problems: [] });
        return;
      }
      const sheet = sheetToImportFile(rows);
      if (!sheet.ok) {
        setPhase({ step: 'problems', message: 'The spreadsheet has problems. Fix these rows and choose the file again.', problems: sheet.errors });
        return;
      }
      parsed = sheet.file;
    } else {
      try {
        parsed = JSON.parse(await file.text());
      } catch {
        setPhase({ step: 'problems', message: 'That file is not valid JSON. Check that it is the import file and was not cut short.', problems: [] });
        return;
      }
    }
    setContent(parsed);
    setPhase({ step: 'checking' });
    setOwnsPrograms(false);
    const result = await send(parsed, true);
    setPhase(result.ok ? { step: 'preview', summary: result.summary } : { step: 'problems', message: result.message, problems: result.problems });
  }

  async function runImport(summary: ImportSummary) {
    setPhase({ step: 'importing', summary });
    const result = await send(content, false);
    setPhase(result.ok ? { step: 'done', summary: result.summary } : { step: 'problems', message: result.message, problems: result.problems });
  }

  const summary = phase.step === 'preview' || phase.step === 'importing' || phase.step === 'done' ? phase.summary : null;

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
      <div className="flex items-start gap-2">
        <Link
          href="/dashboard/workouts"
          aria-label="Back to workouts"
          className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Import a program</h1>
          <p className="text-sm text-gray-600 mt-0.5">
            Load workout templates and multi-week programs from an import file into your account. They are private:
            only you see them.
          </p>
        </div>
      </div>

      {phase.step !== 'done' && (
        <div className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-6 space-y-3">
          <label
            htmlFor="import-file"
            className="min-h-11 inline-flex items-center gap-2 px-4 rounded-lg bg-sky-600 text-white text-sm font-medium hover:bg-sky-700 cursor-pointer focus-within:ring-2 focus-within:ring-sky-500"
          >
            <FileUp className="w-4 h-4" aria-hidden="true" />
            {fileName ? 'Choose another file' : 'Choose a file (.json, .csv or .xlsx)'}
          </label>
          <input
            id="import-file"
            type="file"
            accept="application/json,.json,text/csv,.csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={onFile}
            className="sr-only"
          />
          {fileName && <p className="text-sm text-gray-700">File: {fileName}</p>}
          <p className="text-xs text-gray-600">
            The file is checked first. Nothing is saved until you press Import. Use an import file (.json), or a
            spreadsheet from Excel or Google Sheets saved as .csv or .xlsx with one row per exercise. Both are described in the
            help article &quot;How to import and follow a workout program&quot;.
          </p>
          <div className="flex flex-wrap gap-x-4">
            <a href="/templates/workouts-program-sample.csv" download className="min-h-11 inline-flex items-center gap-1.5 text-sm font-medium text-sky-700 hover:underline">
              <Download className="w-4 h-4" aria-hidden="true" /> Sample spreadsheet (.csv)
            </a>
            <a href="/templates/workouts-program-sample.json" download className="min-h-11 inline-flex items-center gap-1.5 text-sm font-medium text-sky-700 hover:underline">
              <Download className="w-4 h-4" aria-hidden="true" /> Sample import file (.json)
            </a>
          </div>
        </div>
      )}

      {phase.step === 'checking' && (
        <p role="status" className="text-sm text-gray-600 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Checking the file...
        </p>
      )}

      {phase.step === 'problems' && (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-2xl p-4 space-y-2">
          <p className="text-sm font-medium text-red-900">{phase.message}</p>
          {phase.problems.length > 0 && (
            <ul className="text-sm text-red-900 list-disc pl-5 space-y-1">
              {phase.problems.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {summary && (
        <section aria-labelledby="import-summary" className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-6 space-y-4">
          <h2 id="import-summary" className="text-base font-semibold text-gray-900">
            {phase.step === 'done' ? 'Imported' : 'This file will create'}
          </h2>
          <ul className="text-sm text-gray-800 space-y-1">
            <li>
              {summary.templates} {summary.templates === 1 ? 'workout template' : 'workout templates'}
            </li>
            {(summary.blocks ?? 0) > 0 && (
              <li>
                {summary.blocks} {summary.blocks === 1 ? 'block' : 'blocks'} (supersets, circuits, intervals, EMOM or AMRAP) inside those templates
              </li>
            )}
            {summary.programs.map((p) => (
              <li key={p.name}>
                Program <span className="font-medium">{p.name}</span>: {p.days} training days, using {p.templates} of the templates
              </li>
            ))}
          </ul>

          <div className="text-sm text-gray-800 space-y-2">
            <p>
              Exercises: {summary.exercises.own} already in your library
              {summary.exercises.from_system.length > 0 ? `, ${summary.exercises.from_system.length} ${phase.step === 'done' ? 'added' : 'to add'} from the system library` : ''}
              {summary.exercises.typed.length > 0 ? `, ${summary.exercises.typed.length} kept as typed (not in either library)` : ''}.
            </p>
            {summary.exercises.from_system.some((e) => e.name.toLowerCase() !== e.as.toLowerCase()) && (
              <details className="rounded-lg bg-gray-50 px-3 py-2">
                <summary className="min-h-11 flex items-center cursor-pointer text-sm font-medium text-gray-900">
                  Names matched by another name
                </summary>
                <ul className="text-xs text-gray-700 space-y-1 pb-2">
                  {summary.exercises.from_system
                    .filter((e) => e.name.toLowerCase() !== e.as.toLowerCase())
                    .map((e) => (
                      <li key={e.name}>
                        {e.name} → {e.as}
                      </li>
                    ))}
                </ul>
              </details>
            )}
            {summary.exercises.typed.length > 0 && (
              <details className="rounded-lg bg-gray-50 px-3 py-2">
                <summary className="min-h-11 flex items-center cursor-pointer text-sm font-medium text-gray-900">
                  Kept as typed ({summary.exercises.typed.length})
                </summary>
                <p className="text-xs text-gray-600 pb-1">
                  These have no library entry, so they log by name and show no instructions. Add them to your exercise library
                  any time.
                </p>
                <ul className="text-xs text-gray-700 space-y-1 pb-2">
                  {summary.exercises.typed.map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>

          {phase.step === 'preview' && summary.programs.length > 0 && (
            <div className="rounded-lg bg-gray-50 px-3 py-2 space-y-1">
              <label htmlFor="import-owns" className="min-h-11 flex items-center gap-3 text-sm font-medium text-gray-900 cursor-pointer">
                <input
                  id="import-owns"
                  type="checkbox"
                  checked={ownsPrograms}
                  onChange={(e) => setOwnsPrograms(e.target.checked)}
                  className="w-5 h-5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                />
                I own this program or wrote it
              </label>
              <p className="text-xs text-gray-600">
                Leave this off for a program you bought or copied. Only a program you own or wrote can be sent to a client;
                each person imports their own copy of anyone else&apos;s.
              </p>
            </div>
          )}
          {phase.step === 'preview' && (
            <button
              type="button"
              onClick={() => runImport(phase.summary)}
              className="w-full sm:w-auto min-h-11 px-5 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700"
            >
              Import
            </button>
          )}
          {phase.step === 'importing' && (
            <p role="status" className="text-sm text-gray-600 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Importing. This can take a minute for a long program.
            </p>
          )}
          {phase.step === 'done' && (
            <div className="flex flex-col sm:flex-row gap-2">
              {phase.summary.programs.filter((p) => p.id).map((p) => (
                <Link
                  key={p.id}
                  href={`/dashboard/workouts/programs/${p.id}`}
                  className="min-h-11 inline-flex items-center justify-center px-4 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700"
                >
                  Open {p.name}
                </Link>
              ))}
              <label
                htmlFor="import-another"
                className="min-h-11 inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-lime-600 text-white text-sm font-semibold hover:bg-lime-700 cursor-pointer focus-within:ring-2 focus-within:ring-lime-500"
              >
                <FileUp className="w-4 h-4" aria-hidden="true" /> Import another file
              </label>
              <input
                id="import-another"
                type="file"
                accept="application/json,.json,text/csv,.csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={onFile}
                className="sr-only"
              />
              <Link
                href="/dashboard/workouts"
                className="min-h-11 inline-flex items-center justify-center px-4 rounded-lg border border-gray-300 text-sm font-semibold text-gray-800 hover:bg-gray-50"
              >
                Go to workouts
              </Link>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
