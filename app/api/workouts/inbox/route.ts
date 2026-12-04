// app/api/workouts/inbox/route.ts
// What the client's trainers sent and changed (plan 77).
// GET   programs sent, notes and the record of trainer changes
// POST  mark every note and change as seen

import { loadInbox, markInboxSeen } from '@/lib/workouts/sharing-server';
import { currentUserId, getDb, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return respond(await loadInbox(getDb(), userId));
}

export async function POST() {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return respond(await markInboxSeen(getDb(), userId));
}
