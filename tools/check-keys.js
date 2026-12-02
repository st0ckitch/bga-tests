// Validate every test's answer key: totals, numbering, keys, rubrics.
// Usage: node tools/check-keys.js [testId ...]
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data', 'tests');
const only = process.argv.slice(2);
let bad = 0;

for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.json')).sort()) {
  const t = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  if (only.length && !only.includes(t.id)) continue;
  const errs = [];
  const warn = [];
  const qids = new Set();
  const nums = new Set();
  const secs = new Set((t.sections || []).map((s) => s.id));
  const rubrics = new Map((t.rubrics || []).map((r) => [r.id, r]));
  let sum = 0;
  for (const q of t.questions) {
    const n = 'Q' + q.number;
    if (qids.has(q.id)) errs.push(`${n}: duplicate id ${q.id}`);
    qids.add(q.id);
    if (nums.has(q.number)) warn.push(`${n}: number used twice`);
    nums.add(q.number);
    if (!secs.has(q.sectionId)) errs.push(`${n}: unknown section ${q.sectionId}`);
    if (!(q.points > 0)) errs.push(`${n}: no marks`);
    sum += q.points || 0;
    const ids = new Set((q.choices || []).map((c) => c.id));
    if (q.type === 'multiple_choice') {
      if (!q.correctChoiceId) warn.push(`${n}: no correct choice`);
      else if (!ids.has(q.correctChoiceId)) errs.push(`${n}: correct choice ${q.correctChoiceId} not among choices`);
    } else if (q.type === 'multi_select') {
      const c = q.correctChoiceIds || [];
      if (!c.length) errs.push(`${n}: no correct boxes`);
      for (const id of c) if (!ids.has(id)) errs.push(`${n}: correct box ${id} not among choices`);
      if (q.selectCount && q.selectCount < c.length) errs.push(`${n}: selectCount below number of correct boxes`);
    } else if (!['short_answer', 'open_response'].includes(q.type)) {
      errs.push(`${n}: unknown type ${q.type}`);
    } else if (!q.answerKey && !q.markScheme && !(q.acceptedAnswers || []).length && !q.rubricId && !q.criteria) {
      warn.push(`${n}: no key, mark scheme, rubric or criteria`);
    }
    if (q.rubricId) {
      const r = rubrics.get(q.rubricId);
      if (!r) errs.push(`${n}: rubric ${q.rubricId} missing`);
      else if (r.points && r.points !== q.points) warn.push(`${n}: rubric "${r.title}" is ${r.points} marks, question is ${q.points}`);
    }
    for (const k of ['acceptedAnswers', 'doNotAccept'])
      if (q[k] != null && !Array.isArray(q[k])) errs.push(`${n}: ${k} must be a list`);
  }
  if (t.totalMarks != null && t.totalMarks !== sum) errs.push(`questions add up to ${sum}, official total is ${t.totalMarks}`);
  const state = [t.markSchemeSource ? 'official key' : 'no official key', t.keyLock && t.keyLock.locked ? 'locked' : 'unlocked', t.archived ? 'archived' : null]
    .filter(Boolean).join(', ');
  if (errs.length) bad++;
  if (errs.length || warn.length || only.length || t.markSchemeSource) {
    console.log(`${errs.length ? '✗' : '✓'} ${t.id}: ${t.questions.length} questions, ${sum}${t.totalMarks != null ? '/' + t.totalMarks : ''} marks (${state})`);
    for (const e of errs) console.log('    ERROR ' + e);
    if (t.markSchemeSource || only.length) for (const w of warn) console.log('    note  ' + w);
  }
}
if (bad) {
  console.log(`\n${bad} test(s) with errors`);
  process.exit(1);
}
console.log('\nall answer keys valid');
