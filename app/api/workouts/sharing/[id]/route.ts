// app/api/workouts/sharing/[id]/route.ts
// PATCH  { role }  the client changes someone's role
// POST   { action: 'accept' }  the trainee accepts a Trainee invite (plan 79)
// DELETE           the client removes someone, or a member stops seeing a client's
//                  training; access ends at once and the client keeps everything.
//                  Also declines a Trainee invite, or takes one back.

import { NextRequest } from 'next/server';
import { acceptInvite, removeShare, updateShare } from '@/lib/workouts/sharing-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { id } = await params;
  return respond(await updateShare(getDb(), userId, id, await readJson(request)));
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { id } = await params;
  const body = await readJson(request);
  if (body.action !== 'accept') return respond({ ok: false, status: 400, error: 'Choose Accept, or Decline to remove the invite.' });
  return respond(await acceptInvite(getDb(), userId, id));
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { id } = await params;
  return respond(await removeShare(getDb(), userId, id));
}
