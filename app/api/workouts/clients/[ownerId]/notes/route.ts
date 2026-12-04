// app/api/workouts/clients/[ownerId]/notes/route.ts
// POST { body, log_id?, template_id?, exercise_name? }  a Trainer leaves a note
// the client sees on their Workouts page (plan 72 Q8)

import { NextRequest } from 'next/server';
import { addNote } from '@/lib/workouts/sharing-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function POST(request: NextRequest, { params }: { params: Promise<{ ownerId: string }> }) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { ownerId } = await params;
  return respond(await addNote(getDb(), userId, ownerId, await readJson(request)), 201);
}
