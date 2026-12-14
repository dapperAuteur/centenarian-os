// lib/lead/notify.ts
// Non-blocking notification of lead-funnel events (enrollment, teacher signup, email
// capture, download) to the WitUS Inbox, reusing the same HMAC-signed contract as the
// feedback mirror. Never throws: a down/unconfigured Inbox must not break the user
// action. Call via Next `after()` so it never blocks the response.
//
// Goes through deliverToInbox (lib/inbox-deliver.ts), which shapes the submission to the
// Inbox's rules and logs a refusal (form_type and HTTP status only). Before 2026-12-09 a
// refusal here was thrown away without a log line.

import { deliverToInbox, type DeliverOptions, type DeliverOutcome } from '../inbox-deliver.ts';

export type LeadFormType =
  | 'cent-enrollment'
  | 'cent-teacher-signup'
  | 'cent-lead-email'
  | 'cent-lead-download';

export async function notifyLead(
  formType: LeadFormType,
  payload: Record<string, unknown>,
  submitterEmail?: string | null,
  /** Tests only: a fake send, env or logger. */
  deps: Omit<DeliverOptions, 'tag'> = {},
): Promise<DeliverOutcome> {
  return deliverToInbox(
    {
      form_type: formType,
      ...(submitterEmail ? { submitter_email: submitterEmail } : {}),
      payload,
    },
    { ...deps, tag: 'lead-notify' },
  );
}
