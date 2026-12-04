// lib/workouts/blocks-server.ts
// Saving a template's blocks with its exercises (plan 75). The template routes
// call prepareTemplateBlocks before writing, so the block list, each row's
// block_key, a block's planned sets and the row order agree.
//
// Before migration 238 is applied the columns do not exist: a template without
// blocks saves as it always did, and one with blocks is refused with a message
// naming the migration.

import type { SupabaseClient } from '@supabase/supabase-js';
import { applyBlockSets, cleanBlockKey, cleanBlocks, orderForSave, type WorkoutBlock } from './blocks';

export const BLOCKS_NOT_READY =
  'Blocks (supersets, circuits, intervals, EMOM, AMRAP) are not switched on yet: their database update (migration 238) has not been applied. Save without blocks, or try again once it is applied.';

/** True once migration 238 is applied. */
export async function blocksReady(db: SupabaseClient): Promise<boolean> {
  const { error } = await db.from('workout_templates').select('blocks').limit(1);
  return !error;
}

type Row = Record<string, unknown>;

export type PreparedBlocks =
  | { ok: true; blocks: WorkoutBlock[] | undefined; exercises: unknown[] }
  | { ok: false; status: 409; error: string; code: 'blocks_not_ready' };

/**
 * The blocks to save (undefined: leave the column alone) and the exercises,
 * each with a block_key that names a real block (or null), its sets set by its
 * block where the block decides them, and a block's rows next to each other.
 */
export async function prepareTemplateBlocks(db: SupabaseClient, rawBlocks: unknown, exercises: unknown[]): Promise<PreparedBlocks> {
  if (rawBlocks === undefined) return { ok: true, blocks: undefined, exercises };
  const blocks = cleanBlocks(rawBlocks);
  const rows = exercises.map((ex) => {
    const row: Row = ex && typeof ex === 'object' ? { ...(ex as Row) } : {};
    row.block_key = cleanBlockKey(row.block_key, blocks);
    return row;
  });
  const used = rows.some((r) => r.block_key);

  if (!(await blocksReady(db))) {
    if (blocks.length > 0 || used) return { ok: false, status: 409, error: BLOCKS_NOT_READY, code: 'blocks_not_ready' };
    // Nothing to save, and the columns do not exist yet: write neither.
    return {
      ok: true,
      blocks: undefined,
      exercises: rows.map((r) => {
        const rest = { ...r };
        delete rest.block_key;
        return rest;
      }),
    };
  }
  return { ok: true, blocks, exercises: orderForSave(applyBlockSets(rows as { block_key?: string | null; sets?: unknown }[], blocks), blocks) };
}

/**
 * The blocks of a template read from the database, for a copy of it (a log
 * started from it, a duplicate, a copy of a public template). Empty before
 * migration 238.
 */
export function storedBlocks(template: unknown): WorkoutBlock[] {
  const row = template && typeof template === 'object' ? (template as Row) : {};
  return cleanBlocks(row.blocks);
}
