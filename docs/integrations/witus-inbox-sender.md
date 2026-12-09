# CentenarianOS to the WitUS Inbox: what we send and what the Inbox accepts

**Status:** current as of 2026-12-09. When the Inbox's ingest schema or a sender here changes, change
this file in the same branch as the code.

CentenarianOS forwards a copy of some events to the WitUS Inbox (`INBOX_INGEST_URL`,
`INBOX_SOURCE_SLUG`, `INBOX_INGEST_SECRET` in `.env.example`) so BAM triages every app from one queue.
The app's own table is always the record; the Inbox copy is a side channel. An unconfigured Inbox is a
quiet no-op.

## What the Inbox accepts

From the Inbox's ingest schema (witus-inbox `app/api/ingest/route.ts`, read on `origin/main`
2026-12-09):

| Field | Rule |
| --- | --- |
| `form_type` | text, 1 to 120 characters |
| `submitter_email` | optional; when present, zod 4 `z.string().email().max(255)` |
| `submitter_name` | optional; when present, 1 to 255 characters (an empty string is refused) |
| `priority` | `normal` or `high` |
| `payload` | an object (not checked inside) |

One bad field and the Inbox answers 400 to the whole submission, so the copy is lost.

## How this app keeps to it

- **One door.** Every send goes through `deliverToInbox` (`lib/inbox-deliver.ts`). A unit test fails
  if any other file imports or calls `sendToInbox` (`lib/inbox-sender.ts`, the signer).
- **Shaping.** `toInboxContract` (`lib/inbox-contract.ts`) runs before every send: it trims, leaves
  out a blank name or an email the Inbox would refuse (the submission still arrives without it), caps
  `form_type` at 120 and a name at 255, and drops an unknown `priority`.
- **Logging.** A refusal is logged as `[<tag>] Inbox refused the submission` with `form_type` and
  `http_status`; a send that throws before the Inbox answers is logged as `[<tag>] Inbox send failed
  with no response` with `form_type` and `http_status: null`. Nothing else: never the email, a name,
  the payload, the Inbox's response body, the thrown error, an IP address or a user agent.
- **Checking at the door.** The optional email at a free download (`POST /api/academy/lead-email`)
  is checked with the Inbox's own rule (`checkLeadEmail`, `lib/lead/lead-email.ts`). An address the
  Inbox would refuse gets a 400 with "Please enter a valid email address, like name@example.com.",
  which the form shows under the field. Accepted addresses are stored in `lead_emails` as before.

## Senders

| Sender | form_type | Email sent |
| --- | --- | --- |
| `notifyLead` (`lib/lead/notify.ts`), from the lead-email, download and enroll routes | `cent-lead-email`, `cent-lead-download`, `cent-enrollment` (and `cent-teacher-signup` in the type) | only for `cent-lead-email`, already checked at the route |
| `mirrorFeedbackToInbox` (`lib/feedback/inbox-mirror.ts`), from the feedback routes | `cent-bug-report`, `cent-feature-request`, `cent-feedback` | the Supabase auth email, left out by the shaping if the Inbox would refuse it (`feedback_id` in the payload links it back) |

Background: witus `plans/46-inbox-sender-check-2026-12-09.md` (gitignored), the ecosystem check that
found the loose email check and the silent drop in `notifyLead`.
