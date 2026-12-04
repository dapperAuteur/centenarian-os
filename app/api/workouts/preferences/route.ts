// app/api/workouts/preferences/route.ts
// GET: the user's weight unit ('lb' or 'kg'), whether per-set logging is
//      switched on (migration 235 applied), whether blocks are (migration 238) and
//      whether source links are (migration 239), and whether tags, favorites and
//      collections are (migration 241)   PATCH: change the unit ({ weight_unit })
// Kept apart from /api/user/preferences so that route does not depend on a
// column added by migration 235.

import { NextRequest, NextResponse } from 'next/server';
import { loadWeightUnit, perSetReady, saveWeightUnit } from '@/lib/workouts/session-server';
import { blocksReady } from '@/lib/workouts/blocks-server';
import { sourceReady } from '@/lib/workouts/source-server';
import { libraryReady } from '@/lib/workouts/library-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const db = getDb();
  const [weightUnit, ready, blocks, source, library] = await Promise.all([
    loadWeightUnit(db, userId), perSetReady(db), blocksReady(db), sourceReady(db), libraryReady(db),
  ]);
  return NextResponse.json({ weight_unit: weightUnit, per_set_ready: ready, blocks_ready: blocks, source_ready: source, library_ready: library });
}

export async function PATCH(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const body = await readJson(request);
  return respond(await saveWeightUnit(getDb(), userId, body?.weight_unit));
}
