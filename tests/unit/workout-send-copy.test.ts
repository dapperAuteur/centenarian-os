// tests/unit/workout-send-copy.test.ts
// Run: npm run test:unit
//
// Sending a copy of a workout, collection or program by email
// (lib/workouts/send-copy-rules.ts, plan 78).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGE_MAX, NOT_OWNED_TICK, checkSendRequest, noticeEmail } from '../../lib/workouts/send-copy-rules.ts';

const id = '11111111-2222-3333-4444-555555555555';

test('a request needs a kind, what to send, an email and the ownership tick', () => {
  assert.deepEqual(checkSendRequest({ kind: 'workout', id, email: ' Pat@Example.com ', owns: true }), {
    ok: true,
    value: { kind: 'workout', target: id, email: 'pat@example.com', message: null },
  });
  assert.deepEqual(checkSendRequest({ kind: 'collection', collection: 'Hotel workouts', email: 'a@b.co', message: '  Try these ', owns: true }), {
    ok: true,
    value: { kind: 'collection', target: 'Hotel workouts', email: 'a@b.co', message: 'Try these' },
  });
  assert.equal(checkSendRequest({ kind: 'recipe', id, email: 'a@b.co', owns: true }).ok, false);
  assert.equal(checkSendRequest({ kind: 'program', email: 'a@b.co', owns: true }).ok, false);
  assert.equal(checkSendRequest({ kind: 'program', id, email: 'not an email', owns: true }).ok, false);
  assert.deepEqual(checkSendRequest({ kind: 'program', id, email: 'a@b.co' }), { ok: false, error: NOT_OWNED_TICK });
  assert.equal(checkSendRequest({ kind: 'program', id, email: 'a@b.co', owns: true, message: 'x'.repeat(MESSAGE_MAX + 1) }).ok, false);
});

test('the notice email for an account says where to accept it', () => {
  const mail = noticeEmail({
    kind: 'program', name: 'Strength 12', senderName: 'Sam', message: 'Start Monday', to: 'pat@example.com', hasAccount: true,
    baseUrl: 'https://app.example/',
  });
  assert.equal(mail.subject, 'Sam sent you a program: Strength 12');
  assert.match(mail.text, /Sam sent you a copy of the program "Strength 12"/);
  assert.match(mail.text, /Their message: Start Monday/);
  assert.match(mail.text, /open https:\/\/app\.example\/dashboard\/shared-training and choose Accept/);
  assert.doesNotMatch(mail.text, /sign up/);
});

test('the notice email for an email with no account asks them to sign up with that email', () => {
  const mail = noticeEmail({
    kind: 'collection', name: 'Hotel', senderName: 'Sam', message: null, to: 'new@example.com', hasAccount: false,
    baseUrl: 'https://app.example',
  });
  assert.equal(mail.subject, 'Sam sent you a collection of workouts: Hotel');
  assert.match(mail.text, /sign up for a free CentenarianOS account with this email address \(new@example\.com\): https:\/\/app\.example\/signup/);
  assert.doesNotMatch(mail.text, /Their message/);
  assert.match(mail.text, /Nothing is added to an account unless it is accepted/);
});
