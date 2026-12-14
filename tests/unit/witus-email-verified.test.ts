// tests/unit/witus-email-verified.test.ts
// Run: npm run test:unit
//
// "Sign in with WitUS" signs in BY EMAIL: the session minter in app/api/auth/witus/callback/route.ts
// creates the Supabase user for the IdP's `email` claim (marked confirmed) or finds the one holding it.
// Before this fix it never looked at `email_verified`, so an address the IdP had not verified could
// sign the caller into the CentOS account that holds it. Now the callback logic
// (lib/auth/witus-callback.ts) refuses unless `email_verified === true`, before the minter runs, and
// /login says why. Work.WitUS made the same fix (contractor-os 7bb3beb8).
// No network, no database. Every value below is made up.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleWitusCallback, type WitusCallbackInput } from '../../lib/auth/witus-callback.ts';
import {
  WITUS_EMAIL_UNVERIFIED_ERROR,
  WITUS_EMAIL_UNVERIFIED_MESSAGE,
  witusEmailVerified,
} from '../../lib/auth/witus-claims.ts';

function input(): WitusCallbackInput {
  return {
    search: new URLSearchParams('code=code-1&state=state-1'),
    expectedState: 'state-1',
    verifier: 'verifier-1',
    redirectUri: 'https://app.example/api/auth/witus/callback',
    clientId: 'client-x',
    clientSecret: 'secret-x',
    tokenUrl: 'https://idp.example/token',
    userinfoUrl: 'https://idp.example/userinfo',
  };
}

function idpAnswering(userinfo: Record<string, unknown>): typeof fetch {
  return (async (url: string | URL | Request) => {
    const body = String(url).endsWith('/token') ? { access_token: 'at-1' } : userinfo;
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
}

test('only email_verified === true counts as verified', () => {
  assert.equal(witusEmailVerified({ email_verified: true }), true);
  for (const value of [false, undefined, null, 'true', 1, 'yes', {}]) {
    assert.equal(witusEmailVerified({ email_verified: value }), false, JSON.stringify(value));
  }
  assert.equal(witusEmailVerified({}), false, 'a missing claim is not verified');
  assert.equal(witusEmailVerified(null), false);
  assert.equal(witusEmailVerified(undefined), false);
});

test('an unverified or missing email_verified never reaches the session minter', async () => {
  for (const claim of [false, undefined, 'true']) {
    let minted = 0;
    const userinfo: Record<string, unknown> = { sub: 'sub-1', email: 'person@example.com' };
    if (claim !== undefined) userinfo.email_verified = claim;
    const outcome = await handleWitusCallback(input(), {
      fetch: idpAnswering(userinfo),
      establishSession: async () => {
        minted += 1;
        return null;
      },
    });
    assert.equal(minted, 0, `no account step for email_verified=${JSON.stringify(claim)}`);
    assert.deepEqual(outcome, {
      kind: 'failed',
      reason: WITUS_EMAIL_UNVERIFIED_ERROR,
      redirectTo: `/login?error=${WITUS_EMAIL_UNVERIFIED_ERROR}&sso=tried`,
    });
  }
});

test('a verified email still signs in', async () => {
  const sessions: { sub: string; email: string }[] = [];
  const outcome = await handleWitusCallback(input(), {
    fetch: idpAnswering({ sub: 'sub-1', email: 'person@example.com', email_verified: true }),
    establishSession: async (claims) => {
      sessions.push(claims);
      return null;
    },
  });
  assert.deepEqual(outcome, { kind: 'signed-in', redirectTo: '/dashboard' });
  assert.deepEqual(sessions, [{ sub: 'sub-1', email: 'person@example.com' }]);
});

test('this app asks the IdP for the email scope, which is what carries email_verified', () => {
  const src = readFileSync(new URL('../../lib/auth/witus-sso.ts', import.meta.url), 'utf8');
  assert.match(src, /searchParams\.set\('scope', 'openid email profile'\)/);
});

test('/login explains the refusal in plain words', () => {
  const src = readFileSync(new URL('../../app/login/page.tsx', import.meta.url), 'utf8');
  assert.match(
    src,
    /searchParams\.get\('error'\) === WITUS_EMAIL_UNVERIFIED_ERROR \? WITUS_EMAIL_UNVERIFIED_MESSAGE : null/,
  );
  assert.match(src, /\{ssoErrorMessage\}/);
  assert.doesNotMatch(WITUS_EMAIL_UNVERIFIED_MESSAGE, /witus_/, 'no internal code in the copy');
});
