// app/api/workouts/send/route.ts
// Send a copy of a workout, a collection or a program to anyone by email,
// in the app (plan 78, migration 243).
// GET   what the caller sent, newest first, with whether each was accepted
// POST  { kind: 'workout' | 'collection' | 'program', id | collection, email, message?, owns: true }

import { NextRequest } from 'next/server';
import { listSent, sendCopy } from '@/lib/workouts/send-copy-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return respond(await listSent(getDb(), userId));
}

export async function POST(request: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return respond(await sendCopy(getDb(), userId, await readJson(request)), 201);
}
