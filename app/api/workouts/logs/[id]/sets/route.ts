// app/api/workouts/logs/[id]/sets/route.ts
// PUT: save one set (same exercise, kind and set number always updates the same row)
// DELETE: remove one set (?log_exercise_id=&kind=&set_number=)

import { NextRequest } from 'next/server';
import { deleteSet, saveSet } from '@/lib/workouts/session-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return respond(await saveSet(getDb(), userId, id, await readJson(request)));
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const sp = request.nextUrl.searchParams;
  return respond(await deleteSet(getDb(), userId, id, {
    log_exercise_id: sp.get('log_exercise_id'),
    kind: sp.get('kind'),
    set_number: sp.get('set_number'),
  }));
}
