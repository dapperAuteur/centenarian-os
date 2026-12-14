// File: lib/auth/witus-claims.ts
// What the "Sign in with WitUS" callback (lib/auth/witus-callback.ts) requires of the identity
// provider's claims before it signs anyone in.
//
// THE CALLBACK SIGNS IN BY EMAIL. app/api/auth/witus/callback/route.ts creates the Supabase user for
// the IdP's `email` claim (marked confirmed) or finds the one that already holds it, and mints a
// session for that user. So the address has to be one the person has proved they own: an unverified
// address would sign the caller into whatever CentOS account already holds it.
// OpenID Connect Core 1.0 section 5.1 defines `email_verified` as a boolean; only `true` counts.
//
// The WitUS IdP (better-auth's oidcProvider) sends `email_verified` from the user's emailVerified
// flag whenever the `email` scope is granted, and this app asks for it ('openid email profile' in
// lib/auth/witus-sso.ts). Its sign-in is a magic link, which verifies the address, so verified
// accounts keep signing in. Work.WitUS made the same fix (contractor-os 7bb3beb8).
//
// Pure, no imports: loaded by the callback logic, the login page and node --test.

/** The `?error=` code the callback sends to /login when the email is not verified. */
export const WITUS_EMAIL_UNVERIFIED_ERROR = 'witus_email_unverified';

/** What /login says for that code. */
export const WITUS_EMAIL_UNVERIFIED_MESSAGE =
  'We could not sign you in with WitUS because your WitUS account has not confirmed its email ' +
  'address. Sign in another way below.';

/** May the callback sign this person in by their `email` claim? Only when the IdP verified it. */
export function witusEmailVerified(claims: { email_verified?: unknown } | null | undefined): boolean {
  return claims?.email_verified === true;
}
