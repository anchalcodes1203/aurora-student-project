// Email sign-up and reset, add email, delete account.
// Put in public/ and load it AFTER script.js.
(() => {
  // Must match the address script.js uses on the live site.
  const BASE = location.hostname.endsWith('netlify.app')
    ? 'https://aurora-student-project.onrender.com' : '';
  const el = id => document.getElementById(id);
  const val = id => el(id).value.trim();

  async function call(path, body, method = 'POST') {
    const r = await fetch(BASE + path, {
      method,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Something went wrong. Try again.');
    return data;
  }

  /* Turn the mobile boxes into email boxes */
  function emailBox(id) {
    const input = el(id);
    Object.assign(input, { type: 'email', placeholder: 'e.g. riya@gmail.com', autocomplete: 'email' });
    input.removeAttribute('inputmode');
    return input.parentElement.querySelector('label');
  }
  emailBox('loginPhone').textContent = 'Email address';
  emailBox('fpPhone').textContent = 'Email you signed up with';

  const codeField = document.createElement('div');
  codeField.className = 'field';
  codeField.style.display = 'none';
  codeField.innerHTML = '<label for="signupCode">6-digit code from your email</label>' +
    '<input id="signupCode" inputmode="numeric" maxlength="6" autocomplete="one-time-code">';
  el('phoneField').after(codeField);

  const resetSignupCode = () => { codeField.style.display = 'none'; el('signupCode').value = ''; };
  el('loginPhone').addEventListener('input', resetSignupCode);

  const originalMode = window.setAuthMode;
  window.setAuthMode = mode => { originalMode(mode); resetSignupCode(); };

  const originalAuth = window.handleAuth;
  window.handleAuth = async () => {
    if (!el('tabSignup').classList.contains('active')) return originalAuth();

    const err = el('login-error');
    const info = el('login-info');
    err.textContent = info.textContent = '';

    if (!el('loginPhone').checkValidity() || !val('loginPhone')) return (err.textContent = 'Enter a valid email address.');
    if (el('loginPass').value !== el('loginPass2').value) return (err.textContent = 'The passcodes do not match.');

    el('authBtn').disabled = true;
    try {
      const data = await call('/api/auth', {
        mode: 'signup',
        name: val('loginName'),
        pass: el('loginPass').value,
        email: val('loginPhone'),
        accountType: el('accountType').value,
        grade: val('schoolGrade'),
        schoolName: val('schoolName'),
        parentOk: el('parentOk').checked,
        code: val('signupCode')
      });

      if (data.needCode) {
        codeField.style.display = '';
        info.textContent = data.message;
        el('signupCode').focus();
      } else {
        location.reload();
      }
    } catch (e) {
      err.textContent = e.message;
    } finally {
      el('authBtn').disabled = false;
    }
  };

  /* Forgot passcode */
  async function sendReset() {
    el('fp-error').textContent = el('fr-error').textContent = '';
    try {
      const data = await call('/api/forgot', { email: val('fpPhone') });
      showAuthView('forgot2');
      el('fr-info').textContent = data.message;
    } catch (e) {
      el('fp-error').textContent = el('fr-error').textContent = e.message;
    }
  }
  window.sendResetCode = window.resendResetCode = sendReset;

  window.doReset = async () => {
    const err = el('fr-error');
    err.textContent = '';
    if (el('frPass').value !== el('frPass2').value) return (err.textContent = 'The passcodes do not match.');
    try {
      const data = await call('/api/reset', { email: val('fpPhone'), code: val('frCode'), pass: el('frPass').value });
      el('fr-info').textContent = data.message;
    } catch (e) {
      err.textContent = e.message;
    }
  };

  /* Sidebar: add email and delete account */
  function dialog(title, fields, button, submit) {
    const d = document.createElement('dialog');
    d.style.cssText = 'border:0;border-radius:14px;padding:22px;width:min(340px,90vw);background:#fff;color:#222;';
    d.innerHTML = `<h3>${title}</h3>` +
      fields.map(([id, label, type]) =>
        `<p><label>${label}<br><input data-id="${id}" type="${type}" style="width:100%;padding:8px;"></label></p>`).join('') +
      `<p data-msg style="color:#b00020;"></p>
       <button class="btn-mini" data-ok>${button}</button>
       <button class="btn-mini" data-cancel>Cancel</button>`;
    document.body.appendChild(d);
    d.addEventListener('close', () => d.remove());
    d.querySelector('[data-cancel]').onclick = () => d.close();
    d.querySelector('[data-ok]').onclick = async () => {
      const values = {};
      d.querySelectorAll('input').forEach(i => { values[i.dataset.id] = i.value.trim(); });
      const msg = d.querySelector('[data-msg]');
      msg.textContent = 'Please wait…';
      try {
        msg.textContent = await submit(values, d) || '';
      } catch (e) {
        msg.textContent = e.message;
      }
    };
    d.showModal();
  }

  function sideButton(text, onClick) {
    const b = document.createElement('button');
    b.className = 'logout';
    b.textContent = text;
    b.onclick = onClick;
    el('sidebar').appendChild(b);
  }

  sideButton('Add / change email', () => dialog('Add or change email',
    [['email', 'Email', 'email'], ['pass', 'Your passcode', 'password'], ['code', 'Code (leave empty first)', 'text']],
    'Continue',
    async (v, d) => {
      const data = await call('/api/account/email', v);
      if (data.ok) d.close();
      return data.message;
    }));

  sideButton('Delete account', () => dialog('Delete your account?',
    [['pass', 'Enter your passcode. This removes your account and all saved data for good.', 'password']],
    'Delete my account',
    async v => {
      await call('/api/account', v, 'DELETE');
      localStorage.clear();
      location.reload();
    }));
})();
