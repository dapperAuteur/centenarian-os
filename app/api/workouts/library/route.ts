// app/api/workouts/library/route.ts
// GET: the groups each of the user's templates belongs to (format, body area,
// equipment, source, length, collection, tags), when each was last done, and
// the user's collections and tags. The Workouts page filters and groups with it.

import { NextResponse } from 'next/server';
import { currentUserId, getDb, unauthorized } from '@/lib/workouts/route-helpers';
import { loadLibraryInfo } from '@/lib/workouts/library-server';

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  try {
    return NextResponse.json(await loadLibraryInfo(getDb(), userId));
  } catch {
    return NextResponse.json({ error: 'Could not load the workout groups' }, { status: 500 });
  }
}
