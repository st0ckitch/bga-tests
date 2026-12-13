# BGA Leadership Assistant

Web chat app where BGA staff ask questions in plain language and get answers, tables and reports from
Bromcom data. Bromcom is synced into Postgres; the AI queries Postgres, never Bromcom directly.

Stack: Next.js 16 (App Router, TypeScript), Tailwind 4, Postgres + Drizzle, Auth.js (Google, @bga.ge only),
Claude API (phase 3), hosted on Railway (app + Postgres). Assumptions are listed in [DECISIONS.md](DECISIONS.md).

## Build status

| Phase | Status |
| --- | --- |
| 1. Foundation: repo, database, Google login, Bromcom client, people and structure sync | Built |
| 2. Core data: timetable, attendance, assessment, behaviour sync + data layer | Built - sandbox sample check pending |
| 3. Chat | **Built - waiting for review** |
| 4. Reports and daily use | Not started |
| 5. BGA pilot | Not started |

## Layout

```
app/            pages and API routes (login, home, overview, reports, admin/sync, admin/users, api/auth, api/cron/sync)
lib/bromcom/    API client (GET only), entity registry (one file per group), privacy filter, sync
                runner, scheduler, column mapping and transform into the data model
lib/auth/       Google sign-in, @bga.ge rule, user matching, roles and scope, the Users page (admin.ts)
lib/data/       data access layer: the only code that reads school data; applies the user's scope
lib/ai/         system prompt, tools, chat loop, SQL guard, suggestions, cost
lib/pdf/        a chat as a PDF to share: fonts, markdown, tables, charts, the document, the download
lib/reports/    fixed-layout PDF reports: student brief, attendance over any period, the spec in the download link
assets/fonts/   fonts for PDFs (Noto Sans, Noto Sans Georgian, DejaVu Sans) with their licences
db/             Drizzle schema (raw Bromcom tables, app tables; data model in schema "school") and migrations
docs/           Bromcom v2 columns from Bromcom's published API description
scripts/        migrate, sync and inspect CLIs
tests/          unit + Postgres integration tests (golden questions come in phase 3)
```

## Local setup

1. Node 20+ and a Postgres 15+ database (local, or Neon/Supabase in an EU region).
2. Install and configure:
   ```bash
   cd leadership-assistant
   npm install
   cp .env.example .env.local   # then fill in the values
   ```
3. Create the tables:
   ```bash
   npm run db:migrate
   ```
4. Google sign-in: in Google Cloud Console create an OAuth client (type "Web application") in a
   project owned by the bga.ge Workspace. Set the OAuth consent screen to **Internal** so only bga.ge
   accounts can use it at all. Authorised redirect URI: `http://localhost:3000/api/auth/callback/google`
   (and `https://<your-domain>/api/auth/callback/google` for production). Put the ID and secret in
   `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET`, and generate `AUTH_SECRET` with `openssl rand -base64 32`.
   Add your own email to `ADMIN_EMAILS` to get the admin role. A pilot user without a bga.ge account
   is let in by naming their exact Google address in `ALLOWED_EMAILS` (DECISIONS D52). Leadership
   roles are given on the admin **Users** page (D61).
5. Bromcom: copy the v2 path and the two header names from the Partner Portal **API Documentation**
   page into `BROMCOM_API_PATH`, `BROMCOM_APP_ID_HEADER`, `BROMCOM_APP_SECRET_HEADER`, and the app's
   ID and secret into `BROMCOM_APP_ID` / `BROMCOM_APP_SECRET`. Keep `BROMCOM_SCHOOL_ID=20001` (sandbox).
6. Check the real columns before anything else (the spec forbids inventing column names):
   ```bash
   npm run bromcom:inspect -- Students
   ```
   It prints the column list, the detected primary key and a few rows.
7. Run the first sync and start the app:
   ```bash
   npm run sync -- people
   npm run dev
   ```
   Open http://localhost:3000, sign in, and open **Sync status** (admin only).

## Tests

```bash
npm test          # unit tests + Postgres integration tests
npm run lint      # TypeScript type check
```

Integration tests need an empty database whose name contains `test` in `DATABASE_URL_TEST`
(`.env.test` points at `bga_assistant_test` on localhost). They are skipped if it is unset. The test
schema is dropped and recreated on every run.

What the tests cover (phase 2 adds the last five):
- The Bromcom client sends only GET, and no write method exists in `lib/bromcom` (section 8 rule).
- Paging (`{page:N} {pagesize:Y}`, last page detection), filters, retries with backoff on 429/5xx,
  30 s timeout, call logging without the secret, config errors.
- Sync: upsert by Bromcom ID, `synced_at`, `sync_runs` row counts and columns, deletion of rows
  Bromcom no longer returns, the safety guard on large drops, failure handling.
- Login: only verified `@bga.ge` Workspace accounts are accepted; look-alike domains, subdomains,
  unverified and consumer accounts are refused. Staff matching by email, admin bootstrap, access
  removal when a staff member disappears from Bromcom.
- Privacy: every sensitive column documented by Bromcom is dropped; needed columns are kept. SEN need
  notes are never stored; addresses are reduced to street level with no numbers, and dates of birth to
  year and month, before anything is stored (D62).
- Scheduler: due times, school hours, nightly window, one job at a time, crashed-job timeout.
- Fixture school end to end (`tests/data.test.ts`): fake API -> sync -> transform -> every data
  function, with hand-counted expected numbers, grade scales never mixed, and scope checks (a
  teacher cannot get another teacher's class by any of the functions).
- Name search with Georgian input, typos, leavers and out-of-scope students.
- Register completeness (`tests/data.test.ts`, D60): lessons and AM/PM sessions with a mark per week
  and per scope, the warning line for the model, and Bromcom's own session totals.
- Users page (`tests/admin-users.test.ts`, D61): adding people before sign-in, leadership roles and
  the scope they give, manual staff links, turning access off and on, and the change log.
- Reports (`tests/reports.test.ts`, D64 to D66): the spec in the download link, both reports on the fixture
  school with hand-counted numbers, what a teacher sees against leadership, the 403 for a student
  outside the reader's access, the audit log and the hourly limit, and the `create_report` tool.
- SEN, addresses and student details (`tests/privacy.test.ts`, `tests/data.test.ts`,
  `tests/query.test.ts`, D62): street names from real-looking address lines, nothing with a number
  stored, the SEN register following the student's scope, and addresses only with whole-school access.

## How data flows

1. **Sync** (`lib/bromcom/sync.ts`): GET each Bromcom endpoint page by page, drop sensitive
   columns and reduce a few to a safe form (`privacy.ts`: year and month of birth, street-level
   address, D62), upsert into the raw table `bromcom_<entity>` (Bromcom ID or row hash
   as key, full row as jsonb, `synced_at`). A full sync also removes rows Bromcom no longer
   returns (with a guard against sudden large drops). Each entity run writes a `sync_runs` row
   with counts and the real column list; every API call goes to `bromcom_call_log`.
2. **Transform** (`transform.ts` + `mapping.ts`): rebuild the data model tables in schema
   `school` (students, classes, lessons, attendance_marks, results, behaviour_events, ...) from
   the raw tables. Column names come from Bromcom's API description (`docs/bromcom-v2-columns.md`).
3. **Data layer** (`lib/data`): typed, scoped queries used by the AI tools in phase 3, each
   returning rows plus the "How I got this" details (source, filters, date range, row count) and
   when each area's copy was taken from Bromcom (`how.data_as_of`, D55).

| Data function | Answers |
| --- | --- |
| `getAttendance`, `getLateStudents`, `getAbsenceLimit` | attendance by student/class/year/tutor group/section/week, lates, 30% rule |
| `getMissingRegisters`, `getRegisterCompletion` | lessons without a register, completion by teacher |
| `registerWeeks`, `registerSummary`, `bromcomSessionTotals` | how complete the registers are: lessons and AM/PM sessions with a mark, and Bromcom's own totals (D60) |
| `getResults`, `getAssessmentSummary`, `getMissingMarks`, `getMarkCompletion`, `getGradeDrops`, `getAutomaticU` | marks, averages and distributions per grade set, completeness, sign-off readiness, drops, automatic U |
| `getBehaviour`, `getBehaviourEvents` | behaviour totals and events |
| `getTimetable`, `getCover`, `getStaffAbsences` | lessons, cover, staff absence |
| `getStudentProfile`, `getStudentsAtRisk` | combined student summary, rule-based risk flags |
| `findStudents`, `findStaff`, `findClasses` | name search, Georgian or Latin, fuzzy |

## Chat (phase 3) and the dashboard shell

- The app is a dashboard (DECISIONS.md D57): a navy sidebar with the navigation (**Assistant**,
  **Overview**, and for admins **Sync status** and **Users**), the recent chats with **New chat**, and the signed-in
  user with **Sign out**; a top bar on every page with a **Data as of** menu that shows when each copy
  of Bromcom was taken (`GET /api/freshness`, reloaded every minute and after each answer); and the
  page beside it. The open chat is in the URL (`/?chat=<id>`), so reloads, the back button and the
  sidebar agree; `/?q=<question>` prefills the question box (the Overview tiles use it).
- **Assistant** (`/`) is the chat: suggested questions for the user's role, streaming answers that
  show their steps while they run ("Looking up attendance", "Refreshing behaviour from Bromcom"), a
  **Stop** button, sortable tables with a filter box and **CSV** download, charts with a **Table**
  view, **Copy answer**, and a "How I got this" footer that leads with the data's as-of time.
- **Download PDF** (D63, top bar of an open chat): the whole chat as an A4 PDF to share, made on the
  server from the saved chat (`GET /api/chats/<id>/pdf`, owner only): title, period with dates,
  every question and answer with its tables (up to 500 rows each), charts with their values, and the
  "Data as of" lines, with a confidentiality line and page numbers on every page. Each download is
  in the audit log (outcome `exported`), does not count as a question, and is limited to 30 an hour.
  To check the layout without the app, render a chat with `renderChatPdf` from `lib/pdf/chatPdf.ts`
  and look at the pages (`pdftoppm -png`).
- **Reports** (D64 to D66, `/reports` and in the chat): two PDF reports with a fixed layout. A
  **student brief** (one student on about one page for a period: attendance by class, marks,
  behaviour and the school's rules that fired) and an **attendance report** for a week, a semester,
  a school year or any dates up to a year (the total, the trend by day or by week, year groups or
  classes, the most absent and late students, the 30% limit, registers; a week is also compared with
  the week before). A period with no lesson registers in the copy (at BGA, everything before autumn
  2026) is reported from the AM/PM registration instead, and the file says so. On the Reports page a
  user picks the student and the period: school years from 2022/23 as in the chat, their semesters
  and weeks, or any dates. A period the copy has no attendance marks for is marked in the list, and
  its report says so (D66); in the chat, asking for "a PDF brief for Nino" or "attendance report for
  semester 1 as a PDF" makes the assistant call `create_report`, which puts a download card under
  the answer. The file is made when the button is pressed
  (`GET /api/reports/pdf?kind=student_brief&student=<id>&from=&to=` or
  `?kind=attendance&from=&to=`), with the scope of the person downloading, and each download is in
  the audit log (outcome `exported`, same hourly limit as chat PDFs).
- **Overview** (`/overview`): headline tiles (attendance this week against last week, students late
  3 or more times, lessons without a register, negative behaviour events, students over the 30%
  absence limit, cover today), attendance by week this school year, attendance by year group (whole
  school) or by class (everyone else), and the two attention lists. Every number goes through
  `lib/data` with the user's scope, and every tile links to the question that gives the detail, so the
  dashboard and the assistant always agree. Code: `lib/overview/index.ts`; UI in `lib/ui/`. When
  fewer than 90% of lessons have a register (D60), the attendance tile says what share do instead of
  a trend, and the weekly chart says how many lessons of the year have one.
- **Period** (DECISIONS.md D58): every chat is about a period, chosen with the pill under the
  question box: one week (Monday to Sunday), a date range, or a school year from 2022/23 to the
  current one, which is the default. The period goes with every question, is stored on the chat and
  on each turn, and reaches the model as the default date range; a question that names its own dates
  wins. The picker and the model both know what the copy holds (`GET /api/coverage`: first and last
  date per area), so a period without data is marked in the picker and answered with "no data for
  these dates" instead of zeros. Changing the period mid-chat shows a divider before the next question.
- Attendance has two levels (D59): lesson marks (`get_attendance`, the default; what Bromcom holds
  from September 2026) and AM/PM registration marks (`level=session`, table `school.session_marks`;
  what Bromcom holds for 2025/26). Session marks follow the student: tutors see their tutees, heads of
  section their section, leadership the whole school, and subject teachers none.
- Registers (D60): BGA's Bromcom has a register for only a small share of this school year's lessons
  and AM/PM sessions (checked 7 Dec 2026 against Bromcom's own totals, so the gap is at source, not in
  the sync). When fewer than 90% of the lessons or sessions the user can see in the chat's period
  have a mark, the model gets the counts and must say how complete the registers are in any
  attendance answer; a lesson without a register is never counted as an absence. The admin Sync
  status page shows the weekly counts and Bromcom's totals under **Registers in Bromcom**.
- SEN, addresses and student details (D62): the SEN register (provision, broad area of need, need
  types; no notes) follows the student like other student data. Where students live is kept at
  street level (town, district or area, street name; no house or flat numbers) and only the
  principal, senior leadership and admins see it. Students also carry gender, house and year and
  month of birth, with age worked out from it. The model reaches them through `run_query` (views
  `student_sen`, `student_sen_needs`, `student_addresses`, `students`), for example "Which areas do
  our students live in, most common first?" or "How many students are on the SEN register, by broad
  area of need?".
- `POST /api/chat` streams newline-delimited JSON events. `lib/ai/chat.ts` runs the tool loop:
  the user's scope is built on the server (`lib/auth/scope.ts`) and passed to every tool; the model
  never sees or sets it. Tools are in `lib/ai/tools.ts`, the rules in `lib/ai/prompt.ts`.
- Every question goes to `audit_log` with the tools called, row counts, tokens and cost; so does
  every PDF download (outcome `exported`, no tokens).
- Admins (and preview mode) can **View as** any teacher (top bar of the Assistant page) to check what
  they would see; an amber bar names who is being viewed as, with **Back to myself**.
- **Users** (`/admin/users`, admins only, D61): everyone in the app with their Bromcom staff record,
  roles, last sign-in and status. An admin can add a person before their first sign-in, give or take
  away leadership roles (principal and senior leadership see the whole school; a head of section
  their year groups; a head of department their departments or subjects), link a staff record by
  hand when the emails differ, turn access off or back on, and open the app as that person. Teacher
  and tutor come from Bromcom and admin from `ADMIN_EMAILS` only. Every change is logged
  (`admin_changes`) and listed on the page.
- Settings: `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` (default `claude-opus-5-5`), `ANTHROPIC_EFFORT`
  (default `medium`), `RATE_LIMIT_PER_HOUR` (60), `DAILY_COST_CAP_USD` (25).

Golden questions (live model, about $2 per run):
```bash
RUN_GOLDEN=1 npx vitest run tests/golden.test.ts
```

## Sync schedule

One Railway cron service calls `/api/cron/tick` every 30 minutes; the app runs whatever is due,
one job at a time (`lib/bromcom/schedule.ts`):

| Job | When | What |
| --- | --- | --- |
| nightly-full | 03:00 Tbilisi | every entity, full |
| attendance-recent | every 30 min, school hours | lesson marks of the last 7 days |
| cover | hourly, school hours | cover (last 7 days) and staff absences |
| assessment | every 2 hours | results entered in the last 14 days, plus marksheet structure |
| behaviour | every 2 hours | all behaviour, full |
| history-2022-23 to history-2025-26 | once each, one per tick after the regular jobs, outside the nightly window | attendance (lesson and AM/PM marks) and cover of one past school year |

On-demand refresh (DECISIONS.md D55): before a question that reaches into the last 7 days, the areas
it needs (attendance, behaviour, cover, marks) are refreshed first if their copy is more than 5
minutes old, with a status line while it runs; when a user says something is missing or asks to
check again, the assistant's `refresh_data` tool fetches anew unless the copy is under a minute old.
A refresh is the area's ordinary job run at once, under the same one-job-at-a-time lock. Every
answer that used data ends with a "Data as of" line per area, and the model is told when each copy
was taken, so it never presents the copy as Bromcom itself.

Past school years (DECISIONS.md D58): the period picker offers every school year from 2022/23, so
each past year is loaded once from Bromcom (`Attendances` and `StaffCovers` for 1 September to 31
August of that year), one year per tick, never beside the nightly full sync. The admin Sync status
page lists them under **Past school years** with the rows each brought back, and **Load past years
now** runs them at once. What BGA's Bromcom held when this was checked (6 Dec 2026): nothing before
September 2025; AM/PM registration marks only for 2025/26; lesson marks, timetable, cover, behaviour
and results from September 2026. An empty year still runs once (one API call) and shows as loaded
with 0 rows; the nightly full sync refreshes only the current school year and leaves past years as
loaded.

Manual runs: **Run full sync now** on the admin Sync status page, `npm run sync -- people` (a group)
or `npm run sync -- Students` (one entity), or
```bash
curl -H "Authorization: Bearer $CRON_SECRET" "https://<domain>/api/cron/sync?group=attendance"
```

## Deploy (Railway)

The app and its database run in the Railway project `bga-assistant` (EU region): service
`assistant` (this folder) and `Postgres`. See DECISIONS.md D20-D21.

- Pushing to the deployed branch redeploys the app. Migrations run automatically before each release
  (`npm run db:migrate` as the pre-deploy command).
- `DATABASE_URL` is a reference to the Postgres service (`${{Postgres.DATABASE_URL}}`), so it uses the
  private network. `AUTH_SECRET` and `CRON_SECRET` are set in Railway.
- Bromcom settings are in the `assistant` service variables. Since 3 Dec 2026 the app reads BGA's
  school (`BROMCOM_SCHOOL_ID=17579`); the sandbox school 20001 was used until then.
- Service `sync-cron` (curl image, schedule `*/30 * * * *`) calls the app's `/api/cron/tick`
  over the private network with `CRON_SECRET`.
- Google sign-in is on (`AUTH_DISABLED=false`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `AUTH_URL`,
  `AUTH_TRUST_HOST=true`). For the pilot the OAuth client lives under a personal Google account and
  `ALLOWED_EMAILS` / `ADMIN_EMAILS` name the pilot lead's address (DECISIONS D52); both are to be
  replaced by bga.ge accounts and an Internal consent screen.
- Still to add: `UDF_ALLOWED_FIELDS` if any custom fields are needed.
- Google OAuth redirect URI for the Railway domain:
  `https://<railway-domain>/api/auth/callback/google`.

Switching schools is an env change: `BROMCOM_SCHOOL_ID` plus Google sign-in (preview mode works only
for the sandbox school). At the next cron tick the app clears all Bromcom-derived data of the previous
school and runs the full sync at once (DECISIONS D50, D53); chats and the audit log are kept. The
switch to BGA's school 17579 was made on 3 Dec 2026 after Bromcom enabled the Partner API for it
(DECISIONS D51 to D51c). To go back to the sandbox for a demo, set `BROMCOM_SCHOOL_ID=20001` again;
the same wipe applies.
