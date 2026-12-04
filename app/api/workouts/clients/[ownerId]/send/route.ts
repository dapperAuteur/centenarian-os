// app/api/workouts/clients/[ownerId]/send/route.ts
// POST { program_id }  a Trainer sends one of their own programs; the client
// accepts it as their own copy. Only a program marked as the trainer's own can
// be sent (plan 72 Q11).

import { NextRequest } from 'next/server';
import { sendProgram } from '@/lib/workouts/sharing-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function POST(request: NextRequest, { params }: { params: Promise<{ ownerId: string }> }) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { ownerId } = await params;
  return respond(await sendProgram(getDb(), userId, ownerId, await readJson(request)), 201);
}
