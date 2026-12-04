// app/api/workouts/clients/[ownerId]/templates/route.ts
// GET  the client's workout templates, for the program builder in trainer mode

import { NextRequest } from 'next/server';
import { loadClientTemplates } from '@/lib/workouts/sharing-server';
import { currentUserId, getDb, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ ownerId: string }> }) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { ownerId } = await params;
  return respond(await loadClientTemplates(getDb(), userId, ownerId));
}
