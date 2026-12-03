// app/api/workouts/preferences/route.ts
// GET: the user's weight unit ('lb' or 'kg')   PATCH: change it ({ weight_unit })
// Kept apart from /api/user/preferences so that route does not depend on a
// column added by migration 235.

import { NextRequest, NextResponse } from 'next/server';
import { loadWeightUnit, saveWeightUnit } from '@/lib/workouts/session-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return NextResponse.json({ weight_unit: await loadWeightUnit(getDb(), userId) });
}

export async function PATCH(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const body = await readJson(request);
  return respond(await saveWeightUnit(getDb(), userId, body?.weight_unit));
}
