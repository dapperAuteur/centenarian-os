// lib/workouts/sharing-ready.ts
// Whether workout sharing (migration 242, plan 77) is switched on, and the
// program ownership mark it adds (plan 72 Q11). Kept apart from
// sharing-server.ts so program-server.ts can use it without a circular import.

import type { SupabaseClient } from '@supabase/supabase-js';

export const SHARING_NOT_READY =
  'Sharing is not switched on yet: its database update (migration 242) has not been applied. Try again once it is.';

/** True once migration 242 is applied. */
export async function sharingReady(db: SupabaseClient): Promise<boolean> {
  const { error } = await db.from('workout_shares').select('id').limit(1);
  return !error;
}

export type ProgramOwnership = 'own' | 'third_party';

/** "own" or "third_party" from a request body, or undefined when it says neither. */
export function ownershipOf(value: unknown): ProgramOwnership | undefined {
  return value === 'own' || value === 'third_party' ? value : undefined;
}
