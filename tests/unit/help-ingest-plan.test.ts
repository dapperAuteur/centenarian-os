// tests/unit/help-ingest-plan.test.ts
// Run: npm run test:unit
//
// The help ingest keeps articles already stored and retries Gemini's 429
// (lib/help/ingest-plan.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  articlesToEmbed,
  currentCount,
  retryDelayMs,
  shortGeminiError,
  staleRowIds,
} from '../../lib/help/ingest-plan.ts';

const a = { title: 'A', role: 'all', content: 'one' };
const b = { title: 'B', role: 'all', content: 'two' };
const c = { title: 'C', role: 'admin', content: 'three' };

test('only new, changed or unembedded articles are embedded', () => {
  const stored = [
    { id: '1', ...a, has_embedding: true },
    { id: '2', ...b, content: 'old two', has_embedding: true },
    { id: '3', ...c, has_embedding: false },
  ];
  assert.deepEqual(articlesToEmbed([a, b, c], stored).map((x) => x.title), ['B', 'C']);
  assert.equal(currentCount([a, b, c], stored), 1);
});

test('stale rows: old versions, deleted articles, unembedded rows and second copies', () => {
  const stored = [
    { id: '1', ...a, has_embedding: true },
    { id: '2', ...a, has_embedding: true },
    { id: '3', ...b, content: 'old two', has_embedding: true },
    { id: '4', ...b, has_embedding: true },
    { id: '5', title: 'Gone', role: 'all', content: 'x', has_embedding: true },
    { id: '6', ...c, has_embedding: false },
  ];
  assert.deepEqual(staleRowIds([a, b, c], stored), ['2', '3', '5', '6']);
});

test('the wait Gemini asks for is read from either form of its answer', () => {
  assert.equal(retryDelayMs('{"@type": "RetryInfo", "retryDelay": "8s"}'), 8000);
  assert.equal(retryDelayMs('Please retry in 8.398929499s.'), 8399);
  assert.equal(retryDelayMs('{"error": {"code": 500}}'), null);
});

test('errors are short and say what to do', () => {
  assert.match(shortGeminiError(429, 'EmbedContentRequestsPerMinutePerUserPerProjectPerModel-FreeTier'), /per-minute/);
  assert.match(shortGeminiError(429, 'EmbedContentRequestsPerDayPerUserPerProjectPerModel-FreeTier'), /daily/);
  assert.equal(shortGeminiError(400, '{"error": {"message": "API key not valid"}}'), 'Gemini embedding error 400: API key not valid');
});
