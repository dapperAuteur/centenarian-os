'use client';

// The program builder (plan 75): name a program, set its weeks and training
// days per week, and put a workout template on each day. A template picked
// from your library is copied into the program when it is saved, so later
// edits to the original leave the program as it is; the program's own copies
// are edited from here. Used for a new program and to edit any program,
// imported ones included.
//
// Trainer mode (`client`, plan 77): a Trainer edits a client's program with the
// client's own templates. The change is saved as the client's and recorded for
// them. A trainer edits the schedule here, not the exercises inside a workout.

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Copy, Pencil } from 'lucide-react';
import { offlineFetch } from '@/lib/offline/offline-fetch';
import WorkoutTemplateForm from './WorkoutTemplateForm';
import {
  BUILDER_LIMITS,
  cellKey,
  copyWeek,
  daysFromGrid,
  droppedByResize,
  emptyGrid,
  gridFromDays,
  resizeGrid,
  type BuilderCell,
  type BuilderGrid,
} from '@/lib/workouts/program-builder';

interface TemplateOption {
  id: string;
  name: string;
  program_id?: string | null;
  workout_template_exercises?: unknown[];
  [key: string]: unknown;
}

interface ProgramDay {
  week_number: number;
  day_number: number;
  label: string | null;
  block_label: string | null;
  template_id: string | null;
  rest_day_after: boolean;
}

interface Props {
  /** Editing this program; a new one when absent. */
  programId?: string;
  /** Trainer mode: the client whose program this is. Needs programId. */
  client?: { ownerId: string; name: string };
}

const LABEL = 'block text-xs font-medium text-gray-700 mb-1';
const INPUT = 'w-full min-h-11 px-3 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500';

export default function ProgramBuilder({ programId, client }: Props) {
  const router = useRouter();
  const clientBase = client ? `/api/workouts/clients/${client.ownerId}` : null;
  const programUrl = clientBase ? `${clientBase}/programs/${programId}` : programId ? `/api/workouts/programs/${programId}` : '/api/workouts/programs';
  const doneHref = (id: string) => (client ? `/dashboard/shared-training/${client.ownerId}` : `/dashboard/workouts/programs/${id}`);
  // Plan 72 Q11: a program made here is the user's own; an imported one says so on import.
  const [owns, setOwns] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [percent, setPercent] = useState('10');
  const [grid, setGrid] = useState<BuilderGrid>(() => emptyGrid(4, 3));
  const [weeksText, setWeeksText] = useState('4');
  const [daysText, setDaysText] = useState('3');
  const [resizeWarning, setResizeWarning] = useState('');
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [editing, setEditing] = useState<TemplateOption | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveErrors, setSaveErrors] = useState<string[]>([]);
  const [openWeek, setOpenWeek] = useState(1);

  const loadTemplates = async () => {
    const res = await offlineFetch(clientBase ? `${clientBase}/templates` : '/api/workouts');
    if (res.ok) setTemplates(((await res.json()) ?? []) as TemplateOption[]);
  };

  useEffect(() => {
    (async () => {
      try {
        await loadTemplates();
        if (programId) {
          const res = await offlineFetch(programUrl);
          if (!res.ok) {
            const data = await res.json().catch(() => null);
            setLoadError(typeof data?.error === 'string' ? data.error : 'This program could not be loaded.');
            return;
          }
          const program = await res.json();
          setName(program.name ?? '');
          setDescription(program.description ?? '');
          setPercent(String(program.progression_percent ?? 10));
          setOwns(program.ownership === 'own');
          const g = gridFromDays((program.days ?? []) as ProgramDay[]);
          setGrid(g);
          setWeeksText(String(g.weeks));
          setDaysText(String(g.daysPerWeek));
        }
      } catch {
        setLoadError('This page could not be loaded. Check your connection and try again.');
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [programId, client?.ownerId]);

  const own = useMemo(() => templates.filter((t) => programId && t.program_id === programId), [templates, programId]);
  const library = useMemo(() => templates.filter((t) => !t.program_id), [templates]);
  const nameOf = (id: string | null) => templates.find((t) => t.id === id)?.name ?? '';

  const setCell = (week: number, day: number, change: Partial<BuilderCell>) => {
    setGrid((g) => ({ ...g, cells: { ...g.cells, [cellKey(week, day)]: { ...g.cells[cellKey(week, day)], ...change } } }));
  };

  const applySize = (weeksValue: string, daysValue: string) => {
    const weeks = Number(weeksValue);
    const days = Number(daysValue);
    if (!Number.isInteger(weeks) || !Number.isInteger(days) || weeks < 1 || days < 1) return;
    const dropped = droppedByResize(grid, weeks, days);
    setResizeWarning(dropped > 0 ? `${dropped} ${dropped === 1 ? 'day with a workout was' : 'days with a workout were'} outside the new size and removed. Change the size back to keep ${dropped === 1 ? 'it' : 'them'} (until you save).` : '');
    setGrid((g) => resizeGrid(g, weeks, days));
  };

  const { days, empty } = daysFromGrid(grid);

  const save = async () => {
    setSaving(true);
    setSaveErrors([]);
    try {
      const res = await offlineFetch(programUrl, {
        method: programId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          description,
          progression_percent: percent,
          days,
          // A trainer never changes whether the client's program is the client's own.
          ...(client ? {} : { ownership: owns ? 'own' : 'third_party' }),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setSaveErrors([typeof data?.error === 'string' ? data.error : 'The program was not saved. Check your connection and try again.']);
        return;
      }
      router.push(doneHref(data.id));
    } catch {
      setSaveErrors(['The program was not saved. Check your connection and try again.']);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <p role="status" className="max-w-3xl mx-auto px-4 py-16 text-center text-gray-600">Loading...</p>;
  if (loadError) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <p role="alert" className="text-gray-900">{loadError}</p>
        <Link href={client ? `/dashboard/shared-training/${client.ownerId}` : '/dashboard/workouts'} className="min-h-11 inline-flex items-center px-4 rounded-lg border border-gray-300 text-sm font-semibold text-gray-800 hover:bg-gray-50">{client ? 'Back' : 'Back to workouts'}</Link>
      </div>
    );
  }

  const weeks = Array.from({ length: grid.weeks }, (_, i) => i + 1);
  const dayNumbers = Array.from({ length: grid.daysPerWeek }, (_, i) => i + 1);
  const backHref = client ? `/dashboard/shared-training/${client.ownerId}` : programId ? `/dashboard/workouts/programs/${programId}` : '/dashboard/workouts';

  return (
    <div className="max-w-3xl mx-auto px-4 pt-8 pb-40 space-y-6">
      <div className="flex items-start gap-2">
        <Link href={backHref} aria-label={programId ? 'Back to the program' : 'Back to workouts'} className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </Link>
        <div>
          <p className="text-xs font-medium text-fuchsia-700">{client ? `Program builder: ${client.name}'s program` : 'Program builder'}</p>
          <h1 className="text-2xl font-bold text-gray-900 leading-tight">{programId ? 'Edit program' : 'New program'}</h1>
          <p className="text-sm text-gray-600 mt-1">
            {client
              ? `You are changing ${client.name}'s program as their trainer. Choose from their workout templates. When you save, ${client.name} sees what you changed. To change the exercises inside a workout, leave them a note.`
              : 'Put one of your workout templates on each training day. Each template you pick is copied into the program when you save, so editing the original later leaves the program as it is.'}
          </p>
        </div>
      </div>

      <section aria-labelledby="pb-about" className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-6 space-y-4">
        <h2 id="pb-about" className="text-base font-semibold text-gray-900">About the program</h2>
        <div>
          <label htmlFor="pb-name" className={LABEL}>Name *</label>
          <input id="pb-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={BUILDER_LIMITS.name} required aria-required="true" placeholder="e.g. 12-week strength" className={INPUT} />
        </div>
        <div>
          <label htmlFor="pb-description" className={LABEL}>Description</label>
          <textarea id="pb-description" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={BUILDER_LIMITS.description} className={`${INPUT} py-2`} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label htmlFor="pb-weeks" className={LABEL}>Weeks</label>
            <input id="pb-weeks" type="number" inputMode="numeric" min={1} max={BUILDER_LIMITS.weeks} value={weeksText}
              onChange={(e) => { setWeeksText(e.target.value); applySize(e.target.value, daysText); }} className={INPUT} />
          </div>
          <div>
            <label htmlFor="pb-days" className={LABEL}>Training days a week</label>
            <input id="pb-days" type="number" inputMode="numeric" min={1} max={BUILDER_LIMITS.daysPerWeek} value={daysText}
              onChange={(e) => { setDaysText(e.target.value); applySize(weeksText, e.target.value); }} className={INPUT} />
          </div>
          <div>
            <label htmlFor="pb-percent" className={LABEL}>Suggested increase (%)</label>
            <input id="pb-percent" type="number" inputMode="decimal" min={0.5} max={50} step={0.5} value={percent}
              onChange={(e) => setPercent(e.target.value)} aria-describedby="pb-percent-hint" className={INPUT} />
          </div>
        </div>
        <p id="pb-percent-hint" className="text-xs text-gray-600">
          When every working set reached the top of its rep range, the next workout suggests about this much more weight (or more reps).
        </p>
        {!client && (
          <div>
            <label htmlFor="pb-owns" className="min-h-11 inline-flex items-center gap-3 text-sm font-medium text-gray-900 cursor-pointer">
              <input
                id="pb-owns"
                type="checkbox"
                checked={owns}
                onChange={(e) => setOwns(e.target.checked)}
                aria-describedby="pb-owns-hint"
                className="w-5 h-5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
              />
              I own this program or wrote it
            </label>
            <p id="pb-owns-hint" className="text-xs text-gray-600">
              Only a program you own or wrote can be sent to a client. Leave this off for one you bought or copied.
            </p>
          </div>
        )}
        {resizeWarning && <p role="alert" className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{resizeWarning}</p>}
      </section>

      {library.length === 0 && own.length === 0 && (
        <p className="text-sm text-gray-700 bg-white border border-dashed border-gray-300 rounded-2xl px-4 py-3">
          {client
            ? `${client.name} has no workout templates yet.`
            : 'You have no workout templates yet. Create one on the Workouts page (New Template), then come back to put it on a day.'}
        </p>
      )}

      <section aria-labelledby="pb-schedule" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="pb-schedule" className="text-base font-semibold text-gray-900">Schedule</h2>
          {grid.weeks > 1 && (
            <button
              type="button"
              onClick={() => setGrid((g) => copyWeek(g, 1, weeks.slice(1)))}
              className="min-h-11 px-3 inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-800 hover:bg-gray-50"
            >
              <Copy className="w-4 h-4" aria-hidden="true" /> Copy week 1 to every week
            </button>
          )}
        </div>

        {weeks.map((week) => {
          const filled = dayNumbers.filter((d) => grid.cells[cellKey(week, d)]?.template_id).length;
          return (
            <details
              key={week}
              open={openWeek === week}
              onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) setOpenWeek(week); }}
              className="bg-white border border-gray-200 rounded-2xl"
            >
              <summary className="min-h-11 px-4 py-3 cursor-pointer flex items-center justify-between gap-2">
                <span className="font-semibold text-gray-900">
                  Week {week}{grid.phases[week] ? `: ${grid.phases[week]}` : ''}
                </span>
                <span className="text-xs text-gray-600">{filled} of {grid.daysPerWeek} days set</span>
              </summary>
              <div className="px-4 pb-4 space-y-3">
                <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
                  <div className="flex-1">
                    <label htmlFor={`pb-phase-${week}`} className={LABEL}>Phase name (optional)</label>
                    <input
                      id={`pb-phase-${week}`}
                      value={grid.phases[week] ?? ''}
                      onChange={(e) => setGrid((g) => ({ ...g, phases: { ...g.phases, [week]: e.target.value } }))}
                      maxLength={BUILDER_LIMITS.phase}
                      placeholder="e.g. Foundation"
                      className={INPUT}
                    />
                  </div>
                  {week < grid.weeks && (
                    <button
                      type="button"
                      onClick={() => { setGrid((g) => copyWeek(g, week, [week + 1])); setOpenWeek(week + 1); }}
                      className="min-h-11 px-3 inline-flex items-center gap-1.5 rounded-lg border border-gray-300 text-sm font-medium text-gray-800 hover:bg-gray-50"
                    >
                      <Copy className="w-4 h-4" aria-hidden="true" /> Copy to week {week + 1}
                    </button>
                  )}
                </div>
                <ol className="space-y-3">
                  {dayNumbers.map((day) => {
                    const cell = grid.cells[cellKey(week, day)];
                    const id = `pb-${week}-${day}`;
                    const ownTemplate = own.find((t) => t.id === cell?.template_id);
                    return (
                      <li key={day} className="border border-gray-200 rounded-xl p-3 space-y-2">
                        <p className="text-sm font-semibold text-gray-900">Day {day}</p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label htmlFor={`${id}-workout`} className={LABEL}>Workout</label>
                            <select
                              id={`${id}-workout`}
                              value={cell?.template_id ?? ''}
                              onChange={(e) => setCell(week, day, { template_id: e.target.value || null, label: cell?.label || '' })}
                              className={INPUT}
                            >
                              <option value="">Not set (left out)</option>
                              {own.length > 0 && (
                                <optgroup label="In this program">
                                  {own.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                                </optgroup>
                              )}
                              {library.length > 0 && (
                                <optgroup label={client ? 'Their templates (copied in when you save)' : 'Your templates (copied in when you save)'}>
                                  {library.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                                </optgroup>
                              )}
                            </select>
                          </div>
                          <div>
                            <label htmlFor={`${id}-label`} className={LABEL}>Day name (optional)</label>
                            <input
                              id={`${id}-label`}
                              value={cell?.label ?? ''}
                              onChange={(e) => setCell(week, day, { label: e.target.value })}
                              maxLength={BUILDER_LIMITS.label}
                              placeholder={cell?.template_id ? nameOf(cell.template_id) : 'e.g. Upper, strength'}
                              className={INPUT}
                            />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="min-h-11 inline-flex items-center gap-2 text-sm text-gray-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={cell?.rest_day_after ?? false}
                              onChange={(e) => setCell(week, day, { rest_day_after: e.target.checked })}
                              className="w-5 h-5 rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                            />
                            Rest day after
                          </label>
                          {ownTemplate && !client && (
                            <button
                              type="button"
                              onClick={() => setEditing(ownTemplate)}
                              className="min-h-11 px-3 inline-flex items-center gap-1.5 rounded-lg text-sm font-medium text-sky-700 hover:bg-sky-50"
                            >
                              <Pencil className="w-4 h-4" aria-hidden="true" /> Edit this workout
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </details>
          );
        })}
      </section>

      {/* Fixed above the mobile bottom bar, within thumb reach. */}
      <div className="fixed inset-x-0 bottom-16 lg:bottom-0 z-40 px-4 pb-3 pt-2 bg-gray-50 border-t border-gray-200">
        <div className="max-w-3xl mx-auto space-y-2">
          {saveErrors.length > 0 && (
            <div role="alert" className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {saveErrors.map((e) => <p key={e}>{e}</p>)}
            </div>
          )}
          <p className="text-xs text-gray-700 text-center" role="status">
            {days.length} training {days.length === 1 ? 'day' : 'days'} set{empty > 0 ? `; ${empty} not set ${empty === 1 ? 'is' : 'are'} left out` : ''}.
          </p>
          <button
            type="button"
            onClick={save}
            disabled={saving || !name.trim() || days.length === 0}
            className="w-full min-h-12 rounded-xl bg-gray-900 text-white text-base font-semibold hover:bg-gray-800 shadow-lg disabled:opacity-50"
          >
            {saving ? 'Saving...' : programId ? 'Save program' : 'Create program'}
          </button>
        </div>
      </div>

      <WorkoutTemplateForm
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        onSaved={() => { void loadTemplates(); }}
        initial={editing as unknown as Parameters<typeof WorkoutTemplateForm>[0]['initial']}
      />
    </div>
  );
}
