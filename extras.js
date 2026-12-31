// Aurora add-on: OTP by email or SMS, plus the Aurora AI chatbot. Needs Node 18+.
const crypto = require('crypto');

const codes = new Map(); // "purpose:target" -> {code, expires, tries, sentAt}
const hits = new Map();  // simple rate limit

function limited(key, max, ms) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter(t => now - t < ms);
  list.push(now);
  hits.set(key, list);
  return list.length > max;
}

function clean(channel, target = '') {
  target = String(target).trim().toLowerCase();
  if (channel === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target) ? target : null;
  let p = target.replace(/[\s-]/g, '');
  if (/^\d{10}$/.test(p)) p = '+91' + p;
  return /^\+\d{10,15}$/.test(p) ? p : null;
}

async function sendEmail(to, code) {
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({
      sender: { name: 'Aurora', email: process.env.MAIL_FROM },
      to: [{ email: to }],
      subject: 'Your Aurora OTP',
      textContent: `Your Aurora OTP is ${code}. It expires in 5 minutes.`
    })
  });
  if (!r.ok) throw new Error('Brevo: ' + await r.text());
}

async function sendSms(to, code) {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_FROM: from } = process.env;
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64') },
    body: new URLSearchParams({ To: to, From: from, Body: `Your Aurora OTP is ${code}` })
  });
  if (!r.ok) throw new Error('Twilio: ' + await r.text());
}

// Use this to check an OTP inside your signup / forgot passcode routes.
function checkOtp(purpose, channel, target, otp) {
  const key = `${purpose}:${clean(channel, target)}`;
  const item = codes.get(key);
  if (!item || Date.now() > item.expires || ++item.tries > 5) return false;
  if (item.code !== String(otp)) return false;
  codes.delete(key);
  return true;
}

function mount(app, requireAuth) {
  app.post('/api/otp/send', async (req, res) => {
    const { channel, target, purpose } = req.body || {};
    const to = ['email', 'sms'].includes(channel) && clean(channel, target);
    if (!to || !['signup', 'reset'].includes(purpose))
      return res.status(400).json({ error: 'Enter a valid email or phone number.' });
    const key = `${purpose}:${to}`;
    const old = codes.get(key);
    if ((old && Date.now() - old.sentAt < 60000) || limited('otp:' + req.ip, 20, 3600000) || limited(to, 5, 3600000))
      return res.status(429).json({ error: 'Please wait before asking for another OTP.' });
    const code = String(crypto.randomInt(100000, 1000000));
    try {
      await (channel === 'email' ? sendEmail : sendSms)(to, code);
      codes.set(key, { code, expires: Date.now() + 300000, tries: 0, sentAt: Date.now() });
      res.json({ ok: true });
    } catch (e) {
      console.error(e.message);
      res.status(502).json({ error: 'Could not send the OTP. Check the Render logs.' });
    }
  });

  app.post('/api/chat', requireAuth, async (req, res) => {
    const message = String(req.body?.message || '').slice(0, 2000);
    if (!message) return res.status(400).json({ error: 'Type a message.' });
    if (limited('chat:' + req.ip, 30, 3600000))
      return res.status(429).json({ error: 'Too many messages. Try again later.' });
    const role = req.user?.role || 'user';
    try {
      const model = process.env.GEMINI_MODEL || 'gemini-flash-latest';
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: `You are Aurora AI, the helper inside Aurora Student Hub. The user's role is ${role}. Help with their study or work in short, simple language.` }] },
          contents: [{ role: 'user', parts: [{ text: message }] }]
        })
      });
      if (!r.ok) throw new Error(await r.text());
      const data = await r.json();
      const reply = data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('');
      res.json({ reply: reply || 'I could not answer that. Please try again.' });
    } catch (e) {
      console.error(e.message);
      res.status(502).json({ error: 'Aurora AI is not available right now.' });
    }
  });
}

module.exports = { mount, checkOtp };
