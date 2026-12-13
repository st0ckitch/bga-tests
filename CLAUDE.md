# bga-tests

## The "Bromcom app" = BGA Leadership Assistant

When the user says "bromcom app" (or "bromcom-app"), they mean the app in `leadership-assistant/`
in this repository (`st0ckitch/bga-tests`). There is no separate `bromcom-app` repository.

- Work happens on the branch `claude/blissful-cerf-koou2x`. Railway deploys from that branch, so
  every push to it redeploys the live app (migrations run automatically before each release).
- Full details: `leadership-assistant/README.md` and `leadership-assistant/DECISIONS.md` (numbered
  decisions D1...). Read them before changing behaviour.

### What it is

A web chat app and dashboard for BGA school staff. Staff ask questions in plain language and get
answers, tables, charts and reports about the school from Bromcom data (Bromcom is the school's
management information system). Bromcom is copied into Postgres on a schedule; the AI queries
Postgres only, never Bromcom directly, and the Bromcom client is read-only (GET only).

### What it does

- **Assistant** (`/`): chat with streaming answers, sortable tables with CSV download, charts, a
  "How I got this" footer with the data's as-of time, a period picker (week, date range or school
  year), and the whole chat as a PDF.
- **Reports** (`/reports`, and `create_report` in the chat): fixed-layout PDFs made on download, a
  student brief and an attendance report for a week, semester, school year or any dates
  (`lib/reports/`, DECISIONS D64 to D66). Periods without lesson registers (before autumn 2026) are
  reported from the AM/PM registration. The pickers go back to 2022/23 like the chat; Bromcom gave
  no attendance before September 2025, so older years are marked "no data" and give empty reports.
- **Overview** (`/overview`): headline tiles and charts (attendance, lates, lessons without a
  register, behaviour, 30% absence limit, cover today); each tile links to the matching question.
- **Admin**: Sync status (sync runs, past school years, registers in Bromcom) and Users (roles,
  staff links, access on/off, "View as").
- Data areas: attendance (lesson marks and AM/PM sessions), registers, assessment results and mark
  completeness, behaviour, timetable, cover, staff absence, student profiles and risk flags, SEN
  register, street-level addresses, name search in Georgian or Latin.
- Access: Google sign-in, `@bga.ge` only (plus `ALLOWED_EMAILS`). Each user sees only their scope
  (teacher: own classes; tutor: tutees; head of section/department; leadership and admins: whole
  school). The scope is built on the server and the model cannot change it.
- Privacy: sensitive Bromcom columns are dropped before storage; no SEN notes, no house numbers,
  dates of birth kept as year and month only. Every question is written to an audit log with cost.

### Stack and hosting

Next.js 16 (App Router, TypeScript), Tailwind 4, Postgres + Drizzle, Auth.js (Google), Claude API
(`@anthropic-ai/sdk`), pdfmake, Recharts, Vitest. Hosted on Railway, project `bga-assistant` (EU):
service `assistant` (this folder), `Postgres`, and `sync-cron`, which calls `/api/cron/tick` every
30 minutes. The app reads BGA's real school (`BROMCOM_SCHOOL_ID=17579`) since 3 Dec 2026; the
sandbox school is 20001.

### Status (as of December 2026)

Phases 1 to 3 are built (foundation, core data sync, chat); phase 3 is waiting for review. Phase 4
(reports and daily use) and phase 5 (BGA pilot) are not started. The README's build status table is
the source of truth.

### Commands (run in `leadership-assistant/`)

- `npm test` - unit tests and Postgres integration tests
- `npm run lint` - TypeScript type check
- `npm run dev` - local app
- `npm run db:migrate`, `npm run sync -- <group|entity>`, `npm run bromcom:inspect -- <Entity>`
