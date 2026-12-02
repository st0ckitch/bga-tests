# BGA Leadership Assistant

Web chat app where BGA staff ask questions in plain language and get answers, tables and reports from
Bromcom data. Bromcom is synced into Postgres; the AI queries Postgres, never Bromcom directly.

Stack: Next.js 16 (App Router, TypeScript), Tailwind 4, Postgres + Drizzle, Auth.js (Google, @bga.ge only),
Claude API (phase 3), hosted on Railway (app + Postgres). Assumptions are listed in [DECISIONS.md](DECISIONS.md).

## Build status

| Phase | Status |
| --- | --- |
| 1. Foundation: repo, database, Google login, Bromcom client, people and structure sync | **Built - waiting for review** |
| 2. Core data: timetable, attendance, assessment, behaviour sync + data layer | Not started |
| 3. Chat | Not started |
| 4. Reports and daily use | Not started |
| 5. BGA pilot | Not started |

## Layout

```
app/            pages and API routes (login, home, admin/sync, api/auth, api/cron/sync)
lib/bromcom/    API client (GET only), config, entity registry (one file per group), sync runner
lib/auth/       Google sign-in, @bga.ge rule, user matching and roles
lib/data/       data access layer for the AI tools (phase 2)
lib/ai/         system prompt and tools (phase 3)
db/             Drizzle schema and SQL migrations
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
   Add your own email to `ADMIN_EMAILS` to get the admin role.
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

What the tests cover in phase 1:
- The Bromcom client sends only GET, and no write method exists in `lib/bromcom` (section 8 rule).
- Paging (`{page:N} {pagesize:Y}`, last page detection), filters, retries with backoff on 429/5xx,
  30 s timeout, call logging without the secret, config errors.
- Sync: upsert by Bromcom ID, `synced_at`, `sync_runs` row counts and columns, deletion of rows
  Bromcom no longer returns, the safety guard on large drops, failure handling.
- Login: only verified `@bga.ge` Workspace accounts are accepted; look-alike domains, subdomains,
  unverified and consumer accounts are refused. Staff matching by email, admin bootstrap, access
  removal when a staff member disappears from Bromcom.

## Sync

| Group | Entities | Schedule |
| --- | --- | --- |
| people | Students, StudentFlatView, StudentCurrentClass, Staff, StaffFlatView, YearGroups, Classes, SubjectClasses, Subjects, Departments, DepartmentTeachers, CollectionExecutives, Users, UserRoles | Nightly 03:00 Tbilisi (`vercel.json`) |

- Each entity has a raw table `bromcom_<entity>` (Bromcom ID as primary key, full row as jsonb,
  `synced_at`), and every run writes a `sync_runs` row with row counts, the detected key and the
  real column list. Every API call goes to `bromcom_call_log` (endpoint, filter, rows, duration).
- The header shows "Data updated: [time]" from the last successful run.
- Manual runs: `npm run sync -- people`, `npm run sync -- Students`, the **Run people sync now**
  button on the sync status page, or
  ```bash
  curl -H "Authorization: Bearer $CRON_SECRET" "https://<domain>/api/cron/sync?group=people"
  ```

## Deploy (Railway)

The app and its database run in the Railway project `bga-assistant` (EU region): service
`assistant` (this folder) and `Postgres`. See DECISIONS.md D20-D21.

- Pushing to the deployed branch redeploys the app. Migrations run automatically before each release
  (`npm run db:migrate` as the pre-deploy command).
- `DATABASE_URL` is a reference to the Postgres service (`${{Postgres.DATABASE_URL}}`), so it uses the
  private network. `AUTH_SECRET` and `CRON_SECRET` are set in Railway.
- Still to add in the `assistant` service variables: `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`,
  `ADMIN_EMAILS`, and the `BROMCOM_*` values (path, header names, app ID and secret).
- Google OAuth redirect URI for the Railway domain:
  `https://<railway-domain>/api/auth/callback/google`.

Switching from the sandbox to BGA (phase 5) is only `BROMCOM_SCHOOL_ID=17579` plus the BGA-granted app secret.
