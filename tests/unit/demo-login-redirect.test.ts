// tests/unit/demo-login-redirect.test.ts
// Run: npm run test:unit
//
// The demo-login open redirect: POST /api/auth/demo-login took `redirect` from the body with only a
// `startsWith('/')` check and handed it back, and DemoLoginButton sends the browser there with
// window.location.href. `//evil.com` and `/\evil.com` start with a slash and leave the site. The route
// now keeps a redirect only through safeNextPath (lib/auth/witus-sso.ts), the same rule the WitUS
// sign-in uses for `from`.
//
// Every accepted value is also checked the way a browser uses it: resolved against the site's
// origin, it must stay on that origin.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { safeNextPath } from '../../lib/auth/witus-sso.ts';

const SITE = 'https://www.centenarianos.com';

/** Where a browser on the site ends up after `window.location.href = value`. */
function landsOn(value: string): string {
  return new URL(value, `${SITE}/demo`).origin;
}

test('same-site paths pass through unchanged, query and hash included', () => {
  for (const value of ['/dashboard/planner', '/dashboard/travel?tab=trips', '/dashboard/finance#accounts']) {
    assert.equal(safeNextPath(value), value);
    assert.equal(landsOn(value), SITE);
  }
});

test('protocol-relative, backslash and control-character forms are refused', () => {
  for (const value of [
    '//evil.com',
    '//evil.com/dashboard',
    '/\\evil.com',
    '/\\/evil.com',
    '\\\\evil.com',
    '/\t/evil.com',
    '/\n/evil.com',
  ]) {
    assert.equal(safeNextPath(value), null, JSON.stringify(value));
  }
});

test('absolute URLs, other schemes, relative paths and empty values are refused', () => {
  for (const value of [
    'https://evil.com',
    'http://evil.com/dashboard',
    'javascript:alert(1)',
    'dashboard/planner',
    ' /dashboard',
    '',
    null,
    undefined,
  ]) {
    assert.equal(safeNextPath(value), null, JSON.stringify(value));
  }
});

test('dot segments that resolve to a double slash still land on the site', () => {
  // A resolve-then-return helper would hand back `//evil.com` for these, and the browser would leave.
  // safeNextPath returns the value as given, which the browser resolves on this origin.
  for (const value of ['/.//evil.com', '/..//evil.com', '/a/..//evil.com', '/%2e//evil.com']) {
    const kept = safeNextPath(value);
    assert.equal(kept, value, JSON.stringify(value));
    assert.equal(landsOn(kept as string), SITE, JSON.stringify(value));
  }
});

test('demo-login takes its redirect only through safeNextPath', () => {
  const src = readFileSync(new URL('../../app/api/auth/demo-login/route.ts', import.meta.url), 'utf8');
  assert.match(src, /safeNextPath\(typeof body\.redirect === 'string' \? body\.redirect : null\)/);
  assert.doesNotMatch(src, /redirect\.startsWith\('\/'\)/, 'the bare startsWith check is gone');
});

test('the login page sends a signed-in visitor to `from` only through safeNextPath', () => {
  // Same pattern on /login: `?from=//evil.com` passed `startsWith('/')` and router.push left the site
  // right after a successful sign-in.
  const src = readFileSync(new URL('../../app/login/page.tsx', import.meta.url), 'utf8');
  assert.match(src, /const dashboardRedirect = safeNextPath\(fromParam\) \?\? '\/dashboard';/);
  assert.doesNotMatch(src, /fromParam\.startsWith\('\/'\)/, 'the bare startsWith check is gone');
});
