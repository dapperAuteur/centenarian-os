// app/api/workouts/clients/[ownerId]/route.ts
// GET  one client's programs and recent workouts, as shared with the caller

import { NextRequest } from 'next/server';
import { loadClientOverview } from '@/lib/workouts/sharing-server';
import { currentUserId, getDb, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ ownerId: string }> }) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { ownerId } = await params;
  return respond(await loadClientOverview(getDb(), userId, ownerId));
}
