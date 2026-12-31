/* =========================================================
   PROFESSIONS — menu, documents, routine and daily tools
   To add a profession: add it here AND in PROFESSIONS in server.js
   ========================================================= */

const F = (k, l, t = 'text', o) => ({ k, l, t, o });
const T = (id, icon, label, desc, fields, extra = {}) =>
  ({ id, icon, label, desc, fields, ...extra });

const money = T('expenses', '💰', 'Expenses', 'Track what you spend.',
  [F('date', 'Date', 'date'), F('name', 'Spent on'), F('amount', 'Amount (₹)', 'number')],
  { sum: 'amount' });

const bills = T('bills', '🧾', 'Bills & Payments', 'Never miss a due date.',
  [F('name', 'Bill'), F('date', 'Due date', 'date'), F('amount', 'Amount (₹)', 'number')],
  { check: 'Paid', upcoming: true, sum: 'amount' });

const meetings = T('meetings', '🤝', 'Meetings', 'Your meetings and follow-ups.',
  [F('name', 'Meeting'), F('date', 'Date', 'date'), F('time', 'Time', 'time'), F('notes', 'Notes / follow-up')],
  { check: 'Done', upcoming: true });

const leave = T('leave', '🌴', 'Leave Tracker', 'Leave you have applied for or taken.',
  [F('date', 'From', 'date'), F('name', 'Reason'), F('days', 'Days', 'number'),
   F('type', 'Type', 'select', ['Casual', 'Sick', 'Earned', 'Other'])],
  { sum: 'days' });

/* Weekday rows match the 8 time slots from 6 AM to 10 PM. */
const R = (a, b, c, d, e, f, g, h) => [a, b, c, d, e, f, g, h];

const PROFESSIONS = {
  school:  { label: '🎒 School student' },
  college: { label: '🎓 College student' },

  teacher: {
    label: '👩‍🏫 Teacher',
    modules: [
      T('lessons', '📘', 'Lesson Plans', 'Plan what each class will learn.',
        [F('date', 'Date', 'date'), F('name', 'Topic'), F('cls', 'Class / section'), F('notes', 'Activity / notes')],
        { check: 'Taught', upcoming: true }),
      T('register', '🧑‍🤝‍🧑', 'Class Register', 'Daily attendance for your classes.',
        [F('date', 'Date', 'date'), F('name', 'Class / section'), F('present', 'Present', 'number'), F('absent', 'Absentees')]),
      T('grading', '✍️', 'Grading', 'Papers and assignments to correct.',
        [F('name', 'Test / assignment'), F('cls', 'Class'), F('date', 'Return by', 'date')],
        { check: 'Graded', upcoming: true }),
      meetings
    ],
    docs: ['ID Card', 'Appointment Letter', 'Teaching Certificate', 'Degree Certificates', 'Salary Slip', 'Academic Calendar'],
    routine: R('Prepare lessons', 'Classes', 'Classes', 'Lunch', 'Classes', 'Correction work', 'Family time', 'Plan tomorrow'),
    tips: ['Start a class with a two-minute recap question.', 'Grade one question across all papers before the next; it is faster and fairer.']
  },

  doctor: {
    label: '🩺 Doctor',
    modules: [
      T('appointments', '📆', 'Appointments', 'Use initials or a case number only — do not store patient names or medical records here.',
        [F('name', 'Initials / case no.'), F('date', 'Date', 'date'), F('time', 'Time', 'time'), F('notes', 'Type of visit')],
        { check: 'Seen', upcoming: true }),
      T('duty', '🌙', 'Duty Roster', 'Your shifts and on-call days.',
        [F('date', 'Date', 'date'), F('name', 'Ward / hospital'), F('shift', 'Shift', 'select', ['Morning', 'Evening', 'Night', 'On call'])],
        { upcoming: true }),
      T('cme', '📚', 'CME & Conferences', 'Courses, credits and conferences.',
        [F('name', 'Event'), F('date', 'Date', 'date'), F('credits', 'Credit points', 'number')],
        { sum: 'credits', upcoming: true }),
      meetings
    ],
    docs: ['ID Card', 'Medical Registration', 'Degree Certificates', 'Indemnity Insurance', 'CME Certificates'],
    routine: R('Exercise', 'Rounds', 'OPD', 'Lunch', 'OPD / Procedures', 'Rounds', 'Family time', 'Reading'),
    tips: ['Take a short break between long sessions; tired minds miss things.', 'Note your CME credits the same day you earn them.']
  },

  nurse: {
    label: '💉 Nurse',
    modules: [
      T('duty', '🌙', 'Shift Roster', 'Your shifts and offs.',
        [F('date', 'Date', 'date'), F('name', 'Ward'), F('shift', 'Shift', 'select', ['Morning', 'Evening', 'Night', 'Off'])],
        { upcoming: true }),
      T('handover', '🔁', 'Handover Notes', 'Use bed numbers only — no patient names.',
        [F('date', 'Date', 'date'), F('name', 'Bed no.'), F('notes', 'Pending item')], { check: 'Handed over' }),
      leave
    ],
    docs: ['ID Card', 'Nursing Registration', 'Degree / Diploma', 'Vaccination Record', 'Training Certificates'],
    routine: R('Get ready', 'Shift', 'Shift', 'Shift / lunch', 'Shift', 'Handover', 'Rest', 'Family time'),
    tips: ['Keep water within reach and sip through the shift.', 'Write handover points as they happen, not at the end.']
  },

  employee: {
    label: '💼 Employee (office / company)',
    modules: [
      meetings,
      T('projects', '📊', 'Projects & Deadlines', 'What you owe and by when.',
        [F('name', 'Project / task'), F('date', 'Deadline', 'date'), F('priority', 'Priority', 'select', ['High', 'Medium', 'Low'])],
        { check: 'Delivered', upcoming: true }),
      leave, money
    ],
    docs: ['ID Card', 'Offer Letter', 'Salary Slips', 'Form 16', 'Experience Letter', 'Resume'],
    routine: R('Exercise', 'Commute', 'Deep work', 'Lunch', 'Meetings', 'Wrap up', 'Family / hobby', 'Plan tomorrow'),
    tips: ['Do your hardest task before opening email.', 'End each day by writing tomorrow\'s top three.']
  },

  engineer: {
    label: '💻 Engineer / IT professional',
    modules: [
      T('tickets', '🐞', 'Tasks & Bugs', 'Your work items.',
        [F('name', 'Task / bug'), F('date', 'Due', 'date'), F('priority', 'Priority', 'select', ['High', 'Medium', 'Low'])],
        { check: 'Closed', upcoming: true }),
      meetings,
      T('learning', '🧩', 'Learning Log', 'Skills you are building.',
        [F('date', 'Date', 'date'), F('name', 'Topic'), F('hours', 'Hours', 'number')], { sum: 'hours' }),
      leave
    ],
    docs: ['ID Card', 'Offer Letter', 'Salary Slips', 'Certifications', 'Resume'],
    routine: R('Exercise', 'Standup & email', 'Focus work', 'Lunch', 'Focus work', 'Reviews', 'Learning', 'Rest'),
    tips: ['Reproduce a bug before you try to fix it.', 'Follow 20-20-20: every 20 minutes look 20 feet away for 20 seconds.']
  },

  lawyer: {
    label: '⚖️ Lawyer',
    modules: [
      T('hearings', '🏛️', 'Hearing Dates', 'Your court diary.',
        [F('name', 'Case / file no.'), F('date', 'Hearing date', 'date'), F('court', 'Court'), F('notes', 'Purpose')],
        { check: 'Attended', upcoming: true }),
      T('drafts', '📝', 'Drafting', 'Documents to prepare or file.',
        [F('name', 'Document'), F('date', 'Due', 'date')], { check: 'Filed', upcoming: true }),
      meetings, bills
    ],
    docs: ['ID Card', 'Bar Council Enrolment', 'Degree Certificates', 'Office Documents'],
    routine: R('Read briefs', 'Court', 'Court', 'Lunch', 'Clients', 'Drafting', 'Research', 'Plan tomorrow'),
    tips: ['Enter the next hearing date before you leave the courtroom.']
  },

  business: {
    label: '🏪 Business owner / Shopkeeper',
    modules: [
      T('sales', '📈', 'Daily Sales', 'What you sold each day.',
        [F('date', 'Date', 'date'), F('name', 'Item / note'), F('amount', 'Amount (₹)', 'number')], { sum: 'amount' }),
      T('stock', '📦', 'Stock', 'Items to restock.',
        [F('name', 'Item'), F('qty', 'Quantity left', 'number'), F('notes', 'Supplier')], { check: 'Restocked' }),
      T('dues', '🤲', 'Customer Dues', 'Money customers owe you.',
        [F('name', 'Customer'), F('amount', 'Amount (₹)', 'number'), F('date', 'Collect by', 'date')],
        { check: 'Received', sum: 'amount', upcoming: true }),
      money, bills
    ],
    docs: ['ID Card', 'GST Certificate', 'Trade License', 'PAN Card', 'Rent Agreement', 'Insurance'],
    routine: R('Exercise', 'Open shop', 'Sales', 'Lunch', 'Sales', 'Stock check', 'Accounts', 'Family time'),
    tips: ['Enter sales the same day; memory is a poor account book.']
  },

  farmer: {
    label: '🌾 Farmer',
    modules: [
      T('crops', '🌱', 'Crop Diary', 'Sowing and harvest plan.',
        [F('name', 'Crop'), F('field', 'Field'), F('sown', 'Sown on', 'date'), F('date', 'Expected harvest', 'date')],
        { check: 'Harvested', upcoming: true }),
      T('farmwork', '🚜', 'Field Work', 'Irrigation, fertiliser and spraying.',
        [F('date', 'Date', 'date'), F('name', 'Work'), F('field', 'Field')], { check: 'Done', upcoming: true }),
      T('income', '🌽', 'Produce Sales', 'What you earned.',
        [F('date', 'Date', 'date'), F('name', 'Produce'), F('amount', 'Amount (₹)', 'number')], { sum: 'amount' }),
      money
    ],
    docs: ['Aadhaar / ID', 'Land Records', 'Kisan Credit Card', 'Soil Health Card', 'Crop Insurance', 'Bank Passbook'],
    routine: R('Field work', 'Field work', 'Irrigation', 'Lunch & rest', 'Field work', 'Animal care', 'Family time', 'Plan tomorrow'),
    tips: ['Note every input cost so you know which crop actually paid.', 'Kisan Call Centre: 1800-180-1551.']
  },

  homemaker: {
    label: '🏡 Homemaker',
    modules: [
      T('grocery', '🛒', 'Grocery List', 'Things to buy.',
        [F('name', 'Item'), F('qty', 'Quantity')], { check: 'Bought' }),
      T('meals', '🍲', 'Meal Plan', 'What is cooking this week.',
        [F('date', 'Date', 'date'), F('name', 'Dish'), F('meal', 'Meal', 'select', ['Breakfast', 'Lunch', 'Dinner'])],
        { upcoming: true }),
      T('family', '👨‍👩‍👧', 'Family Calendar', 'Birthdays, school events and visits.',
        [F('name', 'Event'), F('date', 'Date', 'date')], { upcoming: true }),
      bills, money
    ],
    docs: ['ID Card', 'Ration Card', 'Insurance Papers', 'Children\'s Certificates', 'Warranty Cards'],
    routine: R('Morning chores', 'Breakfast & cleaning', 'Errands', 'Lunch', 'Rest / hobby', 'Children & snacks', 'Dinner', 'Time for yourself'),
    tips: ['Keep some time each day that is only yours.']
  },

  police: {
    label: '🛡️ Police / Defence',
    modules: [
      T('duty', '🌙', 'Duty Roster', 'Shifts and postings.',
        [F('date', 'Date', 'date'), F('name', 'Duty / location'), F('shift', 'Shift', 'select', ['Day', 'Night', 'Off'])],
        { upcoming: true }),
      T('fitness', '🏃', 'Fitness Log', 'Your training.',
        [F('date', 'Date', 'date'), F('name', 'Activity'), F('mins', 'Minutes', 'number')], { sum: 'mins' }),
      leave
    ],
    docs: ['ID Card', 'Service Record', 'Training Certificates', 'Insurance Papers'],
    routine: R('Physical training', 'Duty', 'Duty', 'Lunch', 'Duty', 'Duty', 'Rest', 'Family time'),
    tips: ['Protect your sleep after night duty. Do not store operational or classified details in this app.']
  },

  driver: {
    label: '🚕 Driver / Delivery',
    modules: [
      T('trips', '🗺️', 'Trips & Earnings', 'Your daily runs.',
        [F('date', 'Date', 'date'), F('name', 'Route / platform'), F('amount', 'Earned (₹)', 'number')], { sum: 'amount' }),
      T('vehicle', '🔧', 'Vehicle Care', 'Service, insurance and permit dates.',
        [F('name', 'Item'), F('date', 'Due date', 'date')], { check: 'Done', upcoming: true }),
      money
    ],
    docs: ['Driving Licence', 'RC Book', 'Vehicle Insurance', 'PUC Certificate', 'Permit', 'ID Card'],
    routine: R('Vehicle check', 'Trips', 'Trips', 'Lunch & rest', 'Trips', 'Trips', 'Trips', 'Count earnings'),
    tips: ['Stop for a break every two hours of driving. Use the app only when parked.']
  },

  freelancer: {
    label: '🎨 Freelancer / Creator',
    modules: [
      T('clients', '🧑‍💼', 'Client Projects', 'Work in progress.',
        [F('name', 'Client / project'), F('date', 'Deadline', 'date'), F('amount', 'Fee (₹)', 'number')],
        { check: 'Delivered', upcoming: true, sum: 'amount' }),
      T('invoices', '🧾', 'Invoices', 'Who still has to pay you.',
        [F('name', 'Client'), F('date', 'Due date', 'date'), F('amount', 'Amount (₹)', 'number')],
        { check: 'Paid', upcoming: true, sum: 'amount' }),
      meetings, money
    ],
    docs: ['ID Card', 'PAN Card', 'Contracts', 'Portfolio', 'Tax Returns'],
    routine: R('Exercise', 'Client work', 'Client work', 'Lunch', 'Calls & pitching', 'Creative work', 'Break', 'Invoices & plan'),
    tips: ['Agree the scope in writing before you start.']
  },

  retired: {
    label: '🌅 Retired / Senior citizen',
    modules: [
      T('medicines', '💊', 'Medicine Reminder List', 'Write what your doctor prescribed. This list does not ring an alarm.',
        [F('name', 'Medicine'), F('time', 'Time', 'time'), F('notes', 'Before / after food')]),
      T('health', '❤️', 'Health Visits', 'Doctor visits and tests.',
        [F('name', 'Doctor / test'), F('date', 'Date', 'date')], { check: 'Done', upcoming: true }),
      bills, money
    ],
    docs: ['ID Card', 'Pension Papers', 'Health Insurance', 'Medical Reports', 'Bank Documents'],
    routine: R('Walk', 'Breakfast & news', 'Hobby', 'Lunch', 'Rest', 'Friends / family', 'Light walk', 'Reading'),
    tips: ['A short daily walk and a phone call to a friend both count.']
  },

  other: {
    label: '✨ Other',
    modules: [meetings, money, bills],
    docs: ['ID Card', 'Certificates', 'Insurance', 'Other Document'],
    routine: R('Exercise', 'Work', 'Work', 'Lunch', 'Work', 'Errands', 'Family / hobby', 'Plan tomorrow'),
    tips: ['Pick the three things that matter most today.']
  }
};

const profile = () => PROFESSIONS[currentUser?.accountType] || PROFESSIONS.other;
const modules = () => profile().modules || [];
const isStudent = () => ['school', 'college'].includes(currentUser?.accountType);

function professionNav() {
  return [
    { id: 'dashboard', label: 'Dashboard', icon: '🏠' },
    ...modules().map(m => ({ id: 'm-' + m.id, label: m.label, icon: m.icon })),
    { id: 'goals', label: 'Daily Goals', icon: '🔥' },
    { id: 'todo', label: 'To-do', icon: '✅' },
    { id: 'done', label: 'Done', icon: '☑️' },
    { id: 'selfroutine', label: 'Daily Routine', icon: '⏱️' },
    { id: 'credentials', label: 'Documents', icon: '🪪' },
    { id: 'ai', label: 'Aurora Bot', icon: '🤖' },
    { id: 'yt', label: 'YouTube', icon: '▶️' }
  ];
}

/* ---------- GENERIC DAILY TOOL (one form + one list) ---------- */

const rowsOf = id => load('mod_' + id, []);

function buildModulePanels() {
  document.querySelectorAll('.module-panel').forEach(el => el.remove());

  modules().forEach(m => {
    const panel = document.createElement('section');
    panel.className = 'panel module-panel';
    panel.id = 'panel-m-' + m.id;
    panel.innerHTML = `
      <h2 class="section-title">${m.icon} ${esc(m.label)}</h2>
      <p class="section-desc">${esc(m.desc)}</p>
      <div class="card">
        <div class="upload-row">
          ${m.fields.map(f => `
            <label style="flex:1;min-width:140px;font-size:13px;color:var(--muted);">
              ${esc(f.l)}<br>
              ${f.t === 'select'
                ? `<select id="f-${m.id}-${f.k}" style="width:100%;">${f.o.map(o => `<option>${esc(o)}</option>`).join('')}</select>`
                : `<input type="${f.t}" id="f-${m.id}-${f.k}" style="width:100%;" ${f.t === 'number' ? 'min="0"' : ''}>`}
            </label>`).join('')}
          <button class="btn-mini" onclick="addRow('${m.id}')">Add</button>
        </div>
      </div>
      <div class="card">
        <b id="total-${m.id}"></b>
        <ul class="file-list" id="rows-${m.id}"></ul>
      </div>`;
    document.querySelector('.main').appendChild(panel);
    renderRows(m.id);
  });
}

function addRow(id) {
  const m = modules().find(x => x.id === id);
  const row = { rid: uid(), done: false };

  m.fields.forEach(f => { row[f.k] = $(`f-${id}-${f.k}`).value.trim(); });

  if (!row.name) {
    alert('Fill in "' + m.fields.find(f => f.k === 'name').l + '".');
    return;
  }

  if (m.upcoming && !row.date) {
    alert('Choose a date.');
    return;
  }

  save('mod_' + id, rowsOf(id).concat(row));
  m.fields.forEach(f => { if (f.t !== 'select') $(`f-${id}-${f.k}`).value = ''; });
  renderRows(id);
  refreshDashboard();
}

function changeRow(id, rid, remove) {
  const rows = remove
    ? rowsOf(id).filter(r => r.rid !== rid)
    : rowsOf(id).map(r => r.rid === rid ? { ...r, done: !r.done } : r);

  save('mod_' + id, rows);
  renderRows(id);
  refreshDashboard();
}

function renderRows(id) {
  const m = modules().find(x => x.id === id);
  const list = $('rows-' + id);
  if (!m || !list) return;

  const rows = rowsOf(id).slice().sort((a, b) =>
    (a.done - b.done) || String(a.date || a.time || '').localeCompare(String(b.date || b.time || '')));

  const sumField = m.sum && m.fields.find(f => f.k === m.sum);

  $('total-' + id).textContent = sumField
    ? `Total ${sumField.l}: ${rows.reduce((t, r) => t + (Number(r[m.sum]) || 0), 0).toLocaleString('en-IN')}`
    : '';

  list.innerHTML = rows.length
    ? rows.map(r => `
        <li>
          ${m.check ? `<input type="checkbox" class="chk" title="${m.check}" ${r.done ? 'checked' : ''}
            onchange="changeRow('${id}','${esc(r.rid)}')">` : ''}
          <span style="flex:1;${r.done ? 'text-decoration:line-through;opacity:.6;' : ''}">
            <b>${esc(r.name)}</b>
            ${m.fields.filter(f => f.k !== 'name' && r[f.k]).map(f =>
              ` · ${esc(f.l)}: ${esc(r[f.k])}`).join('')}
          </span>
          <button class="del" onclick="changeRow('${id}','${esc(r.rid)}',true)">Remove</button>
        </li>`).join('')
    : '<li class="empty" style="border:none;">Nothing added yet.</li>';
}

function upcomingRows() {
  return modules()
    .filter(m => m.upcoming)
    .flatMap(m => rowsOf(m.id)
      .filter(r => !r.done && r.date >= localDate())
      .map(r => ({ ...r, module: m.label })))
    .sort((a, b) => a.date.localeCompare(b.date));
}