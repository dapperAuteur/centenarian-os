// tests/unit/help-retrospective-link.test.ts
// The Life Retrospective help article sent people to "Planner → Retrospective",
// a page that does not exist. It must name pages that do.
// Run: npm run test:unit

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { HELP_ARTICLES } from '../../lib/help/articles.ts';

const appDir = new URL('../../app', import.meta.url).pathname;
const article = HELP_ARTICLES.find((a) => a.title === 'How to use Life Retrospective with Google Calendar import');

test('the Life Retrospective article exists', () => {
  assert.ok(article);
});

test('no help article points to a Planner → Retrospective page', () => {
  for (const a of HELP_ARTICLES) {
    assert.doesNotMatch(a.content, /Planner → Retrospective/, a.title);
  }
});

test('the article names the retrospective page and every page it names exists', () => {
  const paths = [...(article?.content ?? '').matchAll(/\/dashboard(?:\/[a-z0-9-]+)*/g)].map((m) => m[0]);
  assert.ok(paths.includes('/dashboard/retrospective'), 'names /dashboard/retrospective');
  for (const p of paths) {
    assert.ok(existsSync(`${appDir}${p}/page.tsx`), `${p} has a page`);
  }
});
