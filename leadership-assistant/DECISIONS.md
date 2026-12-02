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
