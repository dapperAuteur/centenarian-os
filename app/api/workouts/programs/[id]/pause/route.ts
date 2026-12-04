// app/api/workouts/programs/[id]/pause/route.ts
// POST { paused: true | false, today?: YYYY-MM-DD }: pause the program (its
// calendar stops, so a rest week or a trip never shows as behind) or resume
// it. Migration 240.

import { NextRequest } from 'next/server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';
import { setProgramPaused } from '@/lib/workouts/consistency-server';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { id } = await params;
  const body = await readJson(request);
  return respond(await setProgramPaused(getDb(), userId, id, body.paused, body.today));
}
