// Subject teachers' own sign-ins. They come from the STAFF_ACCOUNTS variable (never from
// the repo, because it holds passwords):
//   [{"name":"…","email":"…@bga.ge","password":"…","subject":"english","lang":"en"}]
// Such an account sees and marks submitted tests of its subject only.
let accounts = [];
try {
  accounts = JSON.parse(process.env.STAFF_ACCOUNTS || '[]').filter((a) => a && a.email && a.subject && String(a.password || '').length >= 8);
} catch (e) {
  console.error('[staff] STAFF_ACCOUNTS is not valid JSON; no subject teacher can sign in');
}
const byPassword = (pw) => accounts.find((a) => a.password === pw) || null;
const forSubject = (subject) => accounts.filter((a) => a.subject === String(subject || '').toLowerCase());
module.exports = { byPassword, forSubject };
