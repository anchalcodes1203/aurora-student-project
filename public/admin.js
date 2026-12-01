
const loginScreen = document.getElementById('loginScreen');
const dashboard = document.getElementById('dashboard');
const loginForm = document.getElementById('loginForm');
const loginError = document.getElementById('loginError');
const loginButton = document.getElementById('loginButton');

let allStudents = [];

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || 'Something went wrong.');
  }

  return data;
}

/* LOGIN */

loginForm.addEventListener('submit', async function (event) {
  event.preventDefault();

  loginError.textContent = '';
  loginButton.disabled = true;
  loginButton.textContent = 'Logging in...';

  const password = document.getElementById('adminPassword').value;

  try {
    await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password })
    });

    loginForm.reset();
    showDashboard();
  } catch (error) {
    loginError.textContent = error.message;
  } finally {
    loginButton.disabled = false;
    loginButton.textContent = 'Login to Dashboard';
  }
});

/* CHECK EXISTING ADMIN SESSION */

async function checkAdminSession() {
  try {
    await loadDashboard();
    showDashboard();
  } catch (error) {
    showLogin();
  }
}

function showLogin() {
  loginScreen.classList.remove('hidden');
  dashboard.classList.add('hidden');
}

function showDashboard() {
  loginScreen.classList.add('hidden');
  dashboard.classList.remove('hidden');
}

/* LOAD DASHBOARD */

async function loadDashboard() {
  const data = await api('/api/admin/stats');

  const totals = data.totals || {};

  document.getElementById('totalUsers').textContent =
    totals.users || 0;

  document.getElementById('collegeUsers').textContent =
    totals.college || 0;

  document.getElementById('schoolUsers').textContent =
    totals.school || 0;

  document.getElementById('registrations').textContent =
    totals.signups7d || 0;

  document.getElementById('storageUsed').textContent =
    formatBytes(totals.storageBytes || 0);

  allStudents = data.users || [];

  renderStudents(allStudents);
  renderRecent(data.recent || []);
  renderActivity(data.recent || []);
  renderSignupDays(data.perDay || []);
}

/* FORMAT STORAGE */

function formatBytes(bytes) {
  if (bytes < 1024) {
    return bytes + ' B';
  }

  if (bytes < 1024 * 1024) {
    return (bytes / 1024).toFixed(2) + ' KB';
  }

  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

/* FORMAT DATE */

function formatDate(timestamp) {
  if (!timestamp) {
    return 'N/A';
  }

  return new Date(timestamp).toLocaleString();
}

/* STUDENT TABLE */

function renderStudents(students) {
  const table = document.getElementById('studentTable');

  if (!students.length) {
    table.innerHTML = `
      <tr>
        <td colspan="7">No students registered yet.</td>
      </tr>
    `;
    return;
  }

  table.innerHTML = students.map(student => `
    <tr>
      <td>${escapeHTML(student.id)}</td>
      <td>${escapeHTML(student.name)}</td>
      <td>${escapeHTML(student.account_type || 'college')}</td>
      <td>${escapeHTML(student.grade || '-')}</td>
      <td>${escapeHTML(student.school_name || '-')}</td>
      <td>${escapeHTML(student.phone || '-')}</td>
      <td>${escapeHTML(formatDate(student.created_at))}</td>
    </tr>
  `).join('');
}

/* SEARCH STUDENTS */

document.getElementById('studentSearch').addEventListener(
  'input',
  function () {
    const search = this.value.toLowerCase().trim();

    const filtered = allStudents.filter(student => {
      return (
        String(student.name || '').toLowerCase().includes(search) ||
        String(student.phone || '').toLowerCase().includes(search) ||
        String(student.account_type || '').toLowerCase().includes(search)
      );
    });

    renderStudents(filtered);
  }
);

/* RECENT REGISTRATIONS */

function renderRecent(items) {
  const container = document.getElementById('recentActivity');

  if (!items.length) {
    container.textContent = 'No registrations yet.';
    return;
  }

  container.innerHTML = items.map(item => `
    <div class="activity-item">
      <strong>${escapeHTML(item.name)}</strong> registered as
      ${escapeHTML(item.account_type || 'student')}.
      <small>${escapeHTML(formatDate(item.at))}</small>
    </div>
  `).join('');
}

/* ACTIVITY PAGE */

function renderActivity(items) {
  const container = document.getElementById('activityList');

  if (!items.length) {
    container.textContent = 'No recent registrations.';
    return;
  }

  container.innerHTML = items.map(item => `
    <div class="activity-item">
      <strong>New student registration</strong>
      <div>${escapeHTML(item.name)}</div>
      <small>
        ${escapeHTML(item.account_type || 'student')} |
        ${escapeHTML(formatDate(item.at))}
      </small>
    </div>
  `).join('');
}

/* SIGNUP HISTORY */

function renderSignupDays(days) {
  const container = document.getElementById('signupChart');

  if (!days.length) {
    container.textContent = 'No signups recorded in the last 7 days.';
    return;
  }

  container.innerHTML = days.map(item => `
    <div class="day-row">
      <span>${escapeHTML(item.day)}</span>
      <strong>${escapeHTML(item.count)}</strong>
    </div>
  `).join('');
}

/* NAVIGATION */

document.querySelectorAll('.nav-btn').forEach(button => {
  button.addEventListener('click', function () {
    const sectionName = this.dataset.section;

    document.querySelectorAll('.section').forEach(section => {
      section.classList.remove('active');
    });

    document.querySelectorAll('.nav-btn').forEach(nav => {
      nav.classList.remove('active');
    });

    document.getElementById(sectionName).classList.add('active');
    this.classList.add('active');

    const titles = {
      overview: 'Overview',
      students: 'Students',
      activity: 'Recent Signups'
    };

    document.getElementById('pageTitle').textContent =
      titles[sectionName] || 'Dashboard';
  });
});

/* REFRESH */

document.getElementById('refreshButton').addEventListener(
  'click',
  async function () {
    this.disabled = true;
    this.textContent = 'Refreshing...';

    try {
      await loadDashboard();
    } catch (error) {
      alert(error.message);
      showLogin();
    } finally {
      this.disabled = false;
      this.textContent = 'Refresh';
    }
  }
);

/* LOGOUT */

document.getElementById('logoutButton').addEventListener(
  'click',
  async function () {
    try {
      await api('/api/admin/logout', {
        method: 'POST',
        body: JSON.stringify({})
      });
    } catch (error) {
      console.error(error);
    }

    showLogin();
  }
);

/* ESCAPE HTML */

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => {
    const entities = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;'
    };

    return entities[character];
  });
}

/* START */

checkAdminSession();
