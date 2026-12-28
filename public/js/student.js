// Student app: access code -> assigned tests -> runner -> done
const app = document.getElementById('app');
const LS = { code: 'bga_code', attempt: 'bga_attempt' };

let session = null; // { student, tests, attempts } from the server
let run = null;     // { test, attempt, dirty:{}, answers, pending, ... }

function codeHeaders() {
  const code = (session && session.code) || localStorage.getItem(LS.code) || '';
  return { 'x-student-code': code };
}

// the attempt was closed on the server (teacher deleted it / access changed / time up)
function endRun(title, message) {
  if (run) { clearInterval(run.tickTimer); clearInterval(run.saveTimer); }
  window.onbeforeunload = null;
  localStorage.removeItem(LS.attempt);
  app.innerHTML = `
  <div class="landing">
    <div class="card landing-card">
      <img class="logo" src="/img/bga-logo-blue.png" width="668" height="151" alt="British-Georgian Academy">
      <h1>${title}</h1>
      <p>${message}</p>
      <a class="btn btn-primary" href="/student.html">Back</a>
    </div>
  </div>`;
}

init();

async function init() {
  // resume an active attempt first (survives reloads)
  const saved = JSON.parse(localStorage.getItem(LS.attempt) || 'null');
  const code = localStorage.getItem(LS.code);
  if (saved && code) {
    try {
      const attempt = await api('/api/attempts/' + saved.id, { headers: codeHeaders() });
      if (attempt.status === 'in_progress' && Date.now() < Date.parse(attempt.deadline)) {
        const test = await api('/api/tests/' + attempt.testId + '/take', { method: 'POST', body: { code } });
        return startRunner(test, attempt);
      }
    } catch (e) { /* stale */ }
    localStorage.removeItem(LS.attempt);
  }
  if (code) {
    try { return await login(code); }
    catch (e) { localStorage.removeItem(LS.code); }
  }
  renderLogin();
}

async function login(code) {
  session = await api('/api/session/student', { method: 'POST', body: { code } });
  session.code = String(code).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  localStorage.setItem(LS.code, session.code);
  renderCatalog();
}

/* ---------- login ---------- */
function renderLogin() {
  app.innerHTML = `
  <div class="landing">
    <form class="card landing-card" id="codeForm">
      <img class="logo" src="/img/bga-logo-blue.png" width="668" height="151" alt="British-Georgian Academy">
      <h1>Enter your code</h1>
      <p>Your teacher gave you a personal access code.<br><span lang="ka">შეიყვანე მასწავლებლის მოცემული კოდი.</span></p>
      <div class="code-field">
        <input id="code" required maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Access code / კოდი" autofocus>
        <div class="code-cells" id="cells" aria-hidden="true"></div>
      </div>
      <button class="btn btn-go wide">Continue</button>
      <p class="muted" style="margin:16px 0 0">No code? Ask your teacher for one.</p>
      <a class="back-link" href="/">Back to start</a>
    </form>
  </div>`;
  const input = document.getElementById('code');
  const cells = document.getElementById('cells');
  const draw = () => {
    const v = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (v !== input.value) input.value = v;
    cells.innerHTML = Array.from({ length: Math.max(6, v.length) }, (_, i) =>
      `<i class="${v[i] ? 'on' : i === v.length ? 'next' : ''}">${v[i] || ''}</i>`).join('');
  };
  input.oninput = draw;
  draw();
  input.focus();
  document.getElementById('codeForm').onsubmit = async (e) => {
    e.preventDefault();
    try { await login(input.value); }
    catch (err) { toast(err.status === 401 ? 'Code not recognised. Check it with your teacher.' : err.message); input.focus(); }
  };
}

/* ---------- catalog ---------- */
function renderCatalog() {
  const { student, tests, attempts } = session;
  const state = (t) => { const a = attempts[t.id]; return !a ? 'new' : a.status === 'in_progress' ? 'live' : 'done'; };
  const rank = { live: 0, new: 1, done: 2 };
  const list = [...tests].sort((a, b) => rank[state(a)] - rank[state(b)]);
  const live = list.find((t) => state(t) === 'live');
  const left = list.filter((t) => state(t) !== 'done').length;
  app.innerHTML = `
  <div class="shell">
    ${sidebar()}
    <main class="main">
      <div class="hero">
        <h2>Hello, ${esc(student.firstName)}</h2>
        <p>${live ? 'You have a test in progress and its timer is running.'
          : left ? `${left === 1 ? 'One test is' : left + ' tests are'} waiting for you. The timer starts only when you press Start.`
          : tests.length ? 'You have finished all your tests. Well done!' : 'Your tests will appear here.'}</p>
        ${live ? '<button class="btn btn-go" id="goLive">Continue your test</button>' : ''}
      </div>
      <div class="section-title"><span>Your tests</span></div>
      <div class="test-grid" id="testGrid"></div>
    </main>
  </div>`;
  if (live) document.getElementById('goLive').onclick = () => beginAttempt(live);

  const grid = document.getElementById('testGrid');
  if (!tests.length) {
    grid.innerHTML = '<div class="empty card" style="grid-column:1/-1">No tests are assigned to you yet.<br>Ask your teacher to add one to your code.</div>';
    return;
  }
  for (const t of list) {
    const st = state(t);
    const s = SUBJECT_META[t.subject] || { glyph: '?' };
    const card = el(`
      <article class="card test-card ${st}">
        <div class="cover ${subjectClass(t.subject)}"><span class="chip">${esc(GRADE_LABEL(t.grade))}${t.track === 'scholarship' ? ', scholarship' : ''}</span><b aria-hidden="true">${s.glyph}</b></div>
        <div class="test-body">
          <h3>${esc(t.title)}</h3>
          ${t.titleKa ? `<div class="muted" lang="ka">${esc(t.titleKa)}</div>` : ''}
          <div class="test-meta">${t.questionCount} questions, ${t.totalPoints} points</div>
          <div class="test-foot"><span>${t.durationMinutes} min</span>
            ${st === 'done' ? '<span class="chip good">Submitted</span>'
              : `<button class="btn ${st === 'live' ? 'btn-go' : 'btn-primary'}">${st === 'live' ? 'Continue' : 'Start'}</button>`}</div>
        </div>
      </article>`);
    const btn = card.querySelector('button');
    if (btn) btn.onclick = () => (st === 'live' ? beginAttempt(t) : confirmStart(t));
    grid.appendChild(card);
  }
}

function sidebar() {
  return `
  <aside class="sidebar">
    <div class="brand"><img class="logo" src="/img/bga-logo-white.png" width="668" height="151" alt="British-Georgian Academy"><div class="brand-sub">${esc(session.student.firstName)} ${esc(session.student.lastName)}</div></div>
    <button class="nav-item active">${icoGrid()} My tests</button>
    <button class="nav-item nav-gap" id="signOut">${icoHome()} Sign out</button>
  </aside>`;
}

function confirmStart(t) {
  const bg = el(`
  <div class="modal-bg">
    <div class="modal">
      <h3>${esc(t.title)}</h3>
      <div class="big-time">${t.durationMinutes} <small>minutes / წუთი</small></div>
      <p>The timer starts straight away and can't be paused. When it ends, your test is submitted for you. You can take this test only once.</p>
      <p lang="ka">ტესტის დაწერა შესაძლებელია მხოლოდ ერთხელ.</p>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-x>Not yet</button>
        <button class="btn btn-go" data-go>Start the test</button>
      </div>
    </div>
  </div>`);
  const close = openModal(bg);
  bg.querySelector('[data-x]').onclick = close;
  bg.querySelector('[data-go]').onclick = async () => {
    bg.querySelector('[data-go]').disabled = true;
    await beginAttempt(t);
    close();
  };
}

async function beginAttempt(t) {
  try {
    const attempt = await api('/api/attempts', { method: 'POST', body: { testId: t.id, code: session.code } });
    localStorage.setItem(LS.attempt, JSON.stringify({ id: attempt.id }));
    const test = await api('/api/tests/' + t.id + '/take', { method: 'POST', body: { code: session.code } });
    startRunner(test, attempt);
  } catch (e) {
    if (e.status === 401) {
      localStorage.removeItem(LS.code);
      toast('Your access code changed — sign in with the new code from your teacher.');
      return renderLogin();
    }
    toast(e.message);
    if (e.status === 409) login(session.code).catch(() => renderLogin());
  }
}

/* ---------- runner ---------- */
function startRunner(test, attempt) {
  run = { test, attempt, dirty: {}, answers: attempt.answers || {} };
  const qs = test.questions;

  run.flagKey = 'bga_flags_' + attempt.id;
  run.flags = new Set(JSON.parse(localStorage.getItem(run.flagKey) || '[]'));

  app.innerHTML = `
  <div>
    <header class="runner-top">
      <img class="symbol" src="/img/bga-symbol.png" width="310" height="506" alt="British-Georgian Academy">
      <div><div class="title">${esc(test.title)}</div>
        <div class="meta">${esc(GRADE_LABEL(test.grade))}, ${qs.length} questions, ${test.totalPoints} points</div></div>
      <div class="timer" id="timer" role="timer" aria-label="Time left">--:--</div>
      <button class="btn btn-primary" id="submitBtn">Submit</button>
      <div class="run-prog" id="runProg"></div>
    </header>
    <div class="runner-body">
      <nav class="qnav card" aria-label="Questions">
        <div class="qnav-grid" id="qnav"></div>
        <div class="nav-extra"><div class="nav-sum" id="navProgress"></div>
          <button class="btn btn-soft btn-sm wide" id="nextOpen">Next unanswered</button></div>
      </nav>
      <main class="qcol" id="qcol"></main>
    </div>
    <div class="savebar" id="savebar" role="status">All answers saved</div>
  </div>`;

  const nav = document.getElementById('qnav');
  qs.forEach((q) => {
    const c = el(`<button class="qnav-cell" aria-label="Question ${esc(q.number)}">${esc(q.number)}</button>`);
    c.onclick = () => goTo(q.id);
    nav.appendChild(c);
  });

  const qcol = document.getElementById('qcol');
  if (test.instructions) {
    qcol.appendChild(el(`<div class="card sec-head"><h2>Before you begin</h2><div class="sec-instr">${md(test.instructions)}</div></div>`));
  }
  for (const sec of test.sections) {
    const sqs = qs.filter((q) => q.sectionId === sec.id);
    if (!sqs.length && !sec.passage) continue;
    // a reading text stays beside its questions on wide screens
    const wrap = el(`<section class="sec ${sec.passage && sqs.length ? 'split' : ''}"><div class="card sec-head">
      <h2>${esc(sec.title || 'Section')}</h2>
      ${sec.instructions ? `<div class="sec-instr">${md(sec.instructions)}</div>` : ''}
      ${sec.image ? `<img class="qimg" src="${esc(sec.image)}" alt="">` : ''}
      ${sec.passage ? `<div class="passage">${md(sec.passage)}</div>` : ''}
    </div><div class="sec-qs"></div></section>`);
    for (const q of sqs) wrap.querySelector('.sec-qs').appendChild(questionCard(q));
    qcol.appendChild(wrap);
  }
  const fin = el('<div class="card finish"><h2>That was the last question</h2><p>Check your answers, then submit when you are ready.</p><button class="btn btn-go">Finish and submit</button></div>');
  fin.querySelector('button').onclick = () => confirmSubmit();
  qcol.appendChild(fin);

  document.getElementById('nextOpen').onclick = () => {
    const from = qs.findIndex((q) => q.id === run.current) + 1;
    const next = [...qs.slice(from), ...qs.slice(0, from)].find((q) => !isAnswered(q));
    if (next) goTo(next.id); else confirmSubmit();
  };
  document.getElementById('submitBtn').onclick = () => confirmSubmit();
  // mark the question being read
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) setCurrent(e.target.id.slice(3));
  }, { rootMargin: '-25% 0px -65% 0px' });
  document.querySelectorAll('.qcol .qcard').forEach((c) => seen.observe(c));
  refreshNav();
  startTimer();
  startAutosave();
  window.onbeforeunload = () => (Object.keys(run.dirty).length ? true : undefined);
}

function isAnswered(q) {
  const a = run.answers[q.id];
  return !!(a && (a.choiceId || (Array.isArray(a.choiceIds) && a.choiceIds.length) || (a.text && a.text.trim())));
}
function goTo(qid) {
  const c = document.getElementById('qc-' + qid);
  if (!c) return;
  setCurrent(qid);
  c.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}
function setCurrent(qid) {
  run.current = qid;
  const nav = document.getElementById('qnav');
  if (!nav) return;
  run.test.questions.forEach((q, i) => {
    const on = q.id === qid;
    nav.children[i].classList.toggle('current', on);
    if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = nav.children[i].offsetLeft - nav.clientWidth / 2;
  });
}

function questionCard(q) {
  const a = run.answers[q.id] || {};
  const card = el(`<div class="card qcard" id="qc-${q.id}">
    <div class="qhead">
      <span class="qnum">${esc(q.number)}</span>
      <span class="qpoints">${q.points} ${q.points === 1 ? 'point' : 'points'}</span>
      <button class="flag-btn" aria-pressed="${run.flags.has(q.id)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4c4-2 8 2 14 0v10c-6 2-10-2-14 0"/></svg>Check later</button>
    </div>
    <div class="qprompt">${md(q.prompt)}</div>
    ${q.image ? `<img class="qimg" src="${esc(q.image)}" alt="figure">` : ''}
    ${q.paperOnly ? `<div class="paper-note">This task is designed for paper. If you can, describe your answer in words below.</div>` : ''}
  </div>`);
  const flag = card.querySelector('.flag-btn');
  flag.onclick = () => {
    if (run.flags.has(q.id)) run.flags.delete(q.id); else run.flags.add(q.id);
    flag.setAttribute('aria-pressed', run.flags.has(q.id));
    localStorage.setItem(run.flagKey, JSON.stringify([...run.flags]));
    refreshNav();
  };

  if (q.type === 'multiple_choice') {
    const box = el('<div class="choices"></div>');
    for (const c of q.choices) {
      const row = el(`<label class="choice ${a.choiceId === c.id ? 'sel' : ''}">
        <input class="pick" type="radio" name="q-${q.id}" ${a.choiceId === c.id ? 'checked' : ''}>
        <span class="cid">${esc(c.id)}</span>
        <span>${md(c.text).replace(/^<p>|<\/p>\s*$/g, '')}${c.image ? `<img class="qimg" src="${esc(c.image)}" alt="">` : ''}</span>
      </label>`);
      row.querySelector('input').onchange = () => {
        setAnswer(q.id, { choiceId: c.id });
        box.querySelectorAll('.choice').forEach((x) => x.classList.remove('sel'));
        row.classList.add('sel');
      };
      box.appendChild(row);
    }
    card.appendChild(box);
  } else if (q.type === 'multi_select') {
    const box = el('<div class="choices"></div>');
    const limit = q.selectCount || q.choices.length;
    const current = () => (Array.isArray((run.answers[q.id] || {}).choiceIds) ? run.answers[q.id].choiceIds : []);
    box.appendChild(el(`<div class="muted" style="font-size:13px">Tick ${limit} box${limit === 1 ? '' : 'es'}.</div>`));
    for (const c of q.choices) {
      const on = current().includes(c.id);
      const row = el(`<label class="choice ${on ? 'sel' : ''}">
        <input class="pick" type="checkbox" ${on ? 'checked' : ''}>
        <span class="cid sq">${esc(c.id)}</span>
        <span>${md(c.text).replace(/^<p>|<\/p>\s*$/g, '')}${c.image ? `<img class="qimg" src="${esc(c.image)}" alt="">` : ''}</span>
      </label>`);
      const input = row.querySelector('input');
      input.onchange = () => {
        let ids = current().filter((x) => x !== c.id);
        if (input.checked) {
          if (ids.length >= limit) { input.checked = false; toast(`You can tick only ${limit} boxes - untick one first.`); return; }
          ids.push(c.id);
        }
        setAnswer(q.id, { choiceIds: ids });
        row.classList.toggle('sel', input.checked);
      };
      box.appendChild(row);
    }
    card.appendChild(box);
  } else {
    const isLong = q.type === 'open_response';
    const input = isLong
      ? el(`<textarea class="input" rows="${Math.min(14, Math.max(4, Math.ceil(q.points * 1.5)))}" placeholder="Type your answer…">${esc(a.text || '')}</textarea>`)
      : el(`<input class="input" placeholder="Your answer…" value="${esc(a.text || '')}">`);
    input.setAttribute('aria-label', 'Answer to question ' + q.number);
    card.appendChild(input);
    let count = null;
    if (isLong && q.points >= 5) { count = el('<div class="word-count"></div>'); card.appendChild(count); }
    const words = () => { if (count) { const n = (input.value.match(/\S+/g) || []).length; count.textContent = n + (n === 1 ? ' word' : ' words'); } };
    input.oninput = () => { setAnswer(q.id, { text: input.value }); words(); };
    words();
  }
  return card;
}

function setAnswer(qid, val) {
  run.answers[qid] = val;
  run.dirty[qid] = val;
  document.getElementById('savebar').textContent = 'Saving…';
  refreshNav();
}

function refreshNav() {
  const cells = document.getElementById('qnav').children;
  let answered = 0;
  run.test.questions.forEach((q, i) => {
    const has = isAnswered(q);
    if (has) answered++;
    cells[i].classList.toggle('answered', has);
    cells[i].classList.toggle('flagged', run.flags.has(q.id));
  });
  const total = run.test.questions.length;
  document.getElementById('navProgress').textContent = `${answered} of ${total} answered`;
  document.getElementById('runProg').style.width = (answered / total) * 100 + '%';
}

function startAutosave() {
  run.pending = Promise.resolve();
  run.saveTimer = setInterval(() => flush(), 2500);
  function flush() {
    if (Object.keys(run.dirty).length) {
      const batch = run.dirty;
      run.dirty = {};
      // chain PUTs so they can never overtake each other or a submit
      run.pending = run.pending.then(async () => {
        try {
          await api(`/api/attempts/${run.attempt.id}/answers`, {
            method: 'PUT', body: { answers: batch }, headers: codeHeaders(),
          });
          const bar = document.getElementById('savebar');
          if (bar && !Object.keys(run.dirty).length) bar.textContent = 'All answers saved';
        } catch (e) {
          if (e.status === 409) { run.timeUp = true; forceSubmit(); }
          else if (e.status === 401) endRun('Access changed', 'Your access code is no longer valid. Please ask your teacher for the current code and sign in again.');
          else if (e.status === 404) endRun('Attempt closed', 'This attempt was closed by your teacher. Sign in again to see your tests.');
          else {
            run.dirty = { ...batch, ...run.dirty };
            const bar = document.getElementById('savebar');
            if (bar) bar.textContent = 'Offline. Trying again…';
          }
        }
      });
    }
    return run.pending;
  }
  run.flush = flush;
}

function startTimer() {
  const elT = document.getElementById('timer');
  run.tickTimer = setInterval(tick, 1000);
  tick();
  function tick() {
    const left = Date.parse(run.attempt.deadline) - Date.now();
    if (left <= 0) { clearInterval(run.tickTimer); elT.textContent = '00:00'; return forceSubmit(); }
    const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
    elT.textContent = (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
    elT.classList.toggle('low', left < 5 * 60000);
  }
}

function confirmSubmit() {
  const open = run.test.questions.filter((q) => !isAnswered(q));
  const flagged = run.test.questions.filter((q) => run.flags.has(q.id) && isAnswered(q));
  const cells = (list) => `<div class="left-list">${list.map((q) => `<button class="qnav-cell" data-q="${esc(q.id)}" aria-label="Go to question ${esc(q.number)}">${esc(q.number)}</button>`).join('')}</div>`;
  const bg = el(`
  <div class="modal-bg"><div class="modal">
    <h3>${open.length ? `${open.length} question${open.length > 1 ? 's' : ''} without an answer` : 'Ready to submit?'}</h3>
    <p>${open.length ? 'Questions without an answer get 0 points. Tap a number to go back to it.' : 'Every question has an answer. After you submit, you cannot change anything.'}</p>
    ${open.length ? cells(open) : ''}
    ${flagged.length ? `<p style="margin-top:18px">You wanted to check these again:</p>${cells(flagged)}` : ''}
    <div class="modal-actions">
      <button class="btn btn-ghost" data-x>Keep working</button>
      <button class="btn btn-go" data-go>Submit now</button>
    </div>
  </div></div>`);
  const close = openModal(bg);
  bg.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => { close(); goTo(b.dataset.q); }));
  bg.querySelector('[data-x]').onclick = close;
  bg.querySelector('[data-go]').onclick = () => { close(); doSubmit(); };
}

async function forceSubmit() { await doSubmit(true); }

let submitting = false;
async function doSubmit(auto) {
  if (submitting) return;
  submitting = true;
  clearInterval(run.tickTimer); clearInterval(run.saveTimer);
  try { await run.flush(); await run.pending; } catch (e) {}
  if (Object.keys(run.dirty).length && !auto && !run.timeUp) {
    // saves are failing (offline) — don't silently drop answers
    toast('Some answers are not saved yet — check the connection and try again.');
    run.saveTimer = setInterval(() => run.flush(), 2500);
    submitting = false;
    return;
  }
  window.onbeforeunload = null;
  try {
    await api(`/api/attempts/${run.attempt.id}/submit`, { method: 'POST', headers: codeHeaders() });
  } catch (e) {
    if (e.status === 401) { submitting = false; return endRun('Access changed', 'Your access code is no longer valid. Ask your teacher for the current code.'); }
    if (e.status === 404) { submitting = false; return endRun('Attempt closed', 'This attempt was closed by your teacher.'); }
    if (e.status !== 409) { toast('Could not submit: ' + e.message); submitting = false; return; }
  }
  localStorage.removeItem(LS.attempt);
  localStorage.removeItem(run.flagKey);
  document.querySelectorAll('.modal-bg').forEach((m) => m.remove());
  submitting = false;
  renderDone(auto);
}

function renderDone(auto) {
  const name = session ? session.student.firstName : '';
  window.scrollTo(0, 0);
  app.innerHTML = `
  <div class="landing">
    <div class="card landing-card">
      <div class="done-tick"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 13 4.5 4.5L19 7"/></svg></div>
      <h1>${auto ? "Time's up. Your test is submitted" : `You made it${name ? ', ' + esc(name) : ''}!`}</h1>
      <p>Your answers were received and will be marked by the admissions team.</p>
      <p lang="ka">გმადლობთ! თქვენი ნამუშევარი მიღებულია. შედეგებს სკოლა შეგატყობინებთ.</p>
      <a class="btn btn-go wide" href="/student.html">Back to my tests</a>
      <button class="btn btn-ghost wide" id="doneSignOut" style="margin-top:10px">Sign out</button>
    </div>
  </div>`;
}

/* wire sign-out (delegated, sidebar re-renders) */
document.addEventListener('click', (e) => {
  if (e.target.closest && (e.target.closest('#signOut') || e.target.closest('#doneSignOut'))) {
    localStorage.removeItem(LS.code);
    localStorage.removeItem(LS.attempt);
    session = null;
    renderLogin();
  }
});

/* tiny inline icons */
function icoGrid() { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>'; }
function icoHome() { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>'; }
