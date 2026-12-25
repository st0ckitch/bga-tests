// JSON-file storage with atomic writes. One file per test and per attempt.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// All state lives under DATA_DIR (e.g. a mounted Railway volume). Without the
// env var it falls back to the repo's own data/ directory (local use).
const REPO_DATA = path.join(__dirname, '..', 'data');
const DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : REPO_DATA;
const TESTS_DIR = path.join(DATA, 'tests');
const ATTEMPTS_DIR = path.join(DATA, 'attempts');
const STUDENTS_DIR = path.join(DATA, 'students');
const SETTINGS_FILE = path.join(DATA, 'settings.json');

for (const d of [DATA, TESTS_DIR, ATTEMPTS_DIR, STUDENTS_DIR]) fs.mkdirSync(d, { recursive: true });

// Sync the repo's tests onto the data volume: copy tests the volume lacks, and
// replace a volume copy when the repo copy has a higher `revision` (e.g. an
// official mark scheme was entered). The replaced copy is backed up first and
// its `published` flag is kept (archived tests are always hidden).
function syncSeedTests() {
  if (DATA === REPO_DATA) return;
  const seedDir = path.join(REPO_DATA, 'tests');
  if (!fs.existsSync(seedDir)) return;
  const backupDir = path.join(DATA, 'tests-backup');
  let added = 0;
  let updated = 0;
  for (const f of fs.readdirSync(seedDir).filter((x) => x.endsWith('.json'))) {
    const src = path.join(seedDir, f);
    const dest = path.join(TESTS_DIR, f);
    if (!fs.existsSync(dest)) {
      fs.copyFileSync(src, dest);
      added++;
      continue;
    }
    let repo, vol;
    try {
      repo = JSON.parse(fs.readFileSync(src, 'utf8'));
      vol = JSON.parse(fs.readFileSync(dest, 'utf8'));
    } catch (e) {
      console.error('[store] could not compare ' + f + ': ' + e.message);
      continue;
    }
    if ((Number(repo.revision) || 1) <= (Number(vol.revision) || 1)) continue;
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(dest, path.join(backupDir, f.replace(/\.json$/, '') + '.rev' + (vol.revision || 1) + '.' + stamp + '.json'));
    const next = { ...repo, published: repo.archived ? false : vol.published !== false };
    fs.writeFileSync(dest, JSON.stringify(next, null, 2), 'utf8');
    updated++;
  }
  if (added || updated) console.log(`[store] tests synced from repo: ${added} added, ${updated} updated to a newer revision`);
}
syncSeedTests();

// One-time edits listed in data/migrations.json (e.g. a teacher asks to drop a
// faulty question). They change the live copy in place, so edits made on the
// site are kept, and each runs once per data volume. Attempts on the test keep
// the removed question's mark under removedGrades and their totals are recomputed.
function runMigrations() {
  const file = path.join(REPO_DATA, 'migrations.json');
  if (!fs.existsSync(file)) return;
  const doneFile = path.join(DATA, 'migrations-applied.json');
  const done = readJson(doneFile, []);
  for (const m of readJson(file, [])) {
    if (!m || !m.id || done.includes(m.id)) continue;
    const testFile = path.join(TESTS_DIR, m.testId + '.json');
    if (!fs.existsSync(testFile)) { console.error('[migrate] ' + m.id + ': no test ' + m.testId); continue; }
    const t = readJson(testFile);
    const removed = [];
    for (const r of m.removeQuestions || []) {
      // match id and printed number, so a renumbered/edited test is never hit by mistake
      const q = t.questions.find((x) => x.id === r.id && String(x.number) === String(r.number));
      if (q) removed.push(q);
    }
    const ids = new Set(removed.map((q) => q.id));
    if (ids.size) {
      const backupDir = path.join(DATA, 'tests-backup');
      fs.mkdirSync(backupDir, { recursive: true });
      fs.copyFileSync(testFile, path.join(backupDir, t.id + '.before-' + m.id + '.json'));
      const pts = removed.reduce((s, q) => s + (q.points || 0), 0);
      t.questions = t.questions.filter((q) => !ids.has(q.id));
      if (typeof t.totalMarks === 'number') t.totalMarks -= pts;
      t.keyHistory = t.keyHistory || [];
      t.keyHistory.push({ at: new Date().toISOString(), action: 'remove-questions', by: m.by || 'Migration', note: m.note || null,
        changes: removed.map((q) => 'Question ' + q.number + ' removed (' + q.points + ' marks)') });
      writeJson(testFile, t);
      const maxScore = t.questions.reduce((s, q) => s + (q.points || 0), 0);
      let n = 0;
      for (const f of fs.readdirSync(ATTEMPTS_DIR).filter((x) => x.endsWith('.json'))) {
        const a = readJson(path.join(ATTEMPTS_DIR, f), null);
        if (!a || a.testId !== t.id) continue;
        a.removedGrades = a.removedGrades || {};
        for (const qid of ids) if (a.grades && a.grades[qid]) { a.removedGrades[qid] = a.grades[qid]; delete a.grades[qid]; }
        a.maxScore = maxScore;
        if (a.totalScore != null) {
          const total = Object.values(a.grades || {}).reduce((s, g) => s + (typeof g.score === 'number' ? g.score : 0), 0);
          a.totalScore = Math.round(total * 2) / 2;
        }
        writeJson(path.join(ATTEMPTS_DIR, f), a);
        n++;
      }
      console.log(`[migrate] ${m.id}: removed ${removed.map((q) => q.number).join(', ')} from ${t.id}; ${n} attempt(s) re-totalled`);
    } else {
      console.log(`[migrate] ${m.id}: nothing to remove in ${t.id} (already removed or changed)`);
    }
    done.push(m.id);
    writeJson(doneFile, done);
  }
}
runMigrations();

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (fallback !== undefined) return fallback;
    throw e;
  }
}

function writeJson(file, obj) {
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function id(prefix) {
  return prefix + '_' + crypto.randomBytes(9).toString('base64url');
}

const DEFAULT_SETTINGS = {
  teacherPassword: 'bga-admin',
  approverPassword: null, // approves changes to locked answer keys (or env APPROVER_PASSWORD)
  aiModel: 'claude-sonnet-5',
  anthropicApiKey: null,
  notifyEmails: ['artyom.ananov@bga.ge', 'ani.tsartsidze@bga.ge'], // emailed when a student finishes a test
  globalRules:
    'Be a fair but strict examiner. Award partial credit in 0.5 steps when part of the work is correct. ' +
    'Accept equivalent answers (e.g. 0.5 = 1/2, different but correct wording). ' +
    'Do not award points for restating the question. Give feedback in the language of the test.',
};

const store = {
  settings() {
    const s = { ...DEFAULT_SETTINGS, ...readJson(SETTINGS_FILE, {}) };
    if (process.env.TEACHER_PASSWORD) s.teacherPassword = process.env.TEACHER_PASSWORD;
    if (process.env.APPROVER_PASSWORD) s.approverPassword = process.env.APPROVER_PASSWORD;
    return s;
  },
  saveSettings(patch) {
    const next = { ...this.settings(), ...patch };
    writeJson(SETTINGS_FILE, next);
    return next;
  },

  listTests() {
    return fs
      .readdirSync(TESTS_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJson(path.join(TESTS_DIR, f)))
      .sort((a, b) => {
        const g = (t) => (t.grade === 'DP' ? 99 : parseInt(t.grade, 10) || 0);
        return (
          a.division.localeCompare(b.division) || // primary first
          a.track.localeCompare(b.track) ||
          g(a) - g(b) ||
          a.subject.localeCompare(b.subject)
        );
      });
  },
  getTest(testId) {
    const file = path.join(TESTS_DIR, testId + '.json');
    if (!/^[\w-]+$/.test(testId) || !fs.existsSync(file)) return null;
    return readJson(file);
  },
  saveTest(test) {
    writeJson(path.join(TESTS_DIR, test.id + '.json'), test);
    return test;
  },

  createAttempt(test, student) {
    const now = new Date();
    const attempt = {
      id: id('a'),
      testId: test.id,
      testTitle: test.title,
      studentId: student.id || null,
      student: { firstName: student.firstName, lastName: student.lastName },
      startedAt: now.toISOString(),
      deadline: new Date(now.getTime() + test.durationMinutes * 60000).toISOString(),
      submittedAt: null,
      status: 'in_progress', // in_progress | submitted | grading | graded | needs_review | reviewed
      answers: {},
      grades: {},
      totalScore: null,
      maxScore: test.questions.reduce((s, q) => s + (q.points || 0), 0),
    };
    writeJson(path.join(ATTEMPTS_DIR, attempt.id + '.json'), attempt);
    return attempt;
  },
  getAttempt(attemptId) {
    const file = path.join(ATTEMPTS_DIR, attemptId + '.json');
    if (!/^[\w-]+$/.test(attemptId) || !fs.existsSync(file)) return null;
    return readJson(file);
  },
  saveAttempt(attempt) {
    writeJson(path.join(ATTEMPTS_DIR, attempt.id + '.json'), attempt);
    return attempt;
  },
  // ---------- students ----------
  listStudents() {
    return fs
      .readdirSync(STUDENTS_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJson(path.join(STUDENTS_DIR, f)))
      .sort((a, b) => (a.lastName + a.firstName).localeCompare(b.lastName + b.firstName));
  },
  getStudent(studentId) {
    const file = path.join(STUDENTS_DIR, studentId + '.json');
    if (!/^[\w-]+$/.test(studentId) || !fs.existsSync(file)) return null;
    return readJson(file);
  },
  getStudentByCode(code) {
    const norm = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!norm) return null;
    return this.listStudents().find((st) => st.code === norm) || null;
  },
  accessCode() {
    // unambiguous alphabet (no 0/O, 1/I/L)
    const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let out;
    do {
      out = '';
      for (let i = 0; i < 6; i++) out += A[crypto.randomInt(A.length)];
    } while (this.getStudentByCode(out));
    return out;
  },
  createStudent({ firstName, lastName }) {
    const student = {
      id: id('st'),
      code: this.accessCode(),
      firstName,
      lastName,
      assignedTestIds: [],
      createdAt: new Date().toISOString(),
    };
    writeJson(path.join(STUDENTS_DIR, student.id + '.json'), student);
    return student;
  },
  saveStudent(student) {
    writeJson(path.join(STUDENTS_DIR, student.id + '.json'), student);
    return student;
  },
  deleteStudent(studentId) {
    const file = path.join(STUDENTS_DIR, studentId + '.json');
    if (/^[\w-]+$/.test(studentId) && fs.existsSync(file)) fs.unlinkSync(file);
  },
  findAttempt(studentId, testId) {
    return this.listAttempts().find((a) => a.studentId === studentId && a.testId === testId) || null;
  },
  deleteAttempt(attemptId) {
    const file = path.join(ATTEMPTS_DIR, attemptId + '.json');
    if (/^[\w-]+$/.test(attemptId) && fs.existsSync(file)) fs.unlinkSync(file);
  },

  listAttempts() {
    return fs
      .readdirSync(ATTEMPTS_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJson(path.join(ATTEMPTS_DIR, f)))
      .sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''));
  },
};

module.exports = { store, id };
