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

  // Full access without a plan, as in the dashboard layout: the admin and the demo accounts.
  const demoIds = [process.env.DEMO_TUTORIAL_USER_ID, process.env.DEMO_VISITOR_USER_ID].filter(Boolean);
  const demoEmails = [process.env.DEMO_TUTORIAL_USER_EMAIL, process.env.DEMO_VISITOR_USER_EMAIL, process.env.DEMO_CONTRACTOR_EMAIL].filter(Boolean);
  const fullAccess =
    (!!user.email && user.email === process.env.ADMIN_EMAIL) || demoIds.includes(user.id) || (!!user.email && demoEmails.includes(user.email));
  if (fullAccess) redirect(home ?? '/dashboard/blog');

  // No paid plan (plan 79): never land on a paid page, which would send them to
  // /pricing and, from there, round again. Coached accounts land on Workouts;
  // anyone with a copy or invite waiting lands on Shared with you. An invited
  // account (invited_users) keeps a home page among its allowed modules.
  const db = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  if (home) {
    const { data: invite } = await db.from('invited_users').select('is_active, expires_at, allowed_modules').eq('user_id', user.id).maybeSingle();
    const active = !!invite?.is_active && (!invite.expires_at || new Date(invite.expires_at) > new Date());
    const allowed = invite?.allowed_modules as string[] | null | undefined;
    if (active && (!allowed || allowed.some((m) => home === m || home.startsWith(m + '/')))) redirect(home);
  }
  const fallback = await freeHomeFor(db, user.id).catch(() => '/dashboard/blog');
  const open = (path: string, prefixes: readonly string[]) => prefixes.some((p) => path === p || path.startsWith(p + '/'));
  if (home && (open(home, FREE_HOMES) || (fallback === '/dashboard/workouts' && open(home, COACHED_PREFIXES)))) redirect(home);
  redirect(fallback);
}
