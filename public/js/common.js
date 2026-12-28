// shared helpers
const SUBJECT_META = {
  english:  { label: 'English',  ka: 'ინგლისური', glyph: 'Aa' },
  math:     { label: 'Mathematics', ka: 'მათემატიკა', glyph: 'π' },
  georgian: { label: 'Georgian', ka: 'ქართული', glyph: 'ა' },
  science:  { label: 'Science',  ka: 'საბუნებისმეტყველო', glyph: 'Fe' },
};
const subjectClass = (s) => (SUBJECT_META[s] ? 's-' + s : '');
const subjectIco = (s) => `<span class="subject-ico ${subjectClass(s)}" aria-hidden="true">${(SUBJECT_META[s] || {}).glyph || '?'}</span>`;
const GRADE_LABEL = (g) => (g === 'DP' ? 'DP (IB)' : 'Grade ' + g);

function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function md(s) {
  if (s == null || s === '') return '';
  try { return marked.parse(String(s), { breaks: true }); }
  catch (e) { return esc(s); }
}
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 2600);
}
async function api(path, opts = {}) {
  const headers = { 'content-type': 'application/json', ...(opts.headers || {}) };
  const res = await fetch(path, { ...opts, headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { status: res.status });
  return data;
}
function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ', ' +
         d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}
function initials(student) {
  return ((student.firstName || '?')[0] + (student.lastName || '?')[0]).toUpperCase();
}

// opens a dialog element; Escape or a click on the backdrop closes it
function openModal(bg, onClose) {
  const before = document.activeElement;
  const close = () => {
    if (!bg.isConnected) return;
    bg.remove();
    document.removeEventListener('keydown', key);
    if (before && before.isConnected) before.focus();
    if (onClose) onClose();
  };
  const key = (e) => {
    if (e.key === 'Escape') return close();
    if (e.key !== 'Tab') return;
    const f = [...bg.querySelectorAll('button,input,textarea,select,a[href]')].filter((x) => !x.disabled);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  };
  document.addEventListener('keydown', key);
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
  const m = bg.querySelector('.modal');
  m.setAttribute('role', 'dialog');
  m.setAttribute('aria-modal', 'true');
  document.body.appendChild(bg);
  const first = bg.querySelector('input,textarea,[data-go],button');
  if (first) first.focus();
  return close;
}
// resolves true / false, or with `ask` the typed text / null
function askModal({ title, text, ok = 'Confirm', danger = false, ask = null }) {
  return new Promise((resolve) => {
    let out = ask ? null : false;
    const bg = el(`<div class="modal-bg"><form class="modal">
      <h3>${esc(title)}</h3><p>${esc(text)}</p>
      ${ask ? `<div class="field" style="margin:18px 0 0"><label>${esc(ask)}</label><textarea class="input" rows="3"></textarea></div>` : ''}
      <div class="modal-actions"><button type="button" class="btn btn-ghost" data-x>Cancel</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-go>${esc(ok)}</button></div></form></div>`);
    const close = openModal(bg, () => resolve(out));
    bg.querySelector('[data-x]').onclick = close;
    bg.querySelector('form').onsubmit = (e) => { e.preventDefault(); out = ask ? bg.querySelector('textarea').value : true; close(); };
  });
}
