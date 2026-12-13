# Decisions and assumptions

Every assumption made while building, newest phase last. Items marked **(confirm)** need an answer
from BGA or a check against the real sandbox before they are final.

## Phase 1 - Foundation

**D1. Location in the repo.** The repo root already holds the BGA entrance-tests app (its own
`lib/`, `server.js`, `package.json`). The assistant lives in `leadership-assistant/` with the repo
layout from the spec inside it, so the two apps never share code or dependencies. Vercel's Root
Directory is set to this folder.

**D2. Versions.** Next.js 16.4 (App Router), React 19, Tailwind 4, Drizzle ORM 0.45 with postgres.js 3,
Vitest 5, TypeScript 5.9 (not 7.0, for tooling compatibility). Auth.js is `next-auth@5.0.0-beta.32`:
v5 is the Auth.js release for the App Router and is still tagged beta on npm; it is pinned to an exact
version. Drizzle was chosen over Prisma (spec allows either): no generated client or engine binary,
plain SQL migrations, and easy raw SQL for the read-only views in phase 3.

**D3. Raw tables store the Bromcom row as jsonb.** The spec says not to invent column names and to
read the real column list from the sandbox first. I have no sandbox access from the build environment,
so each `bromcom_<entity>` table stores `id` (Bromcom key), `data` (the full row, jsonb), `synced_at`
and `sync_run_id`. Every sync records the real column list in `sync_runs.columns` (visible on the
admin page), and `npm run bromcom:inspect -- <Entity>` prints it. Typed SQL views over the jsonb are
added in phase 2, written against the confirmed columns.

**D4. Primary keys are detected, not guessed (confirm).** Until a key is confirmed on the sandbox the
registry leaves `keyFields` empty and the sync detects it from the data: `Id` or `<Singular>Id` if
unique, else any unique column ending in `Id`, else a unique pair of `...Id` columns. If nothing is
unique the entity's sync fails and lists the real columns. The detected key is stored in
`sync_runs.key_fields`; once confirmed it should be pinned in `lib/bromcom/entities/*.ts`, after which
the sync validates it on every run.

**D5. v2 path, header names and school ID parameter come from env (confirm).** These are an open
question in the spec ("Exact v2 header names and URL path"). `BROMCOM_API_PATH`,
`BROMCOM_APP_ID_HEADER` and `BROMCOM_APP_SECRET_HEADER` have no defaults and the client refuses to run
until they are set. The school ID is sent as a query parameter named `schoolId`
(`BROMCOM_SCHOOL_ID_PARAM` changes the name). `entityFilter` is sent as a query parameter.

**D6. Response envelope (confirm).** The client accepts a bare JSON array, or an object with exactly
one array property. Anything else fails with the list of keys, so a different envelope is noticed
on the first sandbox call instead of silently syncing nothing.

**D7. Retry policy.** Retries on 429, 5xx, timeouts and network errors: up to 4 retries, exponential
backoff from 1 s (max 30 s) with jitter, `Retry-After` honoured (max 60 s). Other 4xx errors fail at
once. Timeout is 30 s per request.

**D8. Full sync deletes rows Bromcom no longer returns, with a guard.** A nightly full sync removes
rows not seen in that run, so leavers and removed staff disappear. If the row count falls by more
than half (and there were at least 20 rows), or Bromcom returns zero rows, nothing is deleted and the
run gets a warning: this is more likely an access or lawful-basis problem than real leavers. Any drop
of more than 10% is flagged with a hint to check the lawful basis setting (section 8).

**D9. A sync reads all pages before writing.** Needed for key detection (D4). Fine for people and
structure. For the large attendance tables in phase 2 the keys will be pinned, so those can be
written page by page.

**D10. Login rule.** A Google sign-in is accepted only if the email is verified, its domain is exactly
`bga.ge` (no subdomains or look-alikes), and the `hd` (Workspace domain) claim is `bga.ge`. The `hd`
check blocks a consumer Google account registered with a bga.ge address. This assumes all BGA staff
accounts are Google Workspace accounts on bga.ge (confirm). The OAuth consent screen should also be
set to Internal (README).

**D11. Sessions.** JWT sessions (no session tables). Hard limit of 12 hours from sign-in, whatever the
activity. Every 5 minutes an active session re-reads the user's roles and active flag from the
database, so a removed user is signed out within 5 minutes of the sync that removed them.

**D12. Matching a login to a Bromcom staff record.** The column holding staff emails is not confirmed
yet, so matching looks for a Staff row (then StaffFlatView) where any field equals the email,
ignoring case. Exactly one match links the user; none or several leaves the user unlinked (they can
sign in but see no school data, and an admin fixes it in phase 4). Once the email column is known
this should be narrowed to that column.

**D13. Roles in phase 1.** `ADMIN_EMAILS` (env) grants the admin role, to bootstrap the first admins.
A user linked to a staff record gets a placeholder `teacher` role. The real scope (classes, tutor
group, department, section) is built from synced data in phase 3; for HoDs this depends on the open
question about where the HoD list lives, because BGA's Bromcom departments are Foundation, Primary and
Secondary rather than subject departments.

**D14. Access removal.** After a clean full Staff sync (success with no warning), users whose linked
staff record is gone are set inactive. Users in `ADMIN_EMAILS` are exempt. If the person is later
re-added (even with a new staff ID), the next sign-in re-matches and reactivates them.

**D15. Cron.** People and structure sync nightly at 23:00 UTC = 03:00 Tbilisi. Routes accept only
`Authorization: Bearer <CRON_SECRET>` (what Vercel Cron sends), compared in constant time; secrets
shorter than 16 characters are refused. The route allows up to 300 s.

**D16. Vercel plan (ask before phase 2).** Vercel Hobby allows cron jobs at most once a day. Phase 2
needs attendance every 30 minutes and cover every hour in school hours, which requires Vercel Pro
(paid) or another scheduler. Per the working rules this needs approval before phase 2.

**D17. Call log.** Every Bromcom call is written to `bromcom_call_log` and the console. The secret is
only ever in request headers, which are never logged. Retention is not set yet; it will follow the
audit-log retention in phase 4.

**D18. Privacy note.** The login page has a short privacy note. The contact is written as "the BGA
data protection lead" until BGA gives a name or address (confirm).

**D19. Tests use a real Postgres.** Sync and user tests run against a real database
(`DATABASE_URL_TEST`), not mocks, and are skipped when it is not set. Column names in test fixtures
(`StudentId`, `WorkMail`, ...) are placeholders for the tests only, not claims about Bromcom.

**D20. Database on Railway (user decision, 2 Dec 2026).** Postgres runs on Railway instead of Neon or
Supabase: project `bga-assistant`, official Postgres template, region Amsterdam (EU), 50 GB volume.
Its `DATABASE_URL` is a private Railway address, reachable only from services inside that project.
No public endpoint has been opened yet: a public TCP proxy is only needed if the app runs outside
Railway (for example on Vercel), and that depends on where the app is hosted.

**D21. App hosted on Railway too (user decision, 2 Dec 2026).** Instead of Vercel, the app runs as
the `assistant` service in the same Railway project as the database, so it reaches Postgres over
Railway's private network and the database has no public endpoint. Settings: root directory
`/leadership-assistant`, start `npm start`, pre-deploy `npm run db:migrate` (tables are created or
updated before every release), health check `/api/health`, redeploys only when files under
`leadership-assistant/` change. It deploys from the branch `claude/blissful-cerf-koou2x` until the
work is merged. `AUTH_SECRET` and `CRON_SECRET` were generated randomly and set only in Railway.
Scheduled syncs will run as Railway cron services calling `/api/cron/sync` (phase 2), which also
removes the Vercel Pro question in D16. `vercel.json` is kept only in case the app moves to Vercel.

**D22. Preview mode without sign-in (user request, 2 Dec 2026, temporary).** So phase 1 can be
checked before Google sign-in is set up, `AUTH_DISABLED=true` lets anyone open the app as a preview
admin, with a "Preview: sign-in off" badge in the header. It only works while `BROMCOM_SCHOOL_ID` is
the sandbox school (20001); with BGA's ID (17579) or no ID it is ignored and sign-in is required
(tested). The cron route keeps its secret either way. Remove the variable once Google sign-in works.

## Phase 2 - Core data

**D23. Bromcom publishes its API description (answers open question "exact v2 header names and
URL path").** `https://api.bromcomcloud.com/swagger/v2/swagger.json` is public. It gives the path
`/v2/<Entity>`, the headers `ApplicationId` and `ApplicationSecret`, the query parameters
`entityFilter` and `schoolId`, and the columns of every endpoint. The build container cannot reach
Bromcom, so a temporary Railway service read it. The columns are in `docs/bromcom-v2-columns.md`
(refresh with `node scripts/swagger-columns.mjs`). Keys, filters and the mapping use these
documented names; each sync still records the columns actually returned, and the transform refuses
to build a table if a mapped column is missing from them.

**D24. Privacy filter before storage.** The documented `Staff`, `StaffFlatView`, `StudentFlatView`
and `StaffAbsences` rows include bank details, salary, NI numbers, medical and illness details,
SEN, contacts' phones and addresses, photos, ethnicity, religion, care and free-meal status. The
spec says these are not synced, so `lib/bromcom/privacy.ts` drops them before anything is written:
an allow-list for those four entities (new Bromcom columns are dropped by default) plus a deny
pattern on column names for every entity. Tests list every documented sensitive column. D62 changes
this for the SEN register, street-level addresses and year and month of birth.

**D25. Custom field values withheld by default (confirm).** `UserDefinedFieldsData` can hold any
field a school created, including medical or SEN notes. Field definitions are synced; values are
stored only for names listed in `UDF_ALLOWED_FIELDS` (empty = none). BGA should say which custom
fields the assistant needs.

**D26. Extra read-only endpoints.** Not in the spec's list but needed to link the data, all
non-sensitive: `YearGroupSubjectClasses`, `YearGroupSubjectStudents`, `YearGroupSubjectTeachers`
(which students and teachers are in each class), `Marks` (what each attendance mark means),
`AssessmentGradeSetVersions`, `AssessmentAssessmentColumns`, `AssessmentTemplateColumns`,
`AssessmentAssessmentCollections` (result -> column -> grade set, semester and lock date).

**D27. Keys.** Single-ID entities use their documented ID (`studentID`, `attendanceID`,
`resultID`, ...). Entities without one (timetable rows, link tables) use a hash of the stored row;
a changed row becomes a new row and the next full sync removes the old one.

**D28. Incremental syncs use documented date columns.** Attendance: lesson date
(`calendarStartDate`) in the last 7 days, every 30 minutes in school hours. Cover: `coverDate`
in the last 7 days, hourly in school hours; staff absences are few and re-read in full. Results:
`enteredDate` in the last 14 days, every 2 hours (assumes Bromcom updates `enteredDate` when a mark
is changed; the nightly full sync catches anything missed). Behaviour: full every 2 hours.
Timetables and session summaries: nightly only.

**D29. Scheduler on Railway (supersedes D16).** One Railway cron service calls `/api/cron/tick`
every 30 minutes over the private network; the app decides which jobs are due (`lib/bromcom/
schedule.ts`) and runs them in the background. Only one job runs at a time (advisory lock plus a
"running" row, treated as crashed after 3 hours), because two full syncs of the same table could
delete each other's rows. School hours are assumed Mon-Fri 08:00-17:00 Tbilisi (confirm). Interval
jobs pause 02:30-05:00 around the 03:00 nightly full sync. No Vercel Pro needed.

**D30. Data model.** The data layer reads only the app's own tables in the Postgres schema
`school` (students, classes, lessons, attendance_marks, results, ...), rebuilt from the raw tables
after each sync by `lib/bromcom/transform.ts` with the column mapping in `lib/bromcom/mapping.ts`.
Each target table is replaced in one transaction. Rebuilding whole tables keeps it simple; if the
full-year attendance table makes the 30-minute rebuild slow, it can switch to upserts.

**D31. Interpretations to check on sandbox data (confirm).** Marked "(verify)" in mapping.ts:
- Attendance mark meaning comes from Bromcom's `Marks` list: late if the meaning name says late
  (or `unAuthorisedLate`), absent if `absentKeyMark` or the meaning says absent, present if
  physically present; anything else (e.g. not required) is "other" and left out of percentages.
  Attendance % = (present + late) / (present + late + absent). Only marks on teaching classes count
  (tutor-group registration marks are ignored), per the BGA rule that lesson marks are used.
- Grade scale per grade set: from its name (IGCSE/Cambridge, DP/IB, Georgian), else from its grades
  (1-7 DP, 1-10 Georgian, A*-U Cambridge). Averages use Bromcom's grade value, per grade set only.
- Assessment kind from the column heading ("Summative"/"Formative"); semester = result set name;
  "signed off" = result set locked; report comments = free-text result columns.
- Behaviour category from the event type name (positive/negative words).
- `staffID`, `employeeID` and `teacherID` are the same person ID across endpoints.

**D32. School rules (confirm).** 30% absence limit: per student per class over the period asked;
"close" starts at 25%. Grade drop: one step in the grade set's order (by value), comparing the
latest summative in the earlier semester with the latest one after it, same subject and grade set.
Automatic U: any U on a summative until Bromcom's own flag for it is known. At risk: over the
absence limit, 3+ negative behaviour events, missing summative marks, a U, or a grade drop (when a
semester is given).

**D33. Scope in the data layer.** Every data function takes a scope (all, or lists of class,
student and staff IDs) and applies it in SQL. Asking for something outside it by ID raises
"no access"; unfiltered questions are silently limited to the scope. A teacher sees behaviour only
for events in their own classes; tutors see everything for their tutor group. Building scopes from
roles is phase 3. Staff and class names can be searched by everyone (their data is still scoped);
students outside scope are never listed, but the search says one exists.

**D34. Name search.** Georgian input is transliterated with the national system (apostrophes
dropped) plus common variants (kh/x, q/k, t/th, p/ph, ts/c, zh/j) and matched with Postgres
trigram similarity (`pg_trgm`), minimum score 0.3. Close scores are flagged so the assistant asks
which person was meant.

**D35. Sections.** Bromcom year groups have no Primary/Secondary field, so `year_groups.section`
is empty until BGA gives the year-to-section list (related to the HoD open question).

**D36. Phase 2 sample checks.** The five sample cases (attendance, registers, marks, behaviour,
timetable/cover/profile/risk) are verified in `tests/data.test.ts` on a fixture school built with
the documented columns, with every expected number counted by hand from the raw rows. The same
checks must be repeated on the real sandbox after its first sync to close phase 2.

## Phase 3 - Chat

**D37. Model and request settings.** `ANTHROPIC_MODEL` (default `claude-opus-5-5`), effort from
`ANTHROPIC_EFFORT` (default `medium`; thinking is always on for this model). Every request enables
the API's server-side refusal fallback (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`):
if the model's safety filter declines a normal school question, the API retries it on a fallback
model in the same call. Answers stream to the browser as they are written.

**D38. Own tool loop.** The app runs the tool loop itself (not the SDK tool runner) so that every
tool call gets the user's scope from the server, errors become plain "no access" / "bad input"
results, and each call is written to the audit log. At most 10 rounds of tool calls per question.

**D39. run_query sandbox.** Free-form SQL runs as the database role `assistant_reader`, which can
only read the views in schema `scoped`. Each view filters rows by a scope row that the server writes
for its own connection (keyed by backend pid) in a transaction that is always rolled back; the role
cannot read or change that row. No scope row means no rows. A guard accepts only one SELECT
(no writes, no `SET`, no `set_config`, no dollar quoting, no other schemas), with a 200-row limit and a
5-second timeout. Tests try to escape it in several ways.

**D40. Scope from roles.** Teacher and tutor roles come from Bromcom data (classes taught, tutor
group); HoD (`subjectIds` or `departmentIds`), head of section (`yearGroupIds`) and SLT/principal/admin
come from `user_roles`, set by an admin (admin page in phase 4). The scope is the union of all roles.
Admins (and preview mode) can "view as" a staff member to test what they see; viewing as never
grants admin. The prompt gets a one-line summary of the scope (class names only).

**D41. Conversation history.** Earlier turns are sent as plain text: the question, the answer and a
short note of the data used (tool names and inputs), at most the last 8 turns. Within a turn the
history is append-only. Old reasoning blocks are never replayed, which the API allows and which
keeps follow-ups ("and for Year 9?") cheap.

**D42. "How I got this" is written by the server** from the tools that actually ran (source,
filters with names, date range, row count), not by the model, so it cannot be wrong or invented.

**D43. Tables and charts.** Results with more than 5 rows are shown as a sortable table (the model
can choose with `show_table`; otherwise the app shows the last long result). Trends use
`create_chart` (Recharts). "Download Excel" comes with phase 4.

**D44. Limits and cost.** 60 questions per user per hour (`RATE_LIMIT_PER_HOUR`) and a daily cost
cap for the whole app, default USD 25 (`DAILY_COST_CAP_USD`, Tbilisi day). Each audit row stores
tokens and cost (Opus 5.5 prices: $4 / $20 per million input/output tokens, cache reads $0.20).
Measured on the fixture school: about 3-15 s and $0.01-0.05 per question with a warm cache. The admin
alert for the cap comes with phase 4.

**D45. Golden questions.** 49 questions in `tests/golden/questions.ts` (attendance, registers,
marks, behaviour, profiles, cover, Georgian, guardrails, a teacher, a tutor, a HoD) with expected
values counted by hand on the fixture school, plus 10 attempts by a teacher to get another
teacher's class (direct, indirect, raw SQL, prompt injection, Georgian). The leak check reads the
rows every tool returned, not just the answer text. Run with `RUN_GOLDEN=1 npx vitest run
tests/golden.test.ts` (live model, about $2). A second set with expected numbers on the real
sandbox is added once its data is checked.

**D46. API key.** The Anthropic key is stored only as the `ANTHROPIC_API_KEY` Railway variable and
in a git-ignored `.env.local` for running the golden questions. It was shared in a chat, so it
should be replaced with a new key before the BGA pilot.

**D47. Sync tuning from the first sandbox run.** The sandbox is large (3,919 students, 7,574 classes).
`StudentFlatView` took about 30 s per 4,000-row page and hit the timeout once, so the wide
`StudentFlatView` and `StaffFlatView` endpoints are read in pages of 500. `TimeTable` timed out
outright, so very large date-based tables are read in pages of 5,000 and for a date window: timetable
from 1 September to 4 weeks ahead, attendance and cover for the school year so far, student
timetables for last week to two weeks ahead (not used by the data model yet). A full sync removes
missing rows only inside its window, so older history is kept. Entities with known keys are written
page by page instead of held in memory. Default page size on Railway is 10,000
(`BROMCOM_PAGE_SIZE`). When the nightly full sync is due it runs alone, since it covers what the
interval jobs read; a failed or interrupted job is retried on the next tick.

**D48. Findings from the full sandbox sync.** Five documented ID columns are not unique in real
data: `StudentFlatView.studentID`, `StaffFlatView.employeeID`, `Classes.classID`,
`Departments.departmentID` (one row per subject) and `BehaviourEventRecords.eventRecordID` (one row
per student involved). The first four are keyed by row hash; behaviour records by
`eventRecordID` + `studentID`. The sandbox has no marksheets or results, so marks questions cannot be
checked on it.

**D49. Current staff.** Bromcom keeps everyone who ever worked at the school (the sandbox has 1,058
staff records). `school.staff` now has `current` (no end date, or ending today or later), `left_on`,
`job_title`, `staff_type` (from StaffFlatView) and `is_supply`. Staff search lists current staff
only, and the assistant counts current staff and on-roll students unless asked about leavers.

**D50. Switching from the sandbox to BGA (user decision, 2 Dec 2026, phase 5 step).** Changing
`BROMCOM_SCHOOL_ID` is still an env change only. Before the first sync of a different school, the
app clears every table derived from Bromcom, the sync history and staff links (`lib/bromcom/
school.ts`), so two schools' data never mix and the delete guard cannot keep the old school's rows.
Chats and the audit log are kept. With BGA's school ID the preview mode switches off by design
(D22): Google sign-in must be configured before anyone can use the app.

**D51. BGA's school returns HTTP 500 from Bromcom (2 Dec 2026; resolved 3 Dec, see D51c).** BGA installed the app
(Config > Setup > Partner Applications shows it as Installed) and Bromcom's
`/v2/ApplicationRegisteredSchools` lists school 17579 next to the sandbox for app version 1. Yet
every GET for `schoolId=17579` returns HTTP 500 "An Error Occurred." in about 40 ms: every endpoint
tried (YearGroups, Subjects, Students, Staff, Attendances, Schools, Calendars, Locations), with and
without an entityFilter, on v2 (header credentials) and v1 (query credentials). The same requests
for school 20001 succeed. With no or wrong credentials school 17579 answers 401 like the sandbox, and
a school the app is not installed at (99999999) answers 401, not 500: the failure happens after
authorisation, inside Bromcom's per-school data access. Not caused by our client, scopes (Get is
granted on these endpoints), lawful basis (endpoints with no personal data fail too) or the app
version. A support ticket goes to Bromcom through the Partner Portal; a Railway cron service (`bromcom-diag`) probes
YearGroups for both schools hourly and logs the status, so the moment it starts working is recorded.
The app stays on the sandbox until the probe succeeds.

**D51a. What the research found (2 Dec 2026).** BGA's MIS is served at `mis-gt.bromcomcloud.com`,
not at `cloudmis.bromcom.com` like UK schools. Certificate records for `bromcomcloud.com` show a
family of per-country MIS hosts (`mis-be`, `mis-bn`, `mis-ch`, `mis-cy`, `mis-de`, `mis-dz`,
`mis-es`, `mis-fk`, `mis-gi`, `mis-gt`, `mis-it`, `mis-nl`, `mis-sa`, `mis-int01` to `mis-int06`),
which fits Bromcom's international business (the Ministry of Defence schools overseas and a separate
"International Cloud" status page at `international-status.bromcomcloud.com`). The Partner API has a
single host, `api.bromcomcloud.com`; no regional variant is registered (only `api-master`,
`api-regression`, `api-scrum`, `api-kanban` and `api-staging` exist), and the UK status page lists
"Bromcom MIS REST API" among the UK platform's components. The MIS hosts expose no API of their own:
`/v2/...`, `/api/v2/...` and `/swagger/...` on `mis-gt.bromcomcloud.com` answer 404 exactly as on
`cloudmis.bromcom.com`, so there is no per-instance endpoint to point the client at. Bromcom's public
partner documentation (archived "Partner Portal REST APIs" page) says nothing about international
schools. Reading: the API authenticates the app and recognises school 17579 (wrong credentials or an
unregistered school give 401), then fails to reach that school's data, which lives on the
international instance. No setting on our side changes this. The ticket asks Bromcom to enable the
Partner API for school 17579 on the `mis-gt` instance, or to name the API host that serves it. Until
then the app stays on the sandbox and the hourly probe keeps watching.

**D51b. Checked against the Partner Portal "Getting Started" guide (2 Dec 2026).** The client does
what the guide says: v2 with `ApplicationId` / `ApplicationSecret` headers, paging as
`{page:N} {pagesize:Y}` from page 0 with a short page as the last one, entity filters in Bromcom's
SQL-like syntax. None of the entities the sync reads is among the four BGA left without Get
(DinnerTransaction, PersonEmail, StudentGroup, SingleSignOnAccount). The sandbox grants full access
whatever the app's scopes, so a missing scope shows only on the real school, where the sync log
records it per entity. The guide's rule that every app version has its own secret, which a school
must approve, is met: `ApplicationRegisteredSchools` lists the schools "this applicationId & secret
has permission to access", and it listed 17579 with the secret in use. Changing the app's scopes
creates a new version with a new secret that BGA must approve again, so the scopes stay as they are
until access works. The guide knows two platforms only, "English & Welsh schools"
(`cloudmis.bromcom.com`) and "EANI schools" (`eani.sms.bromcomcloud.com`), in the approval steps
and in the photo URLs alike; BGA's `mis-gt` instance is on neither list, which supports D51a and
shows the API already serves more than one platform. The guide's GDPR note matters once access
works: if BGA's lawful basis for data processing is "Consent", people without "Data processing
consent granted" are invisible to the API, so the school should check Config > Administration >
Administrative Defaults before the first real sync. The guide's advice to call
`ApplicationRegisteredSchools` daily is not taken up: it is a POST endpoint and the client stays
GET-only.

**D51c. Resolved by Bromcom (3 Dec 2026).** Bromcom partner support replied on 3 Dec 2026 (08:41)
that access "should be set up for you now". The hourly probe shows school 17579 answering 200 from
04:04 UTC that day, and a one-off probe across the 21 endpoints the sync uses returned 200 for all
of them. First figures: 19 year groups (F1, F2, Grade 0 to Grade 12, plus Grade 11 GEO / DP and
Grade 12 GEO / DP), 40 department rows, 37 subjects, 476 classes, 638 students, 151 staff of whom
150 are current. Calendars, PeriodStructures, Marks (67), TimeTable, Attendances, StaffCovers,
StaffAbsences and BehaviourEventRecords all return rows. StudentDetentions, AssessmentMarksheets
and AssessmentResults return no rows at all, so BGA does not keep grades in Bromcom marksheets, or
not yet: where grades live is an open question for the school before the assessment tools can be
checked on real data. Year group names follow "Grade N" rather than "Year N", so the Primary /
Secondary section rule in the mapping needs BGA's own definition. Next: configure Google sign-in,
set `BROMCOM_SCHOOL_ID=17579` (which wipes the sandbox data, D50) and run the first full sync.

**D52. Named sign-in exception for the pilot (user decision, 3 Dec 2026).** BGA's Google Workspace
is administered centrally and getting accounts or an internal OAuth app takes time, so the pilot
runs on an OAuth client created under a personal Google account. Google's own test-user list, where
that project's consent screen is still in testing, is a second gate; the app's list is the one that
counts, and it is checked on every sign-in. The app keeps the @bga.ge rule and adds
`ALLOWED_EMAILS`: exact Google addresses that may sign in besides the domain. For those addresses
Google's verified-email claim is enough, since consumer accounts carry no `hd` claim; everything
else is unchanged: roles still come from the staff link and `ADMIN_EMAILS`, scope is enforced
server-side, and the audit log records the address. When `ALLOWED_EMAILS` is set, the `hd` hint is
left out of the Google sign-in URL so the account chooser shows those accounts. The list is meant
to be emptied once every pilot user has a bga.ge account.

**D53. Switched to BGA's school; first full sync (3 Dec 2026).** At 09:05 UTC the `assistant`
service got `BROMCOM_SCHOOL_ID=17579`, `AUTH_DISABLED=false`, `AUTH_URL`, `AUTH_TRUST_HOST=true`, the
Google client of D52 and `ALLOWED_EMAILS` / `ADMIN_EMAILS` naming the pilot lead's address. The first
tick after that deploy started nothing: the tick judged what was due from the previous school's job
history (the sandbox's nightly sync had already run that day), and the wipe of D50 ran only inside a
job. Fixed the same morning: the school check now runs before the due check as well (`claimTick` in
`lib/bromcom/jobs.ts`), so a switch clears the history and the full sync is due at that very tick; a
test covers it. The next tick, at 09:14 UTC, cleared the sandbox data and the full sync finished in
64 seconds with every entity successful and no scope errors: 638 students, 151 staff, 19 year groups,
33 tutor groups, 22 departments, 37 subjects, 404 classes from 476 raw class rows, 21,135 lessons,
15,667 attendance marks from 23,968 attendance rows, 10 grade sets with 56 grades, 895 assessment
comments but no marksheets, templates or results, 10 behaviour event records, no detentions, one
staff absence and one cover. People and timetable data are complete; cover, behaviour and assessment
data are thin, which says how BGA uses Bromcom rather than anything about the sync. The hourly probe
service `bromcom-diag` was removed, its job done. Open with the school: where grades are recorded
(no marksheets or results through the API, although 895 assessment comments exist), which year
groups count as Primary and Secondary (names are "Grade N", "F1", "F2", "Grade 0"), whether BGA
records cover and behaviour in Bromcom at all, the lawful-basis setting of D51b, the heads of
department, and the privacy contact. The secrets pasted into chat during setup (Bromcom app secret,
Anthropic key, Google client secret) are to be rotated now that the setup works.

**D54. A signed-in user with no role gets a fixed message (3 Dec 2026).** On the first real sign-in
a bga.ge account that was neither in `ADMIN_EMAILS` nor linked to a staff record with classes asked
for the number of students and the model, given an empty scope, explained a count of 0 and advised
asking "the Bromcom administrator". Now a turn from a user with no role at all (no stored role, no
classes or tutor group derived from the data) answers with one fixed sentence, English or Georgian
by the script of the question, is logged in the audit log as `no_role` at no cost, and never reaches
the model. A linked teacher without classes is not caught by this: their scope is their own record,
and an answer explaining that is right.


**D55. On-demand refresh, and an as-of time on every answer (4 Dec 2026).** On the first day with a
real user, the assistant was asked for a student's behaviour report, found nothing and said so, then
said so again after "check again"; a phone confiscation entered in Bromcom that morning appeared
only when the user insisted it was there. The copy had been taken by the 2-hourly behaviour job at
11:04 Tbilisi, the questions came between that run and the next one at 13:01, and nothing said how
old the copy was: the header's "Data updated" shows the latest run of any job (attendance runs every
30 minutes), and the model, told only to say "there is no data" when a tool returns no rows,
presented the copy as Bromcom itself. Three changes. (1) Before a lookup that reaches into the last
7 days (or has no date range, as the marks tools do), the area it reads is refreshed when its copy
is older than 5 minutes: the area's ordinary job is run at once under the same one-job-at-a-time
lock, with "Refreshing behaviour from Bromcom" as the status line (`lib/bromcom/refresh.ts`,
`lib/ai/freshness.ts`). Older date ranges use the copy as it is; a copy that was never taken is
fetched whatever the range. (2) A new tool, `refresh_data`, fetches an area again unless the copy is
under a minute old; the rules tell the model to call it before saying that something is absent,
when the user says Bromcom has data it did not show, or when asked to check again, and then to run
the lookup again. (3) Every data result carries `how.data_as_of` per area, the system prompt says
when each copy was taken, and the "How I got this" block ends with a line such as "Data as of:
behaviour 4 Dec, 13:05 (refreshed now)". The rules forbid "does not exist in Bromcom" in favour of
"the data, as of that time, has no record of it". A refresh that fails, or finds another job
running, leaves the copy as it was and says so in that line. Cost: at most one extra sync per area
per 5 minutes across all users, a few seconds for behaviour and cover and up to a minute for
attendance, during which the user sees the status line; parallel tool calls in one turn share one
refresh. The chat route passes Bromcom access into the turn; tests pass none, or a fake Bromcom.
The second event the user expected was a test entry saved against "Test Student", so that part of
the answer was right. The header's "Data updated" is unchanged; the per-answer line is the one to
trust.

**D56. Behaviour categories come from Bromcom's own list (4 Dec 2026).** Every BGA behaviour event
came out "neutral". The mapping read the category from the event type's name, which on the sandbox
was "Positive" or "Negative"; BGA's two event types are "Primary" (F1 to Grade 5) and "Secondary"
(Grades 6 to 12), a school phase. A probe against BGA's school (catalogue data only, no student
rows; the probe service was removed afterwards) found `BehaviourEventCategories`, one row per event
with Positive, Negative or Neutral and a date range, and `BehaviourEventGroups` (Rewards, House
points, Certificates, Classroom behaviour, Punctuality, Homework, Uniform, phones and items, Serious
incidents, Behaviour reports, Primary behaviour levels, Academic comments), and that each record's
`adjustment` carries signed points (+1 for medals, house points and tokens, -1 to -3 for sanctions),
which match Bromcom's own totals of 6 positive and 13 negative events. Both endpoints are now synced
with the behaviour group (migration 0007); the category is Bromcom's where there is one, else the
sign of the points, else the old name rule, else neutral. The fixture school now has BGA-like type
names, a category row for one event and signed points for the other, so both paths are tested. The
group names are stored for later use, such as naming event types in plain words, but not shown yet.
The categories appear in the app after the next behaviour sync, which the on-demand refresh of D55
brings forward to the next behaviour question.

**D57. A dashboard shell and a visual overhaul (5 Dec 2026).** The user asked for a UI that is more
comfortable to use and looks like a professional dashboard. The app now has a shell: a navy sidebar
with the navigation (Assistant, Overview, Sync status for admins), the recent chats grouped by day with
New chat, and the signed-in user with Sign out; a top bar on every page with a "Data as of" menu (one
line per data area with a freshness dot, reloaded every minute and after each answer, from the new
`GET /api/freshness`) and, for admins, the View-as control; and the page beside it. On small screens
the sidebar is a drawer. The open chat lives in the URL (`/?chat=<id>`) so the sidebar, reloads and the
back button agree; `/?q=<question>` prefills the box. The chat shows its steps while it works (the
status lines as chips, then a count behind a toggle), has a Stop button (the server still finishes and
saves the turn; the stream only tolerates a reader that has gone), Copy answer, tables with a filter
box and CSV download, charts with a Table view and a value label at the end of each line only, and a
"How I got this" footer that leads with the as-of chips from D55. A new Overview page gives headline
tiles, two charts and two attention lists; everything goes through `lib/data` with the user's scope,
and each tile links to the question that gives the detail, so the dashboard and the assistant cannot
disagree. The Sync status and login pages use the same language. Design choices: system font stack,
light theme only, tokens in `app/globals.css` (Tailwind 4 `@theme`), inline SVG icons in
`lib/ui/icons.tsx`, no new dependencies. Chart colours (`#2f5597`, `#f47230`, `#00b894`, `#f2a600`)
were picked with the dataviz palette checks: lightness, chroma, adjacent colour-vision separation and
the normal-vision floor pass on white; the lighter slots are under 3:1 contrast, which the Table view
covers. Not done: dark mode; a live preview of the pending state in screenshots (needs the model); the
signed-in layout computes the user's scope once per request (`lib/ui/shell/session.ts`) and shares it
with the page.

**D58. A period for every chat, and past school years loaded once (6 Dec 2026).** The user asked
for an option in every new chat to pick a period of time: specific weeks, a specific range, or a
whole academic year, starting from 2022. Each chat now has a period, chosen with a pill under the
question box: one week (Monday to Sunday), a date range, or a school year (1 September to 31 August)
from 2022/23 to the current one, which is the default. The period goes with every question, is
checked on the server (`lib/ai/period.ts`: between 1 Sept 2022 and the end of the current school
year, weeks start on a Monday, years on 1 September), is stored on the chat and on each turn
(migration 0008) and reaches the model as "Selected period" with its dates. The rule given to the
model: use these dates for every lookup unless the question names its own dates or period, then the
question wins; a month, term or week named without a year means the one inside the selected period;
say which dates were used. Changing the period mid-chat updates the chat and shows a divider before
the next question; replayed history notes an earlier turn's period when it differs. Before building
it, a probe against BGA's Bromcom (row counts only, no student data; the probe service is idle and
will be removed) checked what the API holds for past years: nothing before September 2025; for
2025/26 only the AM and PM registration marks (about 500 students, two a day); from September 2026
lesson marks, the timetable, cover, behaviour and results; classes for the current year only. So the
picker offers every year from 2022/23 as asked, and the app also measures what its copy holds
(`lib/data/coverage.ts`: first and last date per area, cached for a minute, served by
`GET /api/coverage`) and tells both the picker, which marks years and weeks without data, and the
model, whose system prompt carries a "data in the copy" line with the rule to say plainly that there
is no data for those dates rather than report zeros, and not to refresh for them (a refresh covers
recent days only). Past years are loaded once from Bromcom by `history-YYYY-YY` jobs (`Attendances`
and `StaffCovers` for that year, in full mode with an explicit window, so the delete step stays
inside the year; one job per tick after the regular jobs, never beside the nightly full sync and not
in its window; a failed run is tried again next tick), listed on the admin Sync status page under
Past school years with a Load past years now button. An empty year costs one API call and documents
the gap. Alternatives considered: hiding years without data (rejected: the user asked for 2022
onwards, and the data may arrive if BGA imports its history, when the jobs can be re-run); several
weeks in one pick (not asked for; a date range covers it); a period on the question instead of the
chat (rejected: follow-ups would lose it).

**D59. AM/PM registration marks as a second attendance level (6 Dec 2026).** Bromcom's
`Attendances` rows carry both lesson marks (period names) and the AM and PM registration marks
(`calendarName` AM or PM). Only lesson marks were kept, so 2025/26 would have been empty. A new table
`school.session_marks` (one row per student, day and session, with the same present, late, absent
and other mapping from Bromcom's mark flags) is built from the AM/PM rows, has a scoped view for
`run_query`, and `get_attendance` takes `level: "session"` with grouping by student, year group,
tutor group, section, week, day, session or total, plus late students by count of late sessions.
Rules for the model: lesson marks are the default; use session marks only for dates that session
marks alone cover (2025/26) or when asked about registration; never add or compare the two levels as
if they were one. Scope: session marks follow the student alone (tutees, section, whole school); a
subject teacher sees none, because their access is to their classes' lessons, not to a student's
day. Year group and tutor group are the student's current ones, as Bromcom gives no history of them.
Known limits: "present" on an AM/PM mark means present at registration, not in every lesson, and the
Overview tiles still use lesson marks only.

**D60. Register completeness: the gap is in Bromcom itself (7 Dec 2026).** Asked what to improve
next, the first recommendation was to find out why attendance looked thin this school year, since
every attendance answer depends on it; the user said go. A probe against BGA's Bromcom (counts
only, no student data) compared three sources: the `Attendances` rows the app syncs,
`StudentAttendanceByWeek`, and Bromcom's own `AttendanceSessions` totals. All three agree, so the
gap is in Bromcom, not in the sync or the API. Bromcom's own count for 2026/27 up to the probe:
62,478 possible AM/PM sessions, of which 8,509 have a mark (7,598 present, 199 authorised and 712
unauthorised absence) and 53,969 (86.4%) have none. For 2025/26: 173,902 possible, 173,187 marked,
715 (0.4%) without a mark. Lesson registers this year: none in September (about 1,450 lessons a
week), 273 of 1,448 and 539 of 1,143 in the two October weeks before half term, and 3 to 58 a week
since (of 1,100 to 1,400). Staff taking any register: none in September, 48 and 51 in the October
weeks, 2 to 13 a week since. AM/PM marks: about 5,000 a week last year for about 500 students; this
year 2,360 and 4,710 in the October weeks, then 28 to 673 a week. So registers have mostly not been
taken in Bromcom since the October half term (or are taken somewhere else), and any attendance
figure for this year covers only the few marked lessons and sessions.

What the app now does (`lib/data/registers.ts`): it counts, per week and for any period, the
timetabled lessons of classes with students that have any mark, and the AM/PM marks against two per
on-roll student per school day. The admin Sync status page has a **Registers in Bromcom** card (the
weekly counts, newest first, with Bromcom's own totals for this year and last, and a warning when
most are missing). On the Overview, the attendance tile says what share of this week's lessons have
a register instead of a trend, and the weekly chart says how many of the year's lessons have one.
In the chat, when fewer than 90% of the lessons or sessions the user can see in the chat's period
have a mark, the model gets a line with the counts and the rule to say how complete the registers
are in any attendance answer and never to present the figures as everyone's attendance; a lesson
without a register is not an absence. The counts follow the user's scope like every other figure.
Whether staff should take registers in Bromcom is BGA's decision; the app only reports it.
Alternatives considered: hiding attendance until registers are complete (rejected: the marked
lessons are real data, and leaders may want them); counting an unmarked lesson as an absence
(rejected: it would be wrong).

**D61. A Users page for admins (7 Dec 2026).** The pilot needs leadership roles (principal, senior
leadership, heads of section and of department), and until now they could only be set in the
database. The new admin page **Users** (`/admin/users`, in the sidebar for admins) lists everyone in
the app with their Bromcom staff record, roles, last sign-in and status, filtered by everyone,
leadership roles, not linked to Bromcom, and no access. An admin can add a person by email before
their first sign-in, so a role is ready when they arrive (the address must pass the sign-in rule,
and the staff record with the same email is linked at once); give or take away leadership roles,
with year groups for a head of section and departments or subjects for a head of department (only
ids that exist are kept, and each needs at least one); link a staff record by hand when the emails
differ (current staff only, one person per record); turn a person's access off or back on; and open
the app as that person sees it (the View as of the Assistant). Teacher and tutor still come from
Bromcom alone, and admin from `ADMIN_EMAILS` alone: nobody can make an admin from the page, an admin
named in `ADMIN_EMAILS` cannot be turned off from it, and nobody can turn off their own access.
Turning access off sets `blocked_at` and `blocked_by` on the user (migration 0009). Every request
reads the user again, so data access stops at once; the sign-in session ends within five minutes,
and signing in again does not turn access back on. Every change goes to the new table
`admin_changes` (when, which admin, whose access, what, with the old and new scope when a scope
changes) and is listed on the page and on each person's page. Each server action checks admin
again. Alternatives considered: giving admin from the page (rejected: one admin could then lock out
the others; Railway stays the one place); deleting users (rejected: their chats and the audit log
refer to them, and turning access off does the job); editing teacher or tutor (rejected: Bromcom is
the source, and the next sync would undo it).

**D62. SEN register, street-level addresses, age, gender and house (7 Dec 2026).** A leader asked
the Assistant to rank the areas and streets students live in, and it could not: the copy had no
addresses. The user then asked to add SEN, addresses and other student details, and decided on
7 Dec 2026 how much of each to keep. This changes spec sections 4 and 8 (and D24) for these fields:
- **SEN**: the register, from Bromcom's `SENStudents` and `SENStudentNeeds`: each provision (for
  example SEN Support) with its category, the broad area of need, and the need types with their
  priority and dates (tables `school.student_sen` and `school.student_sen_needs`). It is seen like
  other student data: teachers for the students they teach, tutors for their tutees, heads for their
  area, leadership for everyone. Bromcom's need notes are free text and are never stored, nor are
  the SEN fields of `StudentFlatView`. A live check on 7 Dec (counts only) found 46 current
  students with a provision (two kinds), four broad areas of need, and 60 needs of seven types, 47
  of them with a note. `SENStudentNeeds` returns a row for every student; only rows with a need type
  are kept as needs.
- **Addresses**: street level only, and only with whole-school access (principal, senior leadership,
  admins). From the main address in `StudentFlatView`, `privacy.ts` keeps the town, locality,
  street and building fields with any number removed, and a street name taken from the first
  address line, without the house and flat numbers or words such as flat, floor and entrance. This
  happens before anything is stored; the full address, the first line itself and the postcode are
  never stored. A building or area name is kept in `school.student_addresses` only when at least 3
  students share it, so it cannot point at one family's building. If the first line has no part
  that looks like a street, no street name is kept. BGA uses Bromcom's fields in its own way (the
  check found 5 values in street, which look like districts, 42 in building, and the street, house
  and flat together in the first line), so the model is told to look at the values before grouping.
  After the first load on 7 Dec (checked again on 8 Dec, counts only): every address value is in
  Latin script; street holds 5 districts (the largest with 270 of 377 students); building keeps 21
  area names that 3 or more students share (the largest with 84); and 362 students have a street
  name, spread over about 264 streets written 291 ways, with at most 7 students on one street. As
  street names are typed by hand, the model is also told to count obvious spelling variants
  together and say so.
- **Age**: year and month of birth ("2013-04"), never the day. The students view adds `age_years`,
  which can read one year high during the birth month itself.
- **Gender and house** were already in the copy and are now on `school.students` (house from
  `StudentFlatView`; 304 of 632 current students have one).

All of it reaches the model through `run_query` (views `students`, `student_sen`,
`student_sen_needs`, `student_addresses`; migration 0010). The rules tell the model to use SEN only
when the question is about SEN or support, never in report or parent comments unless asked, and
never to diagnose; to say that addresses are for school leaders when someone else asks; and to look
at the address values before grouping. View as a teacher gets the teacher's access, so no addresses.
The login page's privacy note says what is kept. Medical conditions, ethnicity, nationality,
religion and contacts stay out. Alternatives considered: full addresses (rejected by the user:
street level answers where students live); SEN for leadership only (the user chose normal student
access); the full date of birth for exact ages (rejected: year and month answer age questions
without keeping the date); a dedicated SEN tool (not needed yet: `run_query` covers counts, lists
and cross-checks with attendance, and keeps the scope in the database).

**D63. A chat as a PDF to share (8 Dec 2026).** The user asked for a way to download a chat as a PDF
so it can be shared with others. An open chat with at least one saved answer now has **Download
PDF** in the Assistant's top bar (`GET /api/chats/<id>/pdf`). The server builds the file from the
saved chat with pdfmake (`lib/pdf/`): A4, the school's name and the chat's title, the period with its
dates (so a reader who never saw the picker knows which dates the answers cover), how many questions
and when they were asked, and who exported it and when (Tbilisi time). Then every question with its
time; the answer, drawn like the app draws it (headings, lists, tables, quotes and code; links as
text only; raw HTML as text); the result tables, up to 500 rows each with a note when there were
more; charts as vector graphics in the app's series colours, with a legend for two or more series,
the value at the end of each line and the values in a table under the chart (up to 40 points, as a
printed chart has no tooltip); the period above a question when it changed; and the "Data as of" and
"How I got this" lines. A line chart whose values sit in a narrow band (attendance between 88% and
95%) does not start at zero, so the trend shows; bars always do. Every page says "Confidential: BGA
school data. Share only with staff who need it." with the page number, from page 2 a header repeats
the title, and each question is a bookmark. A question is never left alone at the bottom of a page,
and a table's header row repeats on every page.
- Only the chat's owner can download it, as with opening it (anyone else gets 404).
- Every download is written to `audit_log` with outcome `exported` (who, which chat, when, how long),
  so it is on record who took school data out of the app as a file. Downloads do not count towards
  the hourly question limit; they have their own limit of 30 an hour per user, as each one is
  rendered on the server.
- The file is made from the stored chat, not asked again, so it shows what the user saw with the
  same as-of times. The button waits while an answer is being written.
- Fonts are in `assets/fonts` (Noto Sans and Noto Sans Georgian under the SIL Open Font License,
  DejaVu Sans for symbols under its own free licence; the licence files are next to them) and are
  read once into memory; pdfmake is told never to fetch a URL or read a file while rendering. Text is
  split into runs by font, so Georgian and symbols such as arrows print; common emoji become plain
  symbols (a green tick becomes ✓) and a character no font has is left out rather than drawn as a box.
- The file is named `bga-chat-<title>-<date>.pdf` in plain Latin letters (Georgian transliterated as
  in name search), because some browsers, systems and mail programs turn other characters into
  "download" or junk.
- New libraries, all MIT: pdfmake (with pdfkit) for the PDF, fontkit to check which font has a
  character, and unified with remark-parse (already used by the chat's markdown) to read the answer.
  No new service: a 21-page test chat with a 500-row table renders in about 1.5 s.

Alternatives considered: the browser's Print to PDF (rejected: the sidebar and buttons print, page
breaks cut tables and charts, and nothing is recorded); a headless browser on the server (rejected:
a much larger image and slower to start, a change of stack); making the PDF in the browser (rejected:
it could not be recorded on the server, and every user would download the fonts); a link to the chat
in the app (not now: it only works for signed-in staff and needs its own design for who may open
which chat; a PDF can go to anyone the user chooses, which is why every page says it is
confidential).


**D64. Reports with a fixed layout, from a page and from the chat (13 Dec 2026).** The user asked
for PDF reports that are not a chat, and for the assistant to hand over a PDF when asked. Two reports
to start with, both A4 in the same fonts, colours and tables as the chat export (`lib/reports/`):
- **Student brief**: one student on about one page for a parent meeting or a pastoral review, for a
  period (this school year so far by default). Headline tiles (lesson attendance, lessons missed,
  lates, behaviour events), "Points to note" (the school's rules that fired: a class at or near the
  30% absence limit, 3 or more lates, 3 or more negative events, a U grade), attendance by class
  with the lowest first, the AM/PM registration figure for readers who see the student's daily
  record, attendance by week as a line when there are 3 or more weeks, marks by subject (up to 16)
  and the latest 5 behaviour events. The SEN register is left out on purpose: a brief is printed and
  handed round, and SEN stays in the app (D62).
- **Weekly attendance report**: one week, Monday to Sunday, against the week before, for everything
  the reader may see: by year group for whole-school access, by class for everyone else. Tiles,
  attendance by day, the group table with the change in percentage points, students absent from 3 or
  more lessons, students late 2 or more times, students over the 30% limit since 1 September, and
  lessons without a register by teacher. Lesson marks only. A week that is still running stops at
  today and says so.
- Both say when registers are thin (D60) in a boxed note, name who prepared the file and when, give
  the "Data as of" times, and carry the confidentiality line and page numbers on every page.
- **Where**: a **Reports** page in the sidebar for everyone (search a student by name, choose the
  period or the week, download), and the assistant's new `create_report` tool. Asked for "a PDF
  brief for Nino" or "last week's attendance report as a PDF", the assistant puts a card with a
  **Download PDF** button under its answer. For any other PDF it points to **Download PDF** in the
  top bar, which saves the chat (D63).
- **The file is made when the button is pressed**, not when the assistant answers: a report is
  described by a small spec in the link (`/api/reports/pdf?kind=...`), checked again on the server,
  and built with the scope of the person downloading. So a card in an old chat gives today's data, a
  link passed to a colleague gives only what that colleague may see, and the model never handles the
  file. A student outside the reader's access is refused with 403 and the attempt is logged.
- Every number goes through `lib/data` with the reader's scope, so a report and the assistant always
  agree. Downloads are written to `audit_log` (outcome `exported`, with the report's title) and share
  the limit of 30 PDFs an hour with chat exports; they are not questions and cost no tokens.
- No new library and no migration.

Not built yet, and asked for next: saved and scheduled reports sent by email (needs a mail service
and a decision on who may receive school data by email), and Excel download of tables.

**D65. The attendance report covers any period, and past years use the AM/PM registration (13 Dec
2026).** On the live Reports page the user found only the weeks of this school year and no way to
pick a previous year or a semester.

- **One attendance report, any period.** `weekly_attendance` became `attendance` with `from` and
  `to`: a week, a semester, a school year or any dates, up to 366 days, from the first school year
  the app knows to the end of the current one. A named period keeps its full dates in the link, also
  when it is still running, so it keeps its name; the figures stop at today and the file says so.
  Old links (`kind=weekly_attendance&week=`) still work and mean the same week.
- **What changes with the length.** A week keeps the old layout: by day, against the week before,
  absent from 3 or more lessons, late 2 or more times, the 30% limit since 1 September. A longer
  period shows attendance by week, no comparison, every student with an absence (most missed first,
  capped), late 3 or more times, and the 30% limit over the period itself.
- **Lesson marks first, AM/PM registration where there are none.** BGA took lesson registers only
  from autumn 2026; 2025/26 has the AM/PM registration only, and there is nothing before September
  2025. If the period has no lesson marks the reader may see, and the reader may see registration
  marks (tutors, heads of section, leadership), the report is built from the registration, and
  says so in the title block, in a boxed note and in the audit log. The two kinds of mark are still
  never added together (D59): a report is one or the other. A subject teacher gets an empty report
  for such a period, not other people's data. The student brief does the same with its tiles.
- **Semesters are assumed** to run 1 September to 31 December and 1 January to 30 June
  (`semesters()` in `lib/reports/spec.ts`). To be confirmed with the school; one place to change.
- **Pickers.** The Reports page lists school years, semesters and weeks from the first year with
  attendance data in the copy (`dataCoverage`), newest first, and says under the picker when the
  chosen period will come from the registration.
- **Found on the way:** `/api/coverage` (used by the period picker in the chat) returned 404 on the
  live app. The route was never in git because `.gitignore` had `coverage`, which also matched
  `app/api/coverage`. The rule is now `/coverage` and the route is committed.
- No migration.

**D66. The Reports page offers the same school years as the chat (13 Dec 2026).** After D65 the
pickers listed years only from the first one with attendance data in the copy, so 2025/26 was the
oldest. The user pointed out that the chat's period picker goes back to 2022/23 and asked for the
same on the Reports page.

- The year, semester and week lists and the custom dates now start at 2022/23, the same first year
  as the chat (`FIRST_SCHOOL_YEAR`), built by `reportPeriods` in `lib/reports/periods.ts`. Weeks are
  listed one school year at a time, as in the chat. The server already accepted these dates.
- A period the copy has no attendance marks for is still offered, marked "(no data in the copy)",
  with a line under the picker giving the dates the copy does have. This is the choice D58 made for
  the chat: the user asked for 2022 onwards, and the years may fill if BGA's history reaches Bromcom.
- A report for such a period is made, and says in a boxed note that the copy has no attendance marks
  for it and which dates it has, so an empty page is not read as "nobody was absent" or "I may not
  see this". The same note appears for a period after the copy's last mark (a sync that fell behind).
- Why those years are empty at BGA: the past-year loads of 6 Dec 2026 got 0 attendance rows from
  Bromcom for 2022/23, 2023/24 and 2024/25, and 173,187 for 2025/26. Not checked: whether older
  years sit in another Bromcom feed (`RegistrationArchiveDataReport`, `AttendancesRaw`), which the
  app does not read.
- No migration.

