// app/api/workouts/clients/[ownerId]/notes/[noteId]/route.ts
// DELETE  the trainer takes back a note they wrote

import { NextRequest } from 'next/server';
import { deleteNote } from '@/lib/workouts/sharing-server';
import { currentUserId, getDb, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ ownerId: string; noteId: string }> }) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { noteId } = await params;
  return respond(await deleteNote(getDb(), userId, noteId));
}
