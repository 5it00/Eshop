// Development mailer: instead of sending real email, each message is saved as a
// text file in the outbox/ folder so you can open it (for example to click a
// password reset link). Every attempt is recorded in the email_log table.
const fs = require('node:fs');
const path = require('node:path');
const { db } = require('./db');
const { OUTBOX_DIR } = require('./config');

function sendMail({ to, subject, text }) {
  try {
    // Set MAIL_FAIL=1 to simulate a broken mail server while testing.
    if (process.env.MAIL_FAIL === '1') throw new Error('Simulated mail failure (MAIL_FAIL=1)');
    fs.mkdirSync(OUTBOX_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const slug = subject.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
    const file = path.join(OUTBOX_DIR, `${stamp}-${slug}.txt`);
    fs.writeFileSync(file, `To: ${to}\nSubject: ${subject}\nDate: ${new Date().toUTCString()}\n\n${text}\n`);
    db.prepare("INSERT INTO email_log (recipient, subject, status) VALUES (?, ?, 'sent')").run(to, subject);
    return true;
  } catch (err) {
    console.error('Email failed:', err.message);
    db.prepare("INSERT INTO email_log (recipient, subject, status, error) VALUES (?, ?, 'failed', ?)").run(to, subject, String(err.message).slice(0, 500));
    return false;
  }
}

module.exports = { sendMail };
