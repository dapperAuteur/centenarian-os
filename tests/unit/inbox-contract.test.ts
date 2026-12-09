// tests/unit/inbox-contract.test.ts
// The WitUS Inbox contract on the sending side (witus plans/46, 2026-12-09):
// lib/inbox-contract.ts (the Inbox's field rules and toInboxContract), lib/inbox-deliver.ts (the
// one door to the Inbox), lib/lead/lead-email.ts (the lead-email route's check), notifyLead and
// the feedback mirror.
// Run: npm run test:unit
//
// No network: global fetch is replaced by a fake that answers like the Inbox. No database.
// Every address, id and secret below is made up.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  INBOX_EMAIL_MAX,
  INBOX_FORM_TYPE_MAX,
  INBOX_NAME_MAX,
  isInboxEmail,
  toInboxContract,
} from '../../lib/inbox-contract.ts';
import { deliverToInbox } from '../../lib/inbox-deliver.ts';
import { checkLeadEmail, LEAD_EMAIL_INVALID_MESSAGE } from '../../lib/lead/lead-email.ts';
import { notifyLead } from '../../lib/lead/notify.ts';
import { mirrorFeedbackToInbox } from '../../lib/feedback/inbox-mirror.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

/** The check the lead-email route used before 2026-12-09. */
const OLD_LOOSE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * zod's email pattern in the Inbox's install (witus-inbox, zod 4.3.6), copied 2026-12-09.
 * If this repo's zod moves to a different pattern, this test says so before the Inbox does.
 */
const INBOX_ZOD_EMAIL_SOURCE =
  "^(?!\\.)(?!.*\\.\\.)([A-Za-z0-9_'+\\-\\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\\-]*\\.)+[A-Za-z]{2,}$";

/** Each passes the old loose check and gets a 400 from the Inbox (checked against its zod). */
const OLD_ACCEPTED_INBOX_REFUSES = [
  'sam@example.c',
  'a!b@example.com',
  'first&last@example.com',
  'a..b@example.com',
  '.a@example.com',
  'pat.@example.com',
  'user@example.com.',
  'josé@example.com',
  'sam@x_y.com',
  `${'a'.repeat(250)}@example.com`,
];

const INBOX_ACCEPTS = ['sam@example.com', "o'neil@example.co.uk", 'first.last+tag@sub.example.org'];

const ENV = {
  INBOX_INGEST_URL: 'https://inbox.example/api/ingest',
  INBOX_SOURCE_SLUG: 'centenarian-os',
  INBOX_INGEST_SECRET: 'test-secret-0123456789abcdef0123456789abcdef',
};

// ─── The Inbox's email rule ─────────────────────────────────────────────────

test("this repo's zod uses the same email pattern as the Inbox's zod", () => {
  assert.equal(z.regexes.email.source, INBOX_ZOD_EMAIL_SOURCE);
});

test('isInboxEmail refuses every address the old check let through and the Inbox refuses', () => {
  for (const address of OLD_ACCEPTED_INBOX_REFUSES) {
    assert.equal(OLD_LOOSE_EMAIL.test(address), true, `old check accepted ${address}`);
    assert.equal(isInboxEmail(address), false, `isInboxEmail(${address})`);
  }
  for (const address of INBOX_ACCEPTS) assert.equal(isInboxEmail(address), true, address);
});

test('isInboxEmail caps at the Inbox limit of 255 characters', () => {
  const at255 = `${'a'.repeat(INBOX_EMAIL_MAX - '@example.com'.length)}@example.com`;
  assert.equal(at255.length, 255);
  assert.equal(isInboxEmail(at255), true);
  assert.equal(isInboxEmail(`a${at255}`), false);
});

// ─── The lead-email route's check ───────────────────────────────────────────

test('the lead-email check rejects an address the old regex accepted and the Inbox refuses', () => {
  for (const address of OLD_ACCEPTED_INBOX_REFUSES) {
    assert.deepEqual(checkLeadEmail(address), { ok: false, error: LEAD_EMAIL_INVALID_MESSAGE }, address);
  }
});

test('the lead-email check trims and lowercases a good address, and rejects blank or non-text', () => {
  assert.deepEqual(checkLeadEmail('  Sam@Example.COM '), { ok: true, email: 'sam@example.com' });
  for (const bad of ['', '   ', undefined, null, 42, { email: 'sam@example.com' }]) {
    assert.equal(checkLeadEmail(bad).ok, false, String(bad));
  }
});

test('the visitor message is plain: no em or en dash, no exclamation point', () => {
  assert.doesNotMatch(LEAD_EMAIL_INVALID_MESSAGE, /[–—!]/);
});

test('the lead-email route checks with checkLeadEmail, not the old loose regex', () => {
  const src = read('app/api/academy/lead-email/route.ts');
  assert.match(src, /const checked = checkLeadEmail\(body\.email\);/);
  // A failed check answers 400 with the visitor message, and only the checked address is used.
  assert.match(src, /if \(!checked\.ok\) \{\s*return NextResponse\.json\(\{ error: checked\.error \}, \{ status: 400 \}\);\s*\}/);
  assert.match(src, /const email = checked\.email;/);
  assert.doesNotMatch(src, /body\.email\b(?!\))/);
  assert.doesNotMatch(src, /\[\^\\s@\]\+@/);
  // The row is still written for every accepted address.
  assert.match(src, /from\('lead_emails'\)\.insert/);
});

test('the optional email form shows the 400 message instead of thanking the visitor', () => {
  const src = read('components/academy/OptionalEmailCapture.tsx');
  assert.match(src, /res\.status === 400/);
  assert.match(src, /role="alert"/);
});

// ─── toInboxContract ────────────────────────────────────────────────────────

test('toInboxContract trims, leaves out blank or refused fields, and caps lengths', () => {
  assert.deepEqual(
    toInboxContract({
      form_type: ' cent-feedback ',
      submitter_email: '  sam@example.com ',
      submitter_name: '  Sam  ',
      priority: 'high',
      payload: { a: 1 },
    }),
    {
      form_type: 'cent-feedback',
      submitter_email: 'sam@example.com',
      submitter_name: 'Sam',
      priority: 'high',
      payload: { a: 1 },
    },
  );

  const blank = toInboxContract({ form_type: 'x', submitter_email: '   ', submitter_name: '', payload: {} });
  assert.equal('submitter_email' in blank, false);
  assert.equal('submitter_name' in blank, false);
  assert.equal('priority' in blank, false);

  const whitespaceName = toInboxContract({ form_type: 'x', submitter_name: '   ', payload: {} });
  assert.equal('submitter_name' in whitespaceName, false);

  for (const address of OLD_ACCEPTED_INBOX_REFUSES) {
    assert.equal('submitter_email' in toInboxContract({ form_type: 'x', submitter_email: address, payload: {} }), false);
  }

  const long = toInboxContract({
    form_type: 'f'.repeat(200),
    submitter_name: 'n'.repeat(400),
    priority: 'urgent' as 'high',
    payload: {},
  });
  assert.equal(long.form_type.length, INBOX_FORM_TYPE_MAX);
  assert.equal(long.submitter_name?.length, INBOX_NAME_MAX);
  assert.equal('priority' in long, false);

  assert.deepEqual(toInboxContract({ form_type: 'x', payload: null as unknown as Record<string, unknown> }).payload, {});
});

// ─── deliverToInbox: shaping, refusals and logging ──────────────────────────

test('deliverToInbox is a quiet no-op when the Inbox is not configured', async () => {
  let sent = 0;
  let logged = 0;
  const outcome = await deliverToInbox(
    { form_type: 'cent-lead-email', payload: {} },
    { tag: 't', env: {}, send: async () => { sent++; return { ok: true, status: 201, id: 'x' }; }, logError: () => { logged++; } },
  );
  assert.equal(outcome, 'not_configured');
  assert.equal(sent, 0);
  assert.equal(logged, 0);
});

test('deliverToInbox sends the shaped submission and logs nothing on success', async () => {
  const sentBodies: unknown[] = [];
  const logs: unknown[] = [];
  const outcome = await deliverToInbox(
    { form_type: 'cent-feedback', submitter_email: ' josé@example.com ', submitter_name: ' ', payload: { m: 'hi' } },
    {
      tag: 't',
      env: ENV,
      send: async (args) => { sentBodies.push(args.submission); return { ok: true, status: 201, id: 'sub_1' }; },
      logError: (...a) => { logs.push(a); },
    },
  );
  assert.equal(outcome, 'sent');
  assert.deepEqual(sentBodies, [{ form_type: 'cent-feedback', payload: { m: 'hi' } }]);
  assert.deepEqual(logs, []);
});

test('deliverToInbox logs a refusal and a thrown send with form_type and status only', async () => {
  const logs: Array<[string, Record<string, unknown>]> = [];
  const logError = (m: string, f: Record<string, unknown>) => { logs.push([m, f]); };
  const submission = { form_type: 'cent-lead-email', submitter_email: 'sam@example.com', payload: { session_id: 's1' } };

  const refused = await deliverToInbox(submission, {
    tag: 'lead-notify', env: ENV, logError,
    send: async () => ({ ok: false, status: 400, detail: '{"ok":false}' }),
  });
  assert.equal(refused, 'refused');

  const thrown = await deliverToInbox(submission, {
    tag: 'lead-notify', env: ENV, logError,
    send: async () => { throw new TypeError('fetch failed for sam@example.com'); },
  });
  assert.equal(thrown, 'error');

  assert.deepEqual(logs, [
    ['[lead-notify] Inbox refused the submission', { form_type: 'cent-lead-email', http_status: 400 }],
    ['[lead-notify] Inbox send failed with no response', { form_type: 'cent-lead-email', http_status: null }],
  ]);
  assert.doesNotMatch(JSON.stringify(logs), /sam@example\.com|s1|TypeError|fetch failed/);
});

// ─── notifyLead and the feedback mirror, end to end with a fake Inbox ────────
// These go through the real sendToInbox and replace global fetch, so they also hold for any
// code path that does not pass test doubles.

async function withFakeInbox(
  status: number,
  run: (requests: Array<{ url: string; body: Record<string, unknown> }>, errors: unknown[][]) => Promise<void>,
): Promise<void> {
  const savedFetch = globalThis.fetch;
  const savedError = console.error;
  const savedEnv = { ...process.env };
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  const errors: unknown[][] = [];
  Object.assign(process.env, ENV);
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    const ok = status >= 200 && status < 300;
    return new Response(JSON.stringify(ok ? { ok: true, id: 'sub_1' } : { ok: false }), { status });
  }) as typeof fetch;
  console.error = (...args: unknown[]) => { errors.push(args); };
  try {
    await run(requests, errors);
  } finally {
    globalThis.fetch = savedFetch;
    console.error = savedError;
    for (const key of Object.keys(ENV)) {
      if (key in savedEnv) process.env[key] = savedEnv[key];
      else delete process.env[key];
    }
  }
}

test('notifyLead logs an Inbox refusal (it used to be thrown away in an empty catch)', async () => {
  await withFakeInbox(400, async (requests, errors) => {
    const outcome = await notifyLead('cent-lead-email', { source_document: 'Guide', session_id: 's1' }, 'sam@example.com');
    assert.equal(outcome, 'refused');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.form_type, 'cent-lead-email');
    assert.deepEqual(errors, [
      ['[lead-notify] Inbox refused the submission', { form_type: 'cent-lead-email', http_status: 400 }],
    ]);
    assert.doesNotMatch(JSON.stringify(errors), /sam@example\.com|Guide|s1/);
  });
});

test('notifyLead sends a good lead email to the Inbox and logs nothing', async () => {
  await withFakeInbox(201, async (requests, errors) => {
    const outcome = await notifyLead('cent-lead-email', { session_id: 's1' }, 'sam@example.com');
    assert.equal(outcome, 'sent');
    assert.deepEqual(requests[0].body, {
      form_type: 'cent-lead-email',
      submitter_email: 'sam@example.com',
      payload: { session_id: 's1' },
    });
    assert.deepEqual(errors, []);
  });
});

test('the feedback mirror leaves out an auth email the Inbox would refuse, so the mirror still arrives', async () => {
  await withFakeInbox(201, async (requests, errors) => {
    await mirrorFeedbackToInbox({
      category: 'bug',
      message: 'The timer stopped.',
      feedbackId: 'fb0000000-0000-4000-8000-000000000001',
      submitterEmail: 'josé@example.com',
    });
    assert.equal(requests.length, 1);
    const body = requests[0].body;
    assert.equal(body.form_type, 'cent-bug-report');
    assert.equal(body.priority, 'high');
    assert.equal('submitter_email' in body, false);
    assert.equal((body.payload as Record<string, unknown>).feedback_id, 'fb0000000-0000-4000-8000-000000000001');
    assert.deepEqual(errors, []);
  });
});

test('the feedback mirror logs a refusal with form_type and status only', async () => {
  await withFakeInbox(400, async (_requests, errors) => {
    await mirrorFeedbackToInbox({ category: 'general', message: 'Hello', feedbackId: 'fb1', submitterEmail: 'sam@example.com' });
    assert.deepEqual(errors, [
      ['[inbox-mirror] Inbox refused the submission', { form_type: 'cent-feedback', http_status: 400 }],
    ]);
  });
});

// ─── Every Inbox send goes through deliverToInbox ───────────────────────────

test('only lib/inbox-deliver.ts calls sendToInbox, so no send skips the shaping', () => {
  const offenders: string[] = [];
  for (const dir of ['app', 'lib', 'components']) {
    for (const entry of readdirSync(join(ROOT, dir), { recursive: true }) as string[]) {
      if (!/\.(ts|tsx)$/.test(entry)) continue;
      const rel = join(dir, entry);
      if (rel === join('lib', 'inbox-sender.ts') || rel === join('lib', 'inbox-deliver.ts')) continue;
      // An import of the sender, or a call to it. A comment that names the file is fine.
      const src = read(rel);
      if (/from\s+['"][^'"]*inbox-sender(\.ts)?['"]/.test(src) || /\bsendToInbox\s*\(/.test(src)) offenders.push(rel);
    }
  }
  assert.deepEqual(offenders, []);
});
