// app/api/workouts/clients/[ownerId]/programs/[id]/route.ts
// GET  one of the client's programs, as shared with the caller
// PUT  a Trainer edits it (the program builder's body); the change is recorded
//      and shown to the client

import { NextRequest } from 'next/server';
import { loadClientProgram, saveClientProgram } from '@/lib/workouts/sharing-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

type Ctx = { params: Promise<{ ownerId: string; id: string }> };

export async function GET(_request: NextRequest, { params }: Ctx) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { ownerId, id } = await params;
  return respond(await loadClientProgram(getDb(), userId, ownerId, id));
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { ownerId, id } = await params;
  return respond(await saveClientProgram(getDb(), userId, ownerId, id, await readJson(request)));
}
