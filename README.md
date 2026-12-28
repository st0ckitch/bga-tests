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
2. Other answers (workings, near-miss short answers, short explanations) go to Claude, which is
   given the official mark scheme for the question (target / accept / do not accept,
   exact-wording flag, verbatim guidance, rubric) and told it is authoritative. It returns a
   score (whole marks for Cambridge/IB papers) and feedback with a confidence level.
3. **Writing is never marked by Claude.** Essays, stories, articles and extended analysis wait
   for a teacher, and the attempt stays "Needs review" until they are marked. The rule is
   `isTeacherMarked` in `lib/grader.js`: open questions with a rubric or worth 10+ points, plus
   the `WRITING` list there. `teacherMarked: true | false` on a question overrides it.
4. Claude then writes an overview of the whole test (summary, topics, strengths, gaps) from the
   marks. Writing and the student's name are not sent with it.
5. The teacher reviews and can override every mark; teacher marks are never overwritten.
   "Check all again" is available per attempt.

Official mark schemes are entered verbatim and the answer key is **locked**: changes wait for
an approver (approver password, set with `APPROVER_PASSWORD` or once in Settings). See
[docs/ANSWER-KEYS.md](docs/ANSWER-KEYS.md) for the format and `node tools/check-keys.js` to
validate every key (totals, numbering, choices, rubrics). Tests with a higher `revision` in the
repo replace the copy on the Railway volume at the next deploy (the old copy is backed up).

The checker uses the Anthropic API when a key is set (Settings → Anthropic API key, or the
`ANTHROPIC_API_KEY` env var) — get a key at https://console.anthropic.com. Without a key it
tries the `claude` CLI if one is installed and logged in (`npm i -g @anthropic-ai/claude-code`).
If neither is available, attempts are simply flagged **Needs review** and the teacher marks
those answers manually in the portal — everything else still auto-marks.

## Email notifications

When a test is submitted, the admissions team (listed at the top of `lib/notify.js`) gets an email,
and each teacher of that subject gets their own, in their language, with their password. The app posts
the message to `NOTIFY_WEBHOOK_URL`, the n8n workflow "BGA test submitted email", which sends it
through Gmail (only to @bga.ge addresses). Without the variable no emails are sent.
Keep the URL private: anyone who has it can send mail to staff.

## Subject teachers

`STAFF_ACCOUNTS` (a JSON list, see `lib/staff.js`) gives a teacher a password that opens only the
submitted tests of one subject, for marking. Students, test editing, deleting and settings stay with
the main teacher password. Passwords live only in that variable: never commit them.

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
