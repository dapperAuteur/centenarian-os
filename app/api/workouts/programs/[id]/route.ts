// app/api/workouts/programs/[id]/route.ts
// GET: one program with its weeks and days, each day's template and status.
// PUT: save the program from the builder (same body as POST /api/workouts/programs).
// DELETE: the program, its schedule and its templates. Logged workouts stay.

import { NextRequest } from 'next/server';
import { deleteProgram, loadProgram, saveProgram } from '@/lib/workouts/program-server';
import { currentUserId, getDb, readJson, respond, unauthorized } from '@/lib/workouts/route-helpers';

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

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  const { id } = await params;
  return respond(await saveProgram(getDb(), userId, await readJson(request), id));
}
