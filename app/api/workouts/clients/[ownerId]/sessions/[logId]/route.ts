// app/api/workouts/clients/[ownerId]/sessions/[logId]/route.ts
// GET  one of the client's workouts with its sets, read only

import { NextRequest } from 'next/server';
import { loadClientSession } from '@/lib/workouts/sharing-server';
import { currentUserId, getDb, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ ownerId: string; logId: string }> }) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { ownerId, logId } = await params;
  return respond(await loadClientSession(getDb(), userId, ownerId, logId));
}
