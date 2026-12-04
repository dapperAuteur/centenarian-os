'use client';

// The header of one block in the template form: its name, its kind and the
// settings that kind uses (rounds, rests, work and rest times, length).

import { useId } from 'react';
import { Trash2 } from 'lucide-react';
import {
  BLOCK_KINDS,
  KIND_DEFAULTS,
  KIND_FIELDS,
  KIND_HELP,
  KIND_LABELS,
  cleanBlock,
  type BlockKind,
  type WorkoutBlock,
} from '@/lib/workouts/blocks';

interface Props {
  block: WorkoutBlock;
  /** "A": the letter its exercises are labeled with. */
  letter: string;
  onChange: (block: WorkoutBlock) => void;
  onRemove: () => void;
}

type NumberField = 'rounds' | 'rest_between_exercises_sec' | 'rest_between_rounds_sec' | 'work_sec' | 'rest_sec' | 'interval_sec' | 'time_cap_sec';

const FIELD_LABELS: Record<NumberField, string> = {
  rounds: 'Rounds',
  rest_between_exercises_sec: 'Rest between exercises (sec)',
  rest_between_rounds_sec: 'Rest between rounds (sec)',
  work_sec: 'Work (sec)',
  rest_sec: 'Rest (sec)',
  interval_sec: 'New exercise every (sec)',
  time_cap_sec: 'Length (min)',
};

const LABEL = 'block text-xs font-medium text-gray-700 mb-1';
const INPUT = 'w-full min-h-11 px-2 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500';

export default function BlockSettings({ block, letter, onChange, onRemove }: Props) {
  const id = useId();
  const fields = KIND_FIELDS[block.kind] as readonly NumberField[];

  const setKind = (kind: BlockKind) => {
    // Settings the new kind does not use are cleared; ones it needs start at its defaults.
    const next = cleanBlock({ ...block, ...KIND_DEFAULTS[kind], ...pickSet(block, KIND_FIELDS[kind] as readonly NumberField[]), kind });
    if (next) onChange(next);
  };

  // The length is typed in minutes and kept in seconds.
  const shown = (field: NumberField): string => {
    const value = block[field];
    if (value == null) return '';
    return field === 'time_cap_sec' ? String(Math.round((value / 60) * 10) / 10) : String(value);
  };
  const setField = (field: NumberField, text: string) => {
    if (text === '') {
      onChange({ ...block, [field]: null });
      return;
    }
    const n = Number(text);
    if (!Number.isFinite(n)) return;
    onChange({ ...block, [field]: field === 'time_cap_sec' ? Math.round(n * 60) : Math.round(n) });
  };

  return (
    <div className="space-y-2">
      <div className="flex items-start gap-2">
        <span className="mt-2.5 text-sm font-bold text-fuchsia-700 w-6 shrink-0" aria-hidden="true">{letter}</span>
        <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label htmlFor={`${id}-kind`} className={LABEL}>Block {letter}: kind</label>
            <select id={`${id}-kind`} value={block.kind} onChange={(e) => setKind(e.target.value as BlockKind)} className={INPUT}>
              {BLOCK_KINDS.map((kind) => (
                <option key={kind} value={kind}>{KIND_LABELS[kind]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-label`} className={LABEL}>Name (optional)</label>
            <input
              id={`${id}-label`}
              value={block.label ?? ''}
              onChange={(e) => onChange({ ...block, label: e.target.value || null })}
              placeholder="e.g. Upper circuit"
              maxLength={80}
              className={INPUT}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove block ${letter}; its exercises stay in the workout`}
          className="mt-5 min-h-11 min-w-11 flex items-center justify-center rounded text-gray-500 hover:text-red-600 hover:bg-red-50"
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      <p className="pl-8 text-xs text-gray-600">{KIND_HELP[block.kind]}</p>
      {fields.length > 0 && (
        <div className="pl-8 grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
          {fields.map((field) => (
            <div key={field}>
              <label htmlFor={`${id}-${field}`} className={LABEL}>{FIELD_LABELS[field]}</label>
              <input
                id={`${id}-${field}`}
                type="number"
                inputMode="decimal"
                min={0}
                step={field === 'time_cap_sec' ? 0.5 : 1}
                value={shown(field)}
                onChange={(e) => setField(field, e.target.value)}
                className={INPUT}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The settings of `fields` that the block already has a value for. */
function pickSet(block: WorkoutBlock, fields: readonly NumberField[]): Partial<WorkoutBlock> {
  const out: Partial<WorkoutBlock> = {};
  for (const field of fields) if (block[field] != null) out[field] = block[field];
  return out;
}
