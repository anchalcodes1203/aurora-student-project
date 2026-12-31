
require('dotenv').config();

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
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
const ADMIN_COOKIE = 'aurora_admin';
const DEFAULT_CC = String(process.env.DEFAULT_COUNTRY_CODE || '91');
const RESET_TTL_MS = 10 * 60 * 1000;
const RESET_RESEND_MS = 60 * 1000;
const RESET_MAX_ATTEMPTS = 5;

let SECRET = process.env.JWT_SECRET;

if (!SECRET) {
  if (PROD) {
    console.error('Set JWT_SECRET before running in production.');
    process.exit(1);
  }

  SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('No JWT_SECRET set - using a temporary one.');
}

// Keep in step with PROFESSIONS in public/professions.js
const PROFESSIONS = [
  'school', 'college', 'teacher', 'doctor', 'nurse', 'employee', 'engineer',
  'lawyer', 'business', 'farmer', 'homemaker', 'police', 'driver',
  'freelancer', 'retired', 'other'
];

/* DATABASE */

const db = new Database(
  process.env.DB_PATH || path.join(__dirname, 'aurora.db')
);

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
);
`);

const userCols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);

if (!userCols.includes('phone')) {
  db.exec('ALTER TABLE users ADD COLUMN phone TEXT');
}

if (!userCols.includes('account_type')) {
  db.exec("ALTER TABLE users ADD COLUMN account_type TEXT NOT NULL DEFAULT 'college'");
}

if (!userCols.includes('grade')) {
  db.exec('ALTER TABLE users ADD COLUMN grade INTEGER');
}

if (!userCols.includes('school_name')) {
  db.exec('ALTER TABLE users ADD COLUMN school_name TEXT');
}

db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone)');

/* DATABASE QUERIES */

const q = {
  userByKey: db.prepare('SELECT * FROM users WHERE name_key = ?'),
  userByPhone: db.prepare('SELECT * FROM users WHERE phone = ?'),
  userById: db.prepare(
    'SELECT id, name, account_type, grade, school_name FROM users WHERE id = ?'
  ),

  addUser: db.prepare(`
    INSERT INTO users
    (name, name_key, pass_hash, created_at, phone, account_type, grade, school_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `),

  setPass: db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?'),
  allKv: db.prepare('SELECT k, v FROM kv WHERE user_id = ?'),

  putKv: db.prepare(`
    INSERT INTO kv (user_id, k, v, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, k)
    DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at
  `),

  delKv: db.prepare('DELETE FROM kv WHERE user_id = ? AND k = ?'),
  wipeKv: db.prepare('DELETE FROM kv WHERE user_id = ?'),

  usedBytes: db.prepare(`
    SELECT COALESCE(SUM(LENGTH(v)), 0) AS n
    FROM kv WHERE user_id = ? AND k != ?
  `),

  getReset: db.prepare('SELECT * FROM reset_codes WHERE user_id = ?'),

  putReset: db.prepare(`
    INSERT INTO reset_codes
    (user_id, code_hash, expires_at, attempts, created_at)
    VALUES (?, ?, ?, 0, ?)
    ON CONFLICT(user_id)
    DO UPDATE SET
      code_hash = excluded.code_hash,
      expires_at = excluded.expires_at,
      attempts = 0,
      created_at = excluded.created_at
  `),

  bumpReset: db.prepare(
    'UPDATE reset_codes SET attempts = attempts + 1 WHERE user_id = ?'
  ),

  delReset: db.prepare('DELETE FROM reset_codes WHERE user_id = ?')
};

/* HELPERS */

function normalizePhone(raw) {
  let digits = String(raw || '').replace(/[^\d]/g, '');

  if (String(raw || '').trim().startsWith('00')) {
    digits = digits.replace(/^00/, '');
  }

  if (digits.length === 10) {
    digits = DEFAULT_CC + digits;
  }

  if (digits.length === 11 && digits.startsWith('0')) {
    digits = DEFAULT_CC + digits.slice(1);
  }

  if (digits.length < 11 || digits.length > 15) {
    return null;
  }

  return '+' + digits;
}

const hashCode = code =>
  crypto.createHmac('sha256', SECRET).update(String(code)).digest('hex');

const safeEq = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));

  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

async function sendSms(to, body) {
  const { TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM } = process.env;

  if (!TWILIO_SID || !TWILIO_TOKEN || !TWILIO_FROM) {
    return { sent: false };
  }

  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_SID}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization:
          'Basic ' +
          Buffer.from(`${TWILIO_SID}:${TWILIO_TOKEN}`).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        To: to,
        From: TWILIO_FROM,
        Body: body
      }).toString()
    }
  );

  if (!res.ok) {
    throw new Error('SMS provider error ' + res.status);
  }

  return { sent: true };
}

/* EXPRESS APP */

const app = express();
// Allow Netlify frontend to communicate with Render backend
app.use(cors({
  origin: 'https://acadova-student-hub.netlify.app',
  credentials: true
}));
if (PROD) {
  app.set('trust proxy', 1);
}

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      scriptSrcAttr: ["'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      frameSrc: ['https://www.youtube.com'],
      connectSrc: [
        "'self'",
        'https://aurora-student-project.onrender.com'
      ],
      upgradeInsecureRequests: null
    }
  }
}));

app.use(cookieParser());
app.use(express.json({ limit: '30mb' }));

app.use('/api', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1500,
  standardHeaders: true,
  legacyHeaders: false
}));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in a few minutes.' }
});

const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many reset requests. Try again in a few minutes.' }
});
require('./account-routes')(app, { db, SECRET, PROD, COOKIE, PROFESSIONS });

/* STUDENT AUTHENTICATION */

function requireAuth(req, res, next) {
  try {
    const { uid } = jwt.verify(req.cookies[COOKIE] || '', SECRET);
    const user = q.userById.get(uid);

    if (!user) {
      throw new Error('No user');
    }

    req.user = user;
    next();
  } catch (e) {
    res.status(401).json({ error: 'Not logged in.' });
  }
}

function setSession(req, res, uid) {
  const token = jwt.sign({ uid }, SECRET, { expiresIn: '30d' });

  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'none',
    secure: true,
    maxAge: 30 * 24 * 3600 * 1000
  });
}

const publicUser = u => ({
  name: u.name,
  accountType: u.account_type,
  grade: u.grade,
  schoolName: u.school_name
});

const validKey = k => /^[A-Za-z0-9_-]{1,120}$/.test(k);

/* SIGN IN AND SIGN UP */

app.post('/api/auth', authLimiter, async (req, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const pass = String(b.pass || '');
    const mode = b.mode === 'signup' ? 'signup' : 'signin';

    if (!name || name.length > 60) {
      return res.status(400).json({
        error: 'Enter your name (max 60 characters).'
      });
    }

    if (pass.length < 6) {
      return res.status(400).json({
        error: 'Passcode must be at least 6 characters.'
      });
    }

    if (Buffer.byteLength(pass) > 72) {
      return res.status(400).json({
        error: 'Passcode is too long (max 72 bytes).'
      });
    }

    const key = name.toLowerCase();
    let user = q.userByKey.get(key);

    if (mode === 'signup') {
      const accountType =
        PROFESSIONS.includes(b.accountType) ? b.accountType : null;

      if (!accountType) {
        return res.status(400).json({
          error: 'Choose who you are from the list.'
        });
      }

      const phone = normalizePhone(b.phone);

      if (!phone) {
        return res.status(400).json({
          error: 'Enter a valid mobile number.'
        });
      }

      let grade = null;
      let schoolName = null;

      if (accountType === 'school') {
        if (b.parentOk !== true) {
          return res.status(400).json({
            error: 'Please confirm that a parent or guardian knows you are signing up.'
          });
        }

        grade = parseInt(b.grade, 10);

        if (!(grade >= 1 && grade <= 12)) {
          return res.status(400).json({
            error: 'Choose your class (1 to 12).'
          });
        }

        schoolName = String(b.schoolName || '').trim().slice(0, 80) || null;
      }

      if (user) {
        return res.status(409).json({
          error: 'That name is already taken.'
        });
      }

      if (q.userByPhone.get(phone)) {
        return res.status(409).json({
          error: 'That mobile number already has an account.'
        });
      }

      const hash = await bcrypt.hash(pass, 10);

      try {
        const info = q.addUser.run(
          name,
          key,
          hash,
          Date.now(),
          phone,
          accountType,
          grade,
          schoolName
        );

        user = {
          id: Number(info.lastInsertRowid),
          name,
          account_type: accountType,
          grade,
          school_name: schoolName
        };
      } catch (e) {
        return res.status(409).json({
          error: 'That name or number was just taken. Try again.'
        });
      }
    } else {
      if (!user) {
        return res.status(404).json({
          error: 'No account with that name. Try signing up first.'
        });
      }

      if (!(await bcrypt.compare(pass, user.pass_hash))) {
        return res.status(401).json({
          error: 'Wrong passcode for this name.'
        });
      }
    }

    setSession(req, res, user.id);
    res.json(publicUser(user));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error.' });
  }
});

/* FORGOT PASSCODE */

app.post('/api/forgot', forgotLimiter, async (req, res) => {
  try {
    const phone = normalizePhone(req.body && req.body.phone);

    if (!phone) {
      return res.status(400).json({
        error: 'Enter a valid mobile number.'
      });
    }

    const reply = {
      ok: true,
      message: 'If that number has an account, a code is on its way.'
    };

    const user = q.userByPhone.get(phone);

    if (!user) {
      return res.json(reply);
    }

    const existing = q.getReset.get(user.id);

    if (existing && Date.now() - existing.created_at < RESET_RESEND_MS) {
      return res.status(429).json({
        error: 'Please wait a minute before asking for another code.'
      });
    }

    const code = String(crypto.randomInt(100000, 1000000));

    q.putReset.run(
      user.id,
      hashCode(code),
      Date.now() + RESET_TTL_MS,
      Date.now()
    );

    const result = await sendSms(
      phone,
      `Aurora: your passcode reset code is ${code}. It expires in 10 minutes.`
    );

    if (!result.sent) {
      console.log(`[DEV] Reset code for ${phone}: ${code}`);

      if (!PROD) {
        reply.devCode = code;
      }
    }

    res.json(reply);
  } catch (e) {
    console.error(e);
    res.status(500).json({
      error: 'Could not send the code. Try again shortly.'
    });
  }
});

app.post('/api/reset', forgotLimiter, async (req, res) => {
  try {
    const b = req.body || {};
    const phone = normalizePhone(b.phone);
    const code = String(b.code || '').trim();
    const pass = String(b.pass || '');

    if (!phone || !/^\d{6}$/.test(code)) {
      return res.status(400).json({
        error: 'Enter your number and the 6-digit code.'
      });
    }

    if (pass.length < 6) {
      return res.status(400).json({
        error: 'New passcode must be at least 6 characters.'
      });
    }

    if (Buffer.byteLength(pass) > 72) {
      return res.status(400).json({
        error: 'Passcode is too long (max 72 bytes).'
      });
    }

    const bad = () =>
      res.status(400).json({
        error: 'That code is wrong or has expired.'
      });

    const user = q.userByPhone.get(phone);

    if (!user) {
      return bad();
    }

    const row = q.getReset.get(user.id);

    if (
      !row ||
      row.expires_at < Date.now() ||
      row.attempts >= RESET_MAX_ATTEMPTS
    ) {
      q.delReset.run(user.id);
      return bad();
    }

    if (!safeEq(row.code_hash, hashCode(code))) {
      q.bumpReset.run(user.id);
      return bad();
    }

    q.setPass.run(await bcrypt.hash(pass, 10), user.id);
    q.delReset.run(user.id);

    res.json({
      ok: true,
      message: 'Passcode updated. You can sign in now.'
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error.' });
  }
});

/* STUDENT SESSION AND DATA */

app.get('/api/me', requireAuth, (req, res) => {
  res.json(publicUser(req.user));
});

app.post('/api/logout', (req, res) => {
  res.clearCookie(COOKIE, {
    httpOnly: true,
    sameSite: 'none',
    secure: true,
    path: '/'
  });

  res.json({ ok: true });
});

app.get('/api/data', requireAuth, (req, res) => {
  const out = {};

  for (const row of q.allKv.all(req.user.id)) {
    try {
      out[row.k] = JSON.parse(row.v);
    } catch (e) {
      // Ignore corrupted stored values.
    }
  }

  res.json(out);
});

app.put('/api/data/:key', requireAuth, (req, res) => {
  const key = req.params.key;

  if (!validKey(key)) {
    return res.status(400).json({ error: 'Bad key.' });
  }

  const v = JSON.stringify(req.body ? req.body.value : undefined);

  if (v === undefined) {
    return res.status(400).json({ error: 'Missing value.' });
  }

  if (q.usedBytes.get(req.user.id, key).n + v.length > QUOTA_BYTES) {
    return res.status(413).json({ error: 'Storage limit reached.' });
  }

  q.putKv.run(req.user.id, key, v, Date.now());
  res.json({ ok: true });
});

app.delete('/api/data/:key', requireAuth, (req, res) => {
  if (!validKey(req.params.key)) {
    return res.status(400).json({ error: 'Bad key.' });
  }

  q.delKv.run(req.user.id, req.params.key);
  res.json({ ok: true });
});

app.delete('/api/data', requireAuth, (req, res) => {
  q.wipeKv.run(req.user.id);
  res.json({ ok: true });
});

/* ADMIN AUTHENTICATION */

function requireAdmin(req, res, next) {
  try {
    const payload = jwt.verify(req.cookies[ADMIN_COOKIE] || '', SECRET);

    if (payload.admin !== true) {
      throw new Error('Not an admin');
    }

    next();
  } catch (e) {
    res.status(401).json({ error: 'Admin login required.' });
  }
}

app.post('/api/admin/login', authLimiter, (req, res) => {
  const configuredPassword = process.env.ADMIN_PASSWORD;
  const password = String((req.body && req.body.password) || '');

  if (!configuredPassword) {
    return res.status(503).json({
      error: 'ADMIN_PASSWORD is not configured in your .env file.'
    });
  }

  if (!safeEq(password, configuredPassword)) {
    return res.status(401).json({
      error: 'Incorrect admin password.'
    });
  }

  const token = jwt.sign({ admin: true }, SECRET, {
    expiresIn: '12h'
  });

  const secure = process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE === 'true'
    : (PROD && req.secure);

  res.cookie(ADMIN_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    maxAge: 12 * 60 * 60 * 1000
  });

  res.json({ ok: true });
});

app.post('/api/admin/logout', (req, res) => {
  res.clearCookie(ADMIN_COOKIE);
  res.json({ ok: true });
});

/* ADMIN DASHBOARD DATA */

app.get('/api/admin/stats', requireAdmin, (req, res) => {
  const now = Date.now();
  const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;

  const totals = db.prepare(`
    SELECT
      COUNT(*) AS users,
      SUM(CASE WHEN account_type = 'college' THEN 1 ELSE 0 END) AS college,
      SUM(CASE WHEN account_type = 'school' THEN 1 ELSE 0 END) AS school,
      SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS signups7d
    FROM users
  `).get(sevenDaysAgo);

  const storage = db.prepare(`
    SELECT COALESCE(SUM(LENGTH(v)), 0) AS bytes
    FROM kv
  `).get();

  totals.storageBytes = storage.bytes;

  const users = db.prepare(`
    SELECT id, name, account_type, grade, school_name, phone, created_at
    FROM users
    ORDER BY created_at DESC
  `).all();

  const recent = users.slice(0, 10).map(user => ({
    kind: 'signup',
    name: user.name,
    account_type: user.account_type,
    at: user.created_at
  }));

  const perDay = db.prepare(`
    SELECT
      date(created_at / 1000, 'unixepoch', 'localtime') AS day,
      COUNT(*) AS count
    FROM users
    WHERE created_at >= ?
    GROUP BY day
    ORDER BY day ASC
  `).all(sevenDaysAgo);

  res.json({
    totals,
    perDay,
    users,
    recent
  });
});

/* FRONTEND */

app.use(express.static(path.join(__dirname, 'public')));

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({
      error: 'That upload is too large.'
    });
  }

  console.error(err);
  res.status(500).json({ error: 'Server error.' });
});

app.listen(PORT, () => {
  console.log(`Aurora running at http://localhost:${PORT}`);
});
