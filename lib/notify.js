// Email notifications to the admissions team when a student finishes a test.
// Delivery is picked from the environment (first one configured wins):
//   RESEND_API_KEY (+ MAIL_FROM)             -> Resend HTTPS API
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS (+ MAIL_FROM) -> SMTP
//   NOTIFY_WEBHOOK_URL (+ NOTIFY_WEBHOOK_SECRET) -> POST {to, subject, text, html, secret},
//                                                 e.g. a Google Apps Script that calls MailApp
// With none of them set, notifications are recorded on the attempt as "not sent".
const { store } = require('./store');

function transportName() {
  if (process.env.RESEND_API_KEY) return 'resend';
  if (process.env.SMTP_HOST) return 'smtp';
  if (process.env.NOTIFY_WEBHOOK_URL) return 'webhook';
  return null;
}

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
function cleanEmails(list) {
  const arr = Array.isArray(list) ? list : String(list || '').split(/[\s,;]+/);
  return [...new Set(arr.map((x) => String(x).trim().toLowerCase()).filter((x) => EMAIL_RE.test(x)))].slice(0, 20);
}

function recipients() {
  return cleanEmails(store.settings().notifyEmails);
}

async function sendMail({ to, subject, text, html }) {
  const kind = transportName();
  if (!kind) throw new Error('Email delivery is not configured on the server');
  if (!to.length) throw new Error('No notification recipients are set');
  if (kind === 'resend') {
    if (!process.env.MAIL_FROM) throw new Error('MAIL_FROM is not set (needed with RESEND_API_KEY)');
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.RESEND_API_KEY },
      body: JSON.stringify({ from: process.env.MAIL_FROM, to, subject, text, html }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error('Resend ' + res.status + ': ' + (await res.text()).slice(0, 200));
    return;
  }
  if (kind === 'smtp') {
    const nodemailer = require('nodemailer');
    const port = Number(process.env.SMTP_PORT) || 587;
    const tx = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      connectionTimeout: 15000,
      socketTimeout: 20000,
    });
    await tx.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to: to.join(', '), subject, text, html });
    return;
  }
  const res = await fetch(process.env.NOTIFY_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ to: to.join(','), subject, text, html, secret: process.env.NOTIFY_WEBHOOK_SECRET || undefined }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error('Webhook ' + res.status + ': ' + (await res.text()).slice(0, 200));
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const when = (iso) =>
  new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Tbilisi', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' (Tbilisi)';

function buildMessage(attempt, test, baseUrl) {
  const name = `${attempt.student.firstName} ${attempt.student.lastName}`;
  const toMark = test ? test.questions.filter((q) => !attempt.grades[q.id]) : [];
  const georgian = test && test.subject === 'georgian';
  const link = baseUrl ? `${baseUrl}/teacher.html#/attempt/${attempt.id}` : null;
  const scoreLine = `${attempt.totalScore != null ? attempt.totalScore : 0} / ${attempt.maxScore}` +
    (toMark.length || georgian ? ' so far (automatic marks only)' : '');
  let marking;
  if (georgian)
    marking = `Georgian tests are marked by teachers. ${toMark.length} written answer(s) need a mark; multiple-choice answers are pre-marked against the key and should be checked.`;
  else if (toMark.length)
    marking = `${toMark.length} answer(s) need a teacher's mark (writing / open tasks): question ${toMark.map((q) => q.number).join(', ')}.`;
  else marking = 'Every answer has been marked automatically. Please check and mark the attempt as reviewed.';
  const rows = [
    ['Student', name],
    ['Test', attempt.testTitle],
    ['Finished', when(attempt.submittedAt) + (attempt.autoSubmitted ? ' - time ran out, submitted automatically' : '')],
    ['Score', scoreLine],
    ['Marking', marking],
  ];
  const subject = `Test finished: ${name} - ${attempt.testTitle}`;
  const text = rows.map(([k, v]) => `${k}: ${v}`).join('\n') + (link ? `\n\nOpen the result: ${link}` : '') + '\n\nBGA entrance tests';
  const html =
    `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1c2733">` +
    `<h2 style="font-size:17px;margin:0 0 12px">A student has finished a test</h2>` +
    `<table cellpadding="6" style="border-collapse:collapse">` +
    rows.map(([k, v]) => `<tr><td style="color:#5b6b7b;vertical-align:top">${k}</td><td><b>${esc(v)}</b></td></tr>`).join('') +
    `</table>` +
    (link ? `<p style="margin-top:16px"><a href="${esc(link)}" style="background:#005198;color:#fff;padding:9px 16px;border-radius:6px;text-decoration:none">Open the result</a></p>` : '') +
    `<p style="color:#8494a3;font-size:12px;margin-top:18px">BGA entrance tests</p></div>`;
  return { subject, text, html };
}

// Sends once per attempt (unless force); the outcome is stored on the attempt.
async function notifyFinished(attemptId, baseUrl, { force = false } = {}) {
  let attempt = store.getAttempt(attemptId);
  if (!attempt || attempt.status === 'in_progress') return null;
  if (attempt.notification && attempt.notification.sentAt && !force) return attempt.notification;
  const to = recipients();
  const note = { at: new Date().toISOString(), to, sentAt: null, error: null };
  try {
    await sendMail({ to, ...buildMessage(attempt, store.getTest(attempt.testId), baseUrl) });
    note.sentAt = note.at;
  } catch (e) {
    note.error = String(e.message || e).slice(0, 300);
    console.error('[notify]', attemptId, note.error);
  }
  attempt = store.getAttempt(attemptId); // re-read: marking may have saved meanwhile
  if (!attempt) return note;
  attempt.notification = note;
  store.saveAttempt(attempt);
  return note;
}

async function sendTest(baseUrl) {
  const to = recipients();
  await sendMail({
    to,
    subject: 'BGA entrance tests - test notification',
    text: 'Notifications are working. You will get an email like this each time a student finishes a test.' + (baseUrl ? '\n\n' + baseUrl + '/teacher.html' : ''),
    html: '<p style="font-family:Arial,sans-serif">Notifications are working. You will get an email each time a student finishes a test.</p>',
  });
  return to;
}

module.exports = { notifyFinished, sendTest, transportName, cleanEmails };
