// app/api/workouts/sharing/route.ts
// The client's side of workout sharing (plan 77, migration 242).
// GET   who can see my workouts and programs
// POST  { email, role: 'viewer' | 'trainer', from_today?: boolean, today?: YYYY-MM-DD }  add someone

import { NextRequest } from 'next/server';
import { addShare, listShares } from '@/lib/workouts/sharing-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return respond(await listShares(getDb(), userId));
}

export async function POST(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return respond(await addShare(getDb(), userId, await readJson(request)), 201);
}
