// BGA entrance tests — local server
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { store, id } = require('./lib/store');
const { gradeAttempt, computeTotals } = require('./lib/grader');
const notify = require('./lib/notify');
const keylock = require('./lib/keylock');

const app = express();
app.set('trust proxy', 1); // Railway/other proxies: real client IPs for the login throttle
const PORT = process.env.PORT || 4310;
app.use(express.json({ limit: '4mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// public address of the site, for links in notification emails
let seenBase = null;
app.use((req, res, next) => { seenBase = req.protocol + '://' + req.get('host'); next(); });
function baseUrl() {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '');
  if (process.env.RAILWAY_PUBLIC_DOMAIN) return 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN;
  return seenBase;
}

// a finished attempt: mark what can be marked automatically, then email the admissions team
function finishAttempt(a) {
  return gradeAttempt(a.id).then(() => notify.notifyFinished(a.id, baseUrl())).catch((e) => console.error('[finish]', a.id, e.message));
}

// ---------- helpers ----------
const teacherTokens = new Set();

function requireTeacher(req, res, next) {
  const token = req.headers['x-teacher-token'];
  if (!token || !teacherTokens.has(token)) return res.status(401).json({ error: 'unauthorized' });
  next();
}

function publicTestMeta(t) {
  return {
    id: t.id,
    title: t.title,
    titleKa: t.titleKa || null,
    division: t.division,
    track: t.track,
    grade: t.grade,
    subject: t.subject,
    language: t.language,
    durationMinutes: t.durationMinutes,
    questionCount: t.questions.length,
    totalPoints: t.questions.reduce((s, q) => s + (q.points || 0), 0),
    published: t.published !== false,
  };
}

// strip answer keys/criteria before sending a test to a student
function studentTest(t) {
  return {
    ...publicTestMeta(t),
    instructions: t.instructions,
    sections: t.sections,
    questions: t.questions.map((q) => ({
      id: q.id,
      sectionId: q.sectionId,
      number: q.number,
      type: q.type,
      prompt: q.prompt,
      image: q.image || null,
      choices: (q.choices || []).map((c) => ({ id: c.id, text: c.text, image: c.image || null })),
      selectCount: q.type === 'multi_select' ? q.selectCount || (q.correctChoiceIds || []).length || null : undefined,
      points: q.points,
      paperOnly: !!q.paperOnly,
    })),
  };
}

// students see their answers but no grading information at all
function attemptForStudent(a) {
  const { grades, totalScore, gradedAt, ...rest } = a;
  return { ...rest, status: a.status === 'in_progress' ? 'in_progress' : 'submitted' };
}

const GRACE_MS = 2 * 60000;

// auto-finalize an in_progress attempt whose deadline (+grace) has passed,
// so autosaved answers still get graded and the attempt never strands
function finalizeIfExpired(a) {
  if (a && a.status === 'in_progress' && Date.now() > Date.parse(a.deadline) + GRACE_MS) {
    a.status = 'submitted';
    a.submittedAt = a.deadline;
    a.autoSubmitted = true;
    store.saveAttempt(a);
    finishAttempt(a);
  }
  return a;
}

// per-attempt auth: the request must carry the owner's access code
function requireAttemptOwner(req, res) {
  const a = store.getAttempt(req.params.id);
  if (!a) { res.status(404).json({ error: 'not found' }); return null; }
  const code = req.headers['x-student-code'] || (req.body && req.body.code);
  const student = store.getStudentByCode(code);
  if (!student || student.id !== a.studentId) {
    res.status(401).json({ error: 'access code required' });
    return null;
  }
  return finalizeIfExpired(a);
}

// throttle code guessing: max 20 failed logins per IP per 10 minutes
const loginFails = new Map();
function throttled(ip) {
  const now = Date.now();
  const rec = (loginFails.get(ip) || []).filter((t) => now - t < 10 * 60000);
  loginFails.set(ip, rec);
  return rec.length >= 20;
}
function noteFail(ip) {
  loginFails.get(ip).push(Date.now());
}

// attempts whose time ran out while nobody was looking still get finalized (and notified)
setInterval(() => {
  try { store.listAttempts().forEach(finalizeIfExpired); } catch (e) { console.error('[sweep]', e.message); }
}, 60000).unref();

app.get('/api/health', (req, res) => res.json({ ok: true }));

// ---------- student API ----------
function attemptBrief(a) {
  return {
    id: a.id,
    testId: a.testId,
    status: a.status === 'in_progress' ? 'in_progress' : 'submitted',
    submittedAt: a.submittedAt,
  };
}

// student signs in with the access code the teacher gave them
app.post('/api/session/student', (req, res) => {
  if (throttled(req.ip)) return res.status(429).json({ error: 'Too many tries — wait a few minutes.' });
  const student = store.getStudentByCode(req.body && req.body.code);
  if (!student) {
    noteFail(req.ip);
    return res.status(401).json({ error: 'unknown code' });
  }
  const attempts = {};
  for (const a of store.listAttempts()) {
    if (a.studentId === student.id) attempts[a.testId] = attemptBrief(finalizeIfExpired(a));
  }
  // assigned tests, plus any test with a live attempt (so an unassign/unpublish
  // mid-exam never hides an attempt the student needs to finish)
  const visible = new Set(student.assignedTestIds || []);
  for (const [tid, att] of Object.entries(attempts)) if (att.status === 'in_progress') visible.add(tid);
  const tests = [...visible]
    .map((tid) => {
      const t = store.getTest(tid);
      if (!t) return null;
      const live = attempts[tid] && attempts[tid].status === 'in_progress';
      return t.published !== false || live ? publicTestMeta(t) : null;
    })
    .filter(Boolean);
  res.json({
    student: { id: student.id, firstName: student.firstName, lastName: student.lastName },
    tests,
    attempts,
  });
});

// full test content — only with a valid code that has this test assigned
app.post('/api/tests/:id/take', (req, res) => {
  const student = store.getStudentByCode(req.body && req.body.code);
  if (!student) return res.status(401).json({ error: 'unknown code' });
  const t = store.getTest(req.params.id);
  if (!t) return res.status(404).json({ error: 'test not available for you' });
  const existing = store.findAttempt(student.id, t.id);
  const live = existing && finalizeIfExpired(existing).status === 'in_progress';
  if (!live && (t.published === false || !(student.assignedTestIds || []).includes(t.id)))
    return res.status(404).json({ error: 'test not available for you' });
  res.json(studentTest(t));
});

app.post('/api/attempts', (req, res) => {
  const { testId, code } = req.body || {};
  const student = store.getStudentByCode(code);
  if (!student) return res.status(401).json({ error: 'unknown code' });
  const t = store.getTest(testId);
  if (!t) return res.status(404).json({ error: 'test not available for you' });
  const existing = store.findAttempt(student.id, t.id);
  if (existing) {
    finalizeIfExpired(existing);
    if (existing.status === 'in_progress')
      return res.json(attemptForStudent(existing)); // resume (even if unassigned meanwhile)
    return res.status(409).json({ error: 'You have already completed this test.' });
  }
  if (t.published === false || !(student.assignedTestIds || []).includes(t.id))
    return res.status(404).json({ error: 'test not available for you' });
  const attempt = store.createAttempt(t, {
    id: student.id,
    firstName: student.firstName,
    lastName: student.lastName,
  });
  res.json(attemptForStudent(attempt));
});

app.get('/api/attempts/:id', (req, res) => {
  const a = requireAttemptOwner(req, res);
  if (!a) return;
  res.json(attemptForStudent(a));
});

app.put('/api/attempts/:id/answers', (req, res) => {
  const a = requireAttemptOwner(req, res);
  if (!a) return;
  if (a.status !== 'in_progress') return res.status(409).json({ error: 'already submitted' });
  if (Date.now() > Date.parse(a.deadline) + GRACE_MS)
    return res.status(409).json({ error: 'time is up' });
  const answers = req.body && req.body.answers;
  if (answers && typeof answers === 'object') {
    for (const [qid, val] of Object.entries(answers)) {
      if (!/^[\w-]+$/.test(qid)) continue;
      a.answers[qid] = {
        choiceId: val && typeof val.choiceId === 'string' ? val.choiceId.slice(0, 8) : undefined,
        choiceIds:
          val && Array.isArray(val.choiceIds)
            ? [...new Set(val.choiceIds.filter((c) => typeof c === 'string').map((c) => c.slice(0, 8)))].slice(0, 20)
            : undefined,
        text: val && typeof val.text === 'string' ? val.text.slice(0, 20000) : undefined,
      };
    }
    store.saveAttempt(a);
  }
  res.json({ ok: true, savedAt: new Date().toISOString() });
});

app.post('/api/attempts/:id/submit', (req, res) => {
  const a = requireAttemptOwner(req, res);
  if (!a) return;
  if (a.status !== 'in_progress') return res.status(409).json({ error: 'already submitted' });
  a.status = 'submitted';
  a.submittedAt = new Date().toISOString();
  store.saveAttempt(a);
  finishAttempt(a); // async — runs in background
  res.json({ ok: true });
});

// ---------- teacher API ----------
app.post('/api/session/teacher', (req, res) => {
  const { password } = req.body || {};
  if (password !== store.settings().teacherPassword)
    return res.status(401).json({ error: 'wrong password' });
  const token = crypto.randomBytes(24).toString('base64url');
  teacherTokens.add(token);
  res.json({ token });
});

app.get('/api/teacher/overview', requireTeacher, (req, res) => {
  const tests = store.listTests();
  const attempts = store.listAttempts().map(finalizeIfExpired);
  const byId = Object.fromEntries(tests.map((t) => [t.id, t]));
  res.json({
    tests: tests.map((t) => ({
      ...publicTestMeta(t),
      passMark: t.passMark == null ? null : t.passMark,
      hasAiRules: !!t.aiRules,
      totalMarks: t.totalMarks == null ? null : t.totalMarks,
      locked: !!(t.keyLock && t.keyLock.locked),
      pendingChange: !!t.pendingChange,
      archived: !!t.archived,
      officialKey: !!t.markSchemeSource,
      keysMissing: t.questions.filter(
        (q) =>
          (q.type === 'multiple_choice' && !q.correctChoiceId) ||
          (q.type === 'multi_select' && !(q.correctChoiceIds || []).length) ||
          (q.type === 'short_answer' && !q.answerKey && !q.markScheme && !(q.acceptedAnswers || []).length)
      ).length,
    })),
    attempts: attempts.map((a) => ({
      id: a.id,
      testId: a.testId,
      testTitle: a.testTitle,
      student: a.student,
      status: a.status,
      startedAt: a.startedAt,
      submittedAt: a.submittedAt,
      totalScore: a.totalScore,
      maxScore: a.maxScore,
      autoSubmitted: !!a.autoSubmitted,
      // answers still waiting for a teacher's mark
      toMark: a.status === 'in_progress' || !byId[a.testId] ? 0 : byId[a.testId].questions.filter((q) => !a.grades[q.id]).length,
      notified: a.notification ? (a.notification.sentAt ? 'sent' : 'failed') : null,
    })),
    settings: (({ teacherPassword, anthropicApiKey, approverPassword, ...s }) => ({
      ...s,
      emailTransport: notify.transportName(),
      hasApiKey: !!(anthropicApiKey || process.env.ANTHROPIC_API_KEY),
      hasApproverPassword: !!approverPassword,
      approverFromEnv: !!process.env.APPROVER_PASSWORD,
    }))(store.settings()),
  });
});

app.get('/api/teacher/tests/:id', requireTeacher, (req, res) => {
  const t = store.getTest(req.params.id);
  if (!t) return res.status(404).json({ error: 'not found' });
  res.json(t);
});

// server-owned fields a client can never overwrite through a normal save
const SERVER_FIELDS = ['keyLock', 'pendingChange', 'keyHistory', 'revision', 'archived'];

app.put('/api/teacher/tests/:id', requireTeacher, (req, res) => {
  const t = store.getTest(req.params.id);
  if (!t) return res.status(404).json({ error: 'not found' });
  const next = req.body;
  if (!next || next.id !== t.id) return res.status(400).json({ error: 'id mismatch' });
  if (!Array.isArray(next.questions) || !Array.isArray(next.sections))
    return res.status(400).json({ error: 'invalid test' });
  for (const f of SERVER_FIELDS) {
    if (t[f] === undefined) delete next[f];
    else next[f] = t[f];
  }
  if (t.archived) next.published = false;

  if (t.keyLock && t.keyLock.locked && keylock.keyChanged(t, next)) {
    // locked key: apply only the admin settings now; hold the key change for approval
    for (const f of keylock.META) if (next[f] !== undefined) t[f] = next[f];
    if (t.archived) t.published = false;
    const changes = keylock.diffKey(t, next);
    t.pendingChange = {
      proposedAt: new Date().toISOString(),
      proposedBy: String((req.headers['x-teacher-name'] || 'Teacher')).slice(0, 80),
      note: typeof next.changeNote === 'string' ? next.changeNote.slice(0, 1000) : null,
      changes,
      proposed: keylock.protectedPart(next),
    };
    delete t.changeNote;
    store.saveTest(t);
    return res.json({ ok: true, pending: true, changes: changes.length });
  }
  delete next.changeNote;
  store.saveTest(next);
  res.json({ ok: true });
});

// ---------- teacher: answer-key lock / approval ----------
function sha(s) {
  return crypto.createHash('sha256').update(String(s)).digest();
}
// checks the approver password (separate from the teacher password)
function approverOk(req, res) {
  const ip = 'approve:' + req.ip;
  if (throttled(ip)) { res.status(429).json({ error: 'Too many tries - wait a few minutes.' }); return false; }
  const real = store.settings().approverPassword;
  if (!real) {
    res.status(409).json({ error: 'No approver password is set yet. Set one in Settings (or the APPROVER_PASSWORD variable) first.' });
    return false;
  }
  const given = (req.body && req.body.approverPassword) || '';
  if (!crypto.timingSafeEqual(sha(given), sha(real))) {
    noteFail(ip);
    res.status(403).json({ error: 'Wrong approver password' });
    return false;
  }
  return true;
}
function logKey(t, action, req, extra) {
  t.keyHistory = t.keyHistory || [];
  t.keyHistory.push({
    at: new Date().toISOString(),
    action,
    by: String((req.body && req.body.name) || 'Approver').slice(0, 80),
    note: req.body && req.body.note ? String(req.body.note).slice(0, 1000) : null,
    ...extra,
  });
}

app.post('/api/teacher/tests/:id/lock', requireTeacher, (req, res) => {
  const t = store.getTest(req.params.id);
  if (!t) return res.status(404).json({ error: 'not found' });
  if (!approverOk(req, res)) return;
  t.keyLock = { locked: true, lockedAt: new Date().toISOString(), lockedBy: String((req.body && req.body.name) || 'Approver').slice(0, 80), note: (req.body && req.body.note) || null };
  logKey(t, 'lock', req);
  store.saveTest(t);
  res.json({ ok: true });
});

app.post('/api/teacher/tests/:id/unlock', requireTeacher, (req, res) => {
  const t = store.getTest(req.params.id);
  if (!t) return res.status(404).json({ error: 'not found' });
  if (!approverOk(req, res)) return;
  if (!(req.body && String(req.body.note || '').trim())) return res.status(400).json({ error: 'Give a reason for unlocking' });
  t.keyLock = { ...(t.keyLock || {}), locked: false, unlockedAt: new Date().toISOString() };
  logKey(t, 'unlock', req);
  store.saveTest(t);
  res.json({ ok: true });
});

app.post('/api/teacher/tests/:id/approve', requireTeacher, (req, res) => {
  const t = store.getTest(req.params.id);
  if (!t) return res.status(404).json({ error: 'not found' });
  if (!t.pendingChange) return res.status(409).json({ error: 'nothing waiting for approval' });
  if (!approverOk(req, res)) return;
  const p = t.pendingChange;
  for (const k of keylock.PROTECTED) {
    if (p.proposed[k] === null || p.proposed[k] === undefined) delete t[k];
    else t[k] = p.proposed[k];
  }
  t.pendingChange = null;
  logKey(t, 'approve', req, { proposedBy: p.proposedBy, proposedAt: p.proposedAt, changes: p.changes.map((c) => c.where + ': ' + c.field) });
  store.saveTest(t);
  res.json({ ok: true });
});

app.post('/api/teacher/tests/:id/reject', requireTeacher, (req, res) => {
  // anyone signed in may withdraw a pending change; nothing in the key changes
  const t = store.getTest(req.params.id);
  if (!t) return res.status(404).json({ error: 'not found' });
  if (!t.pendingChange) return res.status(409).json({ error: 'nothing waiting for approval' });
  const p = t.pendingChange;
  t.pendingChange = null;
  logKey(t, 'reject', req, { proposedBy: p.proposedBy, proposedAt: p.proposedAt, changes: p.changes.map((c) => c.where + ': ' + c.field) });
  store.saveTest(t);
  res.json({ ok: true });
});

app.get('/api/teacher/attempts/:id', requireTeacher, (req, res) => {
  const a = store.getAttempt(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  finalizeIfExpired(a);
  const t = store.getTest(a.testId);
  const roster = a.studentId ? store.getStudent(a.studentId) : null;
  res.json({ attempt: a, test: t, studentCode: roster ? roster.code : null });
});

app.put('/api/teacher/attempts/:id/grade', requireTeacher, (req, res) => {
  const a = store.getAttempt(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  const { questionId, score, feedback } = req.body || {};
  const t = store.getTest(a.testId);
  const q = t && t.questions.find((x) => x.id === questionId);
  if (!q) return res.status(400).json({ error: 'unknown question' });
  let s = Math.round(Number(score) * 2) / 2;
  if (!isFinite(s)) return res.status(400).json({ error: 'invalid score' });
  s = Math.max(0, Math.min(q.points, s));
  a.grades[questionId] = {
    score: s,
    maxPoints: q.points,
    source: 'teacher',
    feedback: feedback == null ? (a.grades[questionId] || {}).feedback || null : feedback,
  };
  computeTotals(a);
  store.saveAttempt(a);
  res.json({ ok: true, totalScore: a.totalScore });
});

app.post('/api/teacher/attempts/:id/regrade', requireTeacher, (req, res) => {
  const a = store.getAttempt(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  if (a.status === 'in_progress') return res.status(409).json({ error: 'not submitted yet' });
  const mode = (req.body && req.body.mode) || 'missing'; // 'missing' | 'all'
  gradeAttempt(a.id, { aiOnlyMissing: mode !== 'all' });
  res.json({ ok: true });
});

app.put('/api/teacher/attempts/:id/status', requireTeacher, (req, res) => {
  const a = store.getAttempt(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  const { status } = req.body || {};
  if (!['submitted', 'graded', 'needs_review', 'reviewed'].includes(status))
    return res.status(400).json({ error: 'invalid status' });
  a.status = status;
  store.saveAttempt(a);
  res.json({ ok: true });
});

// ---------- teacher: students ----------
app.get('/api/teacher/students', requireTeacher, (req, res) => {
  const attempts = store.listAttempts();
  res.json(
    store.listStudents().map((st) => ({
      ...st,
      attempts: attempts
        .filter((a) => a.studentId === st.id)
        .map((a) => ({ id: a.id, testId: a.testId, status: a.status, totalScore: a.totalScore, maxScore: a.maxScore })),
    }))
  );
});

app.post('/api/teacher/students', requireTeacher, (req, res) => {
  const firstName = String((req.body && req.body.firstName) || '').trim();
  const lastName = String((req.body && req.body.lastName) || '').trim();
  if (!firstName || !lastName) return res.status(400).json({ error: 'name required' });
  res.json(store.createStudent({ firstName, lastName }));
});

app.put('/api/teacher/students/:id', requireTeacher, (req, res) => {
  const st = store.getStudent(req.params.id);
  if (!st) return res.status(404).json({ error: 'not found' });
  const b = req.body || {};
  if (b.firstName !== undefined) st.firstName = String(b.firstName).trim() || st.firstName;
  if (b.lastName !== undefined) st.lastName = String(b.lastName).trim() || st.lastName;
  if (Array.isArray(b.assignedTestIds))
    st.assignedTestIds = b.assignedTestIds.filter((tid) => typeof tid === 'string' && store.getTest(tid));
  store.saveStudent(st);
  res.json(st);
});

app.post('/api/teacher/students/:id/regenerate-code', requireTeacher, (req, res) => {
  const st = store.getStudent(req.params.id);
  if (!st) return res.status(404).json({ error: 'not found' });
  st.code = store.accessCode();
  store.saveStudent(st);
  res.json(st);
});

app.delete('/api/teacher/students/:id', requireTeacher, (req, res) => {
  const st = store.getStudent(req.params.id);
  if (!st) return res.status(404).json({ error: 'not found' });
  store.deleteStudent(st.id);
  res.json({ ok: true });
});

// one-shot data restore after a migration (teacher-only; records written verbatim)
app.post('/api/teacher/restore', requireTeacher, (req, res) => {
  const { students = [], attempts = [] } = req.body || {};
  let ns = 0, na = 0;
  for (const st of students) {
    if (st && typeof st.id === 'string' && /^[\w-]+$/.test(st.id) && st.code) {
      const { attempts: _drop, ...clean } = st;
      store.saveStudent(clean);
      ns++;
    }
  }
  for (const a of attempts) {
    if (a && typeof a.id === 'string' && /^[\w-]+$/.test(a.id) && a.testId) {
      store.saveAttempt(a);
      na++;
    }
  }
  res.json({ ok: true, students: ns, attempts: na });
});

// delete an attempt (lets the student retake the test)
app.delete('/api/teacher/attempts/:id', requireTeacher, (req, res) => {
  const a = store.getAttempt(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  store.deleteAttempt(a.id);
  res.json({ ok: true });
});

// ---------- teacher: email notifications ----------
app.post('/api/teacher/notify-test', requireTeacher, async (req, res) => {
  try {
    res.json({ ok: true, to: await notify.sendTest(baseUrl()) });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

app.post('/api/teacher/attempts/:id/notify', requireTeacher, async (req, res) => {
  const a = store.getAttempt(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  if (a.status === 'in_progress') return res.status(409).json({ error: 'not submitted yet' });
  const n = await notify.notifyFinished(a.id, baseUrl(), { force: true });
  if (n.error) return res.status(502).json({ error: n.error });
  res.json({ ok: true, to: n.to });
});

app.put('/api/teacher/settings', requireTeacher, (req, res) => {
  const allowed = ['teacherPassword', 'aiModel', 'anthropicApiKey', 'globalRules'];
  const patch = {};
  for (const k of allowed) if (req.body && req.body[k] !== undefined) patch[k] = req.body[k];
  if (req.body && req.body.notifyEmails !== undefined) patch.notifyEmails = notify.cleanEmails(req.body.notifyEmails);
  const newApprover = req.body && typeof req.body.approverPassword === 'string' ? req.body.approverPassword.trim() : '';
  if (newApprover) {
    if (process.env.APPROVER_PASSWORD)
      return res.status(409).json({ error: 'The approver password is set by the server (APPROVER_PASSWORD) and cannot be changed here.' });
    if (newApprover.length < 6) return res.status(400).json({ error: 'Approver password: at least 6 characters' });
    if (store.settings().approverPassword) {
      // changing it needs the current one
      if (!approverOk({ ...req, body: { approverPassword: req.body.currentApproverPassword } }, res)) return;
    }
    patch.approverPassword = newApprover;
  }
  const s = store.saveSettings(patch);
  res.json({ ok: true, aiModel: s.aiModel });
});

app.listen(PORT, () => {
  console.log(`BGA entrance tests running at http://localhost:${PORT}`);
});
