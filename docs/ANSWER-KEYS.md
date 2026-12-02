# Answer keys, mark schemes and the approval lock

This is the format every test JSON in `data/tests/` follows once its official
mark scheme has been entered. The goal: **marking must follow the official mark
scheme exactly** (same numbering, same marks, same total, every acceptable
answer, every "do not accept"), and nobody can change a key without approval.

## Test-level fields

| Field | Meaning |
|---|---|
| `revision` | Integer. Bump it whenever the repo copy of a test changes; on boot the server replaces an older copy on the data volume (the old copy is backed up to `DATA_DIR/tests-backup/`). |
| `totalMarks` | Official total from the paper (e.g. 50). The editor warns if the questions don't add up to it. |
| `markSchemeSource` | Where the key came from, e.g. "Cambridge Lower Secondary Stage 6 English Paper 1 mark scheme". |
| `rubrics` | Array of marking rubrics for writing / open tasks: `{ id, title, points, text }`. `text` is the full rubric in markdown (level descriptors, bands, notes to markers), copied from the mark scheme. |
| `aiRules` | Test-wide marking rules (e.g. the IB markscheme's general notes). |
| `keyLock` | `{ locked, lockedAt, lockedBy, note }`. While locked, any change to questions, sections, rubrics, rules or totals is held as a pending change until an approver approves it. |
| `pendingChange` | The change waiting for approval (set by the server). |
| `keyHistory` | Audit log of lock / unlock / approve / reject events (set by the server). |
| `archived` | `true` for a retired version kept only so old attempts can still be reviewed (always hidden from students). |

## Question fields

| Field | Meaning |
|---|---|
| `number` | Exactly as printed in the paper / mark scheme: `"1"`, `"2(a)"`, `"3(d)"`, `"10(b)"`. |
| `points` | Marks exactly as in the mark scheme. |
| `type` | `multiple_choice` (one answer), `multi_select` ("tick two boxes", "choose four"), `short_answer`, `open_response`. |
| `choices`, `correctChoiceId` | For `multiple_choice`. |
| `choices`, `correctChoiceIds`, `selectCount` | For `multi_select`: the correct letters, and how many boxes the student may tick. One mark per correct tick (points ÷ number of correct choices); ticking more than `selectCount` scores 0. |
| `answerKey` | **Target answer** – the expected answer, verbatim from the mark scheme. Words in (brackets) are optional. |
| `acceptedAnswers` | **Accept** – array of alternative answers that also earn full marks. |
| `doNotAccept` | **Do not accept** – array of answers / additions that earn 0. |
| `exactWording` | `true` when the mark scheme says "Exact wording only" (no paraphrase). |
| `markScheme` | The official marking guidance for this question, verbatim (markdown): "Award 1 mark for each of…", the list of creditable points, examples, notes. |
| `rubricId` | For writing / extended tasks: the id of the rubric in `rubrics` used to mark it. |
| `criteria` | Optional extra notes from the school for the AI checker (not part of the official key). |

### How `answerKey` / `acceptedAnswers` / `doNotAccept` are used

* `answerKey` and every `acceptedAnswers` entry must each be a **complete
  full-mark answer**. When a student's answer matches one exactly (ignoring
  case, spacing, quotes, final punctuation, and with/without the words in
  brackets) it gets full marks instantly. Only use them this way for questions
  where one answer earns all the marks; for multi-mark questions (e.g. "word:
  … phrase: …" worth 2) leave `answerKey` empty and put the creditable answers
  in `markScheme`.
* An answer identical to a `doNotAccept` entry scores 0 instantly.
* Anything else (spelling slips, near-misses, extra words, multi-mark items,
  writing) goes to the AI checker, which is given the target answer, the
  accepted list, the do-not-accept list, the exact-wording flag, the verbatim
  mark scheme and the rubric, and is told the mark scheme is authoritative.
  The teacher reviews and can override every mark.

## The lock

* A locked key can't be changed directly. Saving a locked test stores the
  edit as a **pending change**; the test keeps using the approved key.
* An approver opens the test, sees exactly which questions/fields change
  (old → new), and approves or rejects with the **approver password**.
* The approver password is separate from the teacher password. Set it with
  the `APPROVER_PASSWORD` environment variable (recommended on Railway) or once
  in Settings; after that it can only be changed by someone who knows it.
* Unlocking also needs the approver password and is logged in `keyHistory`.
