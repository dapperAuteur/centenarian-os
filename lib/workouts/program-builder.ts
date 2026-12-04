// lib/workouts/program-builder.ts
// The program builder (plan 75): a grid of weeks by training days, each day a
// workout template, a label and whether a rest day follows; each week a phase
// name. The builder page edits this grid; the server reads it back with
// parseProgramInput before saving.
//
// Pure: no database, no React. Relative imports keep their ".ts" extension so
// this file loads under `node --test --experimental-strip-types`.

export const BUILDER_LIMITS = { weeks: 104, daysPerWeek: 14, name: 200, label: 120, phase: 120, description: 2000 } as const;

export interface BuilderCell {
  template_id: string | null;
  label: string;
  rest_day_after: boolean;
}

export interface BuilderGrid {
  weeks: number;
  daysPerWeek: number;
  /** Keyed "week-day", both from 1. */
  cells: Record<string, BuilderCell>;
  /** Week number to its phase name ("Foundation"). */
  phases: Record<number, string>;
}

export interface ProgramDayInput {
  week: number;
  day: number;
  label: string | null;
  block_label: string | null;
  template_id: string;
  rest_day_after: boolean;
}

export interface ProgramInput {
  name: string;
  description: string | null;
  progression_percent: number;
  days: ProgramDayInput[];
}

export const cellKey = (week: number, day: number) => `${week}-${day}`;
export const emptyCell = (): BuilderCell => ({ template_id: null, label: '', rest_day_after: false });

export function emptyGrid(weeks = 4, daysPerWeek = 3): BuilderGrid {
  return resizeGrid({ weeks: 0, daysPerWeek: 0, cells: {}, phases: {} }, weeks, daysPerWeek);
}

/** A grid with this many weeks and days. Cells and phases outside it are dropped; new ones are empty. */
export function resizeGrid(grid: BuilderGrid, weeks: number, daysPerWeek: number): BuilderGrid {
  const w = clamp(weeks, 1, BUILDER_LIMITS.weeks);
  const d = clamp(daysPerWeek, 1, BUILDER_LIMITS.daysPerWeek);
  const cells: Record<string, BuilderCell> = {};
  const phases: Record<number, string> = {};
  for (let week = 1; week <= w; week++) {
    if (grid.phases[week]) phases[week] = grid.phases[week];
    for (let day = 1; day <= d; day++) cells[cellKey(week, day)] = grid.cells[cellKey(week, day)] ?? emptyCell();
  }
  return { weeks: w, daysPerWeek: d, cells, phases };
}

/** Weeks and days a resize would drop that have a workout chosen. */
export function droppedByResize(grid: BuilderGrid, weeks: number, daysPerWeek: number): number {
  return Object.entries(grid.cells).filter(([key, cell]) => {
    const [w, d] = key.split('-').map(Number);
    return cell.template_id && (w > weeks || d > daysPerWeek);
  }).length;
}

/** Copies one week's days (and phase name) onto other weeks. */
export function copyWeek(grid: BuilderGrid, from: number, to: readonly number[]): BuilderGrid {
  const cells = { ...grid.cells };
  const phases = { ...grid.phases };
  for (const week of to) {
    if (week === from || week < 1 || week > grid.weeks) continue;
    for (let day = 1; day <= grid.daysPerWeek; day++) cells[cellKey(week, day)] = { ...(grid.cells[cellKey(from, day)] ?? emptyCell()) };
    if (grid.phases[from]) phases[week] = grid.phases[from];
    else delete phases[week];
  }
  return { ...grid, cells, phases };
}

/** The grid for a saved program's days. Days beyond the largest week and day number still fit. */
export function gridFromDays(days: readonly { week_number: number; day_number: number; label: string | null; block_label: string | null; template_id: string | null; rest_day_after: boolean }[]): BuilderGrid {
  if (days.length === 0) return emptyGrid();
  const weeks = Math.max(...days.map((d) => d.week_number));
  const daysPerWeek = Math.max(...days.map((d) => d.day_number));
  const grid = resizeGrid({ weeks: 0, daysPerWeek: 0, cells: {}, phases: {} }, weeks, daysPerWeek);
  for (const d of days) {
    grid.cells[cellKey(d.week_number, d.day_number)] = { template_id: d.template_id, label: d.label ?? '', rest_day_after: d.rest_day_after };
    if (d.block_label && !grid.phases[d.week_number]) grid.phases[d.week_number] = d.block_label;
  }
  return grid;
}

/** The days to save: every cell with a workout. `empty` counts the cells left out. */
export function daysFromGrid(grid: BuilderGrid): { days: ProgramDayInput[]; empty: number } {
  const days: ProgramDayInput[] = [];
  let empty = 0;
  for (let week = 1; week <= grid.weeks; week++) {
    for (let day = 1; day <= grid.daysPerWeek; day++) {
      const cell = grid.cells[cellKey(week, day)];
      if (!cell?.template_id) {
        empty++;
        continue;
      }
      days.push({
        week,
        day,
        label: cell.label.trim() || null,
        block_label: grid.phases[week]?.trim() || null,
        template_id: cell.template_id,
        rest_day_after: cell.rest_day_after,
      });
    }
  }
  return { days, empty };
}

// ── Reading what a page sends ────────────────────────────────────────────────────

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

function clamp(n: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, Math.round(Number.isFinite(n) ? n : low)));
}

function whole(v: unknown, low: number, high: number): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isInteger(n) && n >= low && n <= high ? n : null;
}

/** Checks a program sent by the builder. Every problem is listed. */
export function parseProgramInput(body: unknown): { ok: true; value: ProgramInput } | { ok: false; errors: string[] } {
  if (!isRec(body)) return { ok: false, errors: ['Send the program as a JSON object.'] };
  const errors: string[] = [];
  const name = text(body.name, BUILDER_LIMITS.name);
  if (!name) errors.push('Give the program a name.');
  let percent = 10;
  if (body.progression_percent !== undefined && body.progression_percent !== null && body.progression_percent !== '') {
    const p = Number(body.progression_percent);
    if (!Number.isFinite(p) || p <= 0 || p > 50) errors.push('The percent for suggested weights must be more than 0 and at most 50.');
    else percent = Math.round(p * 10) / 10;
  }
  const rawDays = Array.isArray(body.days) ? body.days : [];
  if (rawDays.length === 0) errors.push('Choose a workout for at least one day.');
  if (rawDays.length > BUILDER_LIMITS.weeks * BUILDER_LIMITS.daysPerWeek) errors.push('Too many days.');
  const seen = new Set<string>();
  const days: ProgramDayInput[] = [];
  rawDays.forEach((raw, i) => {
    if (!isRec(raw)) {
      errors.push(`Day ${i + 1} is not an object.`);
      return;
    }
    const week = whole(raw.week, 1, BUILDER_LIMITS.weeks);
    const day = whole(raw.day, 1, BUILDER_LIMITS.daysPerWeek);
    if (week == null || day == null) {
      errors.push(`Day ${i + 1}: week must be 1 to ${BUILDER_LIMITS.weeks} and day 1 to ${BUILDER_LIMITS.daysPerWeek}.`);
      return;
    }
    const template = typeof raw.template_id === 'string' ? raw.template_id : '';
    if (!template) {
      errors.push(`Week ${week}, day ${day} has no workout.`);
      return;
    }
    const slot = cellKey(week, day);
    if (seen.has(slot)) {
      errors.push(`Week ${week}, day ${day} is listed twice.`);
      return;
    }
    seen.add(slot);
    days.push({
      week,
      day,
      label: text(raw.label, BUILDER_LIMITS.label),
      block_label: text(raw.block_label, BUILDER_LIMITS.phase),
      template_id: template,
      rest_day_after: raw.rest_day_after === true,
    });
  });
  if (errors.length > 0) return { ok: false, errors };
  days.sort((a, b) => a.week - b.week || a.day - b.day);
  return { ok: true, value: { name: name as string, description: text(body.description, BUILDER_LIMITS.description), progression_percent: percent, days } };
}
