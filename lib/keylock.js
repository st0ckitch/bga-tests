// Answer-key lock: which parts of a test count as "the key", and a readable
// diff between the approved key and a proposed change.

// Everything that decides how a test is marked (or what students are asked).
const PROTECTED = ['sections', 'questions', 'rubrics', 'aiRules', 'totalMarks', 'markSchemeSource'];
// Settings an admissions teacher may still change on a locked test.
const META = ['title', 'titleKa', 'durationMinutes', 'passMark', 'instructions', 'published'];

function isEmpty(v) {
  return v == null || v === '' || v === false || (Array.isArray(v) && v.length === 0);
}

// canonical form: sorted keys, empty values dropped, so cosmetic differences
// (null vs missing, key order) never count as a change
function canon(v) {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) {
      if (isEmpty(v[k])) continue;
      out[k] = canon(v[k]);
    }
    return out;
  }
  return v;
}
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

function protectedPart(test) {
  const out = {};
  for (const k of PROTECTED) out[k] = test[k] === undefined ? null : test[k];
  return out;
}

function keyChanged(current, next) {
  return !same(protectedPart(current), protectedPart(next));
}

function show(v) {
  if (isEmpty(v)) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v) && v.every((x) => typeof x === 'string' || typeof x === 'number')) return v.map((x) => '• ' + x).join('\n');
  if (Array.isArray(v) && v.every((x) => x && typeof x === 'object' && 'id' in x && 'text' in x))
    return v.map((x) => x.id + '. ' + x.text).join('\n'); // choices
  return JSON.stringify(v, null, 1);
}

// Human-readable list of changes: [{ where, field, before, after }]
function diffKey(current, next) {
  const changes = [];
  const byId = (list) => new Map((list || []).map((x) => [x.id, x]));
  const label = (q) => 'Question ' + (q.number || q.id);

  const oldQ = byId(current.questions);
  const newQ = byId(next.questions);
  for (const [qid, nq] of newQ) {
    const oq = oldQ.get(qid);
    if (!oq) {
      changes.push({ where: label(nq), field: 'added', before: '', after: show(nq.prompt) });
      continue;
    }
    const fields = new Set([...Object.keys(oq), ...Object.keys(nq)]);
    for (const f of fields) {
      if (!same(oq[f], nq[f])) changes.push({ where: label(nq), field: f, before: show(oq[f]), after: show(nq[f]) });
    }
  }
  for (const [qid, oq] of oldQ) {
    if (!newQ.has(qid)) changes.push({ where: label(oq), field: 'removed', before: show(oq.prompt), after: '' });
  }
  const oldOrder = (current.questions || []).map((q) => q.id).join(',');
  const newOrder = (next.questions || []).map((q) => q.id).filter((id) => oldQ.has(id)).join(',');
  if (oldOrder !== newOrder && (current.questions || []).every((q) => newQ.has(q.id)))
    changes.push({ where: 'Questions', field: 'order', before: '', after: 'question order changed' });

  const pairs = [
    ['sections', 'Section'],
    ['rubrics', 'Rubric'],
  ];
  for (const [key, name] of pairs) {
    const o = byId(current[key]);
    const n = byId(next[key]);
    for (const [id, nv] of n) {
      const ov = o.get(id);
      const where = name + ' ' + (nv.title || id);
      if (!ov) { changes.push({ where, field: 'added', before: '', after: show(nv.title || id) }); continue; }
      for (const f of new Set([...Object.keys(ov), ...Object.keys(nv)]))
        if (!same(ov[f], nv[f])) changes.push({ where, field: f, before: show(ov[f]), after: show(nv[f]) });
    }
    for (const [id, ov] of o) if (!n.has(id)) changes.push({ where: name + ' ' + (ov.title || id), field: 'removed', before: show(ov.title || id), after: '' });
  }
  for (const f of ['aiRules', 'totalMarks', 'markSchemeSource']) {
    if (!same(current[f], next[f])) changes.push({ where: 'Test', field: f, before: show(current[f]), after: show(next[f]) });
  }
  return changes;
}

module.exports = { PROTECTED, META, keyChanged, diffKey, protectedPart };
