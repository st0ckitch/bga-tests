// Teacher portal: dashboard / attempt review / test editor / settings
const app = document.getElementById('app');
let token = sessionStorage.getItem('bga_teacher_token');
let account = null;  // set for a subject teacher, who only marks tests
let overview = null; // { tests, attempts, settings }
let dashFilter = { testId: 'all', status: 'all' };

const STATUS_META = {
  in_progress:  { label: 'In progress',  cls: '' },
  submitted:    { label: 'Submitted',    cls: 'accent' },
  grading:      { label: 'Checking…',  cls: 'accent busy' },
  graded:       { label: 'Checked',    cls: 'good' },
  needs_review: { label: 'Needs review', cls: 'warn' },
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

window.addEventListener('hashchange', () => { window.scrollTo(0, 0); route(); });
route();

async function route() {
  if (!token) return renderLogin();
  const h = location.hash || '#/dashboard';
  const [, page, arg] = h.split('/');
  try {
    if (!overview) { overview = await tapi('/api/teacher/overview'); account = overview.account; }
    if (page === 'attempt' && arg) return await renderAttempt(arg);
    if (account) return await renderDashboard();
    if (page === 'tests') return await renderTests();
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
    <form class="card landing-card" id="loginForm">
      <img class="logo" src="/img/bga-logo-blue.png" width="668" height="151" alt="British-Georgian Academy">
      <h1>Teacher portal</h1>
      <p>Sign in to see results, mark answers and edit tests.</p>
      <div class="field"><label for="pw">Password</label>
        <input class="input" type="password" id="pw" required autofocus></div>
      <button class="btn btn-primary wide">Sign in</button>
      <a class="back-link" href="/">Back to start</a>
    </form>
  </div>`;
  document.getElementById('loginForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/session/teacher', { method: 'POST', body: { password: document.getElementById('pw').value } });
      token = r.token;
      overview = null;
      if (!location.hash.startsWith('#/attempt/')) location.hash = '#/dashboard';
      sessionStorage.setItem('bga_teacher_token', token);
      route();
    } catch (err) { toast(err.status === 401 ? 'Wrong password' : err.message); }
  };
}

/* ---------- shell ---------- */
function shell(active, contentHtml, title, sub) {
  app.innerHTML = `
  <div class="shell">
    <aside class="sidebar">
      <div class="brand"><img class="logo" src="/img/bga-logo-white.png" width="668" height="151" alt="British-Georgian Academy"><div class="brand-sub">${account ? esc(account.name) + ', ' + esc((SUBJECT_META[account.subject] || {}).label || '') : 'Teacher portal'}</div></div>
      <a class="nav-item ${active === 'dashboard' ? 'active' : ''}" href="#/dashboard">${ico('dash')} Results</a>
${account ? '' : `      <a class="nav-item ${active === 'students' ? 'active' : ''}" href="#/students">${ico('users')} Students</a>
      <a class="nav-item ${active === 'tests' ? 'active' : ''}" href="#/tests">${ico('doc')} Tests</a>
      <a class="nav-item ${active === 'settings' ? 'active' : ''}" href="#/settings">${ico('cog')} Settings</a>`}
      <a class="nav-item nav-gap" href="/" id="signOut">${ico('home')} Sign out</a>
    </aside>
    <main class="main">
      <div class="topbar">
        <div><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div>
      </div>
      <div id="content">${contentHtml}</div>
    </main>
  </div>`;
  document.getElementById('signOut').onclick = () => sessionStorage.removeItem('bga_teacher_token');
}

/* ---------- dashboard ---------- */
async function renderDashboard() {
  overview = await tapi('/api/teacher/overview');
  const { attempts, tests } = overview;
  const submitted = attempts.filter((a) => a.status !== 'in_progress');
  const pending = attempts.filter((a) => ['submitted', 'grading', 'needs_review', 'graded'].includes(a.status));
  const reviewed = attempts.filter((a) => a.status === 'reviewed');
  const toMark = attempts.filter((a) => a.status === 'needs_review').length;
  // a score is final only once every answer, writing included, has a mark
  const isFinal = (a) => a.totalScore != null && a.maxScore && ['graded', 'reviewed'].includes(a.status);
  const finals = submitted.filter(isFinal);
  const avg = finals.length ? Math.round(finals.reduce((s, a) => s + (a.totalScore / a.maxScore) * 100, 0) / finals.length) + '%' : '–';
  const passMark = (a) => (tests.find((t) => t.id === a.testId) || {}).passMark;
  const withMark = finals.filter((a) => passMark(a) != null);
  const live = attempts.length - submitted.length;

  shell('dashboard', `
    <div class="bento">
      <div class="queue">
        <div><div class="big">${pending.length}</div>
          <p>${pending.length === 1 ? 'test' : 'tests'} waiting for your review${toMark ? `,<br>${toMark} with answers left to mark` : ''}</p></div>
        ${pending.length ? '<button class="btn btn-go" id="openNext">Review the next one</button>' : ''}
      </div>
      <div class="tiles">
        <div class="card tile"><div class="t-label">Submitted</div><div class="t-value">${submitted.length}</div><div class="t-foot">${live} in progress now</div></div>
        <div class="card tile"><div class="t-label">Reviewed</div><div class="t-value">${reviewed.length}</div><div class="t-foot">of ${submitted.length} submitted</div></div>
        <div class="card tile"><div class="t-label">Average score</div><div class="t-value">${avg}</div><div class="t-foot">fully marked tests</div></div>
        <div class="card tile"><div class="t-label">Passed</div><div class="t-value">${withMark.length ? withMark.filter((a) => a.totalScore >= passMark(a)).length + '<span class="muted" style="font-size:20px"> / ' + withMark.length + '</span>' : '–'}</div><div class="t-foot">tests with a pass mark</div></div>
      </div>
    </div>

    <div class="card chart-wrap">
      <div class="chart-head">
        <div class="chart-title">How scores are spread</div>
        <select class="input" id="chartTest" aria-label="Filter by test"></select>
      </div>
      <div class="bars" id="bars"></div>
    </div>

    <div class="section-title"><span>All results</span><span class="row" id="attFilters"><input class="input search" id="attSearch" type="search" placeholder="Find a student" aria-label="Find a student"></span></div>
    <div class="card scroll-x"><table class="tbl stack" id="attTbl"></table></div>
  `, 'Results');

  const nextBtn = document.getElementById('openNext');
  if (nextBtn) nextBtn.onclick = () => {
    const oldest = [...pending].sort((a, b) => (a.submittedAt || '').localeCompare(b.submittedAt || ''));
    location.hash = '#/attempt/' + (oldest.find((a) => a.status !== 'grading') || oldest[0]).id;
  };
  document.getElementById('attSearch').oninput = () => drawTable();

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
    b.onclick = () => {
      dashFilter.status = val;
      seg.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
      drawTable();
    };
    seg.appendChild(b);
  }
  f.appendChild(seg);

  drawChart();
  drawTable();
  // keep the list current while Claude is checking something
  const tbl0 = document.getElementById('attTbl');
  if (attempts.some((a) => a.status === 'grading')) setTimeout(() => {
    if (document.getElementById('attTbl') !== tbl0) return;
    const search = document.getElementById('attSearch');
    if (!search.value && document.activeElement !== search) { const y = scrollY; renderDashboard().then(() => window.scrollTo(0, y)).catch(() => {}); }
  }, 6000);

  function drawChart() {
    const pool = finals.filter((a) => dashFilter.testId === 'all' || a.testId === dashFilter.testId);
    const buckets = Array(10).fill(0);
    for (const a of pool) buckets[Math.min(9, Math.floor((a.totalScore / a.maxScore) * 10))]++;
    const max = Math.max(1, ...buckets);
    document.getElementById('bars').innerHTML = pool.length ? buckets.map((n, i) => `
      <div class="bar-col">
        <div class="bar-n">${n || ''}</div>
        <div class="bar" style="height:${(n / max) * 72}%;animation-delay:${i * 40}ms;${n ? '' : 'background:var(--line)'}"></div>
        <div class="bar-x">${i * 10}%</div>
      </div>`).join('') : '<div class="empty" style="width:100%">Scores appear here once tests are fully marked.</div>';
  }

  function drawTable() {
    const find = document.getElementById('attSearch').value.trim().toLowerCase();
    const rows = attempts.filter((a) =>
      (dashFilter.testId === 'all' || a.testId === dashFilter.testId) &&
      (!find || (a.student.firstName + ' ' + a.student.lastName).toLowerCase().includes(find)) &&
      (dashFilter.status === 'all' ||
        (dashFilter.status === 'pending' && ['submitted', 'grading', 'graded', 'needs_review'].includes(a.status)) ||
        (dashFilter.status === 'reviewed' && a.status === 'reviewed')));
    const tbl = document.getElementById('attTbl');
    if (!rows.length) { tbl.innerHTML = `<tr class="rowlink"><td class="empty">${attempts.length ? 'Nothing matches. Try another filter.' : 'No tests taken yet. Add a student and give them their code to begin.'}</td></tr>`; return; }
    tbl.innerHTML = `
      <tr><th>Student</th><th>Test</th><th>Status</th><th>Score</th><th>Submitted</th><th></th></tr>` +
      rows.map((a) => {
        const s = STATUS_META[a.status] || { label: a.status, cls: '' };
        const tst = tests.find((t) => t.id === a.testId) || {};
        const pass = tst.passMark != null && isFinal(a)
          ? (a.totalScore >= tst.passMark ? ' <span class="chip good">Passed</span>' : ' <span class="chip bad">Below</span>') : '';
        return `<tr class="rowlink" data-id="${esc(a.id)}">
          <td><div class="person"><span class="avatar">${esc(initials(a.student))}</span><b>${esc(a.student.firstName)} ${esc(a.student.lastName)}</b></div></td>
          <td>${esc(a.testTitle)}</td>
          <td><span class="chip ${s.cls}"><span class="dot"></span>${s.label}</span></td>
          <td class="score-cell">${a.totalScore != null ? `<b>${a.totalScore}</b> / ${a.maxScore}${isFinal(a) ? pass : ' <span class="muted">so far</span>'}<div class="meter"><i style="width:${a.maxScore ? (a.totalScore / a.maxScore) * 100 : 0}%"></i></div>` : '<span class="muted">Not marked</span>'}</td>
          <td class="muted">${a.submittedAt ? fmtDate(a.submittedAt) : 'Started ' + fmtDate(a.startedAt)}</td>
          <td><a class="btn btn-soft btn-sm" href="#/attempt/${esc(a.id)}">Open</a></td></tr>`;
      }).join('');
    tbl.querySelectorAll('tr[data-id]').forEach((tr) => (tr.onclick = () => (location.hash = '#/attempt/' + tr.dataset.id)));
  }
}

/* ---------- attempt review ---------- */
async function renderAttempt(attemptId) {
  const { attempt, test, studentCode, teacherMarkedIds = [] } = await tapi('/api/teacher/attempts/' + attemptId);
  if (!test) throw new Error('The test for this attempt no longer exists');
  const byHand = new Set(teacherMarkedIds);
  const s = STATUS_META[attempt.status] || { label: attempt.status, cls: '' };
  const passages = {};
  (test.sections || []).forEach((x) => (passages[x.id] = x));
  const marked = (q) => attempt.grades[q.id] && typeof attempt.grades[q.id].score === 'number';
  const unmarked = () => test.questions.filter((q) => !marked(q));
  const submitted = attempt.status !== 'in_progress';
  const an = attempt.analysis;

  shell('dashboard', `
    <div class="toolbar">
      <a class="btn btn-ghost btn-sm" href="#/dashboard">All results</a>
      <span class="chip ${s.cls}"><span class="dot"></span>${s.label}</span>
      <span class="spacer"></span>
      ${account ? '' : '<button class="btn btn-danger btn-sm" id="deleteAttempt">Delete, allow retake</button>'}
      ${submitted ? `<button class="btn btn-soft btn-sm" id="regradeMissing">Check unmarked with Claude</button>
      <button class="btn btn-soft btn-sm" id="regradeAll">Check all again</button>
      <button class="btn btn-primary btn-sm" id="markReviewed">${attempt.status === 'reviewed' ? 'Reviewed' : 'Mark as reviewed'}</button>` : ''}
    </div>
    <div class="card review-head">
      ${subjectIco(test.subject)}
      <div><h2>${esc(attempt.student.firstName)} ${esc(attempt.student.lastName)}
          ${studentCode ? `<span class="chip accent code-chip">${esc(studentCode)}</span>` : ''}</h2>
        <div style="margin-top:6px">${esc(test.title)}</div>
        <div class="muted">Started ${fmtDate(attempt.startedAt)}${attempt.submittedAt ? ', submitted ' + fmtDate(attempt.submittedAt) : ''}${attempt.autoSubmitted ? ' (time ran out)' : ''}</div>
        <div id="passBox" style="margin-top:10px"></div></div>
      <div class="ring" id="ring"></div>
    </div>
    <div id="handBox"></div>
    ${an ? `<section class="insight">
      <h3>Overview by Claude</h3>
      <p class="lead">${esc(an.summary)}</p>
      <div class="insight-grid">
        ${an.topics && an.topics.length ? `<div><h4>By topic</h4>${an.topics.map((t) => `<div class="topic"><div><span>${esc(t.name)}</span><b>${Number(t.score)} / ${Number(t.max)}</b></div><div class="meter"><i style="width:${(t.score / t.max) * 100}%"></i></div></div>`).join('')}</div>` : ''}
        ${an.strengths && an.strengths.length ? `<div><h4>Doing well</h4><ul>${an.strengths.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
        ${an.gaps && an.gaps.length ? `<div><h4>To work on</h4><ul>${an.gaps.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      </div>
      <p class="note">Written ${fmtDate(an.at)} from the marks at that time.${byHand.size ? ' Writing tasks are not included: you mark those.' : ''}</p>
    </section>` : ''}
    <div class="review-tools"><div class="seg" id="qFilter"></div></div>
    <div class="grid" id="qlist"></div>
  `, 'Review');

  function drawScore() {
    const total = attempt.totalScore;
    const pct = total != null && attempt.maxScore ? Math.min(1, total / attempt.maxScore) : 0;
    const len = 2 * Math.PI * 54;
    document.getElementById('ring').innerHTML = `<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="54"/><circle cx="60" cy="60" r="54" stroke-dasharray="${len}" stroke-dashoffset="${len * (1 - pct)}" ${pct ? '' : 'style="stroke:none"'}/></svg><div><b>${total != null ? total : '–'}</b><span>of ${attempt.maxScore}</span></div>`;
    const open = submitted && attempt.status !== 'grading' ? unmarked() : [];
    document.getElementById('passBox').innerHTML = test.passMark == null ? '' :
      (total != null && submitted && !unmarked().length
        ? (total >= test.passMark ? '<span class="chip good">Passed</span> ' : '<span class="chip bad">Below pass mark</span> ') : '') +
      `<span class="muted">Pass mark ${test.passMark}</span>`;
    const box = document.getElementById('handBox');
    box.innerHTML = open.length ? `<div class="notice"><span>${open.length} answer${open.length === 1 ? '' : 's'} still need${open.length === 1 ? 's' : ''} your mark. The score so far does not include ${open.length === 1 ? 'it' : 'them'}.</span><button class="btn btn-go btn-sm">Go to ${open.length === 1 ? 'it' : 'the first'}</button></div>` : '';
    if (open.length) box.querySelector('button').onclick = () => {
      setFilter('all');
      document.getElementById('rq-' + open[0].id).scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    drawFilter();
  }
  let filter = 'all';
  const lost = (q) => marked(q) && attempt.grades[q.id].score < q.points;
  function drawFilter() {
    const seg = document.getElementById('qFilter');
    seg.innerHTML = [['all', 'All questions', test.questions.length], ['open', 'Need your mark', unmarked().length], ['lost', 'Lost marks', test.questions.filter(lost).length]]
      .map(([v, l, n]) => `<button data-v="${v}" class="${filter === v ? 'active' : ''}">${l} ${n}</button>`).join('');
    seg.querySelectorAll('button').forEach((b) => (b.onclick = () => setFilter(b.dataset.v)));
  }
  function setFilter(v) {
    filter = v;
    for (const q of test.questions)
      document.getElementById('rq-' + q.id).classList.toggle('hidden', !(v === 'all' || (v === 'open' ? !marked(q) : lost(q))));
    drawFilter();
  }

  const qlist = document.getElementById('qlist');
  for (const q of test.questions) {
    const a = attempt.answers[q.id];
    const g = attempt.grades[q.id];
    const sec = passages[q.sectionId];
    const choiceText = (id) => esc(((q.choices || []).find((c) => c.id === id) || {}).text || '');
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
    const srcChip = g ? ({ auto: '<span class="chip">Auto-marked</span>', ai: '<span class="chip accent">Checked by Claude' + (g.aiConfidence ? ', ' + esc(g.aiConfidence) + ' confidence' : '') + '</span>', teacher: '<span class="chip good">Marked by teacher</span>' })[g.source] || '' : byHand.has(q.id) ? '<span class="chip warn">Writing: you mark this</span>' : '<span class="chip warn">Not marked yet</span>';

    const card = el(`<div class="card qcard" id="rq-${esc(q.id)}">
      <div class="qhead">
        <span class="qnum">${esc(q.number)}</span>
        <span class="muted">${sec && sec.title ? esc(sec.title) : ''}</span>
        <span class="qpoints">${q.points} pts</span>
      </div>
      <div class="qprompt">${md(q.prompt)}</div>
      ${q.image ? `<img class="qimg" src="${esc(q.image)}" alt="">` : ''}
      <div class="ans-label">Student answer</div>${answerHtml}
      <div class="ans-label">Key / criteria</div>${keyHtml}
      ${!account && q.type !== 'multiple_choice' && q.type !== 'multi_select' ? `
        <details ${byHand.has(q.id) && q.criteria ? 'open' : ''}><summary class="ans-label">Marking notes${test.keyLock && test.keyLock.locked ? ' (the key is locked, so saving sends them for approval)' : ''}</summary>
        <div class="row" style="align-items:flex-start">
          <textarea class="input" data-crit rows="2" placeholder="Anything the mark scheme leaves open…" style="flex:1">${esc(q.criteria || '')}</textarea>
          <button class="btn btn-soft btn-sm" data-critsave>Save notes</button>
        </div></details>` : ''}
      ${g && g.breakdown && g.breakdown.length ? `<div class="ans-label">Marks by point</div><div class="breakdown">${g.breakdown.map((b) => `<span class="chip accent">${esc(b.criterion)}: ${b.score}${b.max != null ? ' / ' + b.max : ''}</span>`).join('')}</div>` : ''}
      ${g && g.feedback ? `<div class="ans-label">${g.source === 'teacher' ? 'Feedback' : 'Why this mark'}</div><div class="ai-fb">${esc(g.feedback)}</div>` : ''}
      <div class="grade-row">
        ${srcChip}
        <span class="spacer"></span>
        <label class="muted">Score</label>
        <input class="input score-input" type="number" min="0" max="${q.points}" step="0.5" value="${g && g.score != null ? g.score : ''}">
        <span class="muted">/ ${q.points}</span>
        <button class="btn btn-primary btn-sm" data-save>Save mark</button>
      </div>
      <textarea class="input" placeholder="Feedback for the admissions team (optional)" aria-label="Feedback" style="margin-top:10px" rows="2">${esc((g && g.feedback) || '')}</textarea>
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
    scoreInput.onkeydown = (e) => { if (e.key === 'Enter') card.querySelector('[data-save]').click(); };
    card.querySelector('[data-save]').onclick = async () => {
      if (scoreInput.value.trim() === '') return toast('Enter a score before saving');
      const r = await tapi(`/api/teacher/attempts/${attempt.id}/grade`, {
        method: 'PUT',
        body: { questionId: q.id, score: Number(scoreInput.value), feedback: fbInput.value },
      });
      attempt.grades[q.id] = { score: Number(scoreInput.value), maxPoints: q.points, source: 'teacher' };
      attempt.totalScore = r.totalScore;
      card.querySelector('.grade-row .chip').outerHTML = '<span class="chip good">Marked by teacher</span>';
      drawScore();
      toast(`Question ${q.number} saved`);
    };
    qlist.appendChild(card);
  }

  drawScore();
  const on = (id, fn) => { const b = document.getElementById(id); if (b) b.onclick = fn; };
  // while Claude is checking, the page is locked; it opens by itself with the result
  const here = () => location.hash === '#/attempt/' + attemptId && document.getElementById('qlist') === qlist;
  let lock = null;
  function showLock(c) {
    if (!lock) {
      lock = el(`<div class="checking" role="alertdialog" aria-modal="true" aria-labelledby="chkT">
        <div class="checking-box"><img class="symbol" src="/img/bga-symbol.png" width="310" height="506" alt="">
          <h2 id="chkT">Claude is checking this test</h2>
          <p role="status"></p><div class="meter"><i></i></div>
          <p class="muted">The page is locked so no marks get mixed up. It opens by itself when checking is finished.</p>
          <a class="btn btn-ghost" href="#/dashboard">Back to results</a></div></div>`);
      app.querySelector('.shell').inert = true;
      app.appendChild(lock);
      lock.querySelector('a').focus();
    }
    const all = c && c.total;
    lock.querySelector('[role=status]').textContent = !all ? 'Getting started…'
      : c.done < all ? `${c.done} of ${all} answers checked` : 'Writing the overview…';
    lock.querySelector('.meter').classList.toggle('waiting', !all);
    lock.querySelector('.meter i').style.width = all ? Math.max(4, (c.done / all) * 95) + '%' : '';
  }
  async function watch() {
    if (!here()) return;
    const now = await tapi('/api/teacher/attempts/' + attemptId).catch(() => null);
    if (!here()) return;
    if (now && now.attempt.status !== 'grading') {
      await renderAttempt(attemptId);
      return toast('Checking is finished');
    }
    if (now) showLock(now.attempt.checking);
    setTimeout(watch, 2000);
  }
  if (attempt.status === 'grading') { showLock(attempt.checking); setTimeout(watch, 2000); }
  on('regradeMissing', () => regrade('missing'));
  on('regradeAll', async () => {
    if (await askModal({ title: 'Check all answers again?', text: 'Claude checks every answer again except the ones a teacher has marked and the writing tasks.', ok: 'Check again' })) regrade('all');
  });
  async function regrade(mode) {
    await tapi(`/api/teacher/attempts/${attempt.id}/regrade`, { method: 'POST', body: { mode } });
    showLock();
    setTimeout(watch, 1500);
  }
  on('deleteAttempt', async () => {
    if (!await askModal({ title: 'Delete this attempt?', text: 'All answers and marks are lost and the student can take the test again. This cannot be undone.', ok: 'Delete', danger: true })) return;
    await tapi('/api/teacher/attempts/' + attempt.id, { method: 'DELETE' });
    toast('Attempt deleted. The student can retake the test.');
    location.hash = '#/dashboard';
  });
  on('markReviewed', async () => {
    const n = unmarked().length;
    if (n && !await askModal({ title: `${n} answer${n === 1 ? ' has' : 's have'} no mark`, text: 'They count as 0 in the final score. Mark as reviewed anyway?', ok: 'Mark as reviewed' })) return;
    await tapi(`/api/teacher/attempts/${attempt.id}/status`, { method: 'PUT', body: { status: 'reviewed' } });
    toast('Marked as reviewed');
    renderAttempt(attemptId);
  });
}

/* ---------- tests manager ---------- */
async function renderTests() {
  overview = await tapi('/api/teacher/overview');
  const groups = [
    ['Primary — Entrance', (t) => t.division === 'primary'],
    ['Secondary — Entrance', (t) => t.division === 'secondary' && t.track === 'entrance'],
    ['Secondary — Scholarship', (t) => t.division === 'secondary' && t.track === 'scholarship'],
  ];
  shell('tests', `<div class="toolbar"><input class="input search" id="tSearch" type="search" placeholder="Find a test" aria-label="Find a test"><div class="seg" id="tSubj">${[['', 'All'], ...Object.entries(SUBJECT_META).map(([k, v]) => [k, v.label])].map(([k, l]) => `<button data-s="${k}" class="${k ? '' : 'active'}">${l}</button>`).join('')}</div></div>` + groups.map(([label, fn]) => {
    const list = overview.tests.filter(fn);
    if (!list.length) return '';
    return `<section data-group><div class="section-title"><span>${label}</span></div>
    <div class="card scroll-x"><table class="tbl stack">
      <tr><th>Test</th><th>Grade</th><th>Subject</th><th>Questions</th><th>Points</th><th>Answer key</th><th>Visible</th><th></th></tr>
      ${list.map((t) => `
        <tr class="rowlink" data-id="${t.id}" data-s="${esc(t.subject)}" data-t="${esc((t.title + ' ' + (t.titleKa || '')).toLowerCase())}">
          <td><b>${esc(t.title)}</b>${t.titleKa ? `<div class="muted">${esc(t.titleKa)}</div>` : ''}</td>
          <td style="white-space:nowrap">${esc(GRADE_LABEL(t.grade))}</td>
          <td><div class="person">${subjectIco(t.subject)}${(SUBJECT_META[t.subject] || {}).label || esc(t.subject)}</div></td>
          <td data-u="questions">${t.questionCount}</td>
          <td data-u="points">${t.totalPoints}${t.totalMarks != null && t.totalMarks !== t.totalPoints ? ` <span class="chip bad" title="Official total ${t.totalMarks}">≠ ${t.totalMarks}</span>` : ''}</td>
          <td>${t.officialKey ? '<span class="chip good">Official</span> ' : ''}${t.locked ? '<span class="chip good">Locked</span> ' : ''}${t.pendingChange ? '<span class="chip warn">Approval pending</span> ' : ''}${t.keysMissing ? `<span class="chip warn">${t.keysMissing} missing</span>` : ''}</td>
          <td>${t.archived ? '<span class="chip">Archived</span>' : t.published ? '<span class="chip good"><span class="dot"></span>Published</span>' : '<span class="chip">Hidden</span>'}</td>
          <td><span class="btn btn-soft btn-sm">Edit</span></td>
        </tr>`).join('')}
    </table></div></section>`;
  }).join('') + '<div class="card empty hidden" id="tNone">No test matches. Try another word or subject.</div>', 'Tests', `${overview.tests.length} tests. Open one to edit its questions, answers and marking rules.`);

  let subj = '';
  const apply = () => {
    const find = document.getElementById('tSearch').value.trim().toLowerCase();
    let any = false;
    document.querySelectorAll('[data-group]').forEach((g) => {
      let n = 0;
      g.querySelectorAll('tr[data-id]').forEach((tr) => {
        const ok = (!subj || tr.dataset.s === subj) && tr.dataset.t.includes(find);
        tr.classList.toggle('hidden', !ok);
        if (ok) n++;
      });
      g.classList.toggle('hidden', !n);
      if (n) any = true;
    });
    document.getElementById('tNone').classList.toggle('hidden', any);
  };
  document.getElementById('tSearch').oninput = apply;
  document.querySelectorAll('#tSubj button').forEach((b) => (b.onclick = () => {
    subj = b.dataset.s;
    document.querySelectorAll('#tSubj button').forEach((x) => x.classList.toggle('active', x === b));
    apply();
  }));

  document.querySelectorAll('tr.rowlink').forEach((tr) => (tr.onclick = () => (location.hash = '#/test/' + tr.dataset.id)));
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
    let out = null;
    const close = openModal(bg, () => resolve(out));
    bg.querySelector('[data-x]').onclick = close;
    form.onsubmit = (e) => {
      e.preventDefault();
      out = {
        name: form.querySelector('[data-name]').value.trim(),
        approverPassword: form.querySelector('[data-pw]').value,
        note: needNote ? form.querySelector('[data-note]').value.trim() : undefined,
      };
      close();
    };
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
        ? `<span class="chip good"><span class="dot"></span>Answer key locked</span>
           <span class="muted">${lock.lockedBy ? 'by ' + esc(lock.lockedBy) + ' · ' : ''}${fmtDate(lock.lockedAt)}</span>`
        : '<span class="chip warn"><span class="dot"></span>Answer key not locked</span><span class="muted">Anyone signed in can change keys and marks.</span>'}
      <span class="spacer"></span>
      ${lock.locked
        ? '<button class="btn btn-ghost btn-sm" id="unlockKey">Unlock (approver)</button>'
        : '<button class="btn btn-soft btn-sm" id="lockKey">Lock key (approver)</button>'}
    </div>
    ${lock.locked ? `<p class="muted" style="margin-top:10px;font-size:13.5px">Questions, texts, answers, marks, rubrics and AI rules can't change without approval: saving sends your edit to an approver, and marking keeps using the approved key meanwhile. Title, duration, pass mark, instructions and visibility save straight away.</p>` : ''}
    ${test.markSchemeSource ? `<p style="margin-top:8px;font-size:13.5px"><b>Key source:</b> ${esc(test.markSchemeSource)}</p>` : ''}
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
      <div class="grid meta-grid">
        <div class="field"><label>Title</label><input class="input" id="tTitle" value="${esc(test.title)}"></div>
        <div class="field"><label>Georgian title</label><input class="input" id="tTitleKa" value="${esc(test.titleKa || '')}"></div>
        <div class="field"><label>Duration (minutes)</label><input class="input" id="tDur" type="number" min="5" value="${test.durationMinutes}"></div>
        <div class="field"><label>Pass mark (of <span id="totalPts">${sumPts()}</span> pts)</label>
          <input class="input" id="tPass" type="number" min="0" step="0.5" value="${test.passMark == null ? '' : test.passMark}" placeholder="not set"></div>
      </div>
      <div class="grid src-grid">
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
      <summary style="cursor:pointer;font-weight:700;font-size:15px">Digitization notes (${test.importNotes.length}) - things to check</summary>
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
    card.querySelector('[data-del]').onclick = async () => {
      if (!await askModal({ title: `Delete question ${q.number}?`, text: "Existing attempts keep their marks for it, but students won't see it any more. Save to apply.", ok: 'Delete', danger: true })) return;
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
    if (!await askModal({ title: 'Discard the pending change?', text: 'The approved key stays as it is.', ok: 'Discard', danger: true })) return;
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
        !await askModal({ title: "The marks don't add up", text: `The questions add up to ${sumPts()} but the official total is ${test.totalMarks}. Save anyway?`, ok: 'Save anyway' })) return;
    if (locked) {
      const note = await askModal({ title: 'The answer key is locked', text: 'Your change will wait for an approver.', ask: 'What are you changing, and why?', ok: 'Send for approval' });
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
    <div class="toolbar"><input class="input search" id="stSearch" type="search" placeholder="Find a student or code" aria-label="Find a student or code"></div>
    <div class="card scroll-x"><table class="tbl stack" id="stTbl"></table></div>
  `, 'Students', `${students.length} student${students.length === 1 ? '' : 's'}. Give each one their code and choose which tests they see.`);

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
    tbl.innerHTML = '<tr class="rowlink"><td class="empty">No students yet. Add the applicants who will take tests.</td></tr>';
    return;
  }
  tbl.innerHTML = `<tr><th>Student</th><th>Access code</th><th>Assigned tests</th><th>Progress</th><th></th></tr>` +
    students.map((st) => {
      const done = st.attempts.filter((a) => a.status !== 'in_progress').length;
      return `<tr class="rowlink" data-id="${st.id}" data-t="${esc((st.firstName + ' ' + st.lastName + ' ' + st.code).toLowerCase())}">
        <td><div class="person"><span class="avatar">${esc(initials(st))}</span><b>${esc(st.firstName)} ${esc(st.lastName)}</b></div></td>
        <td><span class="chip accent" style="font-family:ui-monospace,monospace;letter-spacing:.12em">${esc(st.code)}</span>
            <button class="btn btn-ghost btn-sm" data-copy="${esc(st.code)}" style="margin-left:6px">Copy</button></td>
        <td data-u="tests assigned">${st.assignedTestIds.length ? `<span class="chip">${st.assignedTestIds.length}</span>` : '<span class="chip warn">none</span>'}</td>
        <td class="muted">${done} / ${st.assignedTestIds.length} submitted</td>
        <td><span class="btn btn-soft btn-sm">Manage</span></td>
      </tr>`;
    }).join('');
  document.getElementById('stSearch').oninput = (e) => {
    const find = e.target.value.trim().toLowerCase();
    tbl.querySelectorAll('tr[data-id]').forEach((tr) => tr.classList.toggle('hidden', !tr.dataset.t.includes(find)));
  };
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
          <div class="t-label" style="font-size:12px;color:var(--ink-3);font-weight:600">Access code, give this to the student</div>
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
    if (!await askModal({ title: 'Make a new code?', text: 'The old code stops working immediately.', ok: 'Make a new code' })) return;
    const updated = await tapi('/api/teacher/students/' + st.id + '/regenerate-code', { method: 'POST' });
    toast('New code: ' + updated.code);
    renderStudentEdit(studentId);
  };
  document.getElementById('delStudent').onclick = async () => {
    if (!await askModal({ title: `Delete ${st.firstName} ${st.lastName}?`, text: 'Their code stops working. Submitted tests are kept.', ok: 'Delete', danger: true })) return;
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
      <h2 style="font-size:17px;margin-bottom:14px">Answer checking by Claude</h2>
      <div class="field"><label>Model</label>
        <select class="input" id="sModel">
          ${['claude-sonnet-5', 'claude-opus-5', 'claude-haiku-4-5-20251001'].map((m) => `<option ${s.aiModel === m ? 'selected' : ''}>${m}</option>`).join('')}
        </select></div>
      <div class="field"><label>Anthropic API key ${s.hasApiKey ? '<span class="chip good">configured</span>' : '<span class="chip warn">not set, so Claude is off and you mark those answers</span>'}</label>
        <input class="input" id="sKey" type="password" placeholder="leave empty to keep the current key"></div>
      <div class="field"><label>Global marking rules (apply to every test; per-test rules are in each test's editor)</label>
        <textarea class="input" id="sRules" rows="5">${esc(s.globalRules || '')}</textarea></div>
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
  `, 'Settings', 'Answer checking and passwords.');

  document.getElementById('saveSettings').onclick = async () => {
    const body = {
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
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5"/><circle cx="17.5" cy="9.5" r="2.6"/><path d="M15.9 15.2c2.7.2 4.8 1.8 5.6 4.8"/></svg>',
  };
  return m[name] || '';
}
