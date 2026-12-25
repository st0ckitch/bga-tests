# BGA entrance tests

Digital platform for the school's entrance and scholarship tests (primary II–V, secondary 6–10 and DP).

## Run

```bash
cd ~/Desktop/bga-entrance-tests
npm start
```

Open http://localhost:4310

- **Students** → `/student.html` — sign in with the personal access code from their teacher, see only the tests assigned to them, take each once (timed, autosaving).
- **Teachers** → `/teacher.html` — default password `bga-admin` (change it in Settings).

## What the teacher portal does

- **Students** — add each applicant, get their personal access code, and tick which tests they can see. Regenerate codes, delete attempts to allow a retake.

- **Results** — every finished test by student, with what still needs a teacher's mark; CSV export.
- **Dashboard** — every attempt with status, score, score-distribution chart, review queue.
- **Attempt review** — per-question view of the student's answer, the key/criteria, the AI's mark
  and feedback; override any score, add feedback, mark the attempt reviewed.
- **Tests** — all 47 imported tests. Edit prompts, points, question type, **assign the correct
  choice** for multiple-choice, set the expected answer for short answers, and write **AI marking
  criteria** per question plus **AI rules** per test (and global rules in Settings).
- **Settings** — AI model, optional Anthropic API key, global marking rules, teacher password.

## How marking works

1. Multiple-choice, tick-box and exact short answers are marked instantly against the key
   (target answer + every "accept" alternative; "do not accept" answers score 0).
2. Everything else (essays, workings, near-miss short answers) is queued for the AI checker,
   which is given the official mark scheme for the question (target / accept / do not accept,
   exact-wording flag, verbatim guidance, rubric) and told it is authoritative. It returns a
   score (whole marks for Cambridge/IB papers), a per-strand breakdown for rubric tasks, and
   feedback with a confidence level.
3. The teacher reviews and can override every mark; teacher marks are never overwritten.
   "Re-run AI" is available per attempt.

**Always marked by a teacher (never by the AI):**

- **Georgian tests** - the whole test. Multiple-choice answers are pre-marked against the key
  as a starting point; every written answer waits for the teacher, and the attempt stays
  "Needs marking" until a teacher marks it as reviewed.
- **Writing in any subject** - every open-response question and every rubric-marked task.

Until those answers have a mark, the score is shown as "so far" and pass/fail is withheld.
The **Results** page lists every finished test by student (filter by grade, subject and
marking state, download as CSV).

## Email notifications

When a student finishes a test (or their time runs out), the people listed under
**Settings -> Email notifications** get an email with the student, test, automatic score, how
many answers need a teacher's mark, and a link to the result. Defaults:
`artyom.ananov@bga.ge`, `ani.tsartsidze@bga.ge`. The outcome is shown on each attempt, with a
"Send again" button; Settings has "Send a test email".

The server needs one way to send mail - set **one** of these in Railway -> Variables:

| Option | Variables |
|---|---|
| Google Apps Script (free, sends from a school Google account, no DNS changes) | `NOTIFY_WEBHOOK_URL`, `NOTIFY_WEBHOOK_SECRET` |
| [Resend](https://resend.com) (needs the sending domain verified) | `RESEND_API_KEY`, `MAIL_FROM` (e.g. `BGA tests <tests@bga.ge>`) |
| SMTP (Railway only allows outbound SMTP on the Pro plan) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` |

Apps Script: at https://script.google.com create a project with the code below, set your own
secret, then **Deploy -> New deployment -> Web app** (execute as *Me*, access *Anyone*) and
put the web-app URL in `NOTIFY_WEBHOOK_URL` and the same secret in `NOTIFY_WEBHOOK_SECRET`.

```js
function doPost(e) {
  var m = JSON.parse(e.postData.contents);
  if (m.secret !== 'CHANGE-ME') return ContentService.createTextOutput('forbidden');
  MailApp.sendEmail({ to: m.to, subject: m.subject, body: m.text, htmlBody: m.html, name: 'BGA entrance tests' });
  return ContentService.createTextOutput('ok');
}
```

Links in the emails use the Railway domain automatically; set `PUBLIC_URL` to override it.

Official mark schemes are entered verbatim and the answer key is **locked**: changes wait for
an approver (approver password, set with `APPROVER_PASSWORD` or once in Settings). See
[docs/ANSWER-KEYS.md](docs/ANSWER-KEYS.md) for the format and `node tools/check-keys.js` to
validate every key (totals, numbering, choices, rubrics). Tests with a higher `revision` in the
repo replace the copy on the Railway volume at the next deploy (the old copy is backed up).

The AI checker uses the Anthropic API when a key is set (Settings → Anthropic API key, or the
`ANTHROPIC_API_KEY` env var) — get a key at https://console.anthropic.com. Without a key it
tries the `claude` CLI if one is installed and logged in (`npm i -g @anthropic-ai/claude-code`).
If neither is available, attempts are simply flagged **Needs review** and the teacher marks
those answers manually in the portal — everything else still auto-marks.

## Data

Everything is plain JSON on disk — no database needed:

- `data/tests/*.json` — the tests (editable in the portal)
- `data/attempts/*.json` — student attempts, answers, grades
- `data/settings.json` — password, model, rules
- `public/assets/<test>/…` — figures extracted from the original papers

## Hosting on Railway

The repo is deploy-ready. In the Railway dashboard:

1. **New Project → Deploy from GitHub repo** → pick `st0ckitch/bga-tests`.
2. Open the service → **Variables** and add:
   - `DATA_DIR` = `/data` — where all state (tests, students, attempts, settings) lives
   - `TEACHER_PASSWORD` = a strong password of your choice (overrides the stored one)
   - `ANTHROPIC_API_KEY` = `sk-ant-…` *(optional — turns on AI marking; there is no Claude CLI in the cloud)*
3. Service → **Settings → Volumes → Add volume**, mount path `/data`.
   Without the volume, student data is wiped on every redeploy — do not skip this.
4. Service → **Settings → Networking → Generate Domain** — that URL is the live platform.

On the first boot with an empty volume the app seeds all 47 tests into it automatically;
after that the volume copy is the single source of truth (teacher edits, students,
attempts, settings all live there and survive redeploys). Redeploying code never
touches the volume.

Local runs are unchanged: without `DATA_DIR` the app uses the repo's `data/` folder.

## Re-importing tests

Tests were parsed from the original .docx/.pdf papers by an AI pipeline. To re-import:

```bash
node tools/import.js <parsedDir> <extractedDir>
```
