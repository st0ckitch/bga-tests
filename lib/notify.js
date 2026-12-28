// Emails staff when a student's test is submitted. The app only hands the message
// to NOTIFY_WEBHOOK_URL (an n8n workflow that sends it through Gmail); without that
// variable nothing is sent. A failed email never affects the student's submission.

const staff = require('./staff');

const ALWAYS = ['ana.ivanishvili@bga.ge', 'ani.tsartsidze@bga.ge', 'artyom.ananov@bga.ge'];
const RETRY_MS = [0, 5000, 30000, 120000];


// one message for the admissions team, and one to each subject teacher in their own
// language with their own password; passwords never go to anyone else
function buildMessages(attempt, test) {
  const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const name = oneLine(attempt.student.firstName + ' ' + attempt.student.lastName);
  const title = oneLine(attempt.testTitle);
  const time = (locale) => new Date(attempt.submittedAt).toLocaleString(locale, {
    timeZone: 'Asia/Tbilisi', dateStyle: 'medium', timeStyle: 'short',
  });
  const when = time('en-GB');
  const host = process.env.RAILWAY_PUBLIC_DOMAIN;
  const lines = [
    'Student: ' + name,
    'Test: ' + title,
    'Submitted: ' + when + ' (Tbilisi)' + (attempt.autoSubmitted ? ' - automatically, time ran out' : ''),
  ];
  if (host) lines.push('', 'Review it in the teacher portal: https://' + host + '/teacher.html');
  const messages = [{ to: ALWAYS, subject: 'Test submitted: ' + name + ' - ' + title, text: lines.join('\n') }];
  const link = host ? 'https://' + host + '/teacher.html' : '';
  for (const p of staff.forSubject(test && test.subject)) {
    const ka = p.lang === 'ka';
    const titleHere = (ka && oneLine(test.titleKa)) || title;
    messages.push({
      to: [p.email],
      subject: (ka ? 'ახალი ნაშრომი შესამოწმებლად: ' : 'New test to check: ') + name + ' - ' + titleHere,
      text: (ka ? [
        'გამარჯობა, ' + p.name + ',',
        '',
        'მოსწავლემ ტესტი დაასრულა და ნაშრომი შემოწმებას ელოდება.',
        '',
        'მოსწავლე: ' + name,
        'ტესტი: ' + titleHere,
        'ჩაბარების დრო: ' + time('ka-GE') + ' (თბილისი)' + (attempt.autoSubmitted ? ' - ავტომატურად, დრო ამოიწურა' : ''),
        '',
        'შესვლა: ' + link,
        'თქვენი პაროლი: ' + p.password,
      ] : [
        'Hello ' + p.name + ',',
        '',
        'A student has finished a test and it is ready for you to check.',
        '',
        ...lines.slice(0, 3),
        '',
        'Sign in: ' + link,
        'Your password: ' + p.password,
      ]).join('\n'),
    });
  }
  return messages;
}

// never throws; resolves true once the webhook has accepted every message
async function notifySubmitted(attempt, test) {
  const url = process.env.NOTIFY_WEBHOOK_URL;
  if (!url) return false;
  const sent = await Promise.all(buildMessages(attempt, test).map((m) => send(url, m, attempt.id)));
  return sent.every(Boolean);
}

async function send(url, message, attemptId, retryMs = RETRY_MS) {
  let error;
  for (const wait of retryMs) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) return true;
      error = 'HTTP ' + res.status;
    } catch (e) {
      error = e.message;
    }
  }
  console.error('[notify] no email for attempt ' + attemptId + ' to ' + message.to.join(', ') + ': ' + error);
  return false;
}

module.exports = { notifySubmitted, buildMessages };
