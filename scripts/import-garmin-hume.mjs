#!/usr/bin/env node
// scripts/import-garmin-hume.mjs
// Import a Garmin account export (daily summaries, sleep, weigh-ins) and a Hume Health CSV export
// into user_health_metrics. Only adds: a day already stored keeps every value it has.
//
// Usage:
//   node --experimental-strip-types --env-file=.env.local scripts/import-garmin-hume.mjs
//        [--garmin <unzipped Garmin export folder or its DI_CONNECT folder>]
//        [--hume <Hume Health export .csv>] [--dry-run]
// Give --garmin, --hume or both. --dry-run reads and counts without writing.
//
// Rules (plans/bugs/06, item 3):
//   - Add only, through lib/fitness-import/daily-metrics.ts in 'add_only' mode, the same rule as the
//     in-app import: a new day is inserted, an existing day only gains its blank fields, and a stored
//     value is never changed (a different value is counted under "different values"). The old version
//     upserted with ON CONFLICT DO UPDATE and replaced stored values.
//   - Garmin days come from buildHealthRows in scripts/garmin-export-to-centos.mjs, so this script and
//     the converter read an export the same way: resting_hr is that day's resting HR
//     (currentDayRestingHeartRate), not the sleep average HR or Garmin's 7-day average; activity_min is
//     moderate + vigorous intensity minutes; a weigh-in is dated by Garmin's local calendarDate, not by
//     its GMT stamp read as local time (which moved afternoon weigh-ins to the next day).
//   - Hume Health readings are dated by their local day: a stamp with a zone (Z or +hh:mm) is turned
//     into this computer's local date; a stamp without one keeps the date it shows. The old version
//     used the UTC date.
//   - One row per (user, day, source): source 'garmin' (the row the in-app Garmin import and the
//     Garmin sync use) and 'hume_health'.
//
// The export folders are arguments now: the old hardcoded folder (docs/garmin-data/body/
// garmin-data-2026-02-24) no longer exists.

import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { pathToFileURL } from 'url';
import { buildHealthRows, findDiConnect, readExport } from './garmin-export-to-centos.mjs';
import { cleanDayValues, describeDailyCounts, hasMetric, importDailyMetrics } from '../lib/fitness-import/daily-metrics.ts';
import { toLocalDateString } from '../lib/dates/local.ts';

// --- Garmin ---

/** A parsed Garmin export (readExport(...).data) -> one add-only row per local day. */
export function garminDayRows(data) {
  const { rows } = buildHealthRows(data);
  return rows
    .map(({ logged_date, ...metrics }) => ({ logged_date, values: cleanDayValues(metrics) }))
    .filter((row) => hasMetric(row.values));
}

// --- Hume Health ---

// Simple CSV parser for quoted fields
function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const headers = lines[0].split(',').map(h => h.replace(/^"|"$/g, ''));
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = lines[i].split(',').map(v => v.replace(/^"|"$/g, ''));
    const row = {};
    headers.forEach((h, idx) => { row[h] = vals[idx] || ''; });
    rows.push(row);
  }
  return rows;
}

/** A Hume reading's local day (YYYY-MM-DD), or null when the stamp can't be read. */
export function humeLocalDate(stamp) {
  const raw = String(stamp ?? '').trim();
  const shown = raw.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
  if (!shown) return null;
  if (!/(Z|[+-]\d{2}:?\d{2})$/.test(raw)) return shown;
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? null : toLocalDateString(new Date(ms));
}

const round2 = (n) => Math.round(n * 100) / 100;

/** Hume Health CSV text -> one add-only row per local day (the latest reading of that day). */
export function humeDayRows(text) {
  const byDate = new Map();
  for (const row of parseCsv(text)) {
    const date = humeLocalDate(row.time);
    if (!date) continue;
    const at = Date.parse(row.time);
    const current = byDate.get(date);
    if (!current || (Number.isFinite(at) && at > current.at)) byDate.set(date, { at: Number.isFinite(at) ? at : -Infinity, row });
  }

  const days = [];
  for (const [date, { row }] of byDate) {
    const metrics = {};
    // Weight: Hume Health reports in kg, convert to lbs
    if (row.weight) metrics.weight_lbs = round2(parseFloat(row.weight) * 2.20462);
    if (row.bmi) metrics.bmi = parseFloat(row.bmi);
    if (row.fatRate) metrics.body_fat_pct = parseFloat(row.fatRate);
    // Hume Health "muscleMass" is lean soft tissue mass (FFM minus bone), not skeletal
    // muscle mass. Apply 0.60 factor to estimate skeletal muscle mass, then convert kg→lbs.
    if (row.muscleMass) metrics.muscle_mass_lbs = round2(parseFloat(row.muscleMass) * 0.60 * 2.20462);
    const values = cleanDayValues(metrics);
    if (hasMetric(values)) days.push({ logged_date: date, values });
  }
  return days.sort((a, b) => a.logged_date.localeCompare(b.logged_date));
}

// --- Main ---

function argValue(args, flag) {
  const i = args.indexOf(flag);
  return i !== -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : null;
}

async function main() {
  const args = process.argv.slice(2);
  const DRY_RUN = args.includes('--dry-run');
  const garminPath = argValue(args, '--garmin');
  const humePath = argValue(args, '--hume');
  if (!garminPath && !humePath) {
    console.error('Nothing to import. Pass --garmin <Garmin export folder> and/or --hume <Hume Health .csv>; add --dry-run to count without writing.');
    process.exit(1);
  }

  const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'bam@awews.com';
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    console.error('Missing SUPABASE env vars. Run with: node --experimental-strip-types --env-file=.env.local scripts/import-garmin-hume.mjs');
    process.exit(1);
  }

  // Read the files before touching the database, so a wrong path fails fast.
  const sources = [];
  if (garminPath) {
    const diConnect = findDiConnect(resolve(garminPath));
    if (!diConnect) {
      console.error(`No DI_CONNECT folder found in ${garminPath}. Point --garmin at the unzipped Garmin export.`);
      process.exit(1);
    }
    const rows = garminDayRows(readExport(diConnect).data);
    console.log(`Garmin: ${rows.length} days with metrics`);
    sources.push({ source: 'garmin', rows });
  }
  if (humePath) {
    const rows = humeDayRows(readFileSync(resolve(humePath), 'utf8'));
    console.log(`Hume Health: ${rows.length} days with metrics`);
    sources.push({ source: 'hume_health', rows });
  }

  const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const { data: userData, error: userErr } = await db.auth.admin.listUsers();
  if (userErr) { console.error('Failed to list users:', userErr.message); process.exit(1); }
  const adminUser = userData.users.find(u => u.email === ADMIN_EMAIL);
  if (!adminUser) { console.error('The ADMIN_EMAIL account was not found.'); process.exit(1); }
  console.log(`Target: the ADMIN_EMAIL account${DRY_RUN ? ' (dry run: nothing is written)' : ''}\n`);

  for (const { source, rows } of sources) {
    if (rows.length === 0) continue;
    const result = await importDailyMetrics(db, { userId: adminUser.id, source, rows, mode: 'add_only', dryRun: DRY_RUN });
    console.log(`${source}: ${describeDailyCounts(result.counts, DRY_RUN)}`);
    if (!DRY_RUN) console.log(`  ${result.written} rows written`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error('Fatal error:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
