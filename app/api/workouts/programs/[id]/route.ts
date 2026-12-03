// app/api/workouts/programs/[id]/route.ts
// GET: one program with its weeks and days, each day's template and status.
// DELETE: the program, its schedule and its templates. Logged workouts stay.

import { NextRequest } from 'next/server';
import { deleteProgram, loadProgram } from '@/lib/workouts/program-server';
import { currentUserId, getDb, respond, unauthorized } from '@/lib/workouts/route-helpers';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { id } = await params;
  return respond(await loadProgram(getDb(), userId, id));
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { id } = await params;
  return respond(await deleteProgram(getDb(), userId, id));
}
