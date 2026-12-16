# CentenarianOS operations runbook

Steps that run after a deploy, how they are automated, and what to do by hand when the automation is
broken (post-deploy automation rule, `gemini/witus/CLAUDE.md`).

## Production migrations

**The Supabase project is shared with Work.WitUS (contractor-os).** Everything below touches only this
repo's numbered files in `supabase/migrations/`. Migrations stay additive and safe to run twice
(`CLAUDE.md`, "Database"): Vercel deploys the same push while the job runs, and Work.WitUS reads many of
the same tables.

**Never run `supabase db push` against this project.** It has no Supabase migration history table
(`supabase_migrations.schema_migrations`), so `db push` would replay every file. Many old files re-declare
CHECK lists that would fail on, or narrow, today's data (`plans/bugs/03`, "Never re-run these old
migrations").

### What the workflow does

`.github/workflows/migrate-production.yml` runs `scripts/migrate-production.sh`:

- **When:** on a push to `main` that changes `supabase/migrations/**` or the runner
  (`scripts/migrate-production.sh`, `scripts/migrate-production.ignore`), in mode `migrate`; and on demand
  from the Actions tab ("Migrate production database", Run workflow).
- **Modes:** `check` (the default on Run workflow) connects, reads the ledger and lists what would run,
  inside a read-only transaction; it writes nothing. `migrate` applies new files. `plan` never connects: it
  compares the files with an empty ledger (with `baseline_through`, with the baseline it would record).
- **Connection:** one repository secret, `SUPABASE_DB_URL` (below). The script splits it into `PGHOST`,
  `PGPORT`, `PGUSER`, `PGPASSWORD` and `PGDATABASE`, so the password never appears on a command line or in
  the log, and it requires SSL. It refuses the Transaction pooler (port 6543) and warns on the direct
  `db.<ref>.supabase.co` host, which GitHub runners cannot reach (no IPv6). **It never changes the
  database password:** Work.WitUS's Vercel environment holds the same project's Postgres password in
  `WORK_DB_URL`.
- **Right project:** before anything else it checks that `public.workout_programs` (created by 237) exists,
  so a string copied from another project (Tour's project has the same ledger table) stops the job with
  nothing written.
- **Ledger:** `witus_ops.schema_migrations` (the same table and columns as tour-manager-os), created on the
  first `migrate` run: `repo`, `filename`, `sha256`, `method` (`applied` or `baseline`), `applied_at`,
  `run_url`. This repo's rows have `repo = 'centenarian-os'`. Row-level security is on with no policies,
  and `public`, `anon` and `authenticated` get no privileges on the schema or the table.
- **Apply:** pending files (numbered, on disk, not in the ledger) run in filename order. Each runs with
  `psql -v ON_ERROR_STOP=1 --single-transaction` together with its ledger insert, so a file is applied and
  recorded together or not at all. This repo's house style wraps a file in one standalone `BEGIN;` line and
  one standalone `COMMIT;` line; the runner removes exactly that pair from a copy and runs the copy inside
  its own transaction, which gives the same result with the ledger insert included. The first failure
  stops the job; later files do not run.
- **Checks before anything runs:** an unnumbered `.sql` file stops the job unless
  `scripts/migrate-production.ignore` lists it (five old files are listed there, with the reason for each);
  a pending file that cannot run inside a transaction stops the job (see "Adding a migration"); a file
  whose content changed after it was applied gets a warning and is not run again; a pending file that
  shares its number with another file gets a warning.
- **Summary:** the run page shows the mode, the host, the file count, what was baselined, what was
  applied, and any warnings.
- **Safe to run twice:** a second run finds nothing pending and applies nothing.

Every pull request also runs the `migrations` job in `ci.yml`: the script in `plan` mode, with no database
and no secret. It refuses an empty ledger, previews files above 245, and fails on a new file that is
misnamed or cannot run inside a transaction, so those problems show on the pull request, not on `main`.

### One-time setup

1. **The secret.** Supabase dashboard, the CentenarianOS project (the one Work.WitUS shares), **Connect**,
   **Session pooler**. Copy the string and put the database password in it (Project Settings, Database, if
   you need to see or reset it; resetting it would break Work.WitUS's `WORK_DB_URL`, so don't). Then set it
   without it ever showing on screen or in shell history:

   ```bash
   printf 'Supabase DB URL: '; read -rs u; echo; printf %s "$u" | gh secret set SUPABASE_DB_URL --repo dapperAuteur/centenarian-os; unset u
   ```

   Use the Session pooler (port 5432, user `postgres.<project ref>`), not the Transaction pooler (6543) and
   not Direct (IPv6 only, unreachable from GitHub runners).
2. **Merge** the branch that adds the workflow. The push runs the workflow once in `migrate` mode: it
   creates the empty ledger table, then stops with "The ledger is empty" (a red run). That is expected:
   no migration is applied until the baseline exists.
3. **Check.** Actions, "Migrate production database", Run workflow, mode `check`, `baseline_through` `245`.
   The summary should read "Connection: SUPABASE_DB_URL, ...pooler.supabase.com:5432", then
   "**Baselined through 245:** 236 files, 009_add_session_tags.sql to 245_message_reply_threads.sql
   (would be recorded; check mode writes nothing)", then "Nothing to apply". If it lists a file to apply
   (one numbered above 245 that reached `main` first), decide whether it was applied by hand before step 4.
4. **Baseline.** Run workflow again, mode `migrate`, `baseline_through` `245`. That records the 236
   numbered files through 245 as `baseline` without running them, then applies anything newer.
5. **Verify** in the SQL editor (read only):

   ```sql
   begin transaction read only;
   select count(*) from witus_ops.schema_migrations where repo = 'centenarian-os';  -- 236
   rollback;
   ```

**What the baseline means.** `baseline` records that a file was dealt with before the ledger existed, not
that every statement in it ran. That is deliberate. The 2026-10-03 schema audit (`plans/bugs/03`) found
files that were superseded or skipped on purpose (063 and the `paycheck_line_items` 153, covered by
202; 174 `cashapp_app_column` and the 110 policies, left out; 148, 154, 156 `fix_trigger_target_year`
and 157, dropped by 198), and several old files must never run again. Files after the audit were applied
by hand, each with its user task; 245 was confirmed by a read-only query on 2026-12-15. The baseline is not a
schema audit: if a file through 245 was never applied, the runner will not apply it either.

Numbers below 245 that no file uses (001 to 008, 022, 165, 199, 227 to 233) would be baselined too if a
new file took one before step 4. Always number a new file above the highest one.

### Adding a migration

- Use the next number above the highest file: `supabase/migrations/246_short_name.sql`. Never edit a file
  that has already run; put the change in a new file.
- Keep it additive and safe to run twice (`IF NOT EXISTS`, `DROP POLICY IF EXISTS` before
  `CREATE POLICY`, nullable columns), so the code Vercel is deploying, the code it replaces, and
  Work.WitUS all keep working while the job runs.
- Keep the house style: one standalone `BEGIN;` line and one standalone `COMMIT;` line around the file.
  The runner folds them into its own transaction, and the SQL editor fallback below uses the file as it
  is. Put only comments after `COMMIT;` (read-only checks as comments, as in 245).
- A file that cannot run inside a transaction (`CREATE INDEX CONCURRENTLY`, `VACUUM`, `CREATE DATABASE`,
  `ALTER SYSTEM`, or any `BEGIN`/`COMMIT` shape other than the single wrapper) must contain the line
  `-- witus:no-transaction`. It then runs as written and is recorded after it succeeds. Without the marker
  the job stops before applying anything. If a marked file fails part way, finish it by hand and record it
  (below). The check reads the SQL with `--` comments removed, so a word like "concurrently" inside a
  seeded text can trip it; add the marker or reword.
- Open the pull request; the `migrations` CI job previews it. Merge to `main`; the workflow applies it.
  Read the run's summary.

### Manual fallback (the workflow is broken)

**A. SQL editor (no laptop setup, the way migrations were applied before the workflow).** Supabase
dashboard, the CentenarianOS project, SQL editor: paste the file, Run, then run its read-only checks.
Record it so the workflow does not run it again:

```sql
insert into witus_ops.schema_migrations (repo, filename, sha256, method, run_url)
values ('centenarian-os', '246_short_name.sql', '<sha256 of the file>', 'applied', 'manual');
```

Get the hash with `shasum -a 256 supabase/migrations/246_short_name.sql`. Or skip the insert and, once the
workflow works again, run it with `baseline_through` = that file's number.

**B. The workflow's script from the laptop** (needs `psql`; the string stays in a shell variable, never on a
command line or in history):

```bash
cd /Users/bam/Code_NOiCloud/ai-builds/gemini/centenarian-os
git checkout main && git pull --ff-only
printf 'Supabase DB URL: '; read -rs SUPABASE_DB_URL; echo; export SUPABASE_DB_URL
MODE=check bash scripts/migrate-production.sh     # what would run; writes nothing
MODE=migrate bash scripts/migrate-production.sh   # apply
unset SUPABASE_DB_URL
```

The summary prints to the terminal. The script never prints the string.

**Preview without a database:** `MODE=plan BASELINE_THROUGH=245 bash scripts/migrate-production.sh` lists
the files and what would run. `APPLIED_TSV=<file of "filename<TAB>sha256" lines>` stands in for the ledger.

### Reading the ledger

```sql
begin transaction read only;
select repo, filename, applied_at from witus_ops.schema_migrations order by filename;
rollback;
```

`method` says whether a row was `applied` by the runner or recorded as `baseline`; `run_url` links to the
workflow run (or says `manual`). Through the pooler, `PGOPTIONS='-c default_transaction_read_only=on'` does
not reach the server, so read-only checks use a read-only transaction, as above.

### Work.WitUS and the shared ledger

Work.WitUS keeps its own SQL files for this project in `contractor-os/supabase/migrations/` (also applied by
hand today), and some numbers there name different files (240 to 242). The ledger keys every row by repo,
so Work.WitUS can use the same table later: its own copy of this script and workflow with
`LEDGER_REPO=contractor-os`, its own `SUPABASE_DB_URL` secret, and its own baseline. Its Neon workflow
(`contractor-os/.github/workflows/migrate-production.yml`) refuses Supabase hosts and is unrelated. When
Work.WitUS moves to its own database (contractor-os plan 18, the cutover), this project stops being shared
and nothing here needs to change.

### Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `Set the repository secret SUPABASE_DB_URL` | Secret missing: One-time setup, step 1. |
| `SUPABASE_DB_URL is not a postgresql://...` | The secret holds something else (a key, or the string without the password). Set it again. |
| `the Transaction pooler (port 6543)` | Copy the Session pooler string instead. |
| `Could not connect ... Network is unreachable` with a `db.<ref>.supabase.co` host | The Direct string; runners have no IPv6. Use the Session pooler string. |
| `Could not connect ... password authentication failed` | The password in the secret is out of date. Set the secret again with the current one; do not reset the password (Work.WitUS uses it). |
| `does not point at the CentenarianOS project` | The string came from another Supabase project. Nothing was written. |
| `The ledger is empty` | Baseline never ran. One-time setup, steps 3 and 4. |
| `do not match NNN_name.sql and would be skipped` | A misnamed file. Rename it to the next number, or list it in `scripts/migrate-production.ignore` if it must never run. |
| `cannot run inside a transaction` | See "Adding a migration": add `-- witus:no-transaction` or rewrite. Nothing was applied. |
| `<file> failed ... rolled back` | Fix the SQL in that file (it never ran), merge, and the next run applies it. |
| `Changed after it was applied` warning | Someone edited an applied file. Revert the edit and put the change in a new file. |

The witus.online admin will list this workflow with a Run button (post-deploy rule, witus task 127); until
then, use the Actions tab.
