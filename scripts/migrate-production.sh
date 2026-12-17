#!/usr/bin/env bash
# Apply new supabase/migrations/NNN_name.sql files to production, recording each one in a ledger.
#
# Run by .github/workflows/migrate-production.yml. Full runbook: docs/01-operations.md,
# "Production migrations". Written for bash 3.2 too, so `MODE=plan` runs on a stock Mac.
# Adapted from tour-manager-os scripts/migrate-production.sh (same ledger table and columns), minus the
# password rotation: this Supabase project is SHARED with Work.WitUS, whose Vercel env holds the
# project's Postgres password (WORK_DB_URL), so this script never changes the password.
#
# Why a ledger of our own: this project never had Supabase's migration history table
# (supabase_migrations.schema_migrations), so `supabase db push` would replay every file. Many old files
# re-declare CHECK lists and would fail or narrow live data (plans/bugs/03). The ledger is
# witus_ops.schema_migrations, one row per applied (or baselined) file, keyed by repo, so Work.WitUS can
# later keep its own rows in the same table with LEDGER_REPO=contractor-os.
#
# Environment:
#   MODE              migrate (default) | check (connect, read the ledger, write nothing)
#                     | plan (no network; prints what would run)
#   SUPABASE_DB_URL   the project's Session pooler connection string, password filled in (not needed for
#                     MODE=plan). Parsed into PG* variables, so the password never reaches a process's
#                     arguments. Never echo it.
#   BASELINE_THROUGH  optional migration number N: record unrecorded files numbered <= N as applied
#                     WITHOUT running them. One-time, for files applied (or deliberately skipped) by hand
#                     before the ledger existed.
#   EXPECT_TABLE      a table that must exist, proving the string points at the CentenarianOS project
#                     (default public.workout_programs, created by 237; Tour's project does not have it)
#   MIGRATIONS_DIR    default supabase/migrations
#   IGNORE_FILE       default scripts/migrate-production.ignore: unnumbered files that are never run
#   LEDGER_REPO       ledger key, default centenarian-os
#   RUN_URL           link stored with each ledger row
#   APPLIED_TSV       MODE=plan only: a "filename<TAB>sha256" file standing in for the ledger
#
# Transactions. A normal file runs with --single-transaction together with its ledger insert, so it is
# applied and recorded atomically, or not at all. This repo's house style wraps each file in one
# standalone `BEGIN;` line and one standalone `COMMIT;` line (the Supabase SQL editor fallback uses the
# same file); the runner removes exactly that pair from a copy and runs the copy inside its own
# transaction, so the house style keeps the same guarantee. A file that cannot run inside a transaction
# (CREATE INDEX CONCURRENTLY, VACUUM, any other BEGIN/COMMIT shape) must carry the line
# `-- witus:no-transaction`; it then runs as written and is recorded after it succeeds. If such a file
# fails part way, fix the database by hand and record it with BASELINE_THROUGH.
set -euo pipefail
export LC_ALL=C

MODE="${MODE:-migrate}"
MIGRATIONS_DIR="${MIGRATIONS_DIR:-supabase/migrations}"
IGNORE_FILE="${IGNORE_FILE:-scripts/migrate-production.ignore}"
LEDGER_REPO="${LEDGER_REPO:-centenarian-os}"
EXPECT_TABLE="${EXPECT_TABLE:-public.workout_programs}"
BASELINE_THROUGH="${BASELINE_THROUGH:-}"
RUN_URL="${RUN_URL:-local}"
SUMMARY="${GITHUB_STEP_SUMMARY:-/dev/stdout}"
RUNBOOK='docs/01-operations.md, "Production migrations"'
NO_TXN_MARKER='-- witus:no-transaction'
NAME_RE='^[0-9]{3}_[A-Za-z0-9_]+\.sql$'

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { printf '%s\n' "$@" >> "$SUMMARY"; } # one line per argument
die() {
  echo "::error::$*"
  if [ "$SUMMARY" != "/dev/stdout" ]; then say "" "**Failed:** $*"; fi
  exit 1
}

case "$MODE" in migrate | check | plan) ;; *) die "Unknown MODE '$MODE' (use migrate, check or plan)." ;; esac
[[ "$LEDGER_REPO" =~ ^[a-z0-9-]+$ ]] || die "LEDGER_REPO must be lowercase letters, digits and hyphens."
[[ "$EXPECT_TABLE" =~ ^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$ ]] || die "EXPECT_TABLE must look like schema.table."
[[ "$RUN_URL" =~ ^[A-Za-z0-9:/._-]+$ ]] || RUN_URL="unknown"
if [ -n "$BASELINE_THROUGH" ]; then
  [[ "$BASELINE_THROUGH" =~ ^[0-9]{1,3}$ ]] ||
    die "baseline_through must be a migration number such as 245 (got '$BASELINE_THROUGH'). See $RUNBOOK."
  BASELINE_THROUGH=$((10#$BASELINE_THROUGH))
fi

if command -v sha256sum > /dev/null 2>&1; then SHA=(sha256sum); else SHA=(shasum -a 256); fi
num_of() { echo $((10#${1:0:3})); }

# ---- 1. The files on disk, in filename order (no network) ------------------------------------------
FILES="$WORK/files"
find "$MIGRATIONS_DIR" -maxdepth 1 -type f -name '*.sql' -exec basename {} \; | sort > "$WORK/all"
grep -E "$NAME_RE" "$WORK/all" > "$FILES" || true
# Unnumbered files are refused unless the ignore file lists them (one name per line, # comments).
: > "$WORK/ignored"
if [ -f "$IGNORE_FILE" ]; then
  sed -e 's/#.*$//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' "$IGNORE_FILE" | grep -v '^$' | sort -u > "$WORK/ignored" || true
fi
if grep -qE "$NAME_RE" "$WORK/ignored"; then
  die "$IGNORE_FILE lists a numbered file ($(grep -E "$NAME_RE" "$WORK/ignored" | tr '\n' ' ')). Numbered files are never ignored; record one with baseline_through instead."
fi
UNKNOWN="$(grep -vE "$NAME_RE" "$WORK/all" | grep -vxF -f "$WORK/ignored" | tr '\n' ' ' | sed 's/ $//' || true)"
[ -z "$UNKNOWN" ] ||
  die "These files in $MIGRATIONS_DIR do not match NNN_name.sql and would be skipped: $UNKNOWN. Rename them to the next free number, or list them in $IGNORE_FILE if they must never run. See $RUNBOOK."
IGNORED_COUNT="$(grep -vE "$NAME_RE" "$WORK/all" | grep -cxF -f "$WORK/ignored" || true)"
[ -s "$FILES" ] || die "No NNN_name.sql files found in $MIGRATIONS_DIR."
# filename<TAB>sha256 of every numbered file, hashed in one pass (one process per file is slow on a Mac).
DISK="$WORK/disk.tsv"
(cd "$MIGRATIONS_DIR" && tr '\n' '\0' < "$FILES" | xargs -0 "${SHA[@]}") |
  awk '{ f = $2; sub(/^\*/, "", f); print f "\t" $1 }' | sort > "$DISK"
[ "$(wc -l < "$DISK")" -eq "$(wc -l < "$FILES")" ] || die "Could not hash every file in $MIGRATIONS_DIR."
disk_sha() { awk -F'\t' -v f="$1" '$1 == f { print $2; exit }' "$DISK"; }
DUPES=" $(cut -c1-3 "$FILES" | uniq -d | tr '\n' ' ')"
HIGHEST="$(num_of "$(tail -n 1 "$FILES")")"
if [ -n "$BASELINE_THROUGH" ] && [ "$BASELINE_THROUGH" -gt "$HIGHEST" ]; then
  die "baseline_through=$BASELINE_THROUGH is above the highest file number ($HIGHEST)."
fi

# ---- 2. Connect ---------------------------------------------------------------------------------
urldecode() {
  local s="${1//\\/\\\\}"
  printf '%b' "${s//%/\\x}"
}

connect() {
  [ -n "${SUPABASE_DB_URL:-}" ] || die "Set the repository secret SUPABASE_DB_URL (see $RUNBOOK)."
  # postgresql://USER:PASSWORD@HOST:PORT/DB?params. The password runs to the LAST @, so an unencoded @
  # in it still parses. Nothing below prints the string or the password.
  local re='^postgres(ql)?://([^:@/]+):(.+)@([^:/@?]+)(:([0-9]+))?(/([^?]*))?(\?.*)?$'
  [[ "$SUPABASE_DB_URL" =~ $re ]] ||
    die "SUPABASE_DB_URL is not a postgresql://user:password@host:port/database string (the Session pooler string, password filled in). See $RUNBOOK."
  PGUSER="$(urldecode "${BASH_REMATCH[2]}")"
  PGPASSWORD="$(urldecode "${BASH_REMATCH[3]}")"
  PGHOST="${BASH_REMATCH[4]}"
  PGPORT="${BASH_REMATCH[6]:-5432}"
  PGDATABASE="${BASH_REMATCH[8]:-postgres}"
  [ -n "$PGDATABASE" ] || PGDATABASE=postgres
  unset SUPABASE_DB_URL
  if [ "$PGPORT" = "6543" ]; then
    die "SUPABASE_DB_URL is the Transaction pooler (port 6543). Use the Session pooler string (port 5432): Supabase dashboard, Connect, Session pooler. See $RUNBOOK."
  fi
  case "$PGHOST" in
    db.*.supabase.co)
      echo "::warning::SUPABASE_DB_URL uses the direct host, which is IPv6 only unless the project has the IPv4 add-on. GitHub runners have no IPv6; if the connection fails, use the Session pooler string."
      ;;
  esac
  export PGUSER PGPASSWORD PGHOST PGPORT PGDATABASE
  export PGSSLMODE=require PGCONNECT_TIMEOUT=10 PGAPPNAME=witus-migrate-production
  local tries=0 err
  until err="$(psql -X -tAc 'select 1' 2>&1 > /dev/null)"; do
    tries=$((tries + 1))
    [ "$tries" -lt 3 ] || die "Could not connect to $PGHOST:$PGPORT as $PGUSER. Last error: $err"
    echo "Connection attempt $tries failed, retrying in 10 s: $err"
    sleep 10
  done
  echo "Connected to $PGHOST:$PGPORT as $PGUSER."
}

q() { psql -X -v ON_ERROR_STOP=1 -tA "$@"; }
# Read only: a read-only transaction, because the pooler drops PGOPTIONS (default_transaction_read_only).
qr() { psql -X -q -v ON_ERROR_STOP=1 -tA --single-transaction -c 'set transaction read only' "$@"; }

LEDGER="$WORK/ledger.tsv"
if [ "$MODE" = "plan" ]; then
  if [ -n "${APPLIED_TSV:-}" ]; then cp "$APPLIED_TSV" "$LEDGER"; else : > "$LEDGER"; fi
  CONN="(plan mode: no connection)"
else
  connect
  CONN="SUPABASE_DB_URL, $PGHOST:$PGPORT"
  [ "$(qr -c "select to_regclass('$EXPECT_TABLE') is not null")" = "t" ] ||
    die "SUPABASE_DB_URL does not point at the CentenarianOS project: $EXPECT_TABLE does not exist there. Check which project the string came from. Nothing was written. See $RUNBOOK."
fi

{
  echo "### Production migrations ($MODE)"
  echo
  echo "- Connection: $CONN"
  echo "- Ledger: witus_ops.schema_migrations, repo $LEDGER_REPO"
  echo "- Files on disk: $(wc -l < "$FILES" | tr -d ' ') numbered (highest $HIGHEST); $IGNORED_COUNT unnumbered, never run (listed in $IGNORE_FILE)"
} >> "$SUMMARY"

# ---- 3. The ledger -----------------------------------------------------------------------------
read_ledger() {
  "$@" -F $'\t' -c "select filename, sha256 from witus_ops.schema_migrations where repo = '$LEDGER_REPO' order by filename" > "$LEDGER"
}

if [ "$MODE" = "migrate" ]; then
  q -q <<'SQL'
create schema if not exists witus_ops;
revoke all on schema witus_ops from public;
create table if not exists witus_ops.schema_migrations (
  repo       text not null,
  filename   text not null,
  sha256     text not null,
  method     text not null default 'applied' check (method in ('applied', 'baseline')),
  applied_at timestamptz not null default now(),
  run_url    text,
  primary key (repo, filename)
);
comment on table witus_ops.schema_migrations is
  'Migration ledger written by .github/workflows/migrate-production.yml (docs/01-operations.md).';
alter table witus_ops.schema_migrations enable row level security;
revoke all on table witus_ops.schema_migrations from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on schema witus_ops from %I', r);
      execute format('revoke all on table witus_ops.schema_migrations from %I', r);
    end if;
  end loop;
end $$;
SQL
  read_ledger q
elif [ "$MODE" = "check" ]; then
  if [ "$(qr -c "select to_regclass('witus_ops.schema_migrations') is not null")" = "t" ]; then
    read_ledger qr
  else
    : > "$LEDGER"
    say "- The ledger table does not exist yet (the first migrate run creates it)."
  fi
fi

# One-time baseline: record files numbered <= N that the ledger does not have, without running them.
if [ -n "$BASELINE_THROUGH" ]; then
  # Files numbered <= N that the ledger lacks. FILENAME, not NR==FNR, so an empty ledger still works.
  awk -F'\t' -v n="$BASELINE_THROUGH" -v led="$LEDGER" \
    'FILENAME == led { have[$1] = 1; next } !($1 in have) && substr($1, 1, 3) + 0 <= n' "$LEDGER" "$DISK" > "$WORK/tobaseline"
  BASELINED="$(cut -f1 "$WORK/tobaseline" | tr '\n' ' ')"
  # Every value was validated above (names match NNN_name.sql, hashes are hex), so quoting is safe.
  awk -F'\t' -v repo="$LEDGER_REPO" -v url="$RUN_URL" -v q="'" '
    BEGIN { print "insert into witus_ops.schema_migrations (repo, filename, sha256, method, run_url) values" }
    { printf "%s(%s, %s, %s, %sbaseline%s, %s)\n", (NR == 1 ? " " : ","), q repo q, q $1 q, q $2 q, q, q, q url q }
    END { print "on conflict do nothing;" }' "$WORK/tobaseline" > "$WORK/baseline.sql"
  cat "$WORK/tobaseline" >> "$LEDGER"
  if [ -n "$BASELINED" ]; then
    if [ "$MODE" = "migrate" ]; then
      q -q --single-transaction -f "$WORK/baseline.sql"
      verb="recorded as applied, not run"
    else
      verb="would be recorded; $MODE mode writes nothing"
    fi
    say "" "**Baselined through $BASELINE_THROUGH:** $(echo "$BASELINED" | wc -w | tr -d ' ') files, $(echo "$BASELINED" | awk '{print $1 " to " $NF}') ($verb)."
  else
    say "" "baseline_through=$BASELINE_THROUGH: every file up to it was already in the ledger; nothing recorded."
  fi
fi

[ -s "$LEDGER" ] || die "The ledger is empty, so every file from the first one would run again. Run the workflow once with baseline_through set to the last file already in production. See $RUNBOOK."

# ---- 4. Compare disk with the ledger ------------------------------------------------------------
PENDING="$WORK/pending"
awk -F'\t' -v led="$LEDGER" 'FILENAME == led { have[$1] = $2; next }
  !($1 in have) { print "P\t" $1; next } have[$1] != $2 { print "D\t" $1 }' "$LEDGER" "$DISK" > "$WORK/compare"
awk -F'\t' '$1 == "P" { print $2 }' "$WORK/compare" > "$PENDING"
DRIFT=""
while IFS= read -r f; do
  echo "::warning file=$MIGRATIONS_DIR/$f::Changed after it was applied. The change was NOT run; put new SQL in a new numbered file."
  DRIFT="$DRIFT $f"
done < <(awk -F'\t' '$1 == "D" { print $2 }' "$WORK/compare")
GONE="$(cut -f1 "$LEDGER" | while IFS= read -r f; do [ -f "$MIGRATIONS_DIR/$f" ] || printf '%s ' "$f"; done)"
[ -z "$DRIFT" ] || say "- **Changed since applied (warning, not run):**$DRIFT"
[ -z "$GONE" ] || say "- In the ledger but no longer on disk: $GONE"
# A shared number matters only while one of the files is pending (two branches that both took 246).
while IFS= read -r f; do
  case "$DUPES" in *" ${f:0:3} "*)
    echo "::warning file=$MIGRATIONS_DIR/$f::Another file has the number ${f:0:3}. Files run in filename order; renumber one if the order matters."
    ;;
  esac
done < "$PENDING"

if [ ! -s "$PENDING" ]; then
  say "" "Nothing to apply: every file is in the ledger."
  exit 0
fi

# ---- 5. Preflight the pending files, before running any of them ---------------------------------
# fold_wrapper FILE OUT: copy FILE to OUT without its standalone BEGIN;/COMMIT; pair (exactly one of
# each, BEGIN first). Prints "folded" when it removed the pair; otherwise OUT is an exact copy.
fold_wrapper() {
  awk -v out="$2" '
    { all[NR] = $0; l = $0; sub(/--.*$/, "", l); l = tolower(l); gsub(/^[ \t\r]+|[ \t\r]+$/, "", l) }
    l ~ /^begin([ \t]+(transaction|work))?[ \t]*;$/ { nb++; bl = NR }
    l ~ /^commit([ \t]+(transaction|work))?[ \t]*;$/ { nc++; cl = NR }
    END {
      fold = (nb == 1 && nc == 1 && bl < cl)
      for (i = 1; i <= NR; i++) if (!fold || (i != bl && i != cl)) print all[i] > out
      if (NR == 0) printf "" > out
      if (fold) print "folded"
    }' "$1"
}

NOTXN_RE='\bconcurrently\b|^[[:space:]]*vacuum\b|create[[:space:]]+database|alter[[:space:]]+system|^[[:space:]]*(begin|commit|rollback|start[[:space:]]+transaction)([[:space:]]+(transaction|work))?[[:space:]]*;'
mkdir -p "$WORK/run"
: > "$WORK/folded"
while IFS= read -r f; do
  grep -qF -- "$NO_TXN_MARKER" "$MIGRATIONS_DIR/$f" && continue
  if [ "$(fold_wrapper "$MIGRATIONS_DIR/$f" "$WORK/run/$f")" = "folded" ]; then echo "$f" >> "$WORK/folded"; fi
  if sed 's/--.*$//' "$WORK/run/$f" | grep -Eiq "$NOTXN_RE"; then
    die "$f has a statement that cannot run inside a transaction (CONCURRENTLY, VACUUM, CREATE DATABASE, ALTER SYSTEM, or BEGIN/COMMIT other than one standalone BEGIN; and one standalone COMMIT; around the file). Add the line '$NO_TXN_MARKER' to it so it runs as written, or rewrite it. Nothing was applied. See $RUNBOOK."
  fi
done < "$PENDING"

# ---- 6. Apply ------------------------------------------------------------------------------------
say "" "| File | How | Result |" "|---|---|---|"
while IFS= read -r f; do
  sha="$(disk_sha "$f")"
  record="insert into witus_ops.schema_migrations (repo, filename, sha256, method, run_url)
          values ('$LEDGER_REPO', '$f', '$sha', 'applied', '$RUN_URL')"
  if grep -qF -- "$NO_TXN_MARKER" "$MIGRATIONS_DIR/$f"; then
    how="as written, no-transaction marker"
    run=(psql -X -v ON_ERROR_STOP=1 -f "$MIGRATIONS_DIR/$f")
  else
    if grep -qxF -- "$f" "$WORK/folded"; then
      how="single transaction, its BEGIN/COMMIT folded in"
    else
      how="single transaction"
    fi
    run=(psql -X -v ON_ERROR_STOP=1 --single-transaction -f "$WORK/run/$f" -c "$record")
  fi
  if [ "$MODE" != "migrate" ]; then
    echo "would apply: $f ($how)"
    say "| $f | $how | would apply ($MODE) |"
    continue
  fi
  echo "::group::$f ($how)"
  if ! "${run[@]}"; then
    echo "::endgroup::"
    say "| $f | $how | **failed** |"
    if [ "${how#single}" != "$how" ]; then
      why="It was rolled back and not recorded."
    else
      why="It ran outside the runner's transaction, so part of it may be applied: check the database, finish it by hand, then record it with baseline_through=$(num_of "$f")."
    fi
    die "$f failed. $why Later files were not run. See $RUNBOOK."
  fi
  case "$how" in single*) ;; *) q -q -c "$record" ;; esac
  echo "::endgroup::"
  say "| $f | $how | applied |"
done < "$PENDING"

say "" "$([ "$MODE" = "migrate" ] && echo "Applied" || echo "Would apply") $(wc -l < "$PENDING" | tr -d ' ') file(s)."
