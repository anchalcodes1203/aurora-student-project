require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Database = require('better-sqlite3');

const PORT = process.env.PORT || 3000;
const PROD = process.env.NODE_ENV === 'production';
const QUOTA_BYTES = Number(process.env.USER_QUOTA_MB || 200) * 1024 * 1024;
const COOKIE = 'aurora_token';
const DEFAULT_CC = String(process.env.DEFAULT_COUNTRY_CODE || '91'); // used when a 10-digit number is typed
const RESET_TTL_MS = 10 * 60 * 1000;
const RESET_RESEND_MS = 60 * 1000;
const RESET_MAX_ATTEMPTS = 5;

let SECRET = process.env.JWT_SECRET;
if (!SECRET) {
  if (PROD) { console.error('Set JWT_SECRET before running in production.'); process.exit(1); }
  SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('No JWT_SECRET set - using a temporary one (everyone is logged out on restart).');
}

/* ---------- database ---------- */
const db = new Database(process.env.DB_PATH || path.join(__dirname, 'aurora.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS kv (
  user_id INTEGER NOT NULL,
  k TEXT NOT NULL,
  v TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, k),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS reset_codes (
  user_id INTEGER PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);`);

// lightweight migration so an existing aurora.db keeps working
const userCols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
if (!userCols.includes('phone'))        db.exec('ALTER TABLE users ADD COLUMN phone TEXT');
if (!userCols.includes('account_type')) db.exec("ALTER TABLE users ADD COLUMN account_type TEXT NOT NULL DEFAULT 'college'");
if (!userCols.includes('grade'))        db.exec('ALTER TABLE users ADD COLUMN grade INTEGER');
if (!userCols.includes('school_name'))  db.exec('ALTER TABLE users ADD COLUMN school_name TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone)');

const q = {
  userByKey: db.prepare('SELECT * FROM users WHERE name_key = ?'),
  userByPhone: db.prepare('SELECT * FROM users WHERE phone = ?'),
  userById: db.prepare('SELECT id, name, account_type, grade, school_name FROM users WHERE id = ?'),
  addUser: db.prepare(`INSERT INTO users (name, name_key, pass_hash, created_at, phone, account_type, grade, school_name)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
  setPass: db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?'),
  allKv: db.prepare('SELECT k, v FROM kv WHERE user_id = ?'),
  putKv: db.prepare(`INSERT INTO kv (user_id, k, v, updated_at) VALUES (?, ?, ?, ?)
                     ON CONFLICT(user_id, k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at`),
  delKv: db.prepare('DELETE FROM kv WHERE user_id = ? AND k = ?'),
  wipeKv: db.prepare('DELETE FROM kv WHERE user_id = ?'),
  usedBytes: db.prepare('SELECT COALESCE(SUM(LENGTH(v)), 0) AS n FROM kv WHERE user_id = ? AND k != ?'),
  getReset: db.prepare('SELECT * FROM reset_codes WHERE user_id = ?'),
  putReset: db.prepare(`INSERT INTO reset_codes (user_id, code_hash, expires_at, attempts, created_at) VALUES (?, ?, ?, 0, ?)
                        ON CONFLICT(user_id) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at,
                        attempts = 0, created_at = excluded.created_at`),
  bumpReset: db.prepare('UPDATE reset_codes SET attempts = attempts + 1 WHERE user_id = ?'),
  delReset: db.prepare('DELETE FROM reset_codes WHERE user_id = ?'),
};

/* ---------- helpers ---------- */
function normalizePhone(raw) {
  let digits = String(raw || '').replace(/[^\d]/g, '');
  if (String(raw || '').trim().startsWith('00')) digits = digits.replace(/^00/, '');
  if (digits.length === 10) digits = DEFAULT_CC + digits;                       // 9876543210 -> 919876543210
  if (digits.length === 11 && digits.startsWith('0')) digits = DEFAULT_CC + digits.slice(1); // 09876543210
  if (digits.length < 11 || digits.length > 15) return null;
  return '+' + digits;
}
const hashCode = (code) => crypto.createHmac('sha256', SECRET).update(String(code)).digest('hex');
const safeEq = (a, b) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// SMS: uses Twilio if TWILIO_* env vars are set. Otherwise the code is printed in the server console (dev mode).
async function sendSms(to, body) {
  const { TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM } = process.env;
  if (!TWILIO_SID || !TWILIO_TOKEN || !TWILIO_FROM) return { sent: false };
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_SID}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${TWILIO_SID}:${TWILIO_TOKEN}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ To: to, From: TWILIO_FROM, Body: body }).toString(),
  });
  if (!res.ok) throw new Error('SMS provider error ' + res.status + ' ' + (await res.text()));
  return { sent: true };
}

/* ---------- app ---------- */
const app = express();
if (PROD) app.set('trust proxy', 1);

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      scriptSrcAttr: ["'unsafe-inline'"],   // the UI uses inline onclick handlers
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      frameSrc: ['https://www.youtube.com'],
      connectSrc: ["'self'"],
      upgradeInsecureRequests: null,        // keeps plain-http localhost working
    },
  },
}));
app.use(cookieParser());
app.use(express.json({ limit: '30mb' }));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 1500, standardHeaders: true, legacyHeaders: false }));
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in a few minutes.' },
});
const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many reset requests. Try again in a few minutes.' },
});

function requireAuth(req, res, next) {
  try {
    const { uid } = jwt.verify(req.cookies[COOKIE] || '', SECRET);
    const user = q.userById.get(uid);
    if (!user) throw new Error('no user');
    req.user = user;
    next();
  } catch (e) {
    res.status(401).json({ error: 'Not logged in.' });
  }
}
function setSession(req, res, uid) {
  const token = jwt.sign({ uid }, SECRET, { expiresIn: '30d' });
  // `secure` only when the request really arrived over https - a PROD server on plain http would otherwise never keep the cookie
  const secure = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : (PROD && req.secure);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure, maxAge: 30 * 24 * 3600 * 1000 });
}
const publicUser = u => ({ name: u.name, accountType: u.account_type, grade: u.grade, schoolName: u.school_name });
const validKey = k => /^[A-Za-z0-9_-]{1,120}$/.test(k);

/* ---------- auth: sign in / sign up ---------- */
app.post('/api/auth', authLimiter, async (req, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const pass = String(b.pass || '');
    const mode = b.mode === 'signup' ? 'signup' : 'signin';
    if (!name || name.length > 60) return res.status(400).json({ error: 'Enter your name (max 60 characters).' });
    if (pass.length < 6) return res.status(400).json({ error: 'Passcode must be at least 6 characters.' });
    if (Buffer.byteLength(pass) > 72) return res.status(400).json({ error: 'Passcode is too long (max 72 bytes).' });

    const key = name.toLowerCase();
    let user = q.userByKey.get(key);

    if (mode === 'signup') {
      const accountType = b.accountType === 'school' ? 'school' : b.accountType === 'college' ? 'college' : null;
      if (!accountType) return res.status(400).json({ error: 'Choose School student or College student.' });
      const phone = normalizePhone(b.phone);
      if (!phone) return res.status(400).json({ error: 'Enter a valid mobile number (used to reset your passcode).' });
      let grade = null, schoolName = null;
      if (accountType === 'school') {
        if (b.parentOk !== true) return res.status(400).json({ error: 'Please confirm that a parent or guardian knows you are signing up.' });
        grade = parseInt(b.grade, 10);
        if (!(grade >= 1 && grade <= 12)) return res.status(400).json({ error: 'Choose your class (1 to 12).' });
        schoolName = String(b.schoolName || '').trim().slice(0, 80) || null;
      }
      if (user) return res.status(409).json({ error: 'That name is already taken. Try signing in instead.' });
      if (q.userByPhone.get(phone)) return res.status(409).json({ error: 'That mobile number already has an account.' });
      const hash = await bcrypt.hash(pass, 10);
      try {
        const info = q.addUser.run(name, key, hash, Date.now(), phone, accountType, grade, schoolName);
        user = { id: Number(info.lastInsertRowid), name, account_type: accountType, grade, school_name: schoolName };
      } catch (e) {
        return res.status(409).json({ error: 'That name or number was just taken. Try again.' });
      }
    } else {
      if (!user) return res.status(404).json({ error: 'No account with that name. Try signing up first.' });
      if (!(await bcrypt.compare(pass, user.pass_hash))) return res.status(401).json({ error: 'Wrong passcode for this name.' });
    }
    setSession(req, res, user.id);
    res.json(publicUser(user));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error.' });
  }
});

/* ---------- forgot passcode: step 1 - send a code to the phone ---------- */
app.post('/api/forgot', forgotLimiter, async (req, res) => {
  try {
    const phone = normalizePhone(req.body && req.body.phone);
    if (!phone) return res.status(400).json({ error: 'Enter a valid mobile number.' });
    const reply = { ok: true, message: 'If that number has an account, a code is on its way.' };
    const user = q.userByPhone.get(phone);
    if (!user) return res.json(reply);                       // same answer either way: don't reveal which numbers exist

    const existing = q.getReset.get(user.id);
    if (existing && Date.now() - existing.created_at < RESET_RESEND_MS) {
      return res.status(429).json({ error: 'Please wait a minute before asking for another code.' });
    }
    const code = String(crypto.randomInt(100000, 1000000));
    q.putReset.run(user.id, hashCode(code), Date.now() + RESET_TTL_MS, Date.now());
    const result = await sendSms(phone, `Aurora: your passcode reset code is ${code}. It expires in 10 minutes. Don't share it with anyone.`);
    if (!result.sent) {
      console.log(`[DEV] SMS not configured. Reset code for ${phone}: ${code}`);
      if (!PROD) reply.devCode = code;                       // lets you test locally without an SMS provider
    }
    res.json(reply);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Could not send the code. Try again shortly.' });
  }
});

/* ---------- forgot passcode: step 2 - check the code and set a new passcode ---------- */
app.post('/api/reset', forgotLimiter, async (req, res) => {
  try {
    const b = req.body || {};
    const phone = normalizePhone(b.phone);
    const code = String(b.code || '').trim();
    const pass = String(b.pass || '');
    if (!phone || !/^\d{6}$/.test(code)) return res.status(400).json({ error: 'Enter your number and the 6-digit code.' });
    if (pass.length < 6) return res.status(400).json({ error: 'New passcode must be at least 6 characters.' });
    if (Buffer.byteLength(pass) > 72) return res.status(400).json({ error: 'Passcode is too long (max 72 bytes).' });

    const bad = () => res.status(400).json({ error: 'That code is wrong or has expired.' });
    const user = q.userByPhone.get(phone);
    if (!user) return bad();
    const row = q.getReset.get(user.id);
    if (!row || row.expires_at < Date.now() || row.attempts >= RESET_MAX_ATTEMPTS) { q.delReset.run(user.id); return bad(); }
    if (!safeEq(row.code_hash, hashCode(code))) { q.bumpReset.run(user.id); return bad(); }

    q.setPass.run(await bcrypt.hash(pass, 10), user.id);
    q.delReset.run(user.id);
    res.json({ ok: true, message: 'Passcode updated. You can sign in now.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error.' });
  }
});

app.post('/api/logout', (req, res) => { res.clearCookie(COOKIE); res.json({ ok: true }); });
app.get('/api/me', requireAuth, (req, res) => res.json(publicUser(req.user)));

/* ---------- per-user data ---------- */
app.get('/api/data', requireAuth, (req, res) => {
  const out = {};
  for (const row of q.allKv.all(req.user.id)) {
    try { out[row.k] = JSON.parse(row.v); } catch (e) { /* skip corrupt row */ }
  }
  res.json(out);
});
app.put('/api/data/:key', requireAuth, (req, res) => {
  const { key } = req.params;
  if (!validKey(key)) return res.status(400).json({ error: 'Bad key.' });
  const v = JSON.stringify(req.body ? req.body.value : undefined);
  if (v === undefined) return res.status(400).json({ error: 'Missing value.' });
  if (q.usedBytes.get(req.user.id, key).n + v.length > QUOTA_BYTES) {
    return res.status(413).json({ error: 'Storage limit reached.' });
  }
  q.putKv.run(req.user.id, key, v, Date.now());
  res.json({ ok: true });
});
app.delete('/api/data/:key', requireAuth, (req, res) => {
  if (!validKey(req.params.key)) return res.status(400).json({ error: 'Bad key.' });
  q.delKv.run(req.user.id, req.params.key);
  res.json({ ok: true });
});
app.delete('/api/data', requireAuth, (req, res) => { q.wipeKv.run(req.user.id); res.json({ ok: true }); });

/* ---------- front end ---------- */
app.use(express.static(path.join(__dirname, 'public')));

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'That upload is too large.' });
  console.error(err);
  res.status(500).json({ error: 'Server error.' });
});

app.listen(PORT, () => console.log(`Aurora running at http://localhost:${PORT}`));