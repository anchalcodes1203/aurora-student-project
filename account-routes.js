// Email codes (sign-up, reset, add email) and account deletion.
// Put this file next to server.js.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');

module.exports = (app, { db, SECRET, PROD, COOKIE, PROFESSIONS }) => {
  const TTL = 10 * 60 * 1000;
  const RESEND = 60 * 1000;
  const MAX_TRIES = 5;

  const cols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (!cols.includes('email')) db.exec('ALTER TABLE users ADD COLUMN email TEXT');
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email);
    CREATE TABLE IF NOT EXISTS email_codes (
      k TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
  `);

  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many attempts. Try again in a few minutes.' }
  });

  const cleanEmail = raw => {
    const e = String(raw || '').trim().toLowerCase();
    return e.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/.test(e) ? e : null;
  };
  const hash = s => crypto.createHmac('sha256', SECRET).update(s).digest('hex');
  const fail = (res, status, error) => res.status(status).json({ error });
  const byEmail = e => db.prepare('SELECT * FROM users WHERE email = ?').get(e);
  const safe = fn => (req, res, next) =>
    Promise.resolve(fn(req, res, next)).catch(err => {
      console.error(err);
      fail(res, 500, 'Could not complete that. Try again shortly.');
    });

  async function sendMail(to, subject, text) {
    const { BREVO_API_KEY, EMAIL_FROM } = process.env;

    if (!BREVO_API_KEY || !EMAIL_FROM) {
      if (PROD) throw new Error('Set BREVO_API_KEY and EMAIL_FROM.');
      console.log(`[DEV, no email sent] To ${to}: ${text}`);
      return;
    }

    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': BREVO_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({
        sender: { name: 'Aurora', email: EMAIL_FROM },
        to: [{ email: to }],
        subject,
        textContent: text
      })
    });

    if (!r.ok) throw new Error(`Email error ${r.status}: ${await r.text()}`);
  }

  // Sends a new code unless one was sent in the last minute.
  async function sendCode(k, to, purpose) {
    const old = db.prepare('SELECT created_at FROM email_codes WHERE k = ?').get(k);
    if (old && Date.now() - old.created_at < RESEND) return false;

    const code = String(crypto.randomInt(100000, 1000000));
    db.prepare('INSERT OR REPLACE INTO email_codes VALUES (?, ?, ?, 0, ?)')
      .run(k, hash(k + code), Date.now() + TTL, Date.now());

    try {
      await sendMail(to, `Aurora: your code to ${purpose}`,
        `Your Aurora code to ${purpose} is ${code}. It expires in 10 minutes.`);
    } catch (e) {
      db.prepare('DELETE FROM email_codes WHERE k = ?').run(k);
      throw e;
    }
    return true;
  }

  function useCode(k, code) {
    const row = db.prepare('SELECT * FROM email_codes WHERE k = ?').get(k);
    if (!row || row.expires_at < Date.now() || row.attempts >= MAX_TRIES) return false;

    if (row.code_hash !== hash(k + String(code).trim())) {
      db.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE k = ?').run(k);
      return false;
    }
    db.prepare('DELETE FROM email_codes WHERE k = ?').run(k);
    return true;
  }

  const badPass = p =>
    p.length < 6 ? 'Passcode must be at least 6 characters.'
    : Buffer.byteLength(p) > 72 ? 'Passcode is too long.'
    : null;

  function auth(req, res, next) {
    try {
      const { uid } = jwt.verify(req.cookies[COOKIE] || '', SECRET);
      req.account = db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
      if (req.account) return next();
    } catch (e) { /* not logged in */ }
    fail(res, 401, 'Not logged in.');
  }

  /* SIGN UP (sign in falls through to the route in server.js) */
  app.post('/api/auth',
    (req, res, next) => (req.body && req.body.mode === 'signup' ? next() : next('route')),
    limiter,
    safe(async (req, res) => {
      const b = req.body;
      const name = String(b.name || '').trim();
      const pass = String(b.pass || '');
      const email = cleanEmail(b.email);
      const type = b.accountType;

      if (!name || name.length > 60) return fail(res, 400, 'Enter your name (max 60 characters).');
      if (badPass(pass)) return fail(res, 400, badPass(pass));
      if (!PROFESSIONS.includes(type)) return fail(res, 400, 'Choose who you are from the list.');
      if (!email) return fail(res, 400, 'Enter a valid email address.');

      let grade = null;
      let school = null;
      if (type === 'school') {
        if (b.parentOk !== true) return fail(res, 400, 'Please confirm that a parent or guardian knows you are signing up.');
        grade = parseInt(b.grade, 10);
        if (!(grade >= 1 && grade <= 12)) return fail(res, 400, 'Choose your class (1 to 12).');
        school = String(b.schoolName || '').trim().slice(0, 80) || null;
      }

      const key = name.toLowerCase();
      const taken = () =>
        db.prepare('SELECT 1 FROM users WHERE name_key = ?').get(key) ? 'That name is already taken.'
        : byEmail(email) ? 'That email already has an account.'
        : null;
      if (taken()) return fail(res, 409, taken());

      if (!b.code) {
        const sent = await sendCode('signup:' + email, email, 'create your account');
        return res.json({
          needCode: true,
          message: sent ? 'Code sent. Check your inbox and spam folder.'
                        : 'A code was sent less than a minute ago. Enter that one.'
        });
      }

      if (!useCode('signup:' + email, b.code)) return fail(res, 400, 'That code is wrong or has expired.');

      const passHash = await bcrypt.hash(pass, 10);
      if (taken()) return fail(res, 409, taken());

      const info = db.prepare(`
        INSERT INTO users (name, name_key, pass_hash, created_at, email, account_type, grade, school_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(name, key, passHash, Date.now(), email, type, grade, school);

      const token = jwt.sign({ uid: Number(info.lastInsertRowid) }, SECRET, { expiresIn: '30d' });
      res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'none', secure: true, maxAge: 30 * 24 * 3600 * 1000 });
      res.json({ ok: true });
    }));

  /* FORGOT PASSCODE */
  app.post('/api/forgot', limiter, safe(async (req, res) => {
    const email = cleanEmail(req.body && req.body.email);
    if (!email) return fail(res, 400, 'Enter a valid email address.');

    const user = byEmail(email);
    if (user) await sendCode('reset:' + user.id, email, 'reset your passcode');
    res.json({ ok: true, message: 'If that email has an account, a code is on its way.' });
  }));

  app.post('/api/reset', limiter, safe(async (req, res) => {
    const b = req.body || {};
    const email = cleanEmail(b.email);
    const pass = String(b.pass || '');
    if (badPass(pass)) return fail(res, 400, badPass(pass));

    const user = email && byEmail(email);
    if (!user || !useCode('reset:' + user.id, b.code)) return fail(res, 400, 'That code is wrong or has expired.');

    db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(await bcrypt.hash(pass, 10), user.id);
    res.json({ ok: true, message: 'Passcode updated. You can sign in now.' });
  }));

  /* ADD OR CHANGE EMAIL (for existing accounts) */
  app.post('/api/account/email', limiter, auth, safe(async (req, res) => {
    const email = cleanEmail(req.body.email);
    if (!email) return fail(res, 400, 'Enter a valid email address.');
    if (!(await bcrypt.compare(String(req.body.pass || ''), req.account.pass_hash))) return fail(res, 403, 'Wrong passcode.');

    const owner = byEmail(email);
    if (owner && owner.id !== req.account.id) return fail(res, 409, 'That email already has an account.');

    const k = `email:${req.account.id}:${email}`;
    if (!req.body.code) {
      await sendCode(k, email, 'add this email');
      return res.json({ needCode: true, message: 'Enter the code sent to that email.' });
    }
    if (!useCode(k, req.body.code)) return fail(res, 400, 'That code is wrong or has expired.');

    db.prepare('UPDATE users SET email = ? WHERE id = ?').run(email, req.account.id);
    res.json({ ok: true, message: 'Email saved.' });
  }));

  /* DELETE ACCOUNT: saved data goes too (ON DELETE CASCADE) */
  app.delete('/api/account', limiter, auth, safe(async (req, res) => {
    if (!(await bcrypt.compare(String((req.body || {}).pass || ''), req.account.pass_hash))) return fail(res, 403, 'Wrong passcode.');

    db.prepare('DELETE FROM users WHERE id = ?').run(req.account.id);
    res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'none', secure: true, path: '/' });
    res.json({ ok: true });
  }));
};
