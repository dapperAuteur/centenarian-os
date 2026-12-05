// app/api/workouts/send/[id]/route.ts
// DELETE  take back a copy nobody has accepted or declined yet

import { NextRequest } from 'next/server';
import { cancelSent } from '@/lib/workouts/send-copy-server';
import { currentUserId, getDb, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { id } = await params;
  return respond(await cancelSent(getDb(), userId, id));
}
