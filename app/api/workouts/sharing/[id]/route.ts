// app/api/workouts/sharing/[id]/route.ts
// PATCH  { role }  the client changes someone's role
// DELETE           the client removes someone, or a member stops seeing a client's
//                  training; access ends at once and the client keeps everything

import { NextRequest } from 'next/server';
import { removeShare, updateShare } from '@/lib/workouts/sharing-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { id } = await params;
  return respond(await updateShare(getDb(), userId, id, await readJson(request)));
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { id } = await params;
  return respond(await removeShare(getDb(), userId, id));
}
