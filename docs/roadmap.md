---
app: centenarianos
name: CentenarianOS
stage: live
url: https://www.centenarianos.com
updated: 2026-12-09
---

## Live now
- Correlations, retrospective and weekly review across health, habits, focus, nutrition and finance
- Planner, workouts, exercises, recipes, metrics and the Centenarian Engine
- Set-by-set workout logging with last time, suggested next weight, rest timer and history graphs; system exercise library of about 180 with search by other names
- Workout progress for any period (all time, chosen dates, by week or month) and by workout, comparing every session of one template
- Blocks in workout templates (superset, circuit, intervals, EMOM, AMRAP) run round by round, with block timers that beep and an AMRAP score (plan 75)
- Multi-week workout programs: built from your templates in the program builder, or imported from a .json file or a .csv or .xlsx spreadsheet; Up next and progress per program; export of templates and programs (plans 72, 75)
- Workout library that groups itself (format, body area, equipment, type, source, length) with search, filters, Group by, favorites and collections that export as one file; Learn more links to a workout's course with click counts on the admin dashboard; a progress bar on the workout screen, program schedule with Pause and Resume, and a consistency card with a weekly goal (plan 76, migrations 239 to 241)
- A preview of a workout's exercises, last time and today's target before Start; bulk edit and delete for workouts, programs, exercises and equipment; Learn more links that open the course directly, so they work signed out
- Sharing workouts with a trainer (plan 77): Viewer and Trainer roles by email, Only from today, a Shared with you roster for free accounts, trainer notes, sending a program, editing a client's program schedule with a record of each change, and an own-program mark on import (migration 242)
- Send a copy of a workout, collection or program to anyone by email in the app, with a notice email through Resend; an email with no account gets it after signing up (plan 78, migration 243)
- Share training invites (plan 79, migration 244): adding someone emails them, an email with no account is invited to sign up, a Trainee choice for someone you coach, free Workouts and Exercises for coached accounts, and no sign-up loop for free accounts
- Bodyweight exercises with added load, an editable workout length, and a help search rebuild button on the admin dashboard
- Finance from statement CSV and PDF import, transfer tracking, budgets from history and vendor bills
- One-way Google Calendar sync
- Income and work-schedule events received from Work.WitUS
- Sign in with WitUS beside email sign-in, including silent sign-in on the login page
- Media tracking retired to Stream.WitUS: read-only list, no writes (410), CSV export that Stream.WitUS imports
- WitUS Inbox copies keep to the Inbox's rules: the optional download email is checked with the Inbox's own email rule and the form says when an address is not valid; every Inbox send is shaped first and every refusal is logged (docs/integrations/witus-inbox-sender.md)

## In progress
- Decomposition into one job per app (plan 49): Work.WitUS separation is partly done (plan 55)
- Media to Stream.WitUS (plan 49, Stage 1): export in 500-row parts for Stream's import limit, no likes or shares on media, export link on the Data Hub (branch feat/media-retire-to-stream); then a production export and import hand check (witus task 146)
- RideWitUS endpoints and events (plan 70, wave 1): tracked contract at docs/integrations/ridewitus-contract.md with shared signing test vectors; the calendar activity feed now goes through the outbox (retried when RideWitUS is down) and RideWitUS Sync now can re-send calendar events

## Next
- Confirm the Work.WitUS database separation and update the database section of this repo's docs
- Refreshed Phase 3 plan for the Work.WitUS table move (plan 55)

## Backlog
- Text keyword CENT sign-ups: a better auto-reply, a follow-up asking which promo, 3 promos (Mobile Text Alerts; witus plans/future/sms-keyword-signup-promos.md)
- Academy courses move to Learn.WitUS (plan 49, Stage 3)
- Travel moves to RideWitUS, with trip summaries sent back here (plan 49, Stage 4)
- Public publishing and community surfaces move out (plan 49, Stage 5)
- Final cleanup of retired tables (plan 49, Stage 6)
- Garmin data, compare-over-time reports and account sorting (plans 64, 67, 68, 69, awaiting decisions)
- Receivers for signed events from Invest.WitUS and the fitness assessment app
- Self-assessments sent from Fit T. Cent Assessments (camera results, as signed events), each pointing to a corrective template; waits on that app recording results (plan 75, BAM's choice over a typed checklist)
- Read a printed program (PDF or photo) into the workout import preview with AI (plan 75)
- Trainer edits to the exercises inside a client's workouts, notices when a client finishes a workout, trainer-issued invites, and an opt-in to share metrics, food or sleep (plan 77 §6)
- Driver fitness added to the Learn.WitUS Speedway course (the cockpit circuit from the CentOS Speedway course, S1E7 "The Driver's Body"), then the cockpit workout's Learn more linked to it; the course work is on Learn.WitUS's roadmap
- A Today dashboard: today's plan and activities in one place (workouts, meals, expenses, calendar events, work and contracts, reading, media), with a button for this week and this month; work and contracts come from Work.WitUS and media from Stream.WitUS as events, not their tables

## Blocked on
- Stage 2 kickoff decisions and database provisioning (task 51)
- Postgres 17 client for the schema dump (task 56)
- Owner decisions on plans 64 to 69
