
/* =========================================================
   AURORA — STUDENT HUB
   Complete frontend JavaScript
   ========================================================= */

/* ---------- STORAGE & API ---------- */

let cache = {};
let signedIn = false;
let currentUser = null;

const uid = () =>
  'id' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const $ = id => document.getElementById(id);

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[c]));

const localDate = (date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const isSchool = () =>
  !!currentUser && currentUser.accountType === 'school';


// The Netlify site talks to Render; everywhere else uses the same server.
const API_BASE = location.hostname.endsWith('netlify.app')
  ? 'https://aurora-student-project.onrender.com'
  : '';

async function api(method, url, body) {
  let response;

  try {
    response = await fetch(`${API_BASE}${url}`, {
      method,
      credentials: 'include',
      headers: body !== undefined
        ? { 'Content-Type': 'application/json' }
        : {},
      body: body !== undefined
        ? JSON.stringify(body)
        : undefined
    });
  } catch (error) {
    throw new Error(
      'Cannot connect to the server. Please try again.'
    );
  }

  const data = await response.json().catch(() => ({}));

  if (response.status === 401 && signedIn) {
    signedIn = false;
    location.reload();
    throw new Error('Your session expired. Please sign in again.');
  }

  if (!response.ok) {
    throw new Error(
      data.error || `Server error: ${response.status}`
    );
  }

  return data;
}


/* ---------- SAVE QUEUE ---------- */

const queue = Object.create(null);

function sync(key, callback) {
  const previous = queue[key] || Promise.resolve();

  const next = previous
    .catch(() => {})
    .then(callback);

  queue[key] = next;

  next.catch(error => {
    console.error('Aurora save error:', error);
    alert('Could not save your data: ' + error.message);
  });

  return next;
}

const load = (key, fallback) =>
  Object.prototype.hasOwnProperty.call(cache, key)
    ? cache[key]
    : fallback;

function save(key, value) {
  cache[key] = value;

  return sync(key, () =>
    api('PUT', '/api/data/' + encodeURIComponent(key), { value })
  );
}

function remove(key) {
  delete cache[key];

  return sync(key, () =>
    api('DELETE', '/api/data/' + encodeURIComponent(key))
  );
}

/* ---------- LOCAL DATA MIGRATION ---------- */

async function migrateLocal() {
  const keys = Object.keys(localStorage)
    .filter(key => key.startsWith('aurora_'));

  for (const storageKey of keys) {
    const key = storageKey.slice(7);

    if (key === 'account' || key === 'session') continue;

    if (Object.prototype.hasOwnProperty.call(cache, key)) {
      localStorage.removeItem(storageKey);
      continue;
    }

    try {
      const raw = localStorage.getItem(storageKey);
      if (raw === null) continue;

      const value = JSON.parse(raw);

      await save(key, value);
      localStorage.removeItem(storageKey);
    } catch (error) {
      console.error('Migration failed:', storageKey, error);
    }
  }
}

/* ---------- AUTHENTICATION ---------- */

let authMode = 'signin';
let accountType = '';
let authView = 'auth';
let resetPhone = '';

function refreshAuthForm() {
  const signup = authMode === 'signup';

  $('tabSignin').classList.toggle('active', !signup);
  $('tabSignup').classList.toggle('active', signup);

  $('signupTop').style.display = signup ? 'block' : 'none';
  $('confirmField').style.display = signup ? 'block' : 'none';
  $('phoneField').style.display = signup ? 'block' : 'none';

  $('schoolFields').style.display =
    signup && accountType === 'school' ? 'block' : 'none';

  $('forgotRow').style.display = signup ? 'none' : 'block';

  $('authBtn').textContent =
    signup ? 'Create my account' : 'Sign in';

  $('authTag').textContent = signup
    ? 'New here? Create your account in seconds.'
    : 'Welcome back! Sign in to continue.';

  $('login-error').textContent = '';
  $('login-info').textContent = '';
}

function setAuthMode(mode) {
  authMode = mode;
  refreshAuthForm();
}

function setAccountType(type) {
  accountType = type;

  refreshAuthForm();
}

function showAuthView(view) {
  authView = view;

  $('view-auth').style.display = view === 'auth' ? 'block' : 'none';
  $('view-forgot1').style.display = view === 'forgot1' ? 'block' : 'none';
  $('view-forgot2').style.display = view === 'forgot2' ? 'block' : 'none';

  ['fp-info', 'fp-error', 'fr-info', 'fr-error'].forEach(id => {
    $(id).textContent = '';
  });

  if (view === 'auth') {
    refreshAuthForm();
  } else {
    $('authTag').textContent = view === 'forgot1'
      ? "Forgot your passcode? We'll text you a code."
      : 'Enter the code we sent and choose a new passcode.';
  }
}

async function handleAuth() {
  const name = $('loginName').value.trim();
  const pass = $('loginPass').value;
  const errorBox = $('login-error');

  errorBox.textContent = '';
  $('login-info').textContent = '';

  if (!name || !pass) {
    errorBox.textContent = 'Enter both your name and a passcode.';
    return;
  }

  const body = {
    name,
    pass,
    mode: authMode
  };

  if (authMode === 'signup') {
    if (pass !== $('loginPass2').value) {
      errorBox.textContent = 'The two passcodes do not match.';
      return;
    }

    if (!accountType) {
      errorBox.textContent = 'Choose who you are from the list.';
      return;
    }

    body.accountType = accountType;
    body.phone = $('loginPhone').value.trim();

    if (!body.phone) {
      errorBox.textContent = 'Enter your mobile number.';
      return;
    }

    if (accountType === 'school') {
      body.grade = Number($('schoolGrade').value);
      body.schoolName = $('schoolName').value.trim();
      body.parentOk = $('parentOk').checked;

      if (!body.grade) {
        errorBox.textContent = 'Choose your class.';
        return;
      }

      if (!body.parentOk) {
        errorBox.textContent =
          'Please confirm your parent or guardian knows about your signup.';
        return;
      }
    }
  }

  try {
    const me = await api('POST', '/api/auth', body);
    await boot(me);
  } catch (error) {
    errorBox.textContent = error.message;
  }
}

async function sendResetCode() {
  const phone = $('fpPhone').value.trim();
  const errorBox = $('fp-error');

  errorBox.textContent = '';

  if (!phone) {
    errorBox.textContent = 'Enter your mobile number.';
    return;
  }

  try {
    const result = await api('POST', '/api/forgot', { phone });

    resetPhone = phone;
    showAuthView('forgot2');

    $('fr-info').textContent = result.devCode
      ? 'Dev mode: your code is ' + result.devCode
      : 'If that number has an account, a code is on its way.';
  } catch (error) {
    errorBox.textContent = error.message;
  }
}

async function resendResetCode() {
  const errorBox = $('fr-error');
  errorBox.textContent = '';

  try {
    const result = await api('POST', '/api/forgot', {
      phone: resetPhone
    });

    $('fr-info').textContent = result.devCode
      ? 'Dev mode: your new code is ' + result.devCode
      : 'A new code is on its way.';
  } catch (error) {
    errorBox.textContent = error.message;
  }
}

async function doReset() {
  const code = $('frCode').value.trim();
  const pass1 = $('frPass').value;
  const pass2 = $('frPass2').value;
  const errorBox = $('fr-error');

  errorBox.textContent = '';

  if (!/^\d{6}$/.test(code)) {
    errorBox.textContent = 'Enter the 6-digit code.';
    return;
  }

  if (pass1.length < 6) {
    errorBox.textContent = 'New passcode must be at least 6 characters.';
    return;
  }

  if (pass1 !== pass2) {
    errorBox.textContent = 'The two passcodes do not match.';
    return;
  }

  try {
    await api('POST', '/api/reset', {
      phone: resetPhone,
      code,
      pass: pass1
    });

    ['frCode', 'frPass', 'frPass2', 'loginPass'].forEach(id => {
      $(id).value = '';
    });

    showAuthView('auth');
    setAuthMode('signin');

    $('login-info').textContent =
      'Passcode updated! Sign in with your new passcode.';
  } catch (error) {
    errorBox.textContent = error.message;
  }
}

document.addEventListener('keydown', event => {
  if (event.key !== 'Enter') return;

  const loginScreen = $('login-screen');

  if (!loginScreen || loginScreen.style.display === 'none') return;

  if (authView === 'auth') handleAuth();
  else if (authView === 'forgot1') sendResetCode();
  else doReset();
});

async function logout() {
  try {
    await api('POST', '/api/logout');
  } catch (error) {
    console.error(error);
  }

  signedIn = false;
  location.reload();
}

async function resetData() {
  if (!confirm('This permanently deletes all your saved data. Continue?')) {
    return;
  }

  try {
    await api('DELETE', '/api/data');
    cache = {};
    location.reload();
  } catch (error) {
    alert('Could not reset your data: ' + error.message);
  }
}

/* ---------- NAVIGATION ---------- */

const navMain = [
  { id: 'dashboard', label: 'Dashboard', icon: '🏠' },
  { id: 'credentials', label: 'Credentials', icon: '🪪' },
  { id: 'timetable', label: 'Timetable', icon: '🗓️' },
  { id: 'examroutine', label: 'Exam Routine', icon: '📅' },
  { id: 'papers', label: 'Previous Papers', icon: '📄' },
  { id: 'assignments', label: 'Assignments', icon: '📁' },
  { id: 'selfroutine', label: 'Self Routine', icon: '⏱️' },
  { id: 'done', label: 'Done', icon: '☑️' },
  { id: 'todo', label: 'To-do', icon: '✅' },
  { id: 'attendance', label: 'Attendance', icon: '📊' },
  { id: 'placement', label: 'Placement Prep', icon: '🏢' },
  { id: 'ai', label: 'Aurora Bot', icon: '🤖' },
  { id: 'yt', label: 'YouTube', icon: '▶️' }
];

const navSchool = [
  { id: 'dashboard', label: 'Dashboard', icon: '🏠' },
  { id: 'goals', label: 'Daily Goals', icon: '🔥' },
  { id: 'timetable', label: 'Timetable', icon: '🗓️' },
  { id: 'assignments', label: 'Homework', icon: '📚' },
  { id: 'tests', label: 'Tests & Exams', icon: '📝' },
  { id: 'papers', label: 'Notes & Worksheets', icon: '📒' },
  { id: 'selfroutine', label: 'Study Routine', icon: '⏱️' },
  { id: 'todo', label: 'To-do', icon: '✅' },
  { id: 'done', label: 'Done', icon: '☑️' },
  { id: 'attendance', label: 'Attendance', icon: '📊' },
  { id: 'quiz', label: 'Quiz Zone', icon: '🧠' },
  { id: 'credentials', label: 'Documents', icon: '🪪' },
  { id: 'ai', label: 'Aurora Bot', icon: '🤖' },
  { id: 'yt', label: 'YouTube', icon: '▶️' }
];

function buildNav() {
  const nav = $('navlist');
  if (!nav) return;

  nav.innerHTML = (isSchool() ? navSchool : isStudent() ? navMain : professionNav())
    .map(item => `
      <li>
        <button data-p="${item.id}" onclick="showPanel('${item.id}')">
          <span>${item.icon}</span>${item.label}
        </button>
      </li>
    `).join('');
}

function showPanel(id) {
  document.querySelectorAll('.panel').forEach(panel => {
    panel.classList.remove('active');
  });

  const target = $('panel-' + id);

  if (!target) {
    console.error('Panel not found:', id);
    return;
  }

  target.classList.add('active');

  document.querySelectorAll('.navlist button').forEach(button => {
    button.classList.toggle('active', button.dataset.p === id);
  });

  if (window.innerWidth <= 860) toggleSidebar(false);

  if (id === 'goals') renderGoals();

  refreshDashboard();
}

function toggleSidebar(force) {
  const sidebar = $('sidebar');
  const overlay = $('overlay');

  if (!sidebar || !overlay) return;

  const open = force !== undefined
    ? force
    : !sidebar.classList.contains('open');

  sidebar.classList.toggle('open', open);
  overlay.classList.toggle('show', open);
}

/* ---------- TIMETABLE & EXAM FILE UPLOADS ---------- */

const plainFileSections = ['timetable', 'examroutine'];

function uploadFile(sectionId) {
  const input = $('file-' + sectionId);
  const file = input?.files?.[0];

  if (!file) {
    alert('Choose a file first.');
    return;
  }

  const reader = new FileReader();

  reader.onload = event => {
    const files = load('files_' + sectionId, []);

    files.unshift({
      name: file.name,
      data: event.target.result,
      date: new Date().toLocaleDateString()
    });

    save('files_' + sectionId, files);

    input.value = '';
    renderFiles(sectionId);
    refreshDashboard();
  };

  reader.onerror = () => alert('Could not read this file.');
  reader.readAsDataURL(file);
}

function renderFiles(sectionId) {
  const list = $('list-' + sectionId);
  if (!list) return;

  const files = load('files_' + sectionId, []);

  list.innerHTML = files.length
    ? files.map((file, index) => `
        <li>
          <a href="${file.data}" download="${esc(file.name)}">${esc(file.name)}</a>
          <span style="color:var(--muted);font-size:12.5px;">
            ${esc(file.date)}
          </span>
          <button class="del" onclick="delFile('${sectionId}',${index})">
            Remove
          </button>
        </li>
      `).join('')
    : '<li class="empty" style="border:none;">No files yet — upload your first one above.</li>';
}

function delFile(sectionId, index) {
  const files = load('files_' + sectionId, []);
  files.splice(index, 1);

  save('files_' + sectionId, files);
  renderFiles(sectionId);
  refreshDashboard();
}

function renderAllFiles() {
  plainFileSections.forEach(renderFiles);
}

/* ---------- CREDENTIALS & HOLIDAYS ---------- */

const credentialSlotsCollege = [
  'ID Card',
  'Sem 1 Marksheet',
  'Sem 2 Marksheet',
  'Sem 3 Marksheet',
  'Sem 4 Marksheet',
  'Sem 5 Marksheet',
  'Sem 6 Marksheet',
  'Sem 7 Marksheet',
  'Sem 8 Marksheet',
  'Academic Calendar'
];

const credentialSlotsSchool = [
  'ID Card',
  'Report Card – Term 1',
  'Report Card – Term 2',
  'Report Card – Final',
  'Fee Receipt',
  'Academic Calendar'
];

let credentialSlots = credentialSlotsCollege;

function buildCredentialsPanel() {
  const wrap = $('credentialsPanelWrap');
  if (!wrap) return;

  wrap.innerHTML = `
    <h2 class="section-title">🪪 Credentials</h2>
    <p class="section-desc">Keep every official document in one place.</p>
    ${credentialSlots.map((label, index) => `
      <div class="card">
        <div class="upload-row">
          <b style="flex:1;min-width:140px;">${esc(label)}</b>
          <input type="file" id="cred-file-${index}">
          <button class="btn-mini" onclick="uploadCred(${index})">Upload</button>
        </div>
        <div id="cred-view-${index}"></div>
      </div>
    `).join('')}
    <div class="card">
      <b>Holidays (from Academic Calendar)</b>
      <p class="section-desc" style="margin:6px 0 12px;">
        Add holidays so they appear on your dashboard.
      </p>
      <div class="upload-row">
        <input type="text" id="holName" placeholder="Holiday name"
          style="flex:1;min-width:120px;">
        <input type="date" id="holDate">
        <button class="btn-mini" onclick="addHoliday()">Add</button>
      </div>
      <ul class="file-list" id="holList"></ul>
    </div>
  `;

  credentialSlots.forEach((_, index) => renderCred(index));
  renderHolidays();
}

function uploadCred(index) {
  const input = $('cred-file-' + index);
  const file = input?.files?.[0];

  if (!file) {
    alert('Choose a file first.');
    return;
  }

  const reader = new FileReader();

  reader.onload = event => {
    save('cred_' + index, {
      name: file.name,
      data: event.target.result
    });

    input.value = '';
    renderCred(index);
    refreshDashboard();
  };

  reader.onerror = () => alert('Could not read this file.');
  reader.readAsDataURL(file);
}

function renderCred(index) {
  const element = $('cred-view-' + index);
  if (!element) return;

  const file = load('cred_' + index, null);

  element.innerHTML = file
    ? `<ul class="file-list"><li>
         <a href="${file.data}" download="${esc(file.name)}">${esc(file.name)}</a>
         <button class="del" onclick="delCred(${index})">Remove</button>
       </li></ul>`
    : '<p class="empty">Not uploaded yet.</p>';
}

function delCred(index) {
  remove('cred_' + index);
  renderCred(index);
  refreshDashboard();
}

function addHoliday() {
  const name = $('holName').value.trim();
  const date = $('holDate').value;

  if (!name || !date) {
    alert('Enter holiday name and date.');
    return;
  }

  const holidays = load('holidays', []);
  holidays.push({ name, date });

  save('holidays', holidays);

  $('holName').value = '';
  $('holDate').value = '';

  renderHolidays();
  refreshDashboard();
}

function delHoliday(index) {
  const holidays = load('holidays', []);
  holidays.splice(index, 1);

  save('holidays', holidays);
  renderHolidays();
  refreshDashboard();
}

function renderHolidays() {
  const list = $('holList');
  if (!list) return;

  const holidays = load('holidays', [])
    .slice()
    .sort((a, b) => new Date(a.date) - new Date(b.date));

  list.innerHTML = holidays.length
    ? holidays.map((holiday, index) => `
        <li>
          <span>${esc(holiday.name)} — ${esc(
            new Date(holiday.date + 'T00:00:00').toDateString()
          )}</span>
          <button class="del" onclick="delHoliday(${index})">Remove</button>
        </li>
      `).join('')
    : '<li class="empty" style="border:none;">No holidays added yet.</li>';
}

/* ---------- EXAM ROUTINE ---------- */

function saveMyBranch() {
  const value = $('myBranchInput').value.trim();

  save('myBranch', value);
  renderExamRoutine();
  refreshDashboard();
}

function addExamEntry() {
  const subject = $('erSubject').value.trim();
  const date = $('erDate').value;
  const time = $('erTime').value;
  const sem = $('erSem').value.trim();
  const branch = $('erBranch').value.trim();

  if (!subject || !date || !sem || !branch) {
    alert('Fill subject, date, semester and branch.');
    return;
  }

  const list = load('examRoutine', []);

  list.push({
    id: uid(),
    subject,
    date,
    time,
    sem,
    branch
  });

  save('examRoutine', list);

  ['erSubject', 'erDate', 'erTime', 'erSem', 'erBranch'].forEach(id => {
    $(id).value = '';
  });

  renderExamRoutine();
  refreshDashboard();
}

function delExamEntry(id) {
  const list = load('examRoutine', [])
    .filter(exam => exam.id !== id);

  save('examRoutine', list);
  renderExamRoutine();
  refreshDashboard();
}

function getSem5Exams() {
  const branch = String(load('myBranch', '')).trim().toLowerCase();

  return load('examRoutine', [])
    .filter(exam =>
      String(exam.sem).trim() === '5' &&
      branch &&
      String(exam.branch || '').trim().toLowerCase() === branch
    )
    .sort((a, b) => new Date(a.date) - new Date(b.date));
}

function renderExamRoutine() {
  const branchInput = $('myBranchInput');
  const semWrap = $('sem5ExamWrap');
  const allList = $('allExamList');

  if (!branchInput || !semWrap || !allList) return;

  branchInput.value = load('myBranch', '');

  const sem5 = getSem5Exams();

  semWrap.innerHTML = sem5.length
    ? `<div class="card">${sem5.map(exam => `
        <div class="file-list" style="margin-bottom:8px;">
          <li>
            <span style="flex:1;"><b>${esc(exam.subject)}</b></span>
            <span>${esc(new Date(exam.date + 'T00:00:00').toDateString())}</span>
            <span>${esc(exam.time || '—')}</span>
          </li>
        </div>
      `).join('')}</div>`
    : `<div class="card">
        <p class="empty">No Sem 5 exams found. Set your branch and add exams below.</p>
      </div>`;

  const all = load('examRoutine', [])
    .slice()
    .sort((a, b) => new Date(a.date) - new Date(b.date));

  allList.innerHTML = all.length
    ? all.map(exam => `
        <li>
          <span style="flex:1;">
            <b>${esc(exam.subject)}</b> — Sem ${esc(exam.sem)}, ${esc(exam.branch)}
          </span>
          <span>${esc(new Date(exam.date + 'T00:00:00').toDateString())}</span>
          <span>${esc(exam.time || '—')}</span>
          <button class="del" onclick="delExamEntry('${esc(exam.id)}')">Remove</button>
        </li>
      `).join('')
    : '<li class="empty" style="border:none;">No exam entries yet.</li>';
}

/* ---------- PREVIOUS PAPERS & QUESTIONS ---------- */

function addPaperSubject() {
  const name = $('paperSubjectInput').value.trim();

  if (!name) {
    alert('Enter a subject name.');
    return;
  }

  const subjects = load('paperSubjects', []);
  subjects.push({ id: uid(), name });

  save('paperSubjects', subjects);
  $('paperSubjectInput').value = '';

  renderPaperSubjects();
  refreshDashboard();
}

function delPaperSubject(id) {
  if (!confirm('Remove this subject and everything under it?')) return;

  save('paperSubjects',
    load('paperSubjects', []).filter(subject => subject.id !== id)
  );

  remove('papers_' + id);
  remove('pq_' + id);

  renderPaperSubjects();
  refreshDashboard();
}

function uploadPaper(id) {
  const input = $('paper-file-' + id);
  const file = input?.files?.[0];

  if (!file) {
    alert('Choose a file first.');
    return;
  }

  const reader = new FileReader();

  reader.onload = event => {
    const files = load('papers_' + id, []);

    files.unshift({
      name: file.name,
      data: event.target.result,
      date: new Date().toLocaleDateString()
    });

    save('papers_' + id, files);
    renderPaperSubjects();
    refreshDashboard();
  };

  reader.onerror = () => alert('Could not read this file.');
  reader.readAsDataURL(file);
}

function delPaper(id, index) {
  const files = load('papers_' + id, []);
  files.splice(index, 1);

  save('papers_' + id, files);
  renderPaperSubjects();
  refreshDashboard();
}

function addPQuestion(id) {
  const input = $('pq-input-' + id);
  const text = input.value.trim();

  if (!text) return;

  const list = load('pq_' + id, []);
  const existing = list.find(question =>
    question.text.trim().toLowerCase() === text.toLowerCase()
  );

  if (existing) existing.count++;
  else list.push({ text, count: 1 });

  save('pq_' + id, list);
  input.value = '';

  renderPaperSubjects();
}

function delPQuestion(id, index) {
  const list = load('pq_' + id, []);
  list.splice(index, 1);

  save('pq_' + id, list);
  renderPaperSubjects();
}

function renderPaperSubjects() {
  const wrap = $('paperSubjectsWrap');
  if (!wrap) return;

  const subjects = load('paperSubjects', []);

  if (!subjects.length) {
    wrap.innerHTML = '<div class="card"><p class="empty">No subjects yet — add one above.</p></div>';
    return;
  }

  wrap.innerHTML = subjects.map(subject => {
    const files = load('papers_' + subject.id, []);
    const questions = load('pq_' + subject.id, [])
      .slice()
      .sort((a, b) => b.count - a.count);

    return `
      <div class="subject-block">
        <div class="subject-block-head">
          <b>${esc(subject.name)}</b>
          <button class="del" onclick="delPaperSubject('${esc(subject.id)}')">
            Remove subject
          </button>
        </div>

        <div class="upload-row">
          <input type="file" id="paper-file-${esc(subject.id)}">
          <button class="btn-mini" onclick="uploadPaper('${esc(subject.id)}')">
            ${isSchool() ? 'Upload notes' : 'Upload paper'}
          </button>
        </div>

        <ul class="file-list">
          ${files.length ? files.map((file, index) => `
            <li>
              <a href="${file.data}" download="${esc(file.name)}">${esc(file.name)}</a>
              <span style="color:var(--muted);font-size:12.5px;">${esc(file.date)}</span>
              <button class="del" onclick="delPaper('${esc(subject.id)}',${index})">Remove</button>
            </li>
          `).join('') : '<li class="empty" style="border:none;">No papers uploaded yet.</li>'}
        </ul>

        <div style="margin-top:14px;">
          <label style="font-size:13.5px;color:var(--muted);display:block;margin-bottom:8px;">
            ${isSchool()
              ? 'Write important questions your teacher mentions.'
              : 'Log questions you have seen in previous papers.'}
          </label>

          <div class="upload-row">
            <input type="text" id="pq-input-${esc(subject.id)}"
              placeholder="Type a question" style="flex:1;min-width:200px;">
            <button class="btn-mini" onclick="addPQuestion('${esc(subject.id)}')">Add</button>
          </div>

          <ul class="file-list">
            ${questions.length ? questions.map(question => {
              const index = load('pq_' + subject.id, [])
                .findIndex(item => item.text === question.text);

              return `
                <li>
                  <span style="flex:1;">${esc(question.text)}</span>
                  <span class="q-freq ${question.count >= 2 ? 'hot' : ''}">
                    ${question.count >= 2 ? '🔥 ' : ''}seen ${question.count}×
                  </span>
                  <button class="del" onclick="delPQuestion('${esc(subject.id)}',${index})">Remove</button>
                </li>
              `;
            }).join('') : '<li class="empty" style="border:none;">No questions logged yet.</li>'}
          </ul>
        </div>
      </div>
    `;
  }).join('');
}

/* ---------- ASSIGNMENTS & HOMEWORK ---------- */

function addAssignSubject() {
  const name = $('assignSubjectInput').value.trim();

  if (!name) {
    alert('Enter a subject name.');
    return;
  }

  const subjects = load('assignSubjects', []);
  subjects.push({ id: uid(), name });

  save('assignSubjects', subjects);
  $('assignSubjectInput').value = '';

  renderAssignSubjects();
  refreshDashboard();
}

function delAssignSubject(id) {
  if (!confirm('Remove this subject and every assignment under it?')) return;

  const items = load('assign_' + id, []);
  const taskIds = items.filter(item => item.taskId).map(item => item.taskId);

  if (taskIds.length) {
    save('tasks', load('tasks', []).filter(task => !taskIds.includes(task.id)));
  }

  save('assignSubjects',
    load('assignSubjects', []).filter(subject => subject.id !== id)
  );

  remove('assign_' + id);

  renderAssignSubjects();
  renderTasks();
  refreshDashboard();
}

function addAssignment(subjectId) {
  const subject = load('assignSubjects', [])
    .find(item => item.id === subjectId);

  const list = load('assign_' + subjectId, []);
  const aid = uid();
  const tid = uid();

  const label = (isSchool() ? 'Homework ' : 'Assignment ') + (list.length + 1);

  list.push({
    aid,
    label,
    file: null,
    answerFile: null,
    deadline: '',
    done: false,
    taskId: tid
  });

  save('assign_' + subjectId, list);

  const tasks = load('tasks', []);

  tasks.push({
    id: tid,
    txt: `${subject ? subject.name : 'Assignment'}: ${label}`,
    done: false,
    ts: Date.now(),
    doneTs: null,
    type: 'assignment',
    link: { subjectId, aid }
  });

  save('tasks', tasks);

  renderAssignSubjects();
  renderTasks();
  refreshDashboard();
}

function delAssignment(subjectId, aid) {
  let list = load('assign_' + subjectId, []);
  const item = list.find(a => a.aid === aid);

  if (item?.taskId) {
    save('tasks', load('tasks', []).filter(task => task.id !== item.taskId));
  }

  list = list.filter(a => a.aid !== aid);

  save('assign_' + subjectId, list);
  renderAssignSubjects();
  renderTasks();
  refreshDashboard();
}

function readAssignmentFile(subjectId, aid, inputId, field) {
  const input = $(inputId);
  const file = input?.files?.[0];

  if (!file) {
    alert('Choose a file first.');
    return;
  }

  const reader = new FileReader();

  reader.onload = event => {
    const list = load('assign_' + subjectId, []);
    const item = list.find(a => a.aid === aid);

    if (!item) return;

    item[field] = {
      name: file.name,
      data: event.target.result
    };

    save('assign_' + subjectId, list);
    renderAssignSubjects();
    refreshDashboard();
  };

  reader.onerror = () => alert('Could not read this file.');
  reader.readAsDataURL(file);
}

function uploadAssignFile(subjectId, aid) {
  readAssignmentFile(
    subjectId, aid,
    `assign-file-${subjectId}-${aid}`,
    'file'
  );
}

function uploadAssignAnswer(subjectId, aid) {
  readAssignmentFile(
    subjectId, aid,
    `assign-ans-${subjectId}-${aid}`,
    'answerFile'
  );
}

function setAssignDeadline(subjectId, aid, value) {
  const list = load('assign_' + subjectId, []);
  const item = list.find(a => a.aid === aid);

  if (item) item.deadline = value;

  save('assign_' + subjectId, list);
  renderAssignSubjects();
  refreshDashboard();
}

function toggleAssignDone(subjectId, aid) {
  const list = load('assign_' + subjectId, []);
  const item = list.find(a => a.aid === aid);

  if (!item) return;

  item.done = !item.done;
  save('assign_' + subjectId, list);

  if (item.taskId) {
    const tasks = load('tasks', []);
    const task = tasks.find(t => t.id === item.taskId);

    if (task) {
      task.done = item.done;
      task.doneTs = item.done ? Date.now() : null;
      save('tasks', tasks);
    }
  }

  renderAssignSubjects();
  renderTasks();
  refreshDashboard();
}

function deadlineTag(item) {
  if (item.done) return '<span class="deadline-tag ok">✅ Done</span>';
  if (!item.deadline) return '';

  const days = Math.ceil(
    (new Date(item.deadline + 'T00:00:00') -
      new Date(localDate() + 'T00:00:00')) / 86400000
  );

  if (days < 0) return '<span class="deadline-tag soon">Overdue</span>';

  if (days <= 3) {
    return `<span class="deadline-tag soon">
      Due ${days === 0 ? 'today' : 'in ' + days + 'd'}
    </span>`;
  }

  return `<span class="deadline-tag ok">
    Due ${esc(new Date(item.deadline + 'T00:00:00').toDateString())}
  </span>`;
}

function renderAssignSubjects() {
  const wrap = $('assignSubjectsWrap');
  if (!wrap) return;

  const subjects = load('assignSubjects', []);

  if (!subjects.length) {
    wrap.innerHTML = '<div class="card"><p class="empty">No subjects yet — add one above.</p></div>';
    return;
  }

  wrap.innerHTML = subjects.map(subject => {
    const items = load('assign_' + subject.id, []);

    return `
      <div class="subject-block">
        <div class="subject-block-head">
          <b>${esc(subject.name)}</b>
          <span>
            <button class="btn-mini" onclick="addAssignment('${esc(subject.id)}')">
              Add ${isSchool() ? 'homework' : 'assignment'}
            </button>
            <button class="del" onclick="delAssignSubject('${esc(subject.id)}')">
              Remove subject
            </button>
          </span>
        </div>

        ${items.length ? items.map(item => `
          <div class="card">
            <div class="subject-block-head" style="margin-bottom:10px;">
              <b>${esc(item.label)}</b>
              ${deadlineTag(item)}
            </div>

            <div class="upload-row">
              <input type="file" id="assign-file-${esc(subject.id)}-${esc(item.aid)}">
              <button class="btn-mini" onclick="uploadAssignFile('${esc(subject.id)}','${esc(item.aid)}')">
                ${isSchool() ? 'Upload homework sheet' : 'Upload question paper'}
              </button>
              ${item.file ? `<a href="${item.file.data}" download="${esc(item.file.name)}">${esc(item.file.name)}</a>` : ''}
            </div>

            <div class="upload-row">
              <input type="file" id="assign-ans-${esc(subject.id)}-${esc(item.aid)}">
              <button class="btn-mini" onclick="uploadAssignAnswer('${esc(subject.id)}','${esc(item.aid)}')">
                ${isSchool() ? 'Upload solved copy' : 'Upload answer key'}
              </button>
              ${item.answerFile ? `<a href="${item.answerFile.data}" download="${esc(item.answerFile.name)}">${esc(item.answerFile.name)}</a>` : ''}
            </div>

            <div class="upload-row">
              <label style="font-size:13.5px;color:var(--muted);">Deadline</label>
              <input type="date" value="${esc(item.deadline || '')}"
                onchange="setAssignDeadline('${esc(subject.id)}','${esc(item.aid)}',this.value)">
              <label style="font-size:13.5px;color:var(--muted);display:flex;align-items:center;gap:6px;">
                <input type="checkbox" class="chk" ${item.done ? 'checked' : ''}
                  onchange="toggleAssignDone('${esc(subject.id)}','${esc(item.aid)}')">
                Mark done
              </label>
              <button class="del" onclick="delAssignment('${esc(subject.id)}','${esc(item.aid)}')">
                Remove
              </button>
            </div>
          </div>
        `).join('') : '<p class="empty">Nothing here yet — use Add above.</p>'}
      </div>
    `;
  }).join('');
}

/* ---------- TO-DO & DONE ---------- */

function addTodo() {
  const input = $('todoInput');
  const text = input.value.trim();

  if (!text) return;

  const tasks = load('tasks', []);

  tasks.push({
    id: uid(),
    txt: text,
    done: false,
    ts: Date.now(),
    doneTs: null,
    type: 'manual',
    link: null
  });

  save('tasks', tasks);
  input.value = '';

  renderTasks();
  refreshDashboard();
}

function toggleTask(index) {
  const tasks = load('tasks', []);
  const task = tasks[index];

  if (!task) return;

  task.done = !task.done;
  task.doneTs = task.done ? Date.now() : null;

  save('tasks', tasks);

  if (task.link) {
    const list = load('assign_' + task.link.subjectId, []);
    const item = list.find(a => a.aid === task.link.aid);

    if (item) {
      item.done = task.done;
      save('assign_' + task.link.subjectId, list);
    }
  }

  renderTasks();
  refreshDashboard();

  if ($('panel-assignments')?.classList.contains('active')) {
    renderAssignSubjects();
  }
}

function delTask(index) {
  const tasks = load('tasks', []);
  const task = tasks[index];

  if (task?.link) {
    const list = load('assign_' + task.link.subjectId, []);
    const item = list.find(a => a.aid === task.link.aid);

    if (item) {
      item.taskId = null;
      save('assign_' + task.link.subjectId, list);
    }
  }

  tasks.splice(index, 1);

  save('tasks', tasks);
  renderTasks();
  refreshDashboard();
}

function renderTasks() {
  const tasks = load('tasks', []);
  const todo = $('todoList');
  const done = $('doneList');

  if (!todo || !done) return;

  const pending = tasks.map((task, index) => ({ task, index }))
    .filter(item => !item.task.done);

  const completed = tasks.map((task, index) => ({ task, index }))
    .filter(item => item.task.done);

  todo.innerHTML = pending.length
    ? pending.map(item => `
        <li>
          <input type="checkbox" class="chk" onchange="toggleTask(${item.index})">
          <span>${esc(item.task.txt)}</span>
          <button class="tag-btn" onclick="delTask(${item.index})">Remove</button>
        </li>
      `).join('')
    : '<li class="empty" style="border:none;">Nothing pending — add a task above.</li>';

  done.innerHTML = completed.length
    ? completed.map(item => `
        <li class="done">
          <input type="checkbox" class="chk" checked onchange="toggleTask(${item.index})">
          <span>${esc(item.task.txt)}</span>
          <button class="tag-btn" onclick="delTask(${item.index})">Remove</button>
        </li>
      `).join('')
    : '<li class="empty" style="border:none;">Nothing completed yet.</li>';
}

/* ---------- ATTENDANCE ---------- */

function dateRange(start, end) {
  const dates = [];

  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);

  const current = new Date(sy, sm - 1, sd);
  const last = new Date(ey, em - 1, ed);

  while (current <= last) {
    dates.push(localDate(current));
    current.setDate(current.getDate() + 1);
  }

  return dates;
}

function genAttendance() {
  const start = $('attStart').value;
  const end = $('attEnd').value;
  const subjectText = $('attSubjects').value.trim();

  if (!start || !end || !subjectText) {
    alert('Fill start date, end date and subjects.');
    return;
  }

  const subjects = subjectText.split(',')
    .map(subject => subject.trim())
    .filter(Boolean);

  if (!subjects.length) {
    alert('Enter at least one subject.');
    return;
  }

  if (end < start) {
    alert('End date must be after the start date.');
    return;
  }

  const config = { start, end, subjects };
  const oldConfig = load('attConfig', null);

  save('attConfig', config);

  if (
    !oldConfig ||
    oldConfig.start !== start ||
    oldConfig.end !== end ||
    JSON.stringify(oldConfig.subjects) !== JSON.stringify(subjects)
  ) {
    save('attData', {});
  }

  renderAttTable();
}

function cycleAtt(key) {
  const data = load('attData', {});
  const current = data[key];

  if (current === undefined) data[key] = '1';
  else if (current === '1') data[key] = '0';
  else delete data[key];

  save('attData', data);
  renderAttTable();
  refreshDashboard();
}

function renderAttTable() {
  const config = load('attConfig', null);
  const wrap = $('attTableWrap');

  if (!wrap) return;

  if (!config) {
    wrap.innerHTML = '';
    if ($('attSummary')) $('attSummary').innerHTML = '';
    return;
  }

  const dates = dateRange(config.start, config.end);
  const data = load('attData', {});

  let html = `
    <div style="overflow-x:auto;">
      <table class="att-table">
        <thead>
          <tr>
            <th>Date</th>
            ${config.subjects.map(subject => `<th>${esc(subject)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
  `;

  dates.forEach(date => {
    html += `
      <tr>
        <td>${esc(new Date(date + 'T00:00:00').toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short'
        }))}</td>
    `;

    config.subjects.forEach(subject => {
      const key = date + '|' + subject;
      const value = data[key];

      const cls = value === '1'
        ? 'present'
        : value === '0' ? 'absent' : '';

      const label = value === '1'
        ? 'P'
        : value === '0' ? 'A' : '–';

      html += `
        <td>
          <button class="att-cell ${cls}" onclick="cycleAtt('${esc(key)}')">
            ${label}
          </button>
        </td>
      `;
    });

    html += '</tr>';
  });

  html += '</tbody></table></div>';

  wrap.innerHTML = html;
  renderAttSummary(config, data);
}

function renderAttSummary(config, data) {
  const summary = $('attSummary');
  if (!summary) return;

  summary.innerHTML = config.subjects.map(subject => {
    let present = 0;
    let total = 0;

    Object.entries(data).forEach(([key, value]) => {
      if (key.endsWith('|' + subject)) {
        total++;
        if (value === '1') present++;
      }
    });

    const percentage = total
      ? Math.round((present / total) * 100)
      : 0;

    return `
      <div class="card subject-card">
        <div>
          <b>${esc(subject)}</b>
          <div style="font-size:13px;color:var(--muted);">
            ${present} present / ${total} marked
          </div>
        </div>
        <div class="pct" style="color:${total && percentage < 75 ? 'var(--red)' : 'var(--green)'};">
          ${total ? percentage + '%' : '—'}
        </div>
      </div>
    `;
  }).join('');
}

function initAttendanceForm() {
  const config = load('attConfig', null);

  if (config) {
    $('attStart').value = config.start;
    $('attEnd').value = config.end;
    $('attSubjects').value = config.subjects.join(', ');
  }

  renderAttTable();
}

/* ---------- SELF STUDY ROUTINE ---------- */

const SELF_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const SELF_SLOTS = [
  '6–8 AM',
  '8–10 AM',
  '10 AM–12 PM',
  '12–2 PM',
  '2–4 PM',
  '4–6 PM',
  '6–8 PM',
  '8–10 PM'
];

let selfRoutineEditMode = false;

function autoGenerateRoutine() {
  if (isSchool()) return autoGenerateSchoolRoutine();

  if (!isStudent()) {
    const cells = {};

    SELF_DAYS.forEach((day, dayIndex) => {
      SELF_SLOTS.forEach((slot, i) => {
        const work = dayIndex === 6 && i > 0 && i < 6 && i !== 3;
        cells[day + '|' + slot] = work ? 'Rest / family' : profile().routine[i];
      });
    });

    save('selfRoutine', { cells });
    renderSelfRoutine();
    return;
  }

  const cells = {};

  SELF_DAYS.forEach((day, dayIndex) => {
    SELF_SLOTS.forEach((slot, slotIndex) => {
      let label;

      if (slotIndex === 3) label = 'Lunch break';
      else if (slotIndex === 0) label = 'Revision';
      else if ((dayIndex + slotIndex) % 5 === 1) label = 'DSA Practice';
      else if ((dayIndex + slotIndex) % 5 === 3) label = 'Web Dev Practice';
      else if (slotIndex === SELF_SLOTS.length - 1) {
        label = dayIndex >= 5 ? 'Free time' : 'Self-study';
      } else {
        label = dayIndex >= 5 ? 'Free time' : 'Class';
      }

      cells[day + '|' + slot] = label;
    });
  });

  save('selfRoutine', { cells });
  renderSelfRoutine();
}

function toggleRoutineEdit() {
  selfRoutineEditMode = !selfRoutineEditMode;

  $('editRoutineBtn').textContent =
    selfRoutineEditMode ? 'Done editing' : 'Edit slots';

  renderSelfRoutine();
}

function updateRoutineCell(day, slot, value) {
  const data = load('selfRoutine', { cells: {} });

  data.cells[day + '|' + slot] = value;

  save('selfRoutine', data);
}

function renderSelfRoutine() {
  const table = $('selfRoutineTable');
  if (!table) return;

  const data = load('selfRoutine', null);
  const cells = data?.cells || {};

  let html = `
    <thead>
      <tr>
        <th>Day</th>
        ${SELF_SLOTS.map(slot => `<th>${slot}</th>`).join('')}
      </tr>
    </thead>
    <tbody>
  `;

  SELF_DAYS.forEach(day => {
    html += `<tr><th style="background:var(--slate);">${day}</th>`;

    SELF_SLOTS.forEach(slot => {
      const value = cells[day + '|' + slot] || '';

      html += selfRoutineEditMode
        ? `<td class="routine-cell">
             <input type="text" value="${esc(value)}"
               onchange="updateRoutineCell('${day}','${slot}',this.value)">
           </td>`
        : `<td class="routine-cell">${esc(value || '—')}</td>`;
    });

    html += '</tr>';
  });

  html += '</tbody>';
  table.innerHTML = html;
}

/* ---------- YOUTUBE ---------- */

function extractId(url) {
  url = url.trim();

  const match = url.match(
    /(?:v=|youtu\.be\/|embed\/)([A-Za-z0-9_-]{11})/
  );

  if (match) return match[1];

  if (/^[A-Za-z0-9_-]{11}$/.test(url)) return url;

  return null;
}

function loadYt() {
  const input = $('ytInput');
  const id = extractId(input.value);

  if (!id) {
    alert('Enter a valid YouTube link or ID.');
    return;
  }

  $('ytFrame').src = 'https://www.youtube.com/embed/' + id;
  $('ytEmbedWrap').style.display = 'block';

  const history = load('ythistory', []);

  history.unshift({
    id,
    ts: new Date().toLocaleString()
  });

  save('ythistory', history.slice(0, 24));

  renderYtHistory();
  input.value = '';
}

function playFromHistory(id) {
  $('ytFrame').src = 'https://www.youtube.com/embed/' + id;
  $('ytEmbedWrap').style.display = 'block';

  window.scrollTo({
    top: 0,
    behavior: 'smooth'
  });
}

function renderYtHistory() {
  const wrap = $('ytHistory');
  if (!wrap) return;

  const history = load('ythistory', []);

  wrap.innerHTML = history.length
    ? history.map(item => `
        <div class="hist-item" onclick="playFromHistory('${esc(item.id)}')">
          📺 ${esc(item.id)}
          <small>${esc(item.ts)}</small>
        </div>
      `).join('')
    : '<p class="empty">Watched videos will appear here.</p>';
}

/* ---------- PLACEMENT PREPARATION ---------- */

const placementSets = {
  TCS: [
    { q: 'A train 120 m long crosses a pole in 6 seconds. What is its speed?', opts: ['72 km/h', '60 km/h', '48 km/h', '80 km/h'], correct: 0 },
    { q: 'Find the next number: 2, 6, 12, 20, 30, ?', opts: ['42', '40', '36', '44'], correct: 0 },
    { q: 'A can finish a job in 10 days, B in 15 days. Working together, how many days will it take?', opts: ['6', '5', '8', '9'], correct: 0 },
    { q: 'What is 15% of 240?', opts: ['36', '32', '40', '30'], correct: 0 }
  ],
  Wipro: [
    { q: 'If the cost price is ₹80 and selling price is ₹100, what is the profit percentage?', opts: ['25%', '20%', '15%', '30%'], correct: 0 },
    { q: 'Find the odd one out: 3, 5, 7, 9, 11', opts: ['9', '5', '7', '11'], correct: 0 },
    { q: 'A sum doubles itself in 8 years at simple interest. Find the rate of interest.', opts: ['12.5%', '10%', '8%', '15%'], correct: 0 },
    { q: 'Complete the series: A, C, F, J, ?', opts: ['O', 'N', 'P', 'M'], correct: 0 }
  ],
  Accenture: [
    { q: 'A car covers 180 km in 3 hours. What is its average speed?', opts: ['60 km/h', '50 km/h', '70 km/h', '65 km/h'], correct: 0 },
    { q: 'If 5 workers can build a wall in 20 days, how many days will 10 workers take?', opts: ['10', '15', '8', '12'], correct: 0 },
    { q: 'What comes next: 1, 4, 9, 16, 25, ?', opts: ['36', '30', '32', '40'], correct: 0 },
    { q: 'A shop offers a 20% discount on ₹500. What is the final price?', opts: ['₹400', '₹450', '₹380', '₹420'], correct: 0 }
  ],
  Cognizant: [
    { q: 'Two numbers are in the ratio 3:4 and their sum is 63. Find the larger number.', opts: ['36', '35', '27', '30'], correct: 0 },
    { q: 'A clock shows 3:15. What is the angle between the hour and minute hands?', opts: ['7.5°', '15°', '0°', '30°'], correct: 0 },
    { q: 'Find the missing number: 5, 10, 20, 40, ?', opts: ['80', '60', '70', '90'], correct: 0 },
    { q: 'If a shirt costs ₹600 after a 25% discount, what was its original price?', opts: ['₹800', '₹750', '₹720', '₹850'], correct: 0 }
  ],
  Infosys: [
    { q: 'A pipe fills a tank in 6 hours, another empties it in 10 hours. If both are open, how long to fill the tank?', opts: ['15 hours', '12 hours', '10 hours', '18 hours'], correct: 0 },
    { q: 'Find the next term: 1, 1, 2, 3, 5, 8, ?', opts: ['13', '12', '11', '14'], correct: 0 },
    { q: 'The average of 5 numbers is 20. If one number is removed, the average becomes 18. What was the removed number?', opts: ['28', '25', '30', '22'], correct: 0 },
    { q: 'Convert 0.75 into a fraction in lowest terms.', opts: ['3/4', '7/5', '4/3', '5/7'], correct: 0 }
  ]
};

let selectedCompany = 'TCS';

function buildPlacementTabs() {
  const tabs = $('companyTabs');
  if (!tabs) return;

  tabs.innerHTML = Object.keys(placementSets).map(company => `
    <button class="tab-btn ${company === selectedCompany ? 'active' : ''}"
      onclick="selectCompany('${company}')">${company}</button>
  `).join('');
}

function selectCompany(company) {
  selectedCompany = company;

  buildPlacementTabs();

  $('placeArea').style.display = 'none';
  $('placeQuestions').innerHTML = '';
  $('placeResult').innerHTML = '';
  $('placeSubmitBtn').style.display = 'none';
}

function startPlacement() {
  startQuiz(placementSets[selectedCompany], 'place');
  $('placeSubmitBtn').style.display = 'inline-block';
}

/* ---------- SHARED QUIZ ENGINE ---------- */

let quizQuestions = [];
let quizAnswers = [];
let quizTimer = null;
let quizSeconds = 0;

function startQuiz(questions, prefix) {
  quizQuestions = questions.map(item => {
    const indexes = item.opts.map((_, index) => index);

    for (let i = indexes.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indexes[i], indexes[j]] = [indexes[j], indexes[i]];
    }

    return {
      q: item.q,
      opts: indexes.map(index => item.opts[index]),
      correct: indexes.indexOf(item.correct)
    };
  });

  quizAnswers = new Array(questions.length).fill(null);
  quizSeconds = 0;

  clearInterval(quizTimer);

  quizTimer = setInterval(() => {
    quizSeconds++;
    updateTimerDisplay(prefix);
  }, 1000);

  updateTimerDisplay(prefix);
  renderQuizQuestions(prefix);

  $(prefix + 'Result').innerHTML = '';
  $(prefix + 'Area').style.display = 'block';
}

function updateTimerDisplay(prefix) {
  const timer = $(prefix + 'Timer');
  if (!timer) return;

  const minutes = String(Math.floor(quizSeconds / 60)).padStart(2, '0');
  const seconds = String(quizSeconds % 60).padStart(2, '0');

  timer.textContent = minutes + ':' + seconds;
}

function renderQuizQuestions(prefix) {
  $(prefix + 'Questions').innerHTML = quizQuestions.map((item, index) => `
    <div class="card">
      <b>${index + 1}. ${esc(item.q)}</b>
      <div style="margin-top:10px;display:flex;flex-direction:column;gap:8px;">
        ${item.opts.map((option, optionIndex) => `
          <label style="display:flex;gap:8px;align-items:center;font-size:14.5px;">
            <input type="radio" name="${prefix}q${index}" value="${optionIndex}"
              onchange="setAnswer(${index},${optionIndex})">
            ${esc(option)}
          </label>
        `).join('')}
      </div>
    </div>
  `).join('');
}

function setAnswer(index, answer) {
  quizAnswers[index] = answer;
}

function submitQuiz(prefix) {
  clearInterval(quizTimer);

  let score = 0;

  quizQuestions.forEach((question, index) => {
    if (quizAnswers[index] === question.correct) score++;
  });

  const minutes = String(Math.floor(quizSeconds / 60)).padStart(2, '0');
  const seconds = String(quizSeconds % 60).padStart(2, '0');

  const review = quizQuestions.map((question, index) => `
    <li>
      ${quizAnswers[index] === question.correct ? '✅' : '❌'}
      <span style="flex:1;">
        ${esc(question.q)} — <b>${esc(question.opts[question.correct])}</b>
      </span>
    </li>
  `).join('');

  $(prefix + 'Result').innerHTML = `
    <div class="card">
      <b>Score: ${score} / ${quizQuestions.length}</b>
      <div style="color:var(--muted);font-size:13.5px;margin:4px 0 12px;">
        Time taken: ${minutes}:${seconds}
      </div>
      <ul class="file-list">${review}</ul>
    </div>
  `;

  const submitButton = $(prefix + 'SubmitBtn');
  if (submitButton) submitButton.style.display = 'none';
}

/* ---------- DASHBOARD ---------- */

const QUOTES = [
  'Small steps daily beat big leaps rarely taken.',
  'You do not need to feel ready. You just need to begin.',
  'Discipline is choosing between what you want now and what you want most.',
  'Every page you read today is a page you will not cram tomorrow.',
  'Progress, not perfection.',
  'The exam tests what you practiced.',
  'One focused hour beats four distracted ones.'
];

function refreshDashboard() {
  if (!currentUser) return;

  const tasks = load('tasks', []);

  if ($('statTasks')) {
    $('statTasks').textContent = tasks.filter(task => !task.done).length;
  }

  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

  if ($('statDone')) {
    $('statDone').textContent = tasks.filter(task =>
      task.done && task.doneTs && task.doneTs > weekAgo
    ).length;
  }

  let totalFiles = plainFileSections.reduce(
    (total, id) => total + load('files_' + id, []).length,
    0
  );

  totalFiles += credentialSlots.filter((_, index) =>
    load('cred_' + index, null)
  ).length;

  load('paperSubjects', []).forEach(subject => {
    totalFiles += load('papers_' + subject.id, []).length;
  });

  load('assignSubjects', []).forEach(subject => {
    load('assign_' + subject.id, []).forEach(item => {
      if (item.file) totalFiles++;
      if (item.answerFile) totalFiles++;
    });
  });

  if ($('statFiles')) {
    $('statFiles').textContent = isSchool() || !isStudent()
      ? streakInfo().cur
      : totalFiles;
  }

  const attendance = load('attData', {});
  let present = 0;
  let marked = 0;

  Object.values(attendance).forEach(value => {
    marked++;
    if (value === '1') present++;
  });

  if ($('statAtt')) {
    $('statAtt').textContent = marked
      ? Math.round((present / marked) * 100) + '%'
      : '—';
  }

  const exams = isStudent()
    ? (isSchool() ? getSchoolTests() : getSem5Exams())
        .filter(exam => exam.date >= localDate())
    : upcomingRows().map(row => ({ subject: row.name, date: row.date }));

  const examAlert = $('examAlert');
  const nextCard = $('nextExamCard');

  if (exams.length && nextCard) {
    const days = Math.ceil(
      (new Date(exams[0].date + 'T00:00:00') -
        new Date(localDate() + 'T00:00:00')) / 86400000
    );

    nextCard.innerHTML = `
      <b>${esc(exams[0].subject)}</b> —
      ${esc(new Date(exams[0].date + 'T00:00:00').toDateString())}
      (${days === 0 ? 'today' : days + ' days away'})
    `;

    if (examAlert) {
      if (days <= 3) {
        examAlert.style.display = 'block';
        examAlert.textContent = days === 0
          ? `⚠️ ${exams[0].subject} is TODAY. Good luck!`
          : `⚠️ ${exams[0].subject} is in ${days} days.`;
      } else {
        examAlert.style.display = 'none';
      }
    }
  } else {
    if (nextCard) {
      nextCard.textContent = !isStudent()
        ? 'Nothing coming up. Add dated entries from the menu.'
        : isSchool()
        ? 'No tests added yet — add them in Tests & Exams.'
        : 'No exams added yet — add them in Exam Routine.';
    }

    if (examAlert) examAlert.style.display = 'none';
  }

  let nearestAssignment = null;

  load('assignSubjects', []).forEach(subject => {
    load('assign_' + subject.id, []).forEach(item => {
      if (item.done || !item.deadline) return;

      const days = Math.ceil(
        (new Date(item.deadline + 'T00:00:00') -
          new Date(localDate() + 'T00:00:00')) / 86400000
      );

      if (
        days <= 3 &&
        (!nearestAssignment || days < nearestAssignment.days)
      ) {
        nearestAssignment = {
          label: `${subject.name}: ${item.label}`,
          days
        };
      }
    });
  });

  const assignAlert = $('assignAlert');

  if (assignAlert) {
    if (nearestAssignment) {
      assignAlert.style.display = 'block';

      assignAlert.textContent = nearestAssignment.days < 0
        ? `📁 ${nearestAssignment.label} is overdue.`
        : nearestAssignment.days === 0
          ? `📁 ${nearestAssignment.label} is due today.`
          : `📁 ${nearestAssignment.label} is due in ${nearestAssignment.days} days.`;
    } else {
      assignAlert.style.display = 'none';
    }
  }

  const holiday = load('holidays', []).find(item => item.date === localDate());
  const holidayAlert = $('holidayAlert');

  if (holidayAlert) {
    holidayAlert.style.display = holiday ? 'block' : 'none';

    if (holiday) {
      holidayAlert.textContent = `🎉 Today is a holiday: ${holiday.name}`;
    }
  }
}

/* =========================================================
   SCHOOL STUDENT FEATURES
   ========================================================= */

/* ---------- SCHOOL STUDY ROUTINE ---------- */

function autoGenerateSchoolRoutine() {
  const weekday = [
    'Get ready',
    'School',
    'School',
    'School',
    'Rest & snack',
    'Homework',
    'Play / Hobby',
    'Revision & dinner'
  ];

  const saturday = [
    'Wake up & exercise',
    'Homework catch-up',
    'Hobby',
    'Lunch',
    'Rest',
    'Revision',
    'Play / Friends',
    'Dinner & reading'
  ];

  const sunday = [
    'Wake up & exercise',
    'Family time',
    'Hobby',
    'Lunch',
    'Rest',
    'Weekly revision',
    'Plan the week',
    'Dinner & reading'
  ];

  const cells = {};

  SELF_DAYS.forEach((day, index) => {
    const row = index < 5
      ? weekday
      : index === 5 ? saturday : sunday;

    SELF_SLOTS.forEach((slot, slotIndex) => {
      cells[day + '|' + slot] = row[slotIndex];
    });
  });

  save('selfRoutine', { cells });
  renderSelfRoutine();
}

/* ---------- TESTS & EXAMS ---------- */

function getSchoolTests() {
  return load('schoolTests', [])
    .slice()
    .sort((a, b) => new Date(a.date) - new Date(b.date));
}

function addSchoolTest() {
  const subject = $('stSubject').value.trim();
  const date = $('stDate').value;
  const topic = $('stTopic').value.trim();

  if (!subject || !date) {
    alert('Add at least the subject and date.');
    return;
  }

  const list = load('schoolTests', []);

  list.push({
    id: uid(),
    subject,
    date,
    topic
  });

  save('schoolTests', list);

  ['stSubject', 'stDate', 'stTopic'].forEach(id => {
    $(id).value = '';
  });

  renderSchoolTests();
  refreshDashboard();
}

function delSchoolTest(id) {
  save('schoolTests',
    load('schoolTests', []).filter(test => test.id !== id)
  );

  renderSchoolTests();
  refreshDashboard();
}

function renderSchoolTests() {
  const wrap = $('schoolTestList');
  if (!wrap) return;

  const tests = getSchoolTests();

  wrap.innerHTML = tests.length
    ? tests.map(test => {
        const days = Math.ceil(
          (new Date(test.date + 'T00:00:00') -
            new Date(localDate() + 'T00:00:00')) / 86400000
        );

        const tag = days < 0
          ? '<span class="deadline-tag ok">Over</span>'
          : days <= 3
            ? `<span class="deadline-tag soon">${days === 0 ? 'Today' : 'in ' + days + 'd'}</span>`
            : `<span class="deadline-tag ok">in ${days}d</span>`;

        return `
          <li>
            <span style="flex:1;">
              <b>${esc(test.subject)}</b>
              ${test.topic ? ' — ' + esc(test.topic) : ''}
            </span>
            <span>${esc(new Date(test.date + 'T00:00:00').toDateString())}</span>
            ${tag}
            <button class="del" onclick="delSchoolTest('${esc(test.id)}')">Remove</button>
          </li>
        `;
      }).join('')
    : '<li class="empty" style="border:none;">No tests added yet.</li>';
}

/* ---------- DAILY GOALS & STREAK ---------- */

const dayComplete = goals =>
  !!goals && goals.length > 0 && goals.every(goal => goal.done);

function todayGoals() {
  return load('goalsDays', {})[localDate()] || [];
}

function saveTodayGoals(goals) {
  const all = load('goalsDays', {});
  all[localDate()] = goals;

  save('goalsDays', all);
}

function addGoal() {
  const input = $('goalInput');
  const text = input.value.trim();

  if (!text) return;

  saveTodayGoals(todayGoals().concat([{
    txt: text,
    done: false
  }]));

  input.value = '';

  renderGoals();
  refreshDashboard();
}

function toggleGoal(index) {
  const goals = todayGoals().slice();

  if (!goals[index]) return;

  goals[index] = {
    ...goals[index],
    done: !goals[index].done
  };

  saveTodayGoals(goals);

  renderGoals();
  refreshDashboard();
}

function delGoal(index) {
  const goals = todayGoals().slice();

  goals.splice(index, 1);
  saveTodayGoals(goals);

  renderGoals();
  refreshDashboard();
}

function streakInfo() {
  const all = load('goalsDays', {});
  const date = new Date();

  let current = 0;

  if (!dayComplete(all[localDate(date)])) {
    date.setDate(date.getDate() - 1);
  }

  while (dayComplete(all[localDate(date)])) {
    current++;
    date.setDate(date.getDate() - 1);
  }

  let best = 0;
  let run = 0;
  let previous = null;

  Object.keys(all)
    .filter(key => dayComplete(all[key]))
    .sort()
    .forEach(key => {
      const time = new Date(key + 'T00:00:00');

      run = previous &&
        Math.round((time - previous) / 86400000) === 1
        ? run + 1
        : 1;

      best = Math.max(best, run);
      previous = time;
    });

  return { cur: current, best };
}

function renderGoals() {
  const goals = todayGoals();
  const list = $('goalList');

  if (!list) return;

  list.innerHTML = goals.length
    ? goals.map((goal, index) => `
        <li class="${goal.done ? 'done' : ''}">
          <input type="checkbox" class="chk"
            ${goal.done ? 'checked' : ''}
            onchange="toggleGoal(${index})">
          <span>${esc(goal.txt)}</span>
          <button class="tag-btn" onclick="delGoal(${index})">Remove</button>
        </li>
      `).join('')
    : '<li class="empty" style="border:none;">No goals for today yet — add your first one!</li>';

  const { cur, best } = streakInfo();

  $('goalStreak').textContent = cur;
  $('goalBest').textContent = best;
  $('goalToday').textContent =
    goals.filter(goal => goal.done).length + '/' + goals.length;

  const all = load('goalsDays', {});
  let dots = '';

  for (let offset = 6; offset >= 0; offset--) {
    const date = new Date();
    date.setDate(date.getDate() - offset);

    const items = all[localDate(date)];
    const cls = dayComplete(items)
      ? 'full'
      : items && items.length ? 'part' : '';

    dots += `
      <div class="week-dot ${cls}">
        <div class="dot">${cls === 'full' ? '✅' : cls === 'part' ? '🟠' : '·'}</div>
        ${date.toLocaleDateString('en-GB', { weekday: 'short' })}
      </div>
    `;
  }

  $('weekDots').innerHTML = dots;
}

/* ---------- SCHOOL QUIZZES ---------- */

const schoolQuiz = {
  Maths: {
    '1–5': [
      { q: 'What is 7 × 8?', opts: ['56', '54', '48', '63'], correct: 0 },
      { q: 'What is 100 − 37?', opts: ['63', '73', '67', '57'], correct: 0 },
      { q: 'Which shape has 4 equal sides and 4 right angles?', opts: ['Square', 'Triangle', 'Circle', 'Rectangle (not square)'], correct: 0 }
    ],
    '6–8': [
      { q: 'What is the value of 3² + 4²?', opts: ['25', '14', '49', '7'], correct: 0 },
      { q: 'Simplify: 2/3 + 1/6', opts: ['5/6', '3/9', '1/2', '3/4'], correct: 0 },
      { q: 'What is the perimeter of a rectangle 8 cm long and 5 cm wide?', opts: ['26 cm', '40 cm', '13 cm', '18 cm'], correct: 0 }
    ],
    '9–12': [
      { q: 'Solve: 2x + 6 = 14', opts: ['x = 4', 'x = 10', 'x = 3', 'x = 7'], correct: 0 },
      { q: 'What is the value of sin 30°?', opts: ['1/2', '√3/2', '1', '0'], correct: 0 },
      { q: 'What is the sum of the first 10 natural numbers?', opts: ['55', '45', '50', '100'], correct: 0 }
    ]
  },

  Science: {
    '1–5': [
      { q: 'Which part of a plant makes its food?', opts: ['Leaves', 'Roots', 'Flower', 'Stem'], correct: 0 },
      { q: 'On which planet do we live?', opts: ['Earth', 'Mars', 'Venus', 'Jupiter'], correct: 0 },
      { q: 'When water freezes, it turns into…', opts: ['Ice', 'Steam', 'Smoke', 'Sand'], correct: 0 }
    ],
    '6–8': [
      { q: 'Which gas do plants take in for photosynthesis?', opts: ['Carbon dioxide', 'Oxygen', 'Nitrogen', 'Hydrogen'], correct: 0 },
      { q: 'Which organ pumps blood around the body?', opts: ['Heart', 'Lungs', 'Liver', 'Kidney'], correct: 0 },
      { q: 'What is the SI unit of force?', opts: ['Newton', 'Joule', 'Watt', 'Pascal'], correct: 0 }
    ],
    '9–12': [
      { q: 'What is the chemical formula of water?', opts: ['H₂O', 'CO₂', 'O₂', 'NaCl'], correct: 0 },
      { q: 'Which organelle is called the powerhouse of the cell?', opts: ['Mitochondria', 'Nucleus', 'Ribosome', 'Golgi body'], correct: 0 },
      { q: 'What is the SI unit of electric current?', opts: ['Ampere', 'Volt', 'Ohm', 'Coulomb'], correct: 0 }
    ]
  },

  English: {
    '1–5': [
      { q: 'Choose the correct word: She ___ to school every day.', opts: ['goes', 'go', 'going', 'gone'], correct: 0 },
      { q: 'What is the opposite of "hot"?', opts: ['Cold', 'Warm', 'Big', 'Soft'], correct: 0 },
      { q: 'What is the plural of "child"?', opts: ['Children', 'Childs', 'Childes', 'Childrens'], correct: 0 }
    ],
    '6–8': [
      { q: 'Which of these is a noun?', opts: ['Happiness', 'Quickly', 'Run', 'Beautiful'], correct: 0 },
      { q: 'What is the past tense of "run"?', opts: ['Ran', 'Runned', 'Running', 'Runs'], correct: 0 },
      { q: 'A word that describes a verb is called a(n)…', opts: ['Adverb', 'Adjective', 'Noun', 'Pronoun'], correct: 0 }
    ],
    '9–12': [
      { q: 'Choose the correct sentence.', opts: ['Neither of the boys is here.', 'Neither of the boys are here.', 'Neither of the boys were here.', 'Neither of the boys be here.'], correct: 0 },
      { q: 'A comparison that uses "like" or "as" is called a…', opts: ['Simile', 'Metaphor', 'Hyperbole', 'Irony'], correct: 0 },
      { q: 'Which word is closest in meaning to "benevolent"?', opts: ['Kind', 'Angry', 'Lazy', 'Clever'], correct: 0 }
    ]
  },

  GK: {
    '1–5': [
      { q: 'How many days are there in a week?', opts: ['7', '5', '6', '8'], correct: 0 },
      { q: 'What is the national animal of India?', opts: ['Tiger', 'Lion', 'Elephant', 'Peacock'], correct: 0 },
      { q: 'What is the capital of India?', opts: ['New Delhi', 'Mumbai', 'Kolkata', 'Chennai'], correct: 0 }
    ],
    '6–8': [
      { q: 'Who wrote the Indian national anthem?', opts: ['Rabindranath Tagore', 'Bankim Chandra Chatterjee', 'Sarojini Naidu', 'Mahatma Gandhi'], correct: 0 },
      { q: 'Which is the largest planet in our solar system?', opts: ['Jupiter', 'Saturn', 'Earth', 'Neptune'], correct: 0 },
      { q: 'Which is the largest ocean?', opts: ['Pacific Ocean', 'Atlantic Ocean', 'Indian Ocean', 'Arctic Ocean'], correct: 0 }
    ],
    '9–12': [
      { q: 'Who is known as the Father of the Indian Constitution?', opts: ['B. R. Ambedkar', 'Jawaharlal Nehru', 'Sardar Patel', 'Rajendra Prasad'], correct: 0 },
      { q: 'In which year did India become independent?', opts: ['1947', '1950', '1942', '1935'], correct: 0 },
      { q: 'What is the currency of Japan?', opts: ['Yen', 'Won', 'Yuan', 'Ringgit'], correct: 0 }
    ]
  }
};

let selectedQuizSubject = 'Maths';

const gradeBand = grade =>
  grade <= 5 ? '1–5' : grade <= 8 ? '6–8' : '9–12';

function buildQuizTabs() {
  if (!$('quizTabs') || !currentUser) return;

  $('quizTabs').innerHTML = Object.keys(schoolQuiz)
    .map(subject => `
      <button class="tab-btn ${subject === selectedQuizSubject ? 'active' : ''}"
        onclick="selectQuizSubject('${subject}')">
        ${subject}
      </button>
    `).join('');

  $('quizDesc').textContent =
    `Quick practice quizzes for Class ${currentUser.grade}. Pick a subject and practise!`;
}

function selectQuizSubject(subject) {
  selectedQuizSubject = subject;

  buildQuizTabs();
  clearInterval(quizTimer);

  $('sqArea').style.display = 'none';
  $('sqQuestions').innerHTML = '';
  $('sqResult').innerHTML = '';
  $('sqSubmitBtn').style.display = 'none';
}

function startSchoolQuiz() {
  if (!currentUser || !currentUser.grade) {
    alert('Class information is missing from your account.');
    return;
  }

  const questions =
    schoolQuiz[selectedQuizSubject][gradeBand(Number(currentUser.grade))];

  startQuiz(questions, 'sq');
  $('sqSubmitBtn').style.display = 'inline-block';
}

/* ---------- ACCOUNT TYPE DISPLAY ---------- */

const SCHOOL_TITLES = {
  credentials: [
    '🪪 Documents',
    'Keep your ID card, report cards and other papers safe.'
  ],
  timetable: [
    '🗓️ Class Timetable',
    'Upload a photo or PDF of your class timetable.'
  ],
  papers: [
    '📒 Notes & Worksheets',
    'Add subjects, notes, worksheets and important questions.'
  ],
  assignments: [
    '📚 Homework',
    'Add homework, deadlines and solved copies.'
  ],
  selfroutine: [
    '⏱️ Study Routine',
    'A simple plan for school, homework, play and revision.'
  ]
};

function applyAccountType() {
  const school = isSchool();

  $('userChip').textContent = school
    ? `Class ${currentUser.grade} · School student`
    : profile().label;

  if (!isStudent()) {
    const set = (selector, text) => {
      const el = document.querySelector(selector);
      if (el) el.textContent = text;
    };

    set('#panel-credentials .section-title', '🪪 Documents');
    set('#panel-selfroutine .section-title', '⏱️ Daily Routine');
    set('#panel-selfroutine .section-desc', 'A starting plan for your week. Edit any slot to fit your day.');
    set('#panel-goals .section-desc', 'Set a few small goals for today and keep your streak alive!');
    $('goalInput').placeholder = 'e.g. Walk for 20 minutes';
    $('todoInput').placeholder = 'e.g. Call the bank';
    $('lblFiles').textContent = 'Day streak 🔥';
    $('nextExamTitle').textContent = 'Coming up next';
    $('attCard').style.display = 'none';

    // Holiday box in Documents belongs to the academic calendar.
    const holidayCard = $('holList')?.closest('.card');
    if (holidayCard) holidayCard.querySelector('b').textContent = 'Holidays';
  }

  if (!school) return;

  Object.entries(SCHOOL_TITLES).forEach(([id, values]) => {
    const title = document.querySelector(
      '#panel-' + id + ' .section-title'
    );

    const description = document.querySelector(
      '#panel-' + id + ' .section-desc'
    );

    if (title) title.textContent = values[0];
    if (description) description.textContent = values[1];
  });

  if ($('lblFiles')) $('lblFiles').textContent = 'Day streak 🔥';
  if ($('nextExamTitle')) $('nextExamTitle').textContent = 'Next test';
}

const SCHOOL_QUOTES = [
  'Every expert was once a beginner.',
  'Little by little, a little becomes a lot.',
  'Mistakes are proof that you are trying.',
  'Ask questions — that is how smart people get smarter.',
  'Today’s homework is tomorrow’s confidence.',
  'You are braver than you think and smarter than you believe.'
];

/* ---------- APPLICATION BOOT ---------- */

async function boot(me) {
  if (!me || !me.name) {
    throw new Error('Invalid user information received from the server.');
  }

  currentUser = me;

  // Load server data before displaying the dashboard.
  const serverData = await api('GET', '/api/data');

  if (!serverData || typeof serverData !== 'object') {
    throw new Error('The server returned invalid saved data.');
  }

  cache = serverData;
  signedIn = true;

  await migrateLocal();

  credentialSlots = isSchool()
    ? credentialSlotsSchool
    : isStudent() ? credentialSlotsCollege : profile().docs;

  $('login-screen').style.display = 'none';
  $('app').style.display = 'block';

  const firstName = me.name.split(' ')[0];

  $('greetLine').textContent = isSchool()
    ? `Hi ${firstName}! Class ${me.grade}${me.schoolName ? ' · ' + me.schoolName : ''} — here's your day.`
    : `Welcome back, ${me.name}. Here's where things stand today.`;

  const quotes = isSchool() ? SCHOOL_QUOTES : QUOTES;

  $('quoteText').textContent =
    quotes[Math.floor(Math.random() * quotes.length)];

  buildNav();
  buildCredentialsPanel();
  renderAllFiles();
  renderExamRoutine();
  renderPaperSubjects();
  renderAssignSubjects();

  if (!load('selfRoutine', null)) {
    autoGenerateRoutine();
  } else {
    renderSelfRoutine();
  }

  renderTasks();
  initAttendanceForm();
  buildPlacementTabs();
  renderChat();
  buildModulePanels();
  renderYtHistory();

  if (isSchool()) {
    buildQuizTabs();
    renderSchoolTests();
  }

  renderGoals();

  applyAccountType();
  showPanel('dashboard');
}

/* ---------- CHECK EXISTING SESSION ---------- */

document.addEventListener('DOMContentLoaded', async () => {
  $('accountType').innerHTML = '<option value="">Choose…</option>' +
    Object.entries(PROFESSIONS)
      .map(([id, p]) => `<option value="${id}">${p.label}</option>`)
      .join('');
  try {
    const me = await api('GET', '/api/me');
    await boot(me);
  } catch (error) {
    console.log('No active Aurora session:', error.message);

    signedIn = false;

    if ($('login-screen')) $('login-screen').style.display = 'block';
    if ($('app')) $('app').style.display = 'none';
  }
});
