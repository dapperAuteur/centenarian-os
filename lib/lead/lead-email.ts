// lib/lead/lead-email.ts
// Checks the email a visitor leaves at a free download (POST /api/academy/lead-email) with the
// WitUS Inbox's own rule, so the app never stores and forwards an address the Inbox refuses.
//
// Before 2026-12-09 the route used the loose /^[^\s@]+@[^\s@]+\.[^\s@]+$/, which lets through
// addresses such as sam@example.c, a!b@example.com, a..b@example.com and josé@example.com. The
// row was stored, the Inbox answered 400 to the forwarded copy, and nobody heard about it.

import { isInboxEmail } from '../inbox-contract.ts';

/** Shown to the visitor when the address is missing or the Inbox would refuse it. */
export const LEAD_EMAIL_INVALID_MESSAGE = 'Please enter a valid email address, like name@example.com.';

export type LeadEmailCheck = { ok: true; email: string } | { ok: false; error: string };

/** Trim and lowercase the submitted value, then check it with the Inbox's rule. */
export function checkLeadEmail(raw: unknown): LeadEmailCheck {
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!email || !isInboxEmail(email)) return { ok: false, error: LEAD_EMAIL_INVALID_MESSAGE };
  return { ok: true, email };
}
