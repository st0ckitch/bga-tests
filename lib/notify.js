// Emails staff when a student's test is submitted. The app only hands the message
// to NOTIFY_WEBHOOK_URL (an n8n workflow that sends it through Gmail); without that
// variable nothing is sent. A failed email never affects the student's submission.

const ALWAYS = ['ana.ivanishvili@bga.ge', 'ani.tsartsidze@bga.ge', 'artyom.ananov@bga.ge'];
const BY_SUBJECT = {
  english: ['lana.jgharkava@bga.ge'],
  georgian: ['lali.gelashvili@bga.ge'],
};
const RETRY_MS = [0, 5000, 30000, 120000];

function recipientsFor(subject) {
  return [...ALWAYS, ...(BY_SUBJECT[String(subject || '').toLowerCase()] || [])];
}

function buildMessage(attempt, test) {
  const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const name = oneLine(attempt.student.firstName + ' ' + attempt.student.lastName);
  const title = oneLine(attempt.testTitle);
  const when = new Date(attempt.submittedAt).toLocaleString('en-GB', {
    timeZone: 'Asia/Tbilisi', dateStyle: 'medium', timeStyle: 'short',
  });
  const host = process.env.RAILWAY_PUBLIC_DOMAIN;
  const lines = [
    'Student: ' + name,
    'Test: ' + title,
    'Submitted: ' + when + ' (Tbilisi)' + (attempt.autoSubmitted ? ' - automatically, time ran out' : ''),
  ];
  if (host) lines.push('', 'Review it in the teacher portal: https://' + host + '/teacher.html');
  return {
    to: recipientsFor(test && test.subject),
    subject: 'Test submitted: ' + name + ' - ' + title,
    text: lines.join('\n'),
  };
}

// never throws; resolves true once the webhook has accepted the message
async function notifySubmitted(attempt, test, retryMs = RETRY_MS) {
  const url = process.env.NOTIFY_WEBHOOK_URL;
  if (!url) return false;
  let error;
  for (const wait of retryMs) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(buildMessage(attempt, test)),
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) return true;
      error = 'HTTP ' + res.status;
    } catch (e) {
      error = e.message;
    }
  }
  console.error('[notify] no email for attempt ' + attempt.id + ': ' + error);
  return false;
}

module.exports = { notifySubmitted, buildMessage, recipientsFor };
