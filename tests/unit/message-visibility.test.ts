// tests/unit/message-visibility.test.ts
// Run: npm run test:unit
//
// Which admin messages (and threads) a user may see (lib/messages/visibility.ts).
// Replies to a broadcast are one thread per member (migration 245): an admin
// reply is seen only by the member it answers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CHOOSE_THREAD_MESSAGE,
  canSeeAdminMessage,
  escapeHtml,
  isMissingThreadColumn,
  replyThreadUser,
  visibleReply,
} from '../../lib/messages/visibility.ts';

const ME = '11111111-1111-4111-8111-111111111111';
const THEM = '22222222-2222-4222-8222-222222222222';
const viewer = { id: ME, status: 'monthly', createdAt: '2026-06-01T00:00:00Z' };

test('direct messages: only the addressee', () => {
  assert.equal(canSeeAdminMessage({ recipient_scope: 'user', recipient_user_id: ME }, viewer), true);
  assert.equal(canSeeAdminMessage({ recipient_scope: 'user', recipient_user_id: THEM }, viewer), false);
  assert.equal(canSeeAdminMessage({ recipient_scope: 'user', recipient_user_id: null }, viewer), false);
});

test('broadcasts: everyone or the viewer\'s status, sent after they joined', () => {
  assert.equal(canSeeAdminMessage({ recipient_scope: 'all', created_at: '2026-07-01T00:00:00Z' }, viewer), true);
  assert.equal(canSeeAdminMessage({ recipient_scope: 'monthly', created_at: '2026-07-01T00:00:00Z' }, viewer), true);
  assert.equal(canSeeAdminMessage({ recipient_scope: 'lifetime', created_at: '2026-07-01T00:00:00Z' }, viewer), false);
  assert.equal(canSeeAdminMessage({ recipient_scope: 'all', created_at: '2026-01-01T00:00:00Z' }, viewer), false);
  assert.equal(canSeeAdminMessage({ recipient_scope: 'free' }, { ...viewer, status: null }), true);
});

test('nothing for a missing message, an unknown scope or no viewer', () => {
  assert.equal(canSeeAdminMessage(null, viewer), false);
  assert.equal(canSeeAdminMessage({ recipient_scope: null }, viewer), false);
  assert.equal(canSeeAdminMessage({ recipient_scope: 'all' }, { ...viewer, id: '' }), false);
});

const ADMIN = '33333333-3333-4333-8333-333333333333';

test('replies: the viewer\'s own, never other users\'', () => {
  assert.equal(visibleReply({ is_admin: false, sender_id: ME, thread_user_id: ME }, ME, 'all'), true);
  assert.equal(visibleReply({ is_admin: false, sender_id: THEM, thread_user_id: THEM }, ME, 'all'), false);
  assert.equal(visibleReply({ is_admin: false, sender_id: null }, '', 'all'), false);
});

test('broadcast: an admin reply is seen only by the member it answers (plans/bugs/04)', () => {
  assert.equal(visibleReply({ is_admin: true, sender_id: ADMIN, thread_user_id: ME }, ME, 'all'), true);
  assert.equal(visibleReply({ is_admin: true, sender_id: ADMIN, thread_user_id: THEM }, ME, 'all'), false);
  assert.equal(visibleReply({ is_admin: true, sender_id: ADMIN, thread_user_id: THEM }, ME, 'monthly'), false);
  // Written before migration 245, or before the column is read: no one but the admin.
  assert.equal(visibleReply({ is_admin: true, sender_id: ADMIN, thread_user_id: null }, ME, 'all'), false);
  assert.equal(visibleReply({ is_admin: true, sender_id: ADMIN }, ME, 'all'), false);
});

test('direct message: every admin reply is the one reader\'s', () => {
  assert.equal(visibleReply({ is_admin: true, sender_id: ADMIN }, ME, 'user'), true);
  assert.equal(visibleReply({ is_admin: true, sender_id: ADMIN, thread_user_id: null }, ME, 'user'), true);
  assert.equal(visibleReply({ is_admin: true, sender_id: ADMIN }, '', 'user'), false);
});

test('replyThreadUser: a member replies in their own thread', () => {
  assert.deepEqual(replyThreadUser({ isAdmin: false, senderId: ME, scope: 'all', repliers: [] }), { threadUserId: ME });
  assert.deepEqual(replyThreadUser({ isAdmin: false, senderId: ME, scope: 'user', recipientUserId: ME, repliers: [] }), { threadUserId: ME });
});

test('replyThreadUser: the admin answers a direct message in its recipient\'s thread', () => {
  assert.deepEqual(
    replyThreadUser({ isAdmin: true, senderId: ADMIN, scope: 'user', recipientUserId: ME, requested: THEM, repliers: [] }),
    { threadUserId: ME },
  );
});

test('replyThreadUser: on a broadcast the admin must answer someone who replied', () => {
  assert.deepEqual(
    replyThreadUser({ isAdmin: true, senderId: ADMIN, scope: 'all', requested: ME, repliers: [ME, THEM] }),
    { threadUserId: ME },
  );
  assert.deepEqual(replyThreadUser({ isAdmin: true, senderId: ADMIN, scope: 'all', repliers: [ME] }), { error: CHOOSE_THREAD_MESSAGE });
  assert.deepEqual(
    replyThreadUser({ isAdmin: true, senderId: ADMIN, scope: 'all', requested: THEM, repliers: [ME] }),
    { error: CHOOSE_THREAD_MESSAGE },
  );
  assert.deepEqual(
    replyThreadUser({ isAdmin: true, senderId: ADMIN, scope: 'free', requested: 42, repliers: [ME] }),
    { error: CHOOSE_THREAD_MESSAGE },
  );
});

test('isMissingThreadColumn: only the thread column being absent', () => {
  assert.equal(isMissingThreadColumn({ code: '42703', message: 'column message_replies.thread_user_id does not exist' }), true);
  assert.equal(isMissingThreadColumn({ code: 'PGRST204', message: "Could not find the 'thread_user_id' column of 'message_replies' in the schema cache" }), true);
  assert.equal(isMissingThreadColumn({ code: '42703', message: 'column message_replies.other does not exist' }), false);
  assert.equal(isMissingThreadColumn({ code: '23505', message: 'thread_user_id' }), false);
  assert.equal(isMissingThreadColumn(null), false);
});

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('the member replies route filters with the message scope and writes the thread', () => {
  const route = read('app/api/messages/[id]/replies/route.ts');
  assert.match(route, /visibleReply\(r, user\.id, thread\.scope\)/);
  assert.match(route, /replyThreadUser\(/);
  assert.match(route, /thread_user_id: target\.threadUserId/);
});

test('the admin replies route addresses every reply to one thread', () => {
  const route = read('app/api/admin/messages/[id]/route.ts');
  assert.match(route, /replyThreadUser\(/);
  assert.match(route, /thread_user_id: target\.threadUserId/);
});

test('migration 245 is additive: one nullable column and an index, nothing dropped', () => {
  const sql = read('supabase/migrations/245_message_reply_threads.sql')
    .split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  assert.match(sql, /ADD COLUMN IF NOT EXISTS thread_user_id UUID/);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS/);
  assert.doesNotMatch(sql, /\b(DROP|RENAME|UPDATE\s+public|DELETE\s+FROM|NOT NULL|DEFAULT|POLICY)\b/i);
});

test('escapeHtml', () => {
  assert.equal(escapeHtml(`<img src=x onerror="a('b')">&`), '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;');
});
