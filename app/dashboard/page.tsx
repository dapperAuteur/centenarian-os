// app/dashboard/page.tsx
// Redirects to the user's chosen dashboard home page.
// Falls back to /dashboard/blog (free-tier accessible) if no preference is set. An
// account without a paid plan never lands on a paid page (plan 79).

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { freeHomeFor } from '@/lib/workouts/share-invites-server';
import { COACHED_PREFIXES } from '@/lib/workouts/sharing-rules';

// Pages an account without a paid plan may open (keep in step with FREE_ROUTE_PREFIXES in layout.tsx).
const FREE_HOMES = ['/dashboard/blog', '/dashboard/recipes', '/dashboard/messages', '/dashboard/feedback', '/dashboard/teaching', '/dashboard/settings', '/dashboard/shared-training'];
const PAID = ['monthly', 'annual', 'lifetime', 'starter'];

export default async function DashboardIndexPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) redirect('/login');

  const { data: profile } = await supabase
    .from('profiles')
    .select('dashboard_home_centos, subscription_status')
    .eq('id', user.id)
    .maybeSingle();

  const home = (profile?.dashboard_home_centos as string | null) ?? null;
  if (profile && PAID.includes(String(profile.subscription_status))) redirect(home ?? '/dashboard/blog');

  // No paid plan (plan 79): never land on a paid page, which would send them to
  // /pricing and, from there, round again. Coached accounts land on Workouts;
  // anyone with a copy or invite waiting lands on Shared with you.
  const db = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const fallback = await freeHomeFor(db, user.id).catch(() => '/dashboard/blog');
  const open = (path: string, prefixes: readonly string[]) => prefixes.some((p) => path === p || path.startsWith(p + '/'));
  if (home && (open(home, FREE_HOMES) || (fallback === '/dashboard/workouts' && open(home, COACHED_PREFIXES)))) redirect(home);
  redirect(fallback);
}
