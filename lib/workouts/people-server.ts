// lib/workouts/people-server.ts
// Names and emails of accounts, for the sharing and send-a-copy pages
// (plans 77, 78). Display name, else username, else email.

import type { SupabaseClient } from '@supabase/supabase-js';
import { isUuid } from '@/lib/auth/ownership';

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : null);

export interface Person {
  id: string;
  name: string;
  email: string | null;
}

/** Names (display name, else username, else email) and emails of the given accounts. */
export async function people(db: SupabaseClient, ids: string[]): Promise<Map<string, Person>> {
  const unique = [...new Set(ids.filter(isUuid))];
  const out = new Map<string, Person>();
  if (unique.length === 0) return out;
  const { data } = await db.from('profiles').select('id, display_name, username').in('id', unique);
  const profiles = new Map(((data ?? []) as Row[]).map((p) => [String(p.id), p]));
  await Promise.all(unique.map(async (id) => {
    const { data: user } = await db.auth.admin.getUserById(id).catch(() => ({ data: null }));
    const email = user?.user?.email ?? null;
    const p = profiles.get(id);
    const name = str(p?.display_name)?.trim() || str(p?.username)?.trim() || email || 'A CentenarianOS member';
    out.set(id, { id, name, email });
  }));
  return out;
}

