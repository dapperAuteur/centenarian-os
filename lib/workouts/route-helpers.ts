// lib/workouts/route-helpers.ts
// Shared by the per-set workout routes under app/api/workouts.

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import type { Outcome } from './session-server';

/** Service-role client: bypasses row-level security, so every query filters by user. */
export function getDb() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

export async function currentUserId(): Promise<string | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user?.id ?? null;
}

export const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

export function respond<T>(outcome: Outcome<T>, status = 200) {
  if (outcome.ok) return NextResponse.json(outcome.value, { status });
  return NextResponse.json(
    { error: outcome.error, ...(outcome.code ? { code: outcome.code } : {}) },
    { status: outcome.status },
  );
}

/** The request body, or an empty object when there is none or it is not JSON. */
export async function readJson(request: NextRequest): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
