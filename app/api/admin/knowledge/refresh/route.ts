// app/api/admin/knowledge/refresh/route.ts
// POST: Admin-only on-demand trigger to re-sync help articles + course embeddings.
// ?force=1 re-embeds every lesson of CentOS's CYOA courses, changed or not (lib/academy/lesson-embeddings.ts).

import { NextResponse } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { syncAllKnowledge } from '@/lib/admin/syncKnowledge';

// The help sync paces its Gemini calls and retries 429s, so a run with many changed articles takes
// minutes. Same ceiling as the help ingest route (app/api/admin/help/ingest/route.ts).
export const maxDuration = 300;

async function getAdminUser() {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get: (name: string) => cookieStore.get(name)?.value,
        set: (name: string, value: string, options: CookieOptions) => {
          try { cookieStore.set({ name, value, ...options }); } catch {}
        },
        remove: (name: string, options: CookieOptions) => {
          try { cookieStore.set({ name, value: '', ...options }); } catch {}
        },
      },
    },
  );
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

export async function POST(req: Request) {
  const adminUser = await getAdminUser();
  if (!adminUser || adminUser.email !== process.env.ADMIN_EMAIL) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const forceCourses = new URL(req.url).searchParams.get('force') === '1';
    const result = await syncAllKnowledge({ forceCourses });
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
