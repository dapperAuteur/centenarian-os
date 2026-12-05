// File: app/dashboard/layout.tsx
// Protected layout with grouped navigation and subscription gating.

'use client';

import { useAuth } from '@/lib/hooks/useAuth';
import { useSubscription } from '@/lib/hooks/useSubscription';
import { useUnreadCount } from '@/lib/hooks/useUnreadCount';
import { createClient } from '@/lib/supabase/client';
import { useWitusSso } from '@/lib/auth/witus-sso-client';
import { witusLogoutUrl } from '@/lib/auth/witus-sso';
import { expandToPrefixes, pathToModuleSlug } from '@/lib/access/starter-modules';
import { useRouter, usePathname } from 'next/navigation';
import { useState, useEffect, useRef, useCallback } from 'react';
import DesktopNav from '@/components/nav/DesktopNav';
import MobileBottomBar from '@/components/nav/MobileBottomBar';
import FloatingActionsMenu from '@/components/ui/FloatingActionsMenu';
import OfflineIndicator from '@/components/ui/OfflineIndicator';
import MfaBanner from '@/components/ui/MfaBanner';
import SiteFooter from '@/components/ui/SiteFooter';
import { SyncProvider } from '@/lib/contexts/SyncContext';
import { offlineFetch } from '@/lib/offline/offline-fetch';

// Routes freely accessible without a paid subscription
const FREE_ROUTE_PREFIXES = [
  '/dashboard/blog',
  '/dashboard/recipes',
  '/dashboard/billing',
  '/dashboard/messages',
  '/dashboard/feedback',
  '/dashboard/teaching',
  '/dashboard/settings',
  // Workouts shared with you (plan 77): a Viewer or Trainer needs no plan of their own (plan 72 Q5).
  '/dashboard/shared-training',
  // Upgrade funnel must be reachable by every authenticated tier —
  // Starter users are redirected here when they hit a forbidden route,
  // so it cannot be gated by `allowedModules`. Free users never get
  // here because their layout redirects them to /pricing first.
  '/dashboard/upgrade',
];

function isFreeRoute(pathname: string, coachedModules: string[] | null = null) {
  if (FREE_ROUTE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
  // Coached accounts (plan 79: accepted a copy, or train with a Trainer) use
  // Workouts and Exercises free, to track the program and see their progress.
  return !!coachedModules?.some((m) => pathname === m || pathname.startsWith(m + '/'));
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { loading } = useAuth();
  const { status: subStatus, selectedModules, loading: subLoading } = useSubscription();
  const router = useRouter();
  const pathname = usePathname();
  const supabase = createClient();
  // Server-resolved ecosystem SSO config (null endSessionUrl = purely local sign-out).
  const { endSessionUrl } = useWitusSso();

  const isStarter = subStatus === 'starter';
  const isPaid = subStatus === 'monthly' || subStatus === 'annual' || subStatus === 'lifetime' || isStarter;
  const [isAdmin, setIsAdmin] = useState(false);
  const [isTeacher, setIsTeacher] = useState(false);
  const [isDemoUser, setIsDemoUser] = useState(false);
  const [username, setUsername] = useState<string | null>(null);
  const [adminLoading, setAdminLoading] = useState(true);
  const [adminUnread, setAdminUnread] = useState(0);
  const [isInvited, setIsInvited] = useState(false);
  const [inviteModules, setInviteModules] = useState<string[] | null>(null);
  const [coachedModules, setCoachedModules] = useState<string[] | null>(null);
  const hasAccess = isPaid || isAdmin || isInvited || isDemoUser;
  // Module restrictions apply to:
  //   - Starter subscribers (limited to their picked modules + the always-included set)
  //   - Invited non-paid non-admin users (limited to their invite's allowed_modules)
  // Admins bypass in both cases. Monthly/Lifetime users get `null` = unrestricted.
  const allowedModules = isAdmin
    ? null
    : isStarter
      ? expandToPrefixes(selectedModules)
      : isInvited && !isPaid
        ? inviteModules
        : null;
  const unreadMessages = useUnreadCount();

  // Coordinate sidebar drawer and bottom sheet so only one is open at a time
  const drawerCloseRef = useRef<(() => void) | null>(null);
  const sheetCloseRef = useRef<(() => void) | null>(null);
  const onDrawerOpen = useCallback(() => sheetCloseRef.current?.(), []);
  const onSheetOpen = useCallback(() => drawerCloseRef.current?.(), []);

  useEffect(() => {
    offlineFetch('/api/auth/me')
      .then((r) => r.json())
      .then((d) => {
        setIsAdmin(d.isAdmin ?? false);
        setIsTeacher(d.isTeacher ?? false);
        setIsDemoUser(d.isDemoUser ?? false);
        setUsername(d.username ?? null);
        setIsInvited(d.isInvited ?? false);
        setInviteModules(d.inviteModules ?? null);
        setCoachedModules(Array.isArray(d.coachedModules) ? d.coachedModules : null);
        setAdminLoading(false);
        if (d.isAdmin) {
          offlineFetch('/api/admin/notifications?unread=true')
            .then((r) => r.json())
            .then((nd) => setAdminUnread(nd.unread ?? 0))
            .catch(() => {});
        }
      })
      .catch(() => setAdminLoading(false));
  }, []);

  // Redirect free users who land directly on a paid route
  useEffect(() => {
    if (subLoading || loading || adminLoading) return;
    if (!hasAccess && !isFreeRoute(pathname, coachedModules)) {
      router.push('/pricing');
      return;
    }
    // Redirect module-restricted users (Starter or Invited) away from forbidden routes.
    // `allowedModules` is null for unrestricted tiers, so this gate is a no-op for
    // Monthly / Lifetime / Admin users. Starter subscribers land on /dashboard/upgrade
    // with a ?from=<moduleSlug> hint so the page can personalize copy. Invited users
    // (whose allowed_modules are free-text route prefixes, not module slugs) fall back
    // to /dashboard/planner — their flow isn't part of the Starter upgrade funnel.
    if (allowedModules && !isFreeRoute(pathname, coachedModules)) {
      const allowed = allowedModules.some(
        (m) => pathname === m || pathname.startsWith(m + '/'),
      );
      if (!allowed) {
        if (isStarter) {
          const slug = pathToModuleSlug(pathname);
          router.push(slug ? `/dashboard/upgrade?from=${slug}` : '/dashboard/upgrade');
        } else {
          router.push('/dashboard/planner');
        }
      }
    }
  }, [hasAccess, allowedModules, coachedModules, pathname, subLoading, loading, adminLoading, router]);

  // GLOBAL SIGN-OUT (BAM's decision, 2026-08-30: signing out of one WitUS app signs you out of
  // every WitUS app in this browser). `endSessionUrl` is resolved on the SERVER and is null unless
  // this app is a configured ecosystem OIDC client, in which case sign-out stays purely local.
  const handleLogout = async () => {
    // ORDER IS THE SAFETY PROPERTY. Destroy the LOCAL session first, so if the IdP is unreachable
    // or refuses the logout, the person is still signed out HERE. Never hand off first — that turns
    // any IdP failure into "I clicked sign out and I'm still signed in".
    await supabase.auth.signOut();
    if (endSessionUrl) {
      // A full navigation, not router.push: this leaves our origin for the IdP, which then returns
      // to `<origin>/`. Do NOT add a restrictive Referrer-Policy to this app: centenarianos.com is
      // a different registrable domain from accounts.witus.online, so better-auth's endSession
      // handler only accepts this cross-site navigation because the browser's default
      // strict-origin-when-cross-origin referrer lets the IdP match it against its trustedOrigins.
      window.location.assign(witusLogoutUrl(endSessionUrl, window.location.origin));
      return;
    }
    router.push('/login');
    router.refresh();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="animate-spin h-8 w-8 border-4 border-sky-600 border-t-transparent rounded-full" />
      </div>
    );
  }

  const navProps = {
    hasAccess,
    isAdmin,
    isTeacher,
    username,
    unreadMessages,
    adminUnread,
    onLogout: handleLogout,
    subLoading,
    allowedModules,
    openModules: coachedModules,
  };

  return (
    <SyncProvider>
      <div className="min-h-screen bg-gray-50">
        <DesktopNav {...navProps} onDrawerOpen={onDrawerOpen} registerDrawerClose={(fn) => { drawerCloseRef.current = fn; }} />
        <MfaBanner />
        <OfflineIndicator />

        {/* Teaching routes get zero padding so their dark layout fills edge-to-edge */}
        <main
          id="main-content"
          className={`${
            pathname.startsWith('/dashboard/teaching') ? '' : 'px-4 sm:px-6 lg:px-8 py-4 sm:py-6'
          } pb-16 lg:pb-0`}
        >
          {children}
        </main>

        {/* Footer — pb-16 clears fixed MobileBottomBar on mobile */}
        <div className="pb-16 lg:pb-0">
          <SiteFooter theme="light" />
        </div>

        {/* Mobile bottom tab bar — fixed, sits above safe area */}
        <MobileBottomBar {...navProps} onSheetOpen={onSheetOpen} registerSheetClose={(fn) => { sheetCloseRef.current = fn; }} />

        <FloatingActionsMenu />
      </div>
    </SyncProvider>
  );
}
