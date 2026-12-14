// lib/inbox-contract.ts
// The WitUS Inbox's rules for a submission's top-level fields, and the one shaping function
// every send goes through (lib/inbox-deliver.ts applies it). Pure, so the unit tests can check
// it without a network.
//
// Copied from the Inbox's ingest schema (witus-inbox app/api/ingest/route.ts, read on
// origin/main 2026-12-09):
//
//   form_type:       z.string().min(1).max(120)
//   submitter_email: z.string().email().max(255).optional()
//   submitter_name:  z.string().min(1).max(255).optional()
//   priority:        z.enum(["normal", "high"]).default("normal")
//   payload:         z.record(z.string(), z.unknown())
//
// One bad field and the Inbox answers 400 to the WHOLE submission, so the copy BAM triages is
// lost. A missing email or name is fine; an empty or malformed one is not. If the Inbox schema
// changes, change this file with it.

import { z } from 'zod';

export const INBOX_FORM_TYPE_MAX = 120;
export const INBOX_EMAIL_MAX = 255;
export const INBOX_NAME_MAX = 255;

/**
 * The Inbox's own email rule. zod 4's `z.string().email()` uses `z.regexes.email`; the pattern
 * in this repo's zod (4.2.1) is the same as in the Inbox's zod (4.3.6), checked 2026-12-09.
 */
const inboxEmail = z.string().email().max(INBOX_EMAIL_MAX);

/** True when the WitUS Inbox would accept this exact string as `submitter_email`. */
export function isInboxEmail(email: string): boolean {
  return inboxEmail.safeParse(email).success;
}

export interface InboxSubmission {
  form_type: string;
  submitter_email?: string;
  submitter_name?: string;
  priority?: 'normal' | 'high';
  payload: Record<string, unknown>;
}

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Shape a submission to the Inbox's limits before it is signed and sent:
 * - `form_type` is trimmed and cut to 120 characters.
 * - `submitter_email` is trimmed; an empty, malformed or over-long address is left out (an email
 *   cannot be shortened into a valid one). The submission still arrives, without it.
 * - `submitter_name` is trimmed; a blank one is left out and a long one is cut to 255.
 * - `priority` is kept only when it is `normal` or `high`.
 * - `payload` is kept as is (the Inbox does not check inside it); a non-object becomes `{}`.
 */
export function toInboxContract(submission: InboxSubmission): InboxSubmission {
  const shaped: InboxSubmission = {
    form_type: trimmed(submission.form_type).slice(0, INBOX_FORM_TYPE_MAX),
    payload:
      submission.payload && typeof submission.payload === 'object' && !Array.isArray(submission.payload)
        ? submission.payload
        : {},
  };

  const email = trimmed(submission.submitter_email);
  if (email && isInboxEmail(email)) shaped.submitter_email = email;

  const name = trimmed(submission.submitter_name);
  if (name) shaped.submitter_name = name.slice(0, INBOX_NAME_MAX);

  if (submission.priority === 'normal' || submission.priority === 'high') {
    shaped.priority = submission.priority;
  }

  return shaped;
}
