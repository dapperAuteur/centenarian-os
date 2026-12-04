// app/api/workouts/preferences/route.ts
// GET: the user's weight unit ('lb' or 'kg'), whether per-set logging is
//      switched on (migration 235 applied) and whether blocks are (migration 238)   PATCH: change the unit ({ weight_unit })
// Kept apart from /api/user/preferences so that route does not depend on a
// column added by migration 235.

import { NextRequest, NextResponse } from 'next/server';
import { loadWeightUnit, perSetReady, saveWeightUnit } from '@/lib/workouts/session-server';
import { blocksReady } from '@/lib/workouts/blocks-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const db = getDb();
  const [weightUnit, ready, blocks] = await Promise.all([loadWeightUnit(db, userId), perSetReady(db), blocksReady(db)]);
  return NextResponse.json({ weight_unit: weightUnit, per_set_ready: ready, blocks_ready: blocks });
}

export async function PATCH(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const body = await readJson(request);
  return respond(await saveWeightUnit(getDb(), userId, body?.weight_unit));
}
