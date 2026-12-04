// app/api/workouts/inbox/offers/[id]/route.ts
// POST { action: 'accept' | 'decline' }  a program a trainer sent. Accepting
// imports it into the client's account as their own copy.

import { NextRequest } from 'next/server';
import { decideOffer } from '@/lib/workouts/sharing-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { id } = await params;
  return respond(await decideOffer(getDb(), userId, id, await readJson(request)));
}
