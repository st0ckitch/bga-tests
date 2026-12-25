// Teacher portal: dashboard / attempt review / test editor / settings
const app = document.getElementById('app');
let token = sessionStorage.getItem('bga_teacher_token');
let overview = null; // { tests, attempts, settings }
let dashFilter = { testId: 'all', status: 'all' };
let testsGrade = 'all'; // grade filter on the Tests page
let resFilter = { grade: 'all', subject: 'all', state: 'all', q: '' };

// same rule as the server: Georgian tests and all writing tasks are marked by teachers, never by AI
const teacherMarked = (test, q) => test.subject === 'georgian' || q.type === 'open_response' || !!q.rubricId;
const gradeOrder = (g) => (g === 'DP' ? 99 : parseInt(g, 10) || 0);
const gradesOf = (tests) => [...new Set(tests.map((t) => String(t.grade)))].sort((a, b) => gradeOrder(a) - gradeOrder(b));

const STATUS_META = {
  in_progress:  { label: 'In progress',  cls: '' },
  submitted:    { label: 'Submitted',    cls: 'accent' },
  grading:      { label: 'AI grading…',  cls: 'accent' },
  graded:       { label: 'AI graded',    cls: 'good' },
  needs_review: { label: 'Needs marking', cls: 'warn' },
  reviewed:     { label: 'Reviewed',     cls: 'good' },
};

async function tapi(path, opts = {}) {
  try {
    return await api(path, { ...opts, headers: { 'x-teacher-token': token, ...(opts.headers || {}) } });
  } catch (e) {
    if (e.status === 401) { token = null; sessionStorage.removeItem('bga_teacher_token'); route(); }
    throw e;
  }
}

window.addEventListener('hashchange', route);
route();

async function route() {
  if (!token) return renderLogin();
  const h = location.hash || '#/dashboard';
  const [, page, arg] = h.split('/');
  try {
    if (page === 'attempt' && arg) return await renderAttempt(arg);
    if (page === 'tests') return await renderTests();
    if (page === 'results') return await renderResults();
    if (page === 'students') return await renderStudents();
    if (page === 'student' && arg) return await renderStudentEdit(arg);
    if (page === 'test' && arg) return await renderTestEditor(arg);
    if (page === 'settings') return await renderSettings();
    return await renderDashboard();
  } catch (e) { toast(e.message); }
}

/* ---------- login ---------- */
function renderLogin() {
  app.innerHTML = `
  <div class="landing">
    <form class="card landing-card" id="loginForm" style="text-align:left">
      <div class="brand-mark" style="margin:0 0 16px">BGA</div>
      <h1 style="font-size:21px">Teacher portal</h1>
      <p>Sign in to see results, review marking and edit tests.</p>
      <div class="field"><label>Password</label>
        <input class="input" type="password" id="pw" required autofocus></div>
      <button class="btn btn-primary" style="width:100%;margin-top:6px">Sign in</button>
      <p class="muted" style="margin-top:14px">Default password: <b>bga-admin</b> — change it in Settings.</p>
    </form>
  </div>`;
  document.getElementById('loginForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/session/teacher', { method: 'POST', body: { password: document.getElementById('pw').value } });
      token = r.token;
      sessionStorage.setItem('bga_teacher_token', token);
      route();
    } catch (err) { toast('Wrong password'); }
  };
}

/* ---------- shell ---------- */
function shell(active, contentHtml, title, sub) {
  app.innerHTML = `
  <div class="shell">
    <aside class="sidebar">
      <div class="brand"><div class="brand-mark">BGA</div>
        <div><div class="brand-name">BGA</div><div class="brand-sub">teacher portal</div></div></div>
      <div class="nav-label">Overview</div>
      <a class="nav-item ${active === 'dashboard' ? 'active' : ''}" href="#/dashboard">${ico('dash')} Dashboard</a>
      <a class="nav-item ${active === 'results' ? 'active' : ''}" href="#/results">${ico('check')} Results</a>
      <a class="nav-item ${active === 'tests' ? 'active' : ''}" href="#/tests">${ico('doc')} Tests</a>
      <a class="nav-item ${active === 'students' ? 'active' : ''}" href="#/students">${ico('users')} Students</a>
      <div class="nav-label">System</div>
      <a class="nav-item ${active === 'settings' ? 'active' : ''}" href="#/settings">${ico('cog')} Settings</a>
      <a class="nav-item" href="/">${ico('home')} Exit portal</a>
      <div class="sidebar-foot">British-Georgian Academy<br>Entrance testing platform</div>
    </aside>
    <div class="main">
      <div class="topbar">
        <div><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div>
        <div class="top-right"><div class="who"><div class="name">Admissions</div><div class="role">Teacher</div></div>
          <div class="avatar">T</div></div>
      </div>
      <div id="content">${contentHtml}</div>
    </div>
  </div>`;
}

/* ---------- dashboard ---------- */
async function renderDashboard() {
  overview = await tapi('/api/teacher/overview');
  const { attempts, tests } = overview;
  const submitted = attempts.filter((a) => a.status !== 'in_progress');
  const pending = attempts.filter((a) => ['submitted', 'grading', 'needs_review', 'graded'].includes(a.status));
  const reviewed = attempts.filter((a) => a.status === 'reviewed');
  const avg = (() => {
    const done = submitted.filter((a) => a.totalScore != null && a.maxScore);
    if (!done.length) return '—';
    return Math.round(done.reduce((s, a) => s + (a.totalScore / a.maxScore) * 100, 0) / done.length) + '%';
  })();

  shell('dashboard', `
    <div class="tiles">
      <div class="card tile"><div class="t-label">Attempts total</div><div class="t-value">${attempts.length}</div>
        <div class="t-foot">${submitted.length} submitted</div></div>
      <div class="card tile"><div class="t-label">Awaiting teacher review</div><div class="t-value">${pending.length}</div>
        <div class="t-foot">${attempts.filter((a) => a.toMark > 0).length} with answers to mark by hand</div></div>
      <div class="card tile"><div class="t-label">Reviewed &amp; final</div><div class="t-value">${reviewed.length}</div>
        <div class="t-foot">of ${submitted.length} submitted</div></div>
      <div class="card tile"><div class="t-label">Average score</div><div class="t-value">${avg}</div>
        <div class="t-foot">across submitted attempts</div></div>
      <div class="card tile"><div class="t-label">Passed</div><div class="t-value">${(() => {
          const withMark = submitted.filter((a) => { const t = tests.find((x) => x.id === a.testId); return t && t.passMark != null && a.totalScore != null; });
          if (!withMark.length) return '—';
          const passed = withMark.filter((a) => a.totalScore >= tests.find((x) => x.id === a.testId).passMark).length;
          return passed + ' / ' + withMark.length;
        })()}</div>
        <div class="t-foot">attempts at or above the pass mark</div></div>
    </div>

    <div class="section-title"><span>Score distribution</span></div>
    <div class="card chart-wrap">
      <div class="chart-head">
        <div class="chart-title" id="chartTitle">All tests — submitted attempts by score band</div>
        <select class="input" id="chartTest" style="width:auto"></select>
      </div>
      <div class="bars" id="bars"></div>
    </div>

    <div class="section-title"><span>Attempts</span><span class="row" id="attFilters"></span></div>
    <div class="card" style="overflow-x:auto"><table class="tbl" id="attTbl"></table></div>
  `, 'Dashboard', 'Results, marking status and review queue.');

  // chart test selector
  const sel = document.getElementById('chartTest');
  sel.innerHTML = '<option value="all">All tests</option>' +
    tests.map((t) => `<option value="${t.id}">${esc(t.title)}</option>`).join('');
  sel.value = dashFilter.testId;
  sel.onchange = () => { dashFilter.testId = sel.value; drawChart(); drawTable(); };

  // status filter
  const f = document.getElementById('attFilters');
  const seg = el('<div class="seg"></div>');
  for (const [val, label] of [['all', 'All'], ['pending', 'To review'], ['reviewed', 'Reviewed']]) {
    const b = el(`<button class="${dashFilter.status === val ? 'active' : ''}">${label}</button>`);
    b.onclick = () => { dashFilter.status = val; renderDashboard(); };
    seg.appendChild(b);
  }
  f.appendChild(seg);

  drawChart();
  drawTable();

  function drawChart() {
    const pool = submitted.filter((a) => (dashFilter.testId === 'all' || a.testId === dashFilter.testId) && a.totalScore != null && a.maxScore);
    document.getElementById('chartTitle').textContent =
      (dashFilter.testId === 'all' ? 'All tests' : (tests.find((t) => t.id === dashFilter.testId) || {}).title) +
      ' — submitted attempts by score band';
    const buckets = Array(10).fill(0);
    for (const a of pool) {
      const pct = (a.totalScore / a.maxScore) * 100;
      buckets[Math.min(9, Math.floor(pct / 10))]++;
    }
    const max = Math.max(1, ...buckets);
    const bars = document.getElementById('bars');
    bars.innerHTML = buckets.map((n, i) => `
      <div class="bar-col">
        <div class="tip">${n} attempt${n === 1 ? '' : 's'} · ${i * 10}–${i * 10 + 10}%</div>
        <div class="bar" style="height:${(n / max) * 100}%; ${n ? '' : 'background:var(--line)'}"></div>
        <div class="bar-x">${i * 10}–${i * 10 + 10}</div>
      </div>`).join('');
    if (!pool.length) bars.innerHTML = '<div class="empty" style="width:100%">No submitted attempts yet.</div>';
  }

  function drawTable() {
    const rows = attempts.filter((a) =>
      (dashFilter.testId === 'all' || a.testId === dashFilter.testId) &&
      (dashFilter.status === 'all' ||
        (dashFilter.status === 'pending' && ['submitted', 'grading', 'graded', 'needs_review'].includes(a.status)) ||
        (dashFilter.status === 'reviewed' && a.status === 'reviewed')));
    const tbl = document.getElementById('attTbl');
    if (!rows.length) { tbl.innerHTML = '<tr><td class="empty">No attempts yet — share the student link to begin.</td></tr>'; return; }
    tbl.innerHTML = `
      <tr><th>Student</th><th>Test</th><th>Status</th><th>Score</th><th>Submitted</th><th></th></tr>` +
      rows.map((a) => {
        const s = STATUS_META[a.status] || { label: a.status, cls: '' };
        const tst = tests.find((t) => t.id === a.testId);
        const passChip = a.toMark > 0
          ? ` <span class="chip warn">${a.toMark} to mark</span>`
          : tst && tst.passMark != null && a.totalScore != null
          ? (a.totalScore >= tst.passMark
              ? ' <span class="chip good">Passed</span>'
              : ' <span class="chip bad">Below</span>')
          : '';
        const score = a.totalScore != null ? `<b>${a.totalScore}</b> / ${a.maxScore}${passChip}` : '—';
        return `<tr class="rowlink" data-id="${a.id}">
          <td><b>${esc(a.student.firstName)} ${esc(a.student.lastName)}</b></td>
          <td>${esc(a.testTitle)}</td>
          <td><span class="chip ${s.cls}"><span class="dot"></span>${s.label}</span></td>
          <td>${score}</td>
          <td class="muted">${fmtDate(a.submittedAt || a.startedAt)}</td>
          <td><span class="btn btn-soft btn-sm">Open</span></td></tr>`;
      }).join('');
    tbl.querySelectorAll('tr.rowlink').forEach((tr) => (tr.onclick = () => (location.hash = '#/attempt/' + tr.dataset.id)));
  }
}

/* ---------- attempt review ---------- */
async function renderAttempt(attemptId) {
  const { attempt, test, studentCode } = await tapi('/api/teacher/attempts/' + attemptId);
  const s = STATUS_META[attempt.status] || { label: attempt.status, cls: '' };
  const passages = {};
  (test.sections || []).forEach((x) => (passages[x.id] = x));
  const unmarked = () => test.questions.filter((q) => !attempt.grades[q.id]);

  shell('results', `
    <div class="row" style="margin-bottom:18px">
      <a class="btn btn-ghost btn-sm" href="javascript:history.back()">← Back</a>
      <span class="chip ${s.cls}"><span class="dot"></span>${s.label}</span>
      <span class="spacer"></span>
      ${test.subject === 'georgian' ? '' : `<button class="btn btn-soft btn-sm" id="regradeMissing">Run AI on unmarked</button>
      <button class="btn btn-soft btn-sm" id="regradeAll">Re-run AI (all)</button>`}
      <button class="btn btn-danger btn-sm" id="deleteAttempt">Delete attempt (allow retake)</button>
      <button class="btn btn-primary btn-sm" id="markReviewed">${attempt.status === 'reviewed' ? '✓ Reviewed' : 'Mark as reviewed'}</button>
    </div>
    <div class="card card-pad" style="margin-bottom:18px">
      <div class="row" style="justify-content:space-between">
        <div>
          <h2 style="font-size:19px">${esc(attempt.student.firstName)} ${esc(attempt.student.lastName)}
            ${studentCode ? `<span class="chip accent" style="font-family:ui-monospace,monospace;letter-spacing:.12em;vertical-align:3px">${esc(studentCode)}</span>` : ''}</h2>
          <div class="muted">${esc(test.title)} · ${esc(GRADE_LABEL(test.grade))} · started ${fmtDate(attempt.startedAt)}${attempt.submittedAt ? ' · submitted ' + fmtDate(attempt.submittedAt) : ''}</div>
        </div>
        <div style="text-align:right">
          <div class="t-label" style="font-size:12px;color:var(--ink-3);font-weight:600">TOTAL SCORE</div>
          <div style="font-size:30px;font-weight:700" id="totalScore">${attempt.totalScore != null ? attempt.totalScore : '—'}<span style="font-size:16px;color:var(--ink-3)"> / ${attempt.maxScore}</span></div>
          ${test.passMark != null ? `<div style="margin-top:4px" id="passLine">${attempt.totalScore != null && !unmarked().length
              ? (attempt.totalScore >= test.passMark
                  ? '<span class="chip good"><span class="dot"></span>Passed</span>'
                  : '<span class="chip bad"><span class="dot"></span>Below pass mark</span>')
              : ''}
            <span class="muted" style="margin-left:6px">pass mark: ${test.passMark}</span></div>` : ''}
        </div>
      </div>
    </div>
    ${attempt.status === 'in_progress' ? '' : `<div class="card card-pad" id="markBanner" style="margin-bottom:18px"></div>`}
    <div class="grid" id="qlist"></div>
  `, 'Attempt review', 'Check every answer; enter marks for written work.');

  function drawBanner() {
    const box = document.getElementById('markBanner');
    if (!box) return;
    const left = unmarked();
    const n = attempt.notification;
    box.style.background = left.length ? 'var(--warn-bg)' : '';
    box.innerHTML = `
      <div><b>${left.length
        ? `${left.length} answer${left.length === 1 ? '' : 's'} to mark by hand: question ${left.map((q) => esc(q.number)).join(', ')}`
        : 'Every answer has a mark.'}</b>
        ${left.length ? ' The total and pass/fail are not final until these are marked.' : ''}</div>
      <div class="muted" style="margin-top:4px;font-size:13.5px">${test.subject === 'georgian'
        ? 'Georgian tests are marked by teachers. Multiple-choice answers are pre-marked against the key - please check them; written answers need your mark. The AI checker is not used.'
        : 'Writing and open tasks are always marked by a teacher. Multiple-choice and short answers are marked automatically.'}</div>
      <div class="row muted" style="margin-top:8px;font-size:13px">
        <span>${n && n.sentAt ? `✉️ Notification emailed ${fmtDate(n.sentAt)} to ${esc((n.to || []).join(', '))}`
          : n && n.error ? `✉️ Notification email not sent: ${esc(n.error)}` : '✉️ No notification email sent yet'}</span>
        <button class="btn btn-ghost btn-sm" id="resendNote">${n && n.sentAt ? 'Send again' : 'Send now'}</button>
      </div>`;
    document.getElementById('resendNote').onclick = async () => {
      try {
        const r = await tapi(`/api/teacher/attempts/${attempt.id}/notify`, { method: 'POST' });
        toast('Notification sent to ' + r.to.join(', '));
        renderAttempt(attemptId);
      } catch (e) { toast(e.message); }
    };
  }
  drawBanner();

  const qlist = document.getElementById('qlist');
  for (const q of test.questions) {
    const a = attempt.answers[q.id];
    const g = attempt.grades[q.id];
    const sec = passages[q.sectionId];
    const choiceText = (id) => esc((q.choices.find((c) => c.id === id) || {}).text || '');
    const picked = a ? (Array.isArray(a.choiceIds) && a.choiceIds.length ? a.choiceIds : a.choiceId ? [a.choiceId] : []) : [];
    const answerHtml = (q.type === 'multiple_choice' || q.type === 'multi_select') && picked.length
      ? `<div class="ans-block">${picked.map((id) => `Chose <b>${esc(id)}</b> - ${choiceText(id)}`).join('\n')}</div>`
      : (a && a.text && a.text.trim()
          ? `<div class="ans-block">${esc(a.text)}</div>`
          : '<div class="ans-block muted">No answer</div>');
    const rubric = q.rubricId ? (test.rubrics || []).find((r) => r.id === q.rubricId) : null;
    const keyHtml = q.type === 'multiple_choice'
      ? (q.correctChoiceId ? `<div class="key-block">Correct: <b>${esc(q.correctChoiceId)}</b> - ${choiceText(q.correctChoiceId)}</div>` : '<div class="muted">No key set - assign it in the test editor.</div>')
      : q.type === 'multi_select'
      ? ((q.correctChoiceIds || []).length ? `<div class="key-block">Correct (1 mark each): ${(q.correctChoiceIds || []).map((id) => `<b>${esc(id)}</b> - ${choiceText(id)}`).join('; ')}</div>` : '<div class="muted">No key set.</div>')
      : [
          q.answerKey ? `<div class="key-block"><b>Target answer:</b> ${esc(q.answerKey)}${q.exactWording ? ' <span class="chip">exact wording only</span>' : ''}</div>` : '',
          (q.acceptedAnswers || []).length ? `<div class="ms-box"><b>Accept:</b><ul class="key-list">${q.acceptedAnswers.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '',
          (q.doNotAccept || []).length ? `<div class="ms-box bad"><b>Do not accept:</b><ul class="key-list">${q.doNotAccept.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '',
          q.markScheme ? `<details class="ms-box" ${q.answerKey ? '' : 'open'}><summary style="cursor:pointer"><b>Official mark scheme</b></summary>${md(q.markScheme)}</details>` : '',
          rubric ? `<details class="rubric-box"><summary style="cursor:pointer"><b>Rubric: ${esc(rubric.title)} (${rubric.points} marks)</b></summary>${md(rubric.text)}</details>` : '',
        ].join('') || '<div class="muted">No answer key - marked by criteria below.</div>';
    const srcChip = g ? ({ auto: '<span class="chip">Auto-marked</span>', ai: '<span class="chip accent">AI-marked' + (g.aiConfidence ? ' · ' + esc(g.aiConfidence) : '') + '</span>', teacher: '<span class="chip good">Teacher</span>' })[g.source] || '' : `<span class="chip warn"><span class="dot"></span>${teacherMarked(test, q) ? 'Needs teacher marking' : 'Unmarked'}</span>`;

    const card = el(`<div class="card qcard">
      <div class="qhead">
        <span class="qnum">${esc(q.number)}</span>
        <span class="muted">${sec && sec.title ? esc(sec.title) : ''}</span>
        <span class="qpoints">${q.points} pts</span>
      </div>
      <div class="qprompt">${md(q.prompt)}</div>
      ${q.image ? `<img class="qimg" src="${esc(q.image)}" alt="">` : ''}
      <div class="ans-label">Student answer</div>${answerHtml}
      <div class="ans-label">Key / criteria</div>${keyHtml}
      ${q.type !== 'multiple_choice' && q.type !== 'multi_select' && !teacherMarked(test, q) ? `
        <div class="ans-label">Extra notes for the AI checker${test.keyLock && test.keyLock.locked ? ' - the key is locked, so saving sends this for approval' : ''}</div>
        <div class="row" style="align-items:flex-start">
          <textarea class="input" data-crit rows="2" placeholder="Anything the mark scheme leaves open…" style="flex:1">${esc(q.criteria || '')}</textarea>
          <button class="btn btn-soft btn-sm" data-critsave>Save notes</button>
        </div>` : ''}
      ${g && g.breakdown && g.breakdown.length ? `<div class="ans-label">AI mark by strand / marking point</div><div class="breakdown">${g.breakdown.map((b) => `<span class="chip accent">${esc(b.criterion)}: ${b.score}${b.max != null ? ' / ' + b.max : ''}</span>`).join('')}</div>` : ''}
      ${g && g.feedback ? `<div class="ans-label">AI feedback</div><div class="ai-fb">${esc(g.feedback)}</div>` : ''}
      <div class="grade-row">
        ${srcChip}
        <span class="spacer"></span>
        <label class="muted">Score</label>
        <input class="input score-input" type="number" min="0" max="${q.points}" step="0.5" value="${g && g.score != null ? g.score : ''}">
        <span class="muted">/ ${q.points}</span>
        <button class="btn btn-primary btn-sm">Save</button>
      </div>
      <textarea class="input" placeholder="Feedback (optional, shown to admissions team)" style="margin-top:10px" rows="2">${esc((g && g.feedback) || '')}</textarea>
    </div>`);
    const [scoreInput] = [card.querySelector('.score-input')];
    const critInput = card.querySelector('[data-crit]');
    const critBtn = card.querySelector('[data-critsave]');
    if (critBtn) critBtn.onclick = async () => {
      q.criteria = critInput.value.trim() || null;
      const r = await tapi('/api/teacher/tests/' + test.id, { method: 'PUT', body: { ...test, changeNote: 'AI notes for question ' + q.number + ' (from attempt review)' } });
      toast(r.pending ? 'Key is locked - notes sent for approval' : 'Notes saved for question ' + q.number);
    };
    const fbInput = card.querySelector('textarea:not([data-crit])');
    card.querySelector('.btn-primary').onclick = async () => {
      if (scoreInput.value.trim() === '') return toast('Enter a score before saving');
      const r = await tapi(`/api/teacher/attempts/${attempt.id}/grade`, {
        method: 'PUT',
        body: { questionId: q.id, score: Number(scoreInput.value), feedback: fbInput.value },
      });
      document.getElementById('totalScore').innerHTML =
        `${r.totalScore}<span style="font-size:16px;color:var(--ink-3)"> / ${attempt.maxScore}</span>`;
      attempt.grades[q.id] = { score: Number(scoreInput.value), source: 'teacher' };
      attempt.totalScore = r.totalScore;
      const chip = card.querySelector('.grade-row .chip');
      if (chip) chip.outerHTML = '<span class="chip good">Teacher</span>';
      drawBanner();
      const pl = document.getElementById('passLine');
      if (pl && !unmarked().length) pl.innerHTML = (r.totalScore >= test.passMark
        ? '<span class="chip good"><span class="dot"></span>Passed</span>'
        : '<span class="chip bad"><span class="dot"></span>Below pass mark</span>') + `<span class="muted" style="margin-left:6px">pass mark: ${test.passMark}</span>`;
      toast(`Question ${q.number} saved`);
    };
    qlist.appendChild(card);
  }

  if (document.getElementById('regradeMissing')) {
    document.getElementById('regradeMissing').onclick = () => regrade('missing');
    document.getElementById('regradeAll').onclick = () => regrade('all');
  }
  async function regrade(mode) {
    await tapi(`/api/teacher/attempts/${attempt.id}/regrade`, { method: 'POST', body: { mode } });
    toast('AI grading started — refresh in a moment');
    setTimeout(() => {
      if (location.hash === '#/attempt/' + attemptId) renderAttempt(attemptId);
    }, 6000);
  }
  document.getElementById('deleteAttempt').onclick = async () => {
    if (!confirm('Delete this attempt? The student will be able to take the test again. This cannot be undone.')) return;
    await tapi('/api/teacher/attempts/' + attempt.id, { method: 'DELETE' });
    toast('Attempt deleted — the student can retake the test');
    location.hash = '#/dashboard';
  };
  document.getElementById('markReviewed').onclick = async () => {
    if (attempt.status === 'in_progress') return toast('The student has not finished yet');
    const left = unmarked();
    if (left.length && !confirm(`${left.length} answer(s) still have no mark (question ${left.map((q) => q.number).join(', ')}). Mark as reviewed anyway?`)) return;
    await tapi(`/api/teacher/attempts/${attempt.id}/status`, { method: 'PUT', body: { status: 'reviewed' } });
    toast('Marked as reviewed');
    renderAttempt(attemptId);
  };
}

/* ---------- tests manager ---------- */
async function renderTests() {
  overview = await tapi('/api/teacher/overview');
  const groups = [
    ['Primary — Entrance', (t) => t.division === 'primary'],
    ['Secondary — Entrance', (t) => t.division === 'secondary' && t.track === 'entrance'],
    ['Secondary — Scholarship', (t) => t.division === 'secondary' && t.track === 'scholarship'],
  ];
  const grades = gradesOf(overview.tests);
  if (testsGrade !== 'all' && !grades.includes(testsGrade)) testsGrade = 'all';
  const shown = overview.tests.filter((t) => testsGrade === 'all' || String(t.grade) === testsGrade);
  shell('tests', `<div class="row" style="margin-bottom:6px;flex-wrap:wrap"><span class="muted" style="font-weight:600">Grade</span>
      <div class="seg" id="gradeSeg" style="flex-wrap:wrap">${[['all', 'All'], ...grades.map((g) => [g, g === 'DP' ? 'DP' : g])]
        .map(([v, l]) => `<button data-g="${esc(v)}" class="${testsGrade === v ? 'active' : ''}">${esc(l)}</button>`).join('')}</div>
      <span class="muted">${shown.length} of ${overview.tests.length} tests</span></div>` + groups.map(([label, fn]) => {
    const list = shown.filter(fn);
    if (!list.length) return '';
    return `<div class="section-title"><span>${label}</span></div>
    <div class="card" style="overflow-x:auto"><table class="tbl">
      <tr><th>Test</th><th>Grade</th><th>Subject</th><th>Questions</th><th>Points</th><th>Answer key</th><th>Visible</th><th></th></tr>
      ${list.map((t) => `
        <tr class="rowlink" data-id="${t.id}">
          <td><b>${esc(t.title)}</b>${t.titleKa ? `<div class="muted">${esc(t.titleKa)}</div>` : ''}</td>
          <td>${esc(GRADE_LABEL(t.grade))}</td>
          <td>${(SUBJECT_META[t.subject] || {}).icon || ''} ${(SUBJECT_META[t.subject] || {}).label || t.subject}</td>
          <td>${t.questionCount}</td>
          <td>${t.totalPoints}${t.totalMarks != null && t.totalMarks !== t.totalPoints ? ` <span class="chip bad" title="Official total ${t.totalMarks}">≠ ${t.totalMarks}</span>` : ''}</td>
          <td>${t.officialKey ? '<span class="chip good">Official</span> ' : ''}${t.locked ? '<span class="chip good">🔒 Locked</span> ' : ''}${t.pendingChange ? '<span class="chip warn">Approval pending</span> ' : ''}${t.keysMissing ? `<span class="chip warn">${t.keysMissing} missing</span>` : ''}</td>
          <td>${t.archived ? '<span class="chip">Archived</span>' : t.published ? '<span class="chip good"><span class="dot"></span>Published</span>' : '<span class="chip">Hidden</span>'}</td>
          <td><span class="btn btn-soft btn-sm">Edit</span></td>
        </tr>`).join('')}
    </table></div>`;
  }).join(''), 'Tests', `${overview.tests.length} tests imported. Click one to edit questions, keys and AI marking rules.`);

  document.querySelectorAll('tr.rowlink').forEach((tr) => (tr.onclick = () => (location.hash = '#/test/' + tr.dataset.id)));
  document.querySelectorAll('#gradeSeg button').forEach((b) => (b.onclick = () => { testsGrade = b.dataset.g; renderTests(); }));
}

/* ---------- results ---------- */
async function renderResults() {
  overview = await tapi('/api/teacher/overview');
  const tests = Object.fromEntries(overview.tests.map((t) => [t.id, t]));
  const done = overview.attempts.filter((a) => a.status !== 'in_progress');
  const grades = gradesOf(overview.tests.filter((t) => done.some((a) => a.testId === t.id)));
  const outcome = (a) => {
    const t = tests[a.testId];
    if (a.toMark > 0) return { key: 'marking', html: `<span class="chip warn"><span class="dot"></span>${a.toMark} to mark</span>`, text: a.toMark + ' to mark' };
    if (a.status !== 'reviewed') return { key: 'marking', html: '<span class="chip accent"><span class="dot"></span>To review</span>', text: 'To review' };
    if (!t || t.passMark == null || a.totalScore == null) return { key: 'final', html: '<span class="chip good"><span class="dot"></span>Final</span>', text: 'Final' };
    return a.totalScore >= t.passMark
      ? { key: 'final', html: '<span class="chip good"><span class="dot"></span>Passed</span>', text: 'Passed' }
      : { key: 'final', html: '<span class="chip bad"><span class="dot"></span>Below pass mark</span>', text: 'Below pass mark' };
  };

  shell('results', `
    <div class="row" style="margin-bottom:14px;flex-wrap:wrap">
      <input class="input" id="rQ" placeholder="Search student…" value="${esc(resFilter.q)}" style="max-width:220px">
      <select class="input" id="rGrade" style="width:auto"><option value="all">All grades</option>
        ${grades.map((g) => `<option value="${esc(g)}" ${resFilter.grade === g ? 'selected' : ''}>${esc(GRADE_LABEL(g))}</option>`).join('')}</select>
      <select class="input" id="rSubj" style="width:auto"><option value="all">All subjects</option>
        ${Object.entries(SUBJECT_META).map(([k, m]) => `<option value="${k}" ${resFilter.subject === k ? 'selected' : ''}>${m.label}</option>`).join('')}</select>
      <div class="seg" id="rState">${[['all', 'All'], ['marking', 'To mark / review'], ['final', 'Final']]
        .map(([v, l]) => `<button data-v="${v}" class="${resFilter.state === v ? 'active' : ''}">${l}</button>`).join('')}</div>
      <span class="spacer"></span>
      <button class="btn btn-soft btn-sm" id="rCsv">Download CSV</button>
    </div>
    <div id="rBody"></div>
  `, 'Results', 'Every finished test, by student. Georgian and writing tasks wait for a teacher\'s mark.');

  const rows = () => done.filter((a) => {
    const t = tests[a.testId] || {};
    return (resFilter.grade === 'all' || String(t.grade) === resFilter.grade) &&
      (resFilter.subject === 'all' || t.subject === resFilter.subject) &&
      (resFilter.state === 'all' || outcome(a).key === resFilter.state) &&
      (!resFilter.q || (a.student.firstName + ' ' + a.student.lastName).toLowerCase().includes(resFilter.q.toLowerCase()));
  });

  function draw() {
    const list = rows();
    const body = document.getElementById('rBody');
    if (!list.length) { body.innerHTML = '<div class="card"><div class="empty">No finished tests match.</div></div>'; return; }
    const byStudent = new Map();
    for (const a of list) {
      const k = (a.student.lastName + ' ' + a.student.firstName).toLowerCase();
      if (!byStudent.has(k)) byStudent.set(k, []);
      byStudent.get(k).push(a);
    }
    body.innerHTML = [...byStudent.entries()].sort((x, y) => x[0].localeCompare(y[0])).map(([, atts]) => `
      <div class="section-title"><span>${esc(atts[0].student.firstName)} ${esc(atts[0].student.lastName)}</span>
        <span class="muted">${atts.length} test${atts.length === 1 ? '' : 's'}</span></div>
      <div class="card" style="overflow-x:auto"><table class="tbl">
        <tr><th>Test</th><th>Grade</th><th>Subject</th><th>Score</th><th>%</th><th>Result</th><th>Finished</th><th></th></tr>
        ${atts.map((a) => {
          const t = tests[a.testId] || {};
          const sm = SUBJECT_META[t.subject] || {};
          return `<tr class="rowlink" data-id="${a.id}">
            <td><b>${esc(a.testTitle)}</b></td>
            <td>${t.grade != null ? esc(GRADE_LABEL(t.grade)) : '—'}</td>
            <td>${sm.icon || ''} ${sm.label || esc(t.subject || '')}</td>
            <td>${a.totalScore != null ? `<b>${a.totalScore}</b> / ${a.maxScore}` : '—'}${a.toMark > 0 ? ' <span class="muted">so far</span>' : ''}</td>
            <td>${a.totalScore != null && a.maxScore ? Math.round((a.totalScore / a.maxScore) * 100) + '%' : '—'}</td>
            <td>${outcome(a).html}</td>
            <td class="muted">${fmtDate(a.submittedAt)}${a.autoSubmitted ? ' · time ran out' : ''}</td>
            <td><span class="btn btn-soft btn-sm">${a.toMark > 0 ? 'Mark' : 'Open'}</span></td></tr>`;
        }).join('')}
      </table></div>`).join('');
    body.querySelectorAll('tr.rowlink').forEach((tr) => (tr.onclick = () => (location.hash = '#/attempt/' + tr.dataset.id)));
  }
  draw();

  document.getElementById('rQ').oninput = (e) => { resFilter.q = e.target.value.trim(); draw(); };
  document.getElementById('rGrade').onchange = (e) => { resFilter.grade = e.target.value; draw(); };
  document.getElementById('rSubj').onchange = (e) => { resFilter.subject = e.target.value; draw(); };
  document.querySelectorAll('#rState button').forEach((b) => (b.onclick = () => {
    resFilter.state = b.dataset.v;
    document.querySelectorAll('#rState button').forEach((x) => x.classList.toggle('active', x === b));
    draw();
  }));
  document.getElementById('rCsv').onclick = () => {
    const cell = (v) => {
      let x = String(v == null ? '' : v);
      if (/^[=+\-@]/.test(x)) x = "'" + x; // keep spreadsheets from reading a name as a formula
      return '"' + x.replace(/"/g, '""') + '"';
    };
    const out = [['First name', 'Last name', 'Test', 'Grade', 'Subject', 'Score', 'Max', 'Percent', 'Pass mark', 'Result', 'Answers to mark', 'Finished']];
    for (const a of rows()) {
      const t = tests[a.testId] || {};
      out.push([a.student.firstName, a.student.lastName, a.testTitle, t.grade, (SUBJECT_META[t.subject] || {}).label || t.subject,
        a.totalScore, a.maxScore, a.totalScore != null && a.maxScore ? Math.round((a.totalScore / a.maxScore) * 100) : '',
        t.passMark, outcome(a).text, a.toMark, a.submittedAt]);
    }
    const blob = new Blob(['\ufeff' + out.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' });
    const link = el(`<a download="bga-results-${new Date().toISOString().slice(0, 10)}.csv"></a>`);
    link.href = URL.createObjectURL(blob);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  };
}

/* ---------- test editor ---------- */
const lines = (arr) => (Array.isArray(arr) ? arr.join('\n') : '');
const unlines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
const qTypeLabel = { multiple_choice: 'Multiple choice', multi_select: 'Tick several boxes', short_answer: 'Short answer', open_response: 'Open response' };

// asks for the approver's name + password (and a note) in a small dialog
function approverDialog(title, text, { needNote = false, noteLabel = 'Note' } = {}) {
  return new Promise((resolve) => {
    const bg = el(`
    <div class="modal-bg"><form class="modal">
      <h3>${esc(title)}</h3>
      <p class="muted" style="margin-bottom:14px;font-size:13.5px">${text}</p>
      <div class="field"><label>Your name</label><input class="input" data-name required></div>
      <div class="field"><label>Approver password</label><input class="input" type="password" data-pw required></div>
      ${needNote ? `<div class="field"><label>${esc(noteLabel)}</label><textarea class="input" rows="2" data-note required></textarea></div>` : ''}
      <div class="row" style="margin-top:18px;justify-content:flex-end">
        <button type="button" class="btn btn-ghost" data-x>Cancel</button>
        <button class="btn btn-primary">Confirm</button>
      </div>
    </form></div>`);
    const form = bg.querySelector('form');
    bg.querySelector('[data-x]').onclick = () => { bg.remove(); resolve(null); };
    form.onsubmit = (e) => {
      e.preventDefault();
      const out = {
        name: form.querySelector('[data-name]').value.trim(),
        approverPassword: form.querySelector('[data-pw]').value,
        note: needNote ? form.querySelector('[data-note]').value.trim() : undefined,
      };
      bg.remove();
      resolve(out);
    };
    document.body.appendChild(bg);
    form.querySelector('[data-name]').focus();
  });
}

const FIELD_LABEL = {
  answerKey: 'Target answer', acceptedAnswers: 'Also accept', doNotAccept: 'Do not accept', exactWording: 'Exact wording only',
  markScheme: 'Mark scheme', rubricId: 'Rubric', criteria: 'AI notes', points: 'Marks', number: 'Number', prompt: 'Prompt',
  type: 'Question type', choices: 'Choices', correctChoiceId: 'Correct choice', correctChoiceIds: 'Correct boxes',
  selectCount: 'Boxes to tick', sectionId: 'Section', passage: 'Text / passage', instructions: 'Instructions', title: 'Title',
  text: 'Rubric text', aiRules: 'Test marking rules', totalMarks: 'Official total', markSchemeSource: 'Key source',
};

function lockPanel(test) {
  const lock = test.keyLock || {};
  const p = test.pendingChange;
  const hist = (test.keyHistory || []).slice().reverse();
  const actionLabel = { lock: 'Locked', unlock: 'Unlocked', approve: 'Approved change', reject: 'Rejected change', 'remove-questions': 'Questions removed' };
  const historyHtml = hist.length ? `
    <details style="margin-top:12px"><summary class="muted" style="cursor:pointer">Key history (${hist.length})</summary>
      <ul style="margin:8px 0 0 18px;font-size:13px;display:grid;gap:4px">${hist.map((h) => `<li><b>${esc(actionLabel[h.action] || h.action)}</b> · ${fmtDate(h.at)} · ${esc(h.by || '')}${h.proposedBy ? ' (proposed by ' + esc(h.proposedBy) + ')' : ''}${h.note ? ' - ' + esc(h.note) : ''}${h.changes && h.changes.length ? `<div class="muted">${h.changes.map(esc).join('; ')}</div>` : ''}</li>`).join('')}</ul>
    </details>` : '';
  const pendingHtml = p ? `
    <div style="margin-top:14px;border-top:1px solid var(--line);padding-top:14px">
      <div class="row"><span class="chip warn"><span class="dot"></span>Change waiting for approval</span>
        <span class="muted">proposed ${fmtDate(p.proposedAt)} by ${esc(p.proposedBy || 'Teacher')}</span></div>
      ${p.note ? `<p style="margin-top:8px;font-size:14px">${esc(p.note)}</p>` : ''}
      <div style="overflow-x:auto;margin-top:10px"><table class="tbl diff-tbl">
        <tr><th>Where</th><th>Field</th><th>Approved now</th><th>Proposed</th></tr>
        ${p.changes.map((c) => `<tr><td><b>${esc(c.where)}</b></td><td>${esc(FIELD_LABEL[c.field] || c.field)}</td>
          <td><div class="diff-old">${esc(c.before) || '<span class="muted">(empty)</span>'}</div></td>
          <td><div class="diff-new">${esc(c.after) || '<span class="muted">(empty)</span>'}</div></td></tr>`).join('')}
      </table></div>
      <div class="row" style="margin-top:12px">
        <button class="btn btn-primary btn-sm" id="approveChange">Approve change (approver)</button>
        <button class="btn btn-danger btn-sm" id="rejectChange">Reject / withdraw</button>
      </div>
    </div>` : '';
  return `
  <div class="card card-pad lock-card ${lock.locked ? 'locked' : ''}" style="margin-bottom:18px">
    <div class="row">
      ${lock.locked
        ? `<span class="chip good"><span class="dot"></span>🔒 Answer key locked</span>
           <span class="muted">${lock.lockedBy ? 'by ' + esc(lock.lockedBy) + ' · ' : ''}${fmtDate(lock.lockedAt)}</span>`
        : '<span class="chip warn"><span class="dot"></span>Answer key not locked</span><span class="muted">Anyone signed in can change keys and marks.</span>'}
      <span class="spacer"></span>
      ${lock.locked
        ? '<button class="btn btn-ghost btn-sm" id="unlockKey">Unlock (approver)</button>'
        : '<button class="btn btn-soft btn-sm" id="lockKey">Lock key (approver)</button>'}
    </div>
    ${lock.locked ? `<p class="muted" style="margin-top:10px;font-size:13.5px">Questions, texts, answers, marks, rubrics and AI rules can't change without approval: saving sends your edit to an approver, and marking keeps using the approved key meanwhile. Title, duration, pass mark, instructions and visibility save straight away.</p>` : ''}
    ${test.markSchemeSource ? `<p style="margin-top:8px;font-size:13.5px">📄 <b>Key source:</b> ${esc(test.markSchemeSource)}</p>` : ''}
    ${pendingHtml}
    ${historyHtml}
  </div>`;
}

async function renderTestEditor(testId) {
  const test = await tapi('/api/teacher/tests/' + testId);
  const locked = !!(test.keyLock && test.keyLock.locked);
  if (!Array.isArray(test.rubrics)) test.rubrics = [];
  const sumPts = () => test.questions.reduce((s, q) => s + (q.points || 0), 0);
  shell('tests', `
    <div class="row" style="margin-bottom:18px">
      <a class="btn btn-ghost btn-sm" href="#/tests">← All tests</a>
      <span class="spacer"></span>
      <label class="row" style="gap:8px;font-weight:600;font-size:14px">
        <input type="checkbox" id="pub" ${test.published !== false ? 'checked' : ''} ${test.archived ? 'disabled' : ''} style="width:17px;height:17px;accent-color:var(--accent)"> Published (visible to students)
      </label>
      <button class="btn btn-primary" id="saveTest">${locked ? 'Save (key changes go for approval)' : 'Save changes'}</button>
    </div>
    ${test.archived ? '<div class="card card-pad" style="margin-bottom:18px;background:var(--warn-bg);color:var(--warn)"><b>Archived version.</b> Kept only so earlier attempts can still be reviewed; students never see it.</div>' : ''}
    ${lockPanel(test)}
    <div class="card card-pad" style="margin-bottom:18px">
      <div class="grid" style="grid-template-columns:2fr 1fr 1fr 1fr">
        <div class="field"><label>Title</label><input class="input" id="tTitle" value="${esc(test.title)}"></div>
        <div class="field"><label>Georgian title</label><input class="input" id="tTitleKa" value="${esc(test.titleKa || '')}"></div>
        <div class="field"><label>Duration (minutes)</label><input class="input" id="tDur" type="number" min="5" value="${test.durationMinutes}"></div>
        <div class="field"><label>Pass mark (of <span id="totalPts">${sumPts()}</span> pts)</label>
          <input class="input" id="tPass" type="number" min="0" step="0.5" value="${test.passMark == null ? '' : test.passMark}" placeholder="not set"></div>
      </div>
      <div class="grid" style="grid-template-columns:1fr 3fr">
        <div class="field"><label>Official total marks</label><input class="input" id="tTotal" type="number" min="0" step="0.5" value="${test.totalMarks == null ? '' : test.totalMarks}" placeholder="from the paper"></div>
        <div class="field"><label>Mark scheme source</label><input class="input" id="tSource" value="${esc(test.markSchemeSource || '')}" placeholder="e.g. Cambridge Lower Secondary Stage 6 English Paper 1 mark scheme"></div>
      </div>
      <div id="totalWarn"></div>
      <div class="field"><label>Instructions shown to the student (markdown)</label>
        <textarea class="input" id="tInstr" rows="3">${esc(test.instructions || '')}</textarea></div>
      <div class="field" style="margin-bottom:0"><label>Test-wide marking rules (used by the AI checker)</label>
        <textarea class="input" id="tRules" rows="4" placeholder="e.g. the mark scheme's general marking principles">${esc(test.aiRules || '')}</textarea></div>
    </div>
    ${(test.importNotes && test.importNotes.length) ? `
    <details class="card card-pad" style="margin-bottom:18px">
      <summary style="cursor:pointer;font-weight:700;font-size:15px">📋 Digitization notes (${test.importNotes.length}) - things to check</summary>
      <ul style="margin:12px 0 0 18px;font-size:13.5px;color:var(--ink-2);display:grid;gap:6px">
        ${test.importNotes.map((n) => `<li>${esc(n)}</li>`).join('')}
      </ul>
    </details>` : ''}
    <div class="section-title"><span>Marking rubrics (<span id="rCount">${test.rubrics.length}</span>)</span></div>
    <div class="grid" id="rubeds" style="margin-bottom:10px"></div>
    <div class="row" style="margin-bottom:22px"><button class="btn btn-soft btn-sm" id="addR">+ Add rubric</button>
      <span class="muted">Level descriptors / marking grids for writing and open tasks. Link a rubric to a question below.</span></div>
    <div class="section-title"><span>Questions (<span id="qCount">${test.questions.length}</span>)</span></div>
    <div class="grid" id="qeds"></div>
    <div class="row" style="margin-top:16px">
      <button class="btn btn-soft" id="addQ">+ Add question</button>
      <span class="muted">New questions appear at the end - set the number, marks, type and content, then save.</span>
    </div>
  `, esc(test.title), `${esc(GRADE_LABEL(test.grade))} · ${test.questions.length} questions · questions, answer keys, mark schemes and rubrics.`);

  const qeds = document.getElementById('qeds');
  const refreshTotals = () => {
    const sum = sumPts();
    document.getElementById('totalPts').textContent = sum;
    document.getElementById('qCount').textContent = test.questions.length;
    const official = Number(document.getElementById('tTotal').value);
    document.getElementById('totalWarn').innerHTML = document.getElementById('tTotal').value !== '' && official !== sum
      ? `<div class="chip bad" style="margin:-4px 0 14px"><span class="dot"></span>Questions add up to ${sum}, but the paper's total is ${official}</div>`
      : (document.getElementById('tTotal').value !== '' ? `<div class="chip good" style="margin:-4px 0 14px"><span class="dot"></span>Questions add up to the official total (${sum})</div>` : '');
  };
  document.getElementById('tTotal').oninput = refreshTotals;
  const sectionOptions = (sel) =>
    (test.sections || []).map((s) => `<option value="${esc(s.id)}" ${s.id === sel ? 'selected' : ''}>${esc(s.title || s.id)}</option>`).join('');
  const rubricOptions = (sel) => `<option value="">- none -</option>` +
    test.rubrics.map((r) => `<option value="${esc(r.id)}" ${r.id === sel ? 'selected' : ''}>${esc(r.title || r.id)} (${r.points || '?'} marks)</option>`).join('');

  // ---- rubrics ----
  const rubeds = document.getElementById('rubeds');
  function rCard(r) {
    const card = el(`<div class="card qcard">
      <div class="qhead" style="flex-wrap:wrap;gap:8px">
        <input class="input" data-f="title" value="${esc(r.title || '')}" placeholder="Rubric title" style="flex:1;font-weight:700">
        <label class="muted">marks</label>
        <input class="input score-input" data-f="points" type="number" min="0" step="0.5" value="${r.points || ''}">
        <button class="btn btn-danger btn-sm" data-del title="Delete rubric">✕</button>
      </div>
      <details><summary class="muted" style="cursor:pointer">Show / edit the full rubric (${(r.text || '').length} characters)</summary>
        <textarea class="input" data-f="text" rows="18" style="margin-top:8px;font-family:ui-monospace,monospace;font-size:12.5px">${esc(r.text || '')}</textarea>
        <div class="md-preview" style="margin-top:10px"></div>
      </details>
    </div>`);
    const prev = card.querySelector('.md-preview');
    prev.innerHTML = md(r.text);
    card.querySelector('[data-f="title"]').oninput = (e) => (r.title = e.target.value);
    card.querySelector('[data-f="points"]').oninput = (e) => (r.points = Number(e.target.value) || null);
    card.querySelector('[data-f="text"]').oninput = (e) => { r.text = e.target.value; prev.innerHTML = md(r.text); };
    card.querySelector('[data-del]').onclick = () => {
      const used = test.questions.filter((q) => q.rubricId === r.id).map((q) => q.number);
      if (used.length) return toast('Used by question ' + used.join(', ') + ' - unlink it first');
      test.rubrics = test.rubrics.filter((x) => x !== r);
      card.remove();
      document.getElementById('rCount').textContent = test.rubrics.length;
    };
    return card;
  }
  test.rubrics.forEach((r) => rubeds.appendChild(rCard(r)));
  document.getElementById('addR').onclick = () => {
    let n = test.rubrics.length + 1;
    while (test.rubrics.find((x) => x.id === 'r' + n)) n++;
    const r = { id: 'r' + n, title: 'New rubric', points: null, text: '' };
    test.rubrics.push(r);
    rubeds.appendChild(rCard(r));
    document.getElementById('rCount').textContent = test.rubrics.length;
    qeds.querySelectorAll('[data-rubric]').forEach((s) => { const v = s.value; s.innerHTML = rubricOptions(v); });
  };

  // ---- questions ----
  function qCard(q) {
    const card = el(`<div class="card qcard">
      <div class="qhead" style="flex-wrap:wrap;gap:8px">
        <label class="muted">№</label>
        <input class="input" data-f="number" value="${esc(q.number)}" style="width:80px;text-align:center;font-weight:700">
        <select class="input" data-f="section" style="width:auto" title="Section">${sectionOptions(q.sectionId)}</select>
        <span class="spacer"></span>
        <select class="input" data-f="type" style="width:auto">
          ${Object.entries(qTypeLabel).map(([v, l]) => `<option value="${v}" ${q.type === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
        <label class="muted">marks</label>
        <input class="input score-input" data-f="points" type="number" min="0" step="0.5" value="${q.points}">
        <button class="btn btn-danger btn-sm" data-del title="Delete this question">✕</button>
      </div>
      <div class="field"><label>Prompt (markdown)</label>
        <textarea class="input" data-f="prompt" rows="${Math.min(8, Math.max(2, Math.ceil((q.prompt || '').length / 90)))}" placeholder="Question text…">${esc(q.prompt)}</textarea></div>
      ${q.image ? `<img class="qimg" src="${esc(q.image)}" alt="" style="max-height:200px">` : ''}
      <div class="q-editor" data-zone></div>
    </div>`);
    const zone = card.querySelector('[data-zone]');
    const typeSel = card.querySelector('[data-f="type"]');
    const field = (html, onInput) => {
      const f = el(html);
      const inp = f.querySelector('input:not([type=checkbox]),textarea,select');
      if (inp) inp.oninput = inp.onchange = (e) => onInput(e.target.value);
      zone.appendChild(f);
      return f;
    };
    const renderZone = () => {
      const type = typeSel.value;
      zone.innerHTML = '';
      if (type === 'multiple_choice' || type === 'multi_select') {
        const multi = type === 'multi_select';
        if (!Array.isArray(q.choices)) q.choices = [];
        if (multi && !Array.isArray(q.correctChoiceIds)) q.correctChoiceIds = q.correctChoiceId ? [q.correctChoiceId] : [];
        zone.appendChild(el(`<div class="ans-label" style="margin-top:0">Choices - ${multi ? 'tick every correct box (1 mark each)' : 'select the correct one'}</div>`));
        q.choices.forEach((c) => {
          const checked = multi ? q.correctChoiceIds.includes(c.id) : q.correctChoiceId === c.id;
          const row = el(`<div class="choice-edit">
            <input type="${multi ? 'checkbox' : 'radio'}" name="key-${q.id}" ${checked ? 'checked' : ''} title="Mark as correct">
            <span class="cid" style="font-weight:700;color:var(--accent)">${esc(c.id)}</span>
            <input class="input" value="${esc(c.text)}" style="flex:1" placeholder="Choice text…">
            <button class="btn btn-ghost btn-sm" data-rmc title="Remove choice">✕</button>
          </div>`);
          const box = row.querySelector('input[type=radio],input[type=checkbox]');
          box.onchange = () => {
            if (multi) q.correctChoiceIds = box.checked ? [...new Set([...q.correctChoiceIds, c.id])] : q.correctChoiceIds.filter((x) => x !== c.id);
            else q.correctChoiceId = c.id;
          };
          row.querySelector('input.input').oninput = (e) => (c.text = e.target.value);
          row.querySelector('[data-rmc]').onclick = () => {
            q.choices = q.choices.filter((x) => x !== c);
            if (q.correctChoiceId === c.id) q.correctChoiceId = null;
            if (multi) q.correctChoiceIds = q.correctChoiceIds.filter((x) => x !== c.id);
            renderZone();
          };
          zone.appendChild(row);
        });
        const btnRow = el('<div class="row" style="margin-top:6px"></div>');
        const addBtn = el('<button class="btn btn-soft btn-sm">+ Add choice</button>');
        addBtn.onclick = () => {
          const used = new Set(q.choices.map((c) => c.id));
          const nextId = 'ABCDEFGHIJKLMNOP'.split('').find((L) => !used.has(L)) || 'X' + (q.choices.length + 1);
          q.choices.push({ id: nextId, text: '', image: null });
          renderZone();
        };
        btnRow.appendChild(addBtn);
        if (multi) {
          const sc = el(`<label class="row muted" style="gap:6px">Student may tick <input class="input score-input" type="number" min="1" value="${q.selectCount || q.correctChoiceIds.length || ''}"> boxes</label>`);
          sc.querySelector('input').oninput = (e) => (q.selectCount = Number(e.target.value) || null);
          btnRow.appendChild(sc);
        } else {
          const clearBtn = el('<button class="btn btn-ghost btn-sm">No correct answer (send to AI/manual)</button>');
          clearBtn.onclick = () => { q.correctChoiceId = null; renderZone(); };
          btnRow.appendChild(clearBtn);
        }
        zone.appendChild(btnRow);
      } else {
        const g = el('<div class="grid key-grid"></div>');
        zone.appendChild(g);
        const add = (html, onInput) => { const f = field(html, onInput); g.appendChild(f); };
        add(`<div class="field" style="margin:0"><label>Target answer <span class="muted">(full marks; words in brackets optional)</span></label>
          <textarea class="input" rows="2" placeholder="${type === 'short_answer' ? 'e.g. (most) senior years' : 'leave empty for multi-mark / extended answers'}">${esc(q.answerKey || '')}</textarea></div>`, (v) => (q.answerKey = v.trim() || null));
        add(`<div class="field" style="margin:0"><label>Also accept <span class="muted">(one full-mark answer per line)</span></label>
          <textarea class="input" rows="2" placeholder="e.g. monster&#10;ultimate challenge">${esc(lines(q.acceptedAnswers))}</textarea></div>`, (v) => (q.acceptedAnswers = unlines(v)));
        add(`<div class="field" style="margin:0"><label>Do not accept <span class="muted">(one per line - scores 0)</span></label>
          <textarea class="input" rows="2" placeholder="e.g. senior year">${esc(lines(q.doNotAccept))}</textarea></div>`, (v) => (q.doNotAccept = unlines(v)));
        const ex = el(`<label class="row" style="gap:8px;font-size:14px;margin-top:10px"><input type="checkbox" ${q.exactWording ? 'checked' : ''} style="width:16px;height:16px;accent-color:var(--accent)"> Exact wording only (no paraphrase)</label>`);
        ex.querySelector('input').onchange = (e) => (q.exactWording = e.target.checked);
        zone.appendChild(ex);
      }
      if (type !== 'multiple_choice' && type !== 'multi_select') {
        field(`<div class="field" style="margin:10px 0 0"><label>Official mark scheme for this question (verbatim)</label>
          <textarea class="input" rows="${Math.min(12, Math.max(3, Math.ceil((q.markScheme || '').length / 100)))}" placeholder="Award 1 mark for each of… (copy from the mark scheme)">${esc(q.markScheme || '')}</textarea></div>`, (v) => (q.markScheme = v || null));
        field(`<div class="field" style="margin:10px 0 0"><label>Rubric (level-marked tasks)</label>
          <select class="input" data-rubric>${rubricOptions(q.rubricId)}</select></div>`, (v) => (q.rubricId = v || null));
        field(`<div class="field" style="margin:10px 0 0"><label>Extra notes for the AI checker <span class="muted">(school's own, optional)</span></label>
          <textarea class="input" rows="2" placeholder="Anything the mark scheme leaves open">${esc(q.criteria || '')}</textarea></div>`, (v) => (q.criteria = v || null));
      }
    };
    typeSel.onchange = () => { q.type = typeSel.value; renderZone(); };
    card.querySelector('[data-f="section"]').onchange = (e) => (q.sectionId = e.target.value);
    card.querySelector('[data-f="number"]').oninput = (e) => (q.number = e.target.value);
    card.querySelector('[data-f="points"]').oninput = (e) => { q.points = Number(e.target.value) || 0; refreshTotals(); };
    card.querySelector('[data-f="prompt"]').oninput = (e) => (q.prompt = e.target.value);
    card.querySelector('[data-del]').onclick = () => {
      if (!confirm(`Delete question ${q.number}? Existing attempts keep their marks for it, but students won't see it any more. Save to apply.`)) return;
      test.questions = test.questions.filter((x) => x !== q);
      card.remove();
      refreshTotals();
    };
    renderZone();
    return card;
  }

  test.questions.forEach((q) => qeds.appendChild(qCard(q)));
  refreshTotals();

  document.getElementById('addQ').onclick = () => {
    let n = test.questions.length + 1;
    while (test.questions.find((x) => x.id === 'q' + n)) n++;
    const q = {
      id: 'q' + n,
      sectionId: (test.sections && test.sections.length) ? test.sections[test.sections.length - 1].id : 's1',
      number: String(test.questions.length + 1),
      type: 'multiple_choice',
      prompt: '',
      image: null,
      choices: [
        { id: 'A', text: '', image: null },
        { id: 'B', text: '', image: null },
        { id: 'C', text: '', image: null },
      ],
      correctChoiceId: null,
      answerKey: null,
      points: 1,
      criteria: null,
      paperOnly: false,
    };
    test.questions.push(q);
    const card = qCard(q);
    qeds.appendChild(card);
    refreshTotals();
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.querySelector('[data-f="prompt"]').focus();
  };

  // ---- lock / approval ----
  const reload = () => renderTestEditor(testId);
  const lockBtn = document.getElementById('lockKey');
  if (lockBtn) lockBtn.onclick = async () => {
    const d = await approverDialog('Lock the answer key', 'After locking, nobody can change questions, answers, marks or rubrics of this test without an approver.');
    if (!d) return;
    try { await tapi(`/api/teacher/tests/${test.id}/lock`, { method: 'POST', body: d }); toast('Answer key locked'); reload(); } catch (e) { toast(e.message); }
  };
  const unlockBtn = document.getElementById('unlockKey');
  if (unlockBtn) unlockBtn.onclick = async () => {
    const d = await approverDialog('Unlock the answer key', 'While unlocked, anyone signed in can change the key. This is recorded in the key history.', { needNote: true, noteLabel: 'Reason for unlocking' });
    if (!d) return;
    try { await tapi(`/api/teacher/tests/${test.id}/unlock`, { method: 'POST', body: d }); toast('Answer key unlocked'); reload(); } catch (e) { toast(e.message); }
  };
  const apBtn = document.getElementById('approveChange');
  if (apBtn) apBtn.onclick = async () => {
    const d = await approverDialog('Approve this change', 'The proposed change becomes the official key for all new marking.', { needNote: true, noteLabel: 'Approval note' });
    if (!d) return;
    try { await tapi(`/api/teacher/tests/${test.id}/approve`, { method: 'POST', body: d }); toast('Change approved and applied'); reload(); } catch (e) { toast(e.message); }
  };
  const rjBtn = document.getElementById('rejectChange');
  if (rjBtn) rjBtn.onclick = async () => {
    if (!confirm('Discard the pending change? The approved key stays as it is.')) return;
    try { await tapi(`/api/teacher/tests/${test.id}/reject`, { method: 'POST', body: {} }); toast('Pending change discarded'); reload(); } catch (e) { toast(e.message); }
  };

  document.getElementById('saveTest').onclick = async () => {
    // light validation so a broken question can't reach students
    for (const q of test.questions) {
      if (!String(q.prompt || '').trim())
        return toast(`Question ${q.number}: the prompt is empty`);
      if (q.type === 'multiple_choice' || q.type === 'multi_select') {
        q.choices = (q.choices || []).filter((c) => String(c.text || '').trim() || c.image);
        if (q.choices.length < 2)
          return toast(`Question ${q.number}: needs at least 2 choices`);
        if (q.correctChoiceId && !q.choices.find((c) => c.id === q.correctChoiceId)) q.correctChoiceId = null;
        if (q.type === 'multi_select') q.correctChoiceIds = (q.correctChoiceIds || []).filter((id) => q.choices.find((c) => c.id === id));
      }
      if (q.rubricId && !test.rubrics.find((r) => r.id === q.rubricId)) q.rubricId = null;
    }
    test.title = document.getElementById('tTitle').value.trim() || test.title;
    test.titleKa = document.getElementById('tTitleKa').value.trim() || null;
    test.durationMinutes = Number(document.getElementById('tDur').value) || test.durationMinutes;
    test.instructions = document.getElementById('tInstr').value.trim() || null;
    test.aiRules = document.getElementById('tRules').value.trim() || null;
    const tt = document.getElementById('tTotal').value.trim();
    test.totalMarks = tt === '' ? null : Number(tt);
    test.markSchemeSource = document.getElementById('tSource').value.trim() || null;
    const pm = document.getElementById('tPass').value.trim();
    test.passMark = pm === '' ? null : Math.max(0, Number(pm));
    test.published = document.getElementById('pub').checked;
    if (test.totalMarks != null && test.totalMarks !== sumPts() &&
        !confirm(`The questions add up to ${sumPts()} but the official total is ${test.totalMarks}. Save anyway?`)) return;
    if (locked) {
      const note = prompt('The key is locked: your change will wait for an approver. What are you changing and why?');
      if (note === null) return;
      test.changeNote = note;
    }
    try {
      const r = await tapi('/api/teacher/tests/' + test.id, { method: 'PUT', body: test });
      if (r.pending) { toast(`Sent for approval (${r.changes} change${r.changes === 1 ? '' : 's'})`); reload(); }
      else toast('Test saved');
    } catch (e) { toast(e.message); }
  };
}

/* ---------- students ---------- */
async function renderStudents() {
  const [ov, students] = await Promise.all([
    tapi('/api/teacher/overview'),
    tapi('/api/teacher/students'),
  ]);
  overview = ov;
  shell('students', `
    <div class="card card-pad" style="margin-bottom:18px">
      <h2 style="font-size:16px;margin-bottom:12px">Add a student</h2>
      <form class="row" id="addStudent">
        <input class="input" id="stFn" placeholder="First name" required style="max-width:220px">
        <input class="input" id="stLn" placeholder="Last name" required style="max-width:220px">
        <button class="btn btn-primary">Add student</button>
        <span class="muted">Each student gets a personal access code to sign in with.</span>
      </form>
    </div>
    <div class="card" style="overflow-x:auto"><table class="tbl" id="stTbl"></table></div>
  `, 'Students', `${students.length} student${students.length === 1 ? '' : 's'} — give each their code, and choose which tests they can see.`);

  document.getElementById('addStudent').onsubmit = async (e) => {
    e.preventDefault();
    const firstName = document.getElementById('stFn').value.trim();
    const lastName = document.getElementById('stLn').value.trim();
    if (!firstName || !lastName) return;
    const st = await tapi('/api/teacher/students', { method: 'POST', body: { firstName, lastName } });
    toast(`${st.firstName} added — code ${st.code}`);
    location.hash = '#/student/' + st.id;
  };

  const tbl = document.getElementById('stTbl');
  if (!students.length) {
    tbl.innerHTML = '<tr><td class="empty">No students yet — add the applicants who will write tests.</td></tr>';
    return;
  }
  tbl.innerHTML = `<tr><th>Student</th><th>Access code</th><th>Assigned tests</th><th>Progress</th><th></th></tr>` +
    students.map((st) => {
      const done = st.attempts.filter((a) => a.status !== 'in_progress').length;
      return `<tr class="rowlink" data-id="${st.id}">
        <td><b>${esc(st.firstName)} ${esc(st.lastName)}</b></td>
        <td><span class="chip accent" style="font-family:ui-monospace,monospace;letter-spacing:.12em">${esc(st.code)}</span>
            <button class="btn btn-ghost btn-sm" data-copy="${esc(st.code)}" style="margin-left:6px">Copy</button></td>
        <td>${st.assignedTestIds.length ? `<span class="chip">${st.assignedTestIds.length}</span>` : '<span class="chip warn">none</span>'}</td>
        <td class="muted">${done} / ${st.assignedTestIds.length} submitted</td>
        <td><span class="btn btn-soft btn-sm">Manage</span></td>
      </tr>`;
    }).join('');
  tbl.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    navigator.clipboard.writeText(b.dataset.copy).then(() => toast('Code copied: ' + b.dataset.copy));
  }));
  tbl.querySelectorAll('tr.rowlink').forEach((tr) => (tr.onclick = () => (location.hash = '#/student/' + tr.dataset.id)));
}

async function renderStudentEdit(studentId) {
  const [ov, students] = await Promise.all([
    tapi('/api/teacher/overview'),
    tapi('/api/teacher/students'),
  ]);
  overview = ov;
  const st = students.find((x) => x.id === studentId);
  if (!st) { toast('Student not found'); location.hash = '#/students'; return; }
  const assigned = new Set(st.assignedTestIds || []);
  const attemptByTest = {};
  for (const a of st.attempts) attemptByTest[a.testId] = a;

  const groups = [
    ['Primary — Entrance', (t) => t.division === 'primary'],
    ['Secondary — Entrance', (t) => t.division === 'secondary' && t.track === 'entrance'],
    ['Secondary — Scholarship', (t) => t.division === 'secondary' && t.track === 'scholarship'],
  ];

  shell('students', `
    <div class="row" style="margin-bottom:18px">
      <a class="btn btn-ghost btn-sm" href="#/students">← All students</a>
      <span class="spacer"></span>
      <button class="btn btn-danger btn-sm" id="delStudent">Delete student</button>
      <button class="btn btn-primary" id="saveStudent">Save changes</button>
    </div>
    <div class="card card-pad" style="margin-bottom:18px">
      <div class="row" style="justify-content:space-between;align-items:flex-end">
        <div class="row">
          <div class="field" style="margin:0"><label>First name</label><input class="input" id="edFn" value="${esc(st.firstName)}"></div>
          <div class="field" style="margin:0"><label>Last name</label><input class="input" id="edLn" value="${esc(st.lastName)}"></div>
        </div>
        <div style="text-align:right">
          <div class="t-label" style="font-size:12px;color:var(--ink-3);font-weight:600">ACCESS CODE — give this to the student</div>
          <div class="row" style="justify-content:flex-end;margin-top:6px">
            <span class="chip accent" style="font-family:ui-monospace,monospace;font-size:19px;letter-spacing:.2em;padding:8px 18px">${esc(st.code)}</span>
            <button class="btn btn-ghost btn-sm" id="copyCode">Copy</button>
            <button class="btn btn-ghost btn-sm" id="regenCode">New code</button>
          </div>
        </div>
      </div>
    </div>
    <div class="section-title"><span>Tests visible to ${esc(st.firstName)}</span>
      <span class="muted" id="selCount"></span></div>
    <div class="grid" id="assignGroups"></div>
  `, `${esc(st.firstName)} ${esc(st.lastName)}`, 'Tick the tests this student should see when they sign in with their code.');

  const wrap = document.getElementById('assignGroups');
  const refreshCount = () =>
    (document.getElementById('selCount').textContent = assigned.size + ' selected');
  refreshCount();

  for (const [label, fn] of groups) {
    const list = overview.tests.filter(fn);
    if (!list.length) continue;
    const card = el(`<div class="card card-pad">
      <div class="row" style="justify-content:space-between;margin-bottom:10px">
        <h2 style="font-size:15px">${label}</h2></div>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:8px" data-list></div>
    </div>`);
    const listEl = card.querySelector('[data-list]');
    for (const t of list) {
      const att = attemptByTest[t.id];
      const row = el(`<label class="choice" style="padding:9px 12px ${att ? ';opacity:.85' : ''}">
        <input type="checkbox" ${assigned.has(t.id) ? 'checked' : ''} style="accent-color:var(--accent);width:16px;height:16px;margin-top:2px">
        <span style="font-size:13.5px"><b>${esc(t.title)}</b><br>
          <span class="muted">${esc(GRADE_LABEL(t.grade))} · ${t.durationMinutes} min · ${t.totalPoints} pts</span>
          ${att ? `<br><span class="chip ${att.status === 'in_progress' ? 'warn' : 'good'}" style="margin-top:4px">${att.status === 'in_progress' ? 'in progress' : 'submitted'}</span>` : ''}
        </span>
      </label>`);
      row.querySelector('input').onchange = (e) => {
        if (e.target.checked) assigned.add(t.id); else assigned.delete(t.id);
        refreshCount();
      };
      listEl.appendChild(row);
    }
    wrap.appendChild(card);
  }

  document.getElementById('copyCode').onclick = () =>
    navigator.clipboard.writeText(st.code).then(() => toast('Code copied: ' + st.code));
  document.getElementById('regenCode').onclick = async () => {
    if (!confirm('Generate a new code? The old code will stop working immediately.')) return;
    const updated = await tapi('/api/teacher/students/' + st.id + '/regenerate-code', { method: 'POST' });
    toast('New code: ' + updated.code);
    renderStudentEdit(studentId);
  };
  document.getElementById('delStudent').onclick = async () => {
    if (!confirm(`Delete ${st.firstName} ${st.lastName}? Their code stops working. Submitted attempts are kept.`)) return;
    await tapi('/api/teacher/students/' + st.id, { method: 'DELETE' });
    toast('Student deleted');
    location.hash = '#/students';
  };
  document.getElementById('saveStudent').onclick = async () => {
    await tapi('/api/teacher/students/' + st.id, {
      method: 'PUT',
      body: {
        firstName: document.getElementById('edFn').value,
        lastName: document.getElementById('edLn').value,
        assignedTestIds: [...assigned],
      },
    });
    toast('Student saved');
  };
}

/* ---------- settings ---------- */
async function renderSettings() {
  overview = await tapi('/api/teacher/overview');
  const s = overview.settings;
  shell('settings', `
    <div class="card card-pad" style="max-width:680px">
      <h2 style="font-size:17px;margin-bottom:14px">AI marking</h2>
      <div class="field"><label>Model</label>
        <select class="input" id="sModel">
          ${['claude-sonnet-5', 'claude-opus-5', 'claude-haiku-4-5-20251001'].map((m) => `<option ${s.aiModel === m ? 'selected' : ''}>${m}</option>`).join('')}
        </select></div>
      <div class="field"><label>Anthropic API key ${s.hasApiKey ? '<span class="chip good">configured</span>' : '<span class="chip warn">not set — AI marking is off; answers without keys are flagged for manual review</span>'}</label>
        <input class="input" id="sKey" type="password" placeholder="sk-ant-… (leave empty to keep using the local Claude CLI)"></div>
      <div class="field"><label>Global marking rules (apply to every test; per-test rules are in each test's editor)</label>
        <textarea class="input" id="sRules" rows="5">${esc(s.globalRules || '')}</textarea></div>
      <h2 style="font-size:17px;margin:22px 0 6px">Email notifications</h2>
      <p class="muted" style="font-size:13.5px;margin-bottom:12px">These people get an email each time a student finishes a test.
        ${s.emailTransport ? `<br><span class="chip good">Email delivery is set up (${esc(s.emailTransport)})</span>`
          : '<br><span class="chip warn">Email delivery is not set up on the server yet - nothing is sent until it is (see the README)</span>'}</p>
      <div class="field"><label>Recipients (one per line)</label>
        <textarea class="input" id="sMails" rows="3">${esc((s.notifyEmails || []).join('\n'))}</textarea></div>
      <button class="btn btn-soft btn-sm" id="testMail" style="margin-bottom:6px">Save &amp; send a test email</button>
      <h2 style="font-size:17px;margin:22px 0 14px">Access</h2>
      <div class="field"><label>Teacher password</label>
        <input class="input" id="sPw" type="text" placeholder="leave empty to keep current"></div>
      <h2 style="font-size:17px;margin:22px 0 6px">Answer-key approver</h2>
      <p class="muted" style="font-size:13.5px;margin-bottom:12px">Locked answer keys can only be changed, unlocked or locked with this password. Give it only to the person who approves key changes.
        ${s.approverFromEnv ? '<br><span class="chip good">Set by the server (APPROVER_PASSWORD)</span>' : s.hasApproverPassword ? '<br><span class="chip good">Set</span>' : '<br><span class="chip warn">Not set yet - nobody can approve, lock or unlock keys until it is</span>'}</p>
      ${s.approverFromEnv ? '' : `
      ${s.hasApproverPassword ? `<div class="field"><label>Current approver password (needed to change it)</label>
        <input class="input" id="sApCur" type="password" autocomplete="off"></div>` : ''}
      <div class="field"><label>${s.hasApproverPassword ? 'New approver password' : 'Approver password'}</label>
        <input class="input" id="sAp" type="password" autocomplete="new-password" placeholder="at least 6 characters; leave empty to keep"></div>`}
      <button class="btn btn-primary" id="saveSettings">Save settings</button>
    </div>
  `, 'Settings', 'AI checker configuration and portal access.');

  document.getElementById('testMail').onclick = async () => {
    try {
      await tapi('/api/teacher/settings', { method: 'PUT', body: { notifyEmails: document.getElementById('sMails').value } });
      const r = await tapi('/api/teacher/notify-test', { method: 'POST' });
      toast('Test email sent to ' + r.to.join(', '));
    } catch (e) { toast(e.message); }
  };
  document.getElementById('saveSettings').onclick = async () => {
    const body = {
      notifyEmails: document.getElementById('sMails').value,
      aiModel: document.getElementById('sModel').value,
      globalRules: document.getElementById('sRules').value,
    };
    const key = document.getElementById('sKey').value.trim();
    if (key) body.anthropicApiKey = key;
    const pw = document.getElementById('sPw').value.trim();
    if (pw) body.teacherPassword = pw;
    const ap = document.getElementById('sAp');
    if (ap && ap.value.trim()) {
      body.approverPassword = ap.value.trim();
      const cur = document.getElementById('sApCur');
      if (cur) body.currentApproverPassword = cur.value;
    }
    try {
      await tapi('/api/teacher/settings', { method: 'PUT', body });
      toast('Settings saved');
      if (body.approverPassword) renderSettings();
    } catch (e) { toast(e.message); }
  };
}

/* ---------- icons ---------- */
function ico(name) {
  const m = {
    dash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6"/><path d="M9 13h6M9 17h6"/></svg>',
    cog: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3.2"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14.2 3h-4l-.4 2.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2l.4 2.7h4l.4-2.7a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3 8-8"/><path d="M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h10"/></svg>',
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5"/><circle cx="17.5" cy="9.5" r="2.6"/><path d="M15.9 15.2c2.7.2 4.8 1.8 5.6 4.8"/></svg>',
  };
  return m[name] || '';
}
