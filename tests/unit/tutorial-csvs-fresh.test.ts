// tests/unit/tutorial-csvs-fresh.test.ts
// The tutorial course CSVs (public/templates/tutorial-*-import.csv) must match
// their markdown in content/tutorials/. An admin imports these files to rebuild
// the in-app tutorial courses, so a stale CSV brings back old lesson text
// (plans/bugs/05). Lessons were edited without regenerating the CSVs.
// Run: npm run test:unit
//
// Runs scripts/generate-tutorial-csvs.mjs in a temporary folder holding a copy
// of content/tutorials, then compares each file it writes with the committed one.
// If this fails, run `node scripts/generate-tutorial-csvs.mjs` and commit the CSVs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

test('every tutorial CSV matches its markdown', () => {
  const work = mkdtempSync(join(tmpdir(), 'tutorial-csvs-'));
  try {
    cpSync(join(root, 'content/tutorials'), join(work, 'content/tutorials'), { recursive: true });
    mkdirSync(join(work, 'public/templates'), { recursive: true });
    execFileSync(process.execPath, [join(root, 'scripts/generate-tutorial-csvs.mjs')], { cwd: work, stdio: 'ignore' });

    const generated = readdirSync(join(work, 'public/templates')).filter((f) => f.endsWith('.csv')).sort();
    assert.ok(generated.length > 0, 'the generator wrote CSVs');
    const stale = generated.filter(
      (f) => readFileSync(join(work, 'public/templates', f), 'utf8') !== readFileSync(join(root, 'public/templates', f), 'utf8'),
    );
    assert.deepEqual(stale, [], 'regenerate with: node scripts/generate-tutorial-csvs.mjs');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
