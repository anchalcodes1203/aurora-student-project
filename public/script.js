/* ---------- storage: in-memory cache, synced to the server ---------- */
let cache = {};
let signedIn = false;
const uid = () => 'id'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);

async function api(method, url, body){
  let r;
  try{
    r = await fetch(url, {
      method,
      headers: body ? {'Content-Type':'application/json'} : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  }catch(e){
    throw new Error('Cannot reach the server. Start it with "npm start" and open the site at http://localhost:3000 (not by double-clicking index.html).');
  }
  const data = await r.json().catch(()=>({}));
  if(r.status===401 && signedIn){ location.reload(); }
  if(!r.ok) throw new Error(data.error || ('Server answered '+r.status+'. Is the Aurora server running?'));
  return data;
}

const queue = {};
function sync(k, fn){
  queue[k] = (queue[k]||Promise.resolve()).then(fn).catch(e=>alert('Could not save: '+e.message));
}
const load = (k,d) => (k in cache ? cache[k] : d);
const save = (k,v) => { cache[k]=v; sync(k, ()=>api('PUT','/api/data/'+k,{value:v})); };
const remove = k => { delete cache[k]; sync(k, ()=>api('DELETE','/api/data/'+k)); };

/* ---------- helpers ---------- */
const $ = id => document.getElementById(id);
const esc = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const localDate = (d=new Date()) => d.toLocaleDateString('en-CA');   // YYYY-MM-DD in the user's own timezone
let currentUser = null;
const isSchool = () => !!currentUser && currentUser.accountType === 'school';

/* ---------- auth: sign in, sign up (school / college), forgot passcode ---------- */
let authMode = 'signin';
let accountType = 'college';
let authView = 'auth';
let resetPhone = '';

function refreshAuthForm(){
  const up = authMode === 'signup';
  $('tabSignin').classList.toggle('active', !up);
  $('tabSignup').classList.toggle('active', up);
  $('signupTop').style.display = up ? 'block' : 'none';
  $('confirmField').style.display = up ? 'block' : 'none';
  $('phoneField').style.display = up ? 'block' : 'none';
  $('schoolFields').style.display = (up && accountType === 'school') ? 'block' : 'none';
  $('forgotRow').style.display = up ? 'none' : 'block';
  $('authBtn').textContent = up ? 'Create my account' : 'Sign in';
  $('authTag').textContent = up ? 'New here? Create your account in seconds.' : 'Welcome back! Sign in to continue.';
  $('login-error').textContent = '';
  $('login-info').textContent = '';
}
function setAuthMode(m){ authMode = m; refreshAuthForm(); }
function setAccountType(t){
  accountType = t;
  $('typeCollege').classList.toggle('active', t === 'college');
  $('typeSchool').classList.toggle('active', t === 'school');
  refreshAuthForm();
}
function showAuthView(v){
  authView = v;
  $('view-auth').style.display = v === 'auth' ? 'block' : 'none';
  $('view-forgot1').style.display = v === 'forgot1' ? 'block' : 'none';
  $('view-forgot2').style.display = v === 'forgot2' ? 'block' : 'none';
  ['fp-info','fp-error','fr-info','fr-error'].forEach(id => $(id).textContent = '');
  if(v === 'auth') refreshAuthForm();
  else $('authTag').textContent = v === 'forgot1' ? "Forgot your passcode? We'll text you a code." : 'Enter the code we sent and choose a new passcode.';
}

async function handleAuth(){
  const name = $('loginName').value.trim();
  const pass = $('loginPass').value;
  const err = $('login-error');
  err.textContent = ''; $('login-info').textContent = '';
  if(!name || !pass){ err.textContent = 'Enter both your name and a passcode.'; return; }
  const body = {name, pass, mode: authMode};
  if(authMode === 'signup'){
    if(pass !== $('loginPass2').value){ err.textContent = 'The two passcodes do not match.'; return; }
    body.accountType = accountType;
    body.phone = $('loginPhone').value.trim();
    if(!body.phone){ err.textContent = 'Enter your mobile number — we use it if you forget your passcode.'; return; }
    if(accountType === 'school'){
      body.grade = Number($('schoolGrade').value);
      if(!body.grade){ err.textContent = 'Choose your class.'; return; }
      body.schoolName = $('schoolName').value.trim();
      body.parentOk = $('parentOk').checked;
      if(!body.parentOk){ err.textContent = 'Please confirm your parent or guardian knows you are signing up.'; return; }
    }
  }
  try{
    const me = await api('POST','/api/auth', body);
    await boot(me);
  }catch(e){ err.textContent = e.message; }
}

async function sendResetCode(){
  const phone = $('fpPhone').value.trim();
  const err = $('fp-error');
  err.textContent = '';
  if(!phone){ err.textContent = 'Enter your mobile number.'; return; }
  try{
    const r = await api('POST','/api/forgot',{phone});
    resetPhone = phone;
    showAuthView('forgot2');
    $('fr-info').textContent = r.devCode
      ? 'Dev mode (no SMS service set up yet) — your code is ' + r.devCode
      : 'If that number has an account, a code is on its way. It works for 10 minutes.';
  }catch(e){ err.textContent = e.message; }
}
async function resendResetCode(){
  const err = $('fr-error'); err.textContent = '';
  try{
    const r = await api('POST','/api/forgot',{phone: resetPhone});
    $('fr-info').textContent = r.devCode ? 'Dev mode — your new code is ' + r.devCode : 'A new code is on its way.';
  }catch(e){ err.textContent = e.message; }
}
async function doReset(){
  const code = $('frCode').value.trim(), p1 = $('frPass').value, p2 = $('frPass2').value;
  const err = $('fr-error'); err.textContent = '';
  if(!/^\d{6}$/.test(code)){ err.textContent = 'Enter the 6-digit code.'; return; }
  if(p1.length < 6){ err.textContent = 'New passcode must be at least 6 characters.'; return; }
  if(p1 !== p2){ err.textContent = 'The two passcodes do not match.'; return; }
  try{
    await api('POST','/api/reset',{phone: resetPhone, code, pass: p1});
    ['frCode','frPass','frPass2','loginPass'].forEach(id => $(id).value = '');
    showAuthView('auth'); setAuthMode('signin');
    $('login-info').textContent = 'Passcode updated! Sign in with your new passcode.';
  }catch(e){ err.textContent = e.message; }
}

document.addEventListener('keydown', e=>{
  if(e.key !== 'Enter' || $('login-screen').style.display === 'none') return;
  if(authView === 'auth') handleAuth(); else if(authView === 'forgot1') sendResetCode(); else doReset();
});
async function logout(){ try{ await api('POST','/api/logout'); }catch(e){} location.reload(); }
async function resetData(){
  if(!confirm('This permanently deletes all your saved data. Continue?')) return;
  try{ await api('DELETE','/api/data'); }catch(e){}
  location.reload();
}

function migrateLocal(){
  if(Object.keys(cache).length) return;
  Object.keys(localStorage).filter(k=>k.startsWith('aurora_')).forEach(k=>{
    const key = k.slice(7);
    if(key==='account' || key==='session') return;
    try{ save(key, JSON.parse(localStorage.getItem(k))); localStorage.removeItem(k); }catch(e){}
  });
}

/* ---------- nav ---------- */
const navMain = [
  {id:'dashboard', label:'Dashboard', icon:'🏠'},
  {id:'credentials', label:'Credentials', icon:'🪪'},
  {id:'timetable', label:'Timetable', icon:'🗓️'},
  {id:'examroutine', label:'Exam Routine', icon:'📅'},
  {id:'papers', label:'Previous Papers', icon:'📄'},
  {id:'assignments', label:'Assignments', icon:'📁'},
  {id:'selfroutine', label:'Self Routine', icon:'⏱️'},
  {id:'done', label:'Done', icon:'☑️'},
  {id:'todo', label:'To-do', icon:'✅'},
  {id:'attendance', label:'Attendance', icon:'📊'},
  {id:'placement', label:'Placement Prep', icon:'🏢'},
  {id:'ai', label:'AI Help', icon:'🤖'},
  {id:'yt', label:'YouTube', icon:'▶️'},
];
const navSchool = [
  {id:'dashboard', label:'Dashboard', icon:'🏠'},
  {id:'goals', label:'Daily Goals', icon:'🔥'},
  {id:'timetable', label:'Timetable', icon:'🗓️'},
  {id:'assignments', label:'Homework', icon:'📚'},
  {id:'tests', label:'Tests & Exams', icon:'📝'},
  {id:'papers', label:'Notes & Worksheets', icon:'📒'},
  {id:'selfroutine', label:'Study Routine', icon:'⏱️'},
  {id:'todo', label:'To-do', icon:'✅'},
  {id:'done', label:'Done', icon:'☑️'},
  {id:'attendance', label:'Attendance', icon:'📊'},
  {id:'quiz', label:'Quiz Zone', icon:'🧠'},
  {id:'credentials', label:'Documents', icon:'🪪'},
  {id:'ai', label:'Doubt Book', icon:'💡'},
  {id:'yt', label:'YouTube', icon:'▶️'},
];
function buildNav(){
  const nav = document.getElementById('navlist');
  nav.innerHTML = (isSchool() ? navSchool : navMain).map(n=>`<li><button data-p="${n.id}" onclick="showPanel('${n.id}')"><span>${n.icon}</span>${n.label}</button></li>`).join('');
}
function showPanel(id){
  document.querySelectorAll('.panel').forEach(p=>p.classList.remove('active'));
  document.getElementById('panel-'+id).classList.add('active');
  document.querySelectorAll('.navlist button').forEach(b=>b.classList.toggle('active', b.dataset.p===id));
  if(window.innerWidth<=860) toggleSidebar(false);
  if(id==='goals') renderGoals();
  refreshDashboard();
}
function toggleSidebar(force){
  const sb=document.getElementById('sidebar'), ov=document.getElementById('overlay');
  const open = force!==undefined ? force : !sb.classList.contains('open');
  sb.classList.toggle('open', open); ov.classList.toggle('show', open);
}

/* ---------- generic single-file sections (Timetable, full Exam Routine upload) ---------- */
const plainFileSections = ['timetable','examroutine'];
function uploadFile(sectionId){
  const input = document.getElementById('file-'+sectionId);
  const f = input.files[0];
  if(!f){ alert('Choose a file first.'); return; }
  const reader = new FileReader();
  reader.onload = e => {
    const files = load('files_'+sectionId, []);
    files.unshift({name:f.name, data:e.target.result, date:new Date().toLocaleDateString()});
    save('files_'+sectionId, files);
    input.value='';
    renderFiles(sectionId);
    refreshDashboard();
  };
  reader.readAsDataURL(f);
}
function renderFiles(sectionId){
  const list = document.getElementById('list-'+sectionId);
  if(!list) return;
  const files = load('files_'+sectionId, []);
  list.innerHTML = files.length ? files.map((f,i)=>`<li><a href="${f.data}" download="${f.name}">${f.name}</a><span style="color:var(--muted);font-size:12.5px;">${f.date}</span><button class="del" onclick="delFile('${sectionId}',${i})">Remove</button></li>`).join('')
    : '<li class="empty" style="border:none;">No files yet — upload your first one above.</li>';
}
function delFile(sectionId,i){
  const files = load('files_'+sectionId, []);
  files.splice(i,1); save('files_'+sectionId, files); renderFiles(sectionId); refreshDashboard();
}
function renderAllFiles(){ plainFileSections.forEach(id=>renderFiles(id)); }

/* ---------- credentials + holidays ---------- */
const credentialSlotsCollege = ['ID Card','Sem 1 Marksheet','Sem 2 Marksheet','Sem 3 Marksheet','Sem 4 Marksheet','Sem 5 Marksheet','Sem 6 Marksheet','Sem 7 Marksheet','Sem 8 Marksheet','Academic Calendar'];
const credentialSlotsSchool = ['ID Card','Report Card – Term 1','Report Card – Term 2','Report Card – Final','Fee Receipt','Academic Calendar'];
let credentialSlots = credentialSlotsCollege;
function buildCredentialsPanel(){
  const wrap = document.getElementById('credentialsPanelWrap');
  wrap.innerHTML = `<h2 class="section-title">🪪 Credentials</h2><p class="section-desc">Keep every official document in one place — one slot each.</p>` +
    credentialSlots.map((label,i)=>`
      <div class="card">
        <div class="upload-row"><b style="flex:1;min-width:140px;">${label}</b><input type="file" id="cred-file-${i}"><button class="btn-mini" onclick="uploadCred(${i})">Upload</button></div>
        <div id="cred-view-${i}"></div>
      </div>`).join('') +
    `<div class="card">
      <b>Holidays (from Academic Calendar)</b>
      <p class="section-desc" style="margin:6px 0 12px;">Add each holiday so it appears on your dashboard on the day it falls.</p>
      <div class="upload-row">
        <input type="text" id="holName" placeholder="Holiday name" style="flex:1;min-width:120px;">
        <input type="date" id="holDate">
        <button class="btn-mini" onclick="addHoliday()">Add</button>
      </div>
      <ul class="file-list" id="holList"></ul>
    </div>`;
  credentialSlots.forEach((_,i)=>renderCred(i));
  renderHolidays();
}
function uploadCred(i){
  const input = document.getElementById('cred-file-'+i);
  const f = input.files[0]; if(!f){ alert('Choose a file first.'); return; }
  const reader = new FileReader();
  reader.onload = e => { save('cred_'+i, {name:f.name, data:e.target.result}); input.value=''; renderCred(i); refreshDashboard(); };
  reader.readAsDataURL(f);
}
function renderCred(i){
  const v = load('cred_'+i, null);
  document.getElementById('cred-view-'+i).innerHTML = v ? `<ul class="file-list"><li><a href="${v.data}" download="${v.name}">${v.name}</a><button class="del" onclick="delCred(${i})">Remove</button></li></ul>` : '<p class="empty">Not uploaded yet.</p>';
}
function delCred(i){ remove('cred_'+i); renderCred(i); refreshDashboard(); }
function addHoliday(){
  const name = document.getElementById('holName').value.trim();
  const date = document.getElementById('holDate').value;
  if(!name||!date){ alert('Enter holiday name and date.'); return; }
  const hs = load('holidays', []); hs.push({name,date}); save('holidays', hs);
  document.getElementById('holName').value=''; document.getElementById('holDate').value='';
  renderHolidays(); refreshDashboard();
}
function delHoliday(i){ const hs=load('holidays',[]); hs.splice(i,1); save('holidays',hs); renderHolidays(); refreshDashboard(); }
function renderHolidays(){
  const hs = load('holidays', []).sort((a,b)=>new Date(a.date)-new Date(b.date));
  document.getElementById('holList').innerHTML = hs.length ? hs.map((h,i)=>`<li><span>${h.name} — ${new Date(h.date).toDateString()}</span><button class="del" onclick="delHoliday(${i})">Remove</button></li>`).join('') : '<li class="empty" style="border:none;">No holidays added yet.</li>';
}

/* ---------- exam routine: log entries, auto-pull Sem 5 + your branch ---------- */
function saveMyBranch(){
  const v = document.getElementById('myBranchInput').value.trim();
  save('myBranch', v);
  renderExamRoutine();
  refreshDashboard();
}
function addExamEntry(){
  const subject = document.getElementById('erSubject').value.trim();
  const date = document.getElementById('erDate').value;
  const time = document.getElementById('erTime').value;
  const sem = document.getElementById('erSem').value.trim();
  const branch = document.getElementById('erBranch').value.trim();
  if(!subject||!date||!sem||!branch){ alert('Fill subject, date, semester and branch at least.'); return; }
  const list = load('examRoutine', []);
  list.push({id:uid(), subject, date, time, sem, branch});
  save('examRoutine', list);
  ['erSubject','erDate','erTime','erSem','erBranch'].forEach(id=>document.getElementById(id).value='');
  renderExamRoutine();
  refreshDashboard();
}
function delExamEntry(id){
  let list = load('examRoutine', []);
  list = list.filter(e=>e.id!==id);
  save('examRoutine', list);
  renderExamRoutine();
  refreshDashboard();
}
function getSem5Exams(){
  const myBranch = load('myBranch','').trim().toLowerCase();
  const all = load('examRoutine', []);
  return all.filter(e => String(e.sem).trim()==='5' && myBranch && e.branch.trim().toLowerCase()===myBranch)
             .sort((a,b)=>new Date(a.date)-new Date(b.date));
}
function renderExamRoutine(){
  document.getElementById('myBranchInput').value = load('myBranch','');
  const sem5 = getSem5Exams();
  const wrap = document.getElementById('sem5ExamWrap');
  wrap.innerHTML = sem5.length ? `<div class="card">` + sem5.map(e=>`
      <div class="file-list" style="margin-bottom:8px;">
        <li><span style="flex:1;"><b>${e.subject}</b></span><span>${new Date(e.date).toDateString()}</span><span>${e.time||'—'}</span></li>
      </div>`).join('') + `</div>`
    : `<div class="card"><p class="empty">Nothing here yet — set your branch above and add Sem 5 exams below, and they'll show up here automatically.</p></div>`;

  const all = load('examRoutine', []).slice().sort((a,b)=>new Date(a.date)-new Date(b.date));
  document.getElementById('allExamList').innerHTML = all.length ? all.map(e=>`
    <li><span style="flex:1;"><b>${e.subject}</b> — Sem ${e.sem}, ${e.branch}</span><span>${new Date(e.date).toDateString()}</span><span>${e.time||'—'}</span><button class="del" onclick="delExamEntry('${e.id}')">Remove</button></li>
  `).join('') : '<li class="empty" style="border:none;">No exam entries yet.</li>';
}

/* ---------- previous papers: per-subject files + repeated-question tracker ---------- */
function addPaperSubject(){
  const name = document.getElementById('paperSubjectInput').value.trim();
  if(!name){ alert('Enter a subject name.'); return; }
  const list = load('paperSubjects', []);
  list.push({id:uid(), name});
  save('paperSubjects', list);
  document.getElementById('paperSubjectInput').value='';
  renderPaperSubjects();
  refreshDashboard();
}
function delPaperSubject(id){
  if(!confirm('Remove this subject and everything under it?')) return;
  let list = load('paperSubjects', []);
  list = list.filter(s=>s.id!==id);
  save('paperSubjects', list);
  remove('papers_'+id);
  remove('pq_'+id);
  renderPaperSubjects();
  refreshDashboard();
}
function uploadPaper(id){
  const input = document.getElementById('paper-file-'+id);
  const f = input.files[0]; if(!f){ alert('Choose a file first.'); return; }
  const reader = new FileReader();
  reader.onload = e => {
    const files = load('papers_'+id, []);
    files.unshift({name:f.name, data:e.target.result, date:new Date().toLocaleDateString()});
    save('papers_'+id, files);
    renderPaperSubjects();
    refreshDashboard();
  };
  reader.readAsDataURL(f);
}
function delPaper(id,i){
  const files = load('papers_'+id, []);
  files.splice(i,1); save('papers_'+id, files); renderPaperSubjects(); refreshDashboard();
}
function addPQuestion(id){
  const input = document.getElementById('pq-input-'+id);
  const text = input.value.trim();
  if(!text) return;
  const list = load('pq_'+id, []);
  const existing = list.find(q=>q.text.trim().toLowerCase()===text.toLowerCase());
  if(existing) existing.count++;
  else list.push({text, count:1});
  save('pq_'+id, list);
  input.value='';
  renderPaperSubjects();
}
function delPQuestion(id,i){
  const list = load('pq_'+id, []);
  list.splice(i,1); save('pq_'+id, list); renderPaperSubjects();
}
function renderPaperSubjects(){
  const subjects = load('paperSubjects', []);
  const wrap = document.getElementById('paperSubjectsWrap');
  if(!subjects.length){ wrap.innerHTML = '<div class="card"><p class="empty">No subjects yet — add one above.</p></div>'; return; }
  wrap.innerHTML = subjects.map(s=>{
    const files = load('papers_'+s.id, []);
    const qs = load('pq_'+s.id, []).slice().sort((a,b)=>b.count-a.count);
    return `
    <div class="subject-block">
      <div class="subject-block-head"><b>${s.name}</b><button class="del" onclick="delPaperSubject('${s.id}')">Remove subject</button></div>
      <div class="upload-row">
        <input type="file" id="paper-file-${s.id}">
        <button class="btn-mini" onclick="uploadPaper('${s.id}')">${isSchool()?'Upload notes':'Upload paper'}</button>
      </div>
      <ul class="file-list">${files.length ? files.map((f,i)=>`<li><a href="${f.data}" download="${f.name}">${f.name}</a><span style="color:var(--muted);font-size:12.5px;">${f.date}</span><button class="del" onclick="delPaper('${s.id}',${i})">Remove</button></li>`).join('') : '<li class="empty" style="border:none;">No papers uploaded yet.</li>'}</ul>
      <div style="margin-top:14px;">
        <label style="font-size:13.5px;color:var(--muted);display:block;margin-bottom:8px;">${isSchool()?'Write down important questions your teacher mentions — ones you add again get a 🔥 so you know they matter.':"Log a question you've seen in a paper — questions that keep coming back get flagged as likely to repeat."}</label>
        <div class="upload-row">
          <input type="text" id="pq-input-${s.id}" placeholder="Type a question from a paper" style="flex:1;min-width:200px;">
          <button class="btn-mini" onclick="addPQuestion('${s.id}')">Add</button>
        </div>
        <ul class="file-list">${qs.length ? qs.map((q)=>{
          const i = load('pq_'+s.id, []).findIndex(x=>x.text===q.text);
          return `<li><span style="flex:1;">${q.text}</span><span class="q-freq ${q.count>=2?'hot':''}">${q.count>=2?'🔥 ':''}seen ${q.count}×</span><button class="del" onclick="delPQuestion('${s.id}',${i})">Remove</button></li>`;
        }).join('') : '<li class="empty" style="border:none;">No questions logged yet.</li>'}</ul>
      </div>
    </div>`;
  }).join('');
}

/* ---------- assignments: per-subject, per-assignment, deadline + to-do sync ---------- */
function addAssignSubject(){
  const name = document.getElementById('assignSubjectInput').value.trim();
  if(!name){ alert('Enter a subject name.'); return; }
  const list = load('assignSubjects', []);
  list.push({id:uid(), name});
  save('assignSubjects', list);
  document.getElementById('assignSubjectInput').value='';
  renderAssignSubjects();
  refreshDashboard();
}
function delAssignSubject(id){
  if(!confirm('Remove this subject and every assignment under it?')) return;
  const items = load('assign_'+id, []);
  if(items.length){
    let tasks = load('tasks', []);
    const taskIds = items.filter(a=>a.taskId).map(a=>a.taskId);
    tasks = tasks.filter(t=>!taskIds.includes(t.id));
    save('tasks', tasks);
  }
  let list = load('assignSubjects', []);
  list = list.filter(s=>s.id!==id);
  save('assignSubjects', list);
  remove('assign_'+id);
  renderAssignSubjects();
  renderTasks();
  refreshDashboard();
}
function addAssignment(subjId){
  const subj = load('assignSubjects', []).find(s=>s.id===subjId);
  const list = load('assign_'+subjId, []);
  const aid = uid(), tid = uid();
  const label = (isSchool()?'Homework ':'Assignment ')+(list.length+1);
  list.push({aid, label, file:null, answerFile:null, deadline:'', done:false, taskId:tid});
  save('assign_'+subjId, list);
  const tasks = load('tasks', []);
  tasks.push({id:tid, txt:`${subj?subj.name:'Assignment'}: ${label}`, done:false, ts:Date.now(), doneTs:null, type:'assignment', link:{subjectId:subjId, aid}});
  save('tasks', tasks);
  renderAssignSubjects();
  renderTasks();
  refreshDashboard();
}
function delAssignment(subjId, aid){
  let list = load('assign_'+subjId, []);
  const item = list.find(a=>a.aid===aid);
  if(item && item.taskId){
    let tasks = load('tasks', []);
    tasks = tasks.filter(t=>t.id!==item.taskId);
    save('tasks', tasks);
  }
  list = list.filter(a=>a.aid!==aid);
  save('assign_'+subjId, list);
  renderAssignSubjects();
  renderTasks();
  refreshDashboard();
}
function uploadAssignFile(subjId, aid){
  const input = document.getElementById(`assign-file-${subjId}-${aid}`);
  const f = input.files[0]; if(!f){ alert('Choose a file first.'); return; }
  const reader = new FileReader();
  reader.onload = e => {
    const list = load('assign_'+subjId, []);
    const item = list.find(a=>a.aid===aid);
    if(item) item.file = {name:f.name, data:e.target.result};
    save('assign_'+subjId, list);
    renderAssignSubjects();
    refreshDashboard();
  };
  reader.readAsDataURL(f);
}
function uploadAssignAnswer(subjId, aid){
  const input = document.getElementById(`assign-ans-${subjId}-${aid}`);
  const f = input.files[0]; if(!f){ alert('Choose a file first.'); return; }
  const reader = new FileReader();
  reader.onload = e => {
    const list = load('assign_'+subjId, []);
    const item = list.find(a=>a.aid===aid);
    if(item) item.answerFile = {name:f.name, data:e.target.result};
    save('assign_'+subjId, list);
    renderAssignSubjects();
    refreshDashboard();
  };
  reader.readAsDataURL(f);
}
function setAssignDeadline(subjId, aid, val){
  const list = load('assign_'+subjId, []);
  const item = list.find(a=>a.aid===aid);
  if(item) item.deadline = val;
  save('assign_'+subjId, list);
  renderAssignSubjects();
  refreshDashboard();
}
function toggleAssignDone(subjId, aid){
  const list = load('assign_'+subjId, []);
  const item = list.find(a=>a.aid===aid);
  if(!item) return;
  item.done = !item.done;
  save('assign_'+subjId, list);
  if(item.taskId){
    const tasks = load('tasks', []);
    const t = tasks.find(x=>x.id===item.taskId);
    if(t){ t.done = item.done; t.doneTs = item.done ? Date.now() : null; save('tasks', tasks); }
  }
  renderAssignSubjects();
  renderTasks();
  refreshDashboard();
}
function deadlineTag(item){
  if(item.done) return `<span class="deadline-tag ok">✅ Done</span>`;
  if(!item.deadline) return '';
  const days = Math.ceil((new Date(item.deadline) - new Date(new Date().toDateString())) / 86400000);
  if(days < 0) return `<span class="deadline-tag soon">Overdue</span>`;
  if(days <= 3) return `<span class="deadline-tag soon">Due ${days===0?'today':'in '+days+'d'}</span>`;
  return `<span class="deadline-tag ok">Due ${new Date(item.deadline).toDateString()}</span>`;
}
function renderAssignSubjects(){
  const subjects = load('assignSubjects', []);
  const wrap = document.getElementById('assignSubjectsWrap');
  if(!subjects.length){ wrap.innerHTML = '<div class="card"><p class="empty">No subjects yet — add one above.</p></div>'; return; }
  wrap.innerHTML = subjects.map(s=>{
    const items = load('assign_'+s.id, []);
    return `
    <div class="subject-block">
      <div class="subject-block-head"><b>${s.name}</b>
        <span>
          <button class="btn-mini" onclick="addAssignment('${s.id}')">Add ${isSchool()?'homework':'assignment'}</button>
          <button class="del" onclick="delAssignSubject('${s.id}')">Remove subject</button>
        </span>
      </div>
      ${items.length ? items.map(item=>`
        <div class="card">
          <div class="subject-block-head" style="margin-bottom:10px;">
            <b>${item.label}</b>
            ${deadlineTag(item)}
          </div>
          <div class="upload-row">
            <input type="file" id="assign-file-${s.id}-${item.aid}">
            <button class="btn-mini" onclick="uploadAssignFile('${s.id}','${item.aid}')">${isSchool()?'Upload homework sheet':'Upload question paper'}</button>
            ${item.file ? `<a href="${item.file.data}" download="${item.file.name}" style="font-size:13.5px;">${item.file.name}</a>` : ''}
          </div>
          <div class="upload-row">
            <input type="file" id="assign-ans-${s.id}-${item.aid}">
            <button class="btn-mini" onclick="uploadAssignAnswer('${s.id}','${item.aid}')">${isSchool()?'Upload solved copy':'Upload answer key'}</button>
            ${item.answerFile ? `<a href="${item.answerFile.data}" download="${item.answerFile.name}" style="font-size:13.5px;">${item.answerFile.name}</a>` : ''}
          </div>
          <div class="upload-row">
            <label style="font-size:13.5px;color:var(--muted);">Deadline</label>
            <input type="date" value="${item.deadline||''}" onchange="setAssignDeadline('${s.id}','${item.aid}', this.value)">
            <label style="font-size:13.5px;color:var(--muted);display:flex;align-items:center;gap:6px;"><input type="checkbox" class="chk" ${item.done?'checked':''} onchange="toggleAssignDone('${s.id}','${item.aid}')">Mark done</label>
            <button class="del" onclick="delAssignment('${s.id}','${item.aid}')">Remove</button>
          </div>
        </div>
      `).join('') : '<p class="empty">Nothing here yet — use the Add button above.</p>'}
    </div>`;
  }).join('');
}

/* ---------- to-do / done (assignments sync automatically via link) ---------- */
function addTodo(){
  const inp = document.getElementById('todoInput');
  const txt = inp.value.trim();
  if(!txt) return;
  const tasks = load('tasks', []);
  tasks.push({id:uid(), txt, done:false, ts:Date.now(), doneTs:null, type:'manual', link:null});
  save('tasks', tasks); inp.value=''; renderTasks(); refreshDashboard();
}
function toggleTask(i){
  const tasks = load('tasks', []);
  const t = tasks[i]; if(!t) return;
  t.done = !t.done; t.doneTs = t.done ? Date.now() : null;
  save('tasks', tasks);
  if(t.link){
    const list = load('assign_'+t.link.subjectId, []);
    const item = list.find(a=>a.aid===t.link.aid);
    if(item){ item.done = t.done; save('assign_'+t.link.subjectId, list); }
  }
  renderTasks(); refreshDashboard();
  if(document.getElementById('panel-assignments').classList.contains('active')) renderAssignSubjects();
}
function delTask(i){
  const tasks = load('tasks', []);
  const t = tasks[i];
  if(t && t.link){
    const list = load('assign_'+t.link.subjectId, []);
    const item = list.find(a=>a.aid===t.link.aid);
    if(item) item.taskId = null;
    save('assign_'+t.link.subjectId, list);
  }
  tasks.splice(i,1); save('tasks',tasks); renderTasks(); refreshDashboard();
}
function renderTasks(){
  const tasks = load('tasks', []);
  const todo = document.getElementById('todoList'), done = document.getElementById('doneList');
  const t = tasks.map((task,i)=>({task,i})).filter(x=>!x.task.done);
  const d = tasks.map((task,i)=>({task,i})).filter(x=>x.task.done);
  todo.innerHTML = t.length ? t.map(x=>`<li><input type="checkbox" class="chk" onchange="toggleTask(${x.i})"><span>${x.task.txt}</span><button class="tag-btn" onclick="delTask(${x.i})">Remove</button></li>`).join('') : '<li class="empty" style="border:none;">Nothing pending — add a task above.</li>';
  done.innerHTML = d.length ? d.map(x=>`<li class="done"><input type="checkbox" class="chk" checked onchange="toggleTask(${x.i})"><span>${x.task.txt}</span><button class="tag-btn" onclick="delTask(${x.i})">Remove</button></li>`).join('') : '<li class="empty" style="border:none;">Nothing completed yet.</li>';
}

/* ---------- attendance: full-term date table ---------- */
function dateRange(start,end){
  const dates=[]; let d=new Date(start); const e=new Date(end);
  while(d<=e){ dates.push(d.toISOString().slice(0,10)); d.setDate(d.getDate()+1); }
  return dates;
}
function genAttendance(){
  const start = document.getElementById('attStart').value;
  const end = document.getElementById('attEnd').value;
  const subjText = document.getElementById('attSubjects').value.trim();
  if(!start||!end||!subjText){ alert('Fill start date, end date and subjects.'); return; }
  const subjects = subjText.split(',').map(s=>s.trim()).filter(Boolean);
  if(!subjects.length){ alert('Enter at least one subject.'); return; }
  if(new Date(end) < new Date(start)){ alert('End date must be after the start date.'); return; }
  const newConfig = {start,end,subjects};
  const oldConfig = load('attConfig', null);
  save('attConfig', newConfig);
  if(!oldConfig || oldConfig.start!==start || oldConfig.end!==end || JSON.stringify(oldConfig.subjects)!==JSON.stringify(subjects)){
    save('attData', {});
  }
  renderAttTable();
}
function cycleAtt(key){
  const data = load('attData', {});
  const cur = data[key];
  if(cur===undefined) data[key]='1'; else if(cur==='1') data[key]='0'; else delete data[key];
  save('attData', data);
  renderAttTable();
  refreshDashboard();
}
function renderAttTable(){
  const cfg = load('attConfig', null);
  const wrap = document.getElementById('attTableWrap');
  if(!cfg){ wrap.innerHTML=''; document.getElementById('attSummary').innerHTML=''; return; }
  const dates = dateRange(cfg.start, cfg.end);
  const data = load('attData', {});
  let html = '<div style="overflow-x:auto;"><table class="att-table"><thead><tr><th>Date</th>' + cfg.subjects.map(s=>`<th>${s}</th>`).join('') + '</tr></thead><tbody>';
  dates.forEach(dt=>{
    html += `<tr><td>${new Date(dt).toLocaleDateString('en-GB',{day:'2-digit',month:'short'})}</td>`;
    cfg.subjects.forEach(s=>{
      const key = dt+'|'+s;
      const v = data[key];
      const cls = v==='1' ? 'present' : v==='0' ? 'absent' : '';
      const label = v==='1' ? 'P' : v==='0' ? 'A' : '–';
      html += `<td><button class="att-cell ${cls}" onclick="cycleAtt('${key}')">${label}</button></td>`;
    });
    html += '</tr>';
  });
  html += '</tbody></table></div>';
  wrap.innerHTML = html;
  renderAttSummary(cfg, data);
}
function renderAttSummary(cfg, data){
  document.getElementById('attSummary').innerHTML = cfg.subjects.map(s=>{
    let p=0,t=0;
    Object.keys(data).forEach(k=>{ if(k.endsWith('|'+s)){ t++; if(data[k]==='1') p++; } });
    const pct = t ? Math.round((p/t)*100) : 0;
    return `<div class="card subject-card"><div><b>${s}</b><div style="font-size:13px;color:var(--muted);">${p} present / ${t} marked</div></div><div class="pct" style="color:${t&&pct<75?'var(--red)':'var(--green)'};">${t?pct+'%':'—'}</div></div>`;
  }).join('');
}
function initAttendanceForm(){
  const cfg = load('attConfig', null);
  if(cfg){
    document.getElementById('attStart').value=cfg.start;
    document.getElementById('attEnd').value=cfg.end;
    document.getElementById('attSubjects').value=cfg.subjects.join(', ');
  }
  renderAttTable();
}

/* ---------- self routine: auto-generated weekly timetable, edit any slot ---------- */
const SELF_DAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const SELF_SLOTS = ['6–8 AM','8–10 AM','10 AM–12 PM','12–2 PM','2–4 PM','4–6 PM','6–8 PM','8–10 PM'];
let selfRoutineEditMode = false;
function autoGenerateRoutine(){
  if(isSchool()) return autoGenerateSchoolRoutine();
  const cells = {};
  SELF_DAYS.forEach((d,di)=>{
    SELF_SLOTS.forEach((s,si)=>{
      let label;
      if(si===3){ label='Lunch break'; }
      else if(si===0){ label='Revision'; }
      else if((di+si)%5===1){ label='DSA Practice'; }
      else if((di+si)%5===3){ label='Web Dev Practice'; }
      else if(si===SELF_SLOTS.length-1){ label = di>=5 ? 'Free time' : 'Self-study'; }
      else { label = di>=5 ? 'Free time' : 'Class'; }
      cells[d+'|'+s] = label;
    });
  });
  save('selfRoutine', {cells});
  renderSelfRoutine();
}
function toggleRoutineEdit(){
  selfRoutineEditMode = !selfRoutineEditMode;
  document.getElementById('editRoutineBtn').textContent = selfRoutineEditMode ? 'Done editing' : 'Edit slots';
  renderSelfRoutine();
}
function updateRoutineCell(day, slot, val){
  const data = load('selfRoutine', {cells:{}});
  data.cells[day+'|'+slot] = val;
  save('selfRoutine', data);
}
function renderSelfRoutine(){
  const data = load('selfRoutine', null);
  const cells = data ? data.cells : {};
  let html = '<thead><tr><th>Day</th>' + SELF_SLOTS.map(s=>`<th>${s}</th>`).join('') + '</tr></thead><tbody>';
  SELF_DAYS.forEach(d=>{
    html += `<tr><th style="background:var(--slate);">${d}</th>`;
    SELF_SLOTS.forEach(s=>{
      const val = cells[d+'|'+s] || '';
      if(selfRoutineEditMode){
        html += `<td class="routine-cell"><input type="text" value="${val}" onchange="updateRoutineCell('${d}','${s}', this.value)"></td>`;
      } else {
        html += `<td class="routine-cell">${val || '—'}</td>`;
      }
    });
    html += '</tr>';
  });
  html += '</tbody>';
  document.getElementById('selfRoutineTable').innerHTML = html;
}

/* ---------- AI doubt notes ---------- */
function saveDoubt(){
  const box = document.getElementById('doubtBox');
  const txt = box.value.trim(); if(!txt) return;
  const notes = load('doubts', []);
  notes.unshift({txt, ts:new Date().toLocaleString()});
  save('doubts', notes); box.value=''; renderDoubts();
}
function delDoubt(i){ const notes=load('doubts',[]); notes.splice(i,1); save('doubts',notes); renderDoubts(); }
function renderDoubts(){
  const notes = load('doubts', []);
  document.getElementById('doubtList').innerHTML = notes.length ? notes.map((n,i)=>`<li><span style="flex:1;">${n.txt}</span><button class="del" onclick="delDoubt(${i})">Remove</button></li>`).join('') : '';
}

/* ---------- YouTube ---------- */
function extractId(url){
  url = url.trim();
  const m = url.match(/(?:v=|youtu\.be\/|embed\/)([A-Za-z0-9_-]{11})/);
  if(m) return m[1];
  if(/^[A-Za-z0-9_-]{11}$/.test(url)) return url;
  return null;
}
function loadYt(){
  const val = document.getElementById('ytInput').value;
  const id = extractId(val);
  if(!id){ alert('Enter a valid YouTube link or ID.'); return; }
  document.getElementById('ytFrame').src = 'https://www.youtube.com/embed/'+id;
  document.getElementById('ytEmbedWrap').style.display='block';
  const hist = load('ythistory', []);
  hist.unshift({id, ts:new Date().toLocaleString()});
  save('ythistory', hist.slice(0,24));
  renderYtHistory();
  document.getElementById('ytInput').value='';
}
function playFromHistory(id){
  document.getElementById('ytFrame').src = 'https://www.youtube.com/embed/'+id;
  document.getElementById('ytEmbedWrap').style.display='block';
  window.scrollTo({top:0,behavior:'smooth'});
}
function renderYtHistory(){
  const hist = load('ythistory', []);
  document.getElementById('ytHistory').innerHTML = hist.length ? hist.map(h=>`<div class="hist-item" onclick="playFromHistory('${h.id}')">📺 ${h.id}<small>${h.ts}</small></div>`).join('') : '<p class="empty">Watched videos will appear here.</p>';
}

/* ---------- placement prep (preset company question sets) ---------- */
const placementSets = {
  TCS: [
    {q:'A train 120 m long crosses a pole in 6 seconds. What is its speed?', opts:['72 km/h','60 km/h','48 km/h','80 km/h'], correct:0},
    {q:'Find the next number: 2, 6, 12, 20, 30, ?', opts:['42','40','36','44'], correct:0},
    {q:'A can finish a job in 10 days, B in 15 days. Working together, how many days will it take?', opts:['6','5','8','9'], correct:0},
    {q:'What is 15% of 240?', opts:['36','32','40','30'], correct:0},
  ],
  Wipro: [
    {q:'If the cost price is ₹80 and selling price is ₹100, what is the profit percentage?', opts:['25%','20%','15%','30%'], correct:0},
    {q:'Find the odd one out: 3, 5, 7, 9, 11', opts:['9','5','7','11'], correct:0},
    {q:'A sum doubles itself in 8 years at simple interest. Find the rate of interest.', opts:['12.5%','10%','8%','15%'], correct:0},
    {q:'Complete the series: A, C, F, J, ?', opts:['O','N','P','M'], correct:0},
  ],
  Accenture: [
    {q:'A car covers 180 km in 3 hours. What is its average speed?', opts:['60 km/h','50 km/h','70 km/h','65 km/h'], correct:0},
    {q:'If 5 workers can build a wall in 20 days, how many days will 10 workers take?', opts:['10','15','8','12'], correct:0},
    {q:'What comes next: 1, 4, 9, 16, 25, ?', opts:['36','30','32','40'], correct:0},
    {q:'A shop offers a 20% discount on ₹500. What is the final price?', opts:['₹400','₹450','₹380','₹420'], correct:0},
  ],
  Cognizant: [
    {q:'Two numbers are in the ratio 3:4 and their sum is 63. Find the larger number.', opts:['36','35','27','30'], correct:0},
    {q:'A clock shows 3:15. What is the angle between the hour and minute hands?', opts:['7.5°','15°','0°','30°'], correct:0},
    {q:'Find the missing number: 5, 10, 20, 40, ?', opts:['80','60','70','90'], correct:0},
    {q:'If a shirt costs ₹600 after a 25% discount, what was its original price?', opts:['₹800','₹750','₹720','₹850'], correct:0},
  ],
  Infosys: [
    {q:'A pipe fills a tank in 6 hours, another empties it in 10 hours. If both are open, how long to fill the tank?', opts:['15 hours','12 hours','10 hours','18 hours'], correct:0},
    {q:'Find the next term: 1, 1, 2, 3, 5, 8, ?', opts:['13','12','11','14'], correct:0},
    {q:'The average of 5 numbers is 20. If one number is removed, the average becomes 18. What was the removed number?', opts:['28','25','30','22'], correct:0},
    {q:'Convert 0.75 into a fraction in lowest terms.', opts:['3/4','7/5','4/3','5/7'], correct:0},
  ],
};
let selectedCompany = 'TCS';
function buildPlacementTabs(){
  document.getElementById('companyTabs').innerHTML = Object.keys(placementSets).map(c=>`<button class="tab-btn ${c===selectedCompany?'active':''}" onclick="selectCompany('${c}')">${c}</button>`).join('');
}
function selectCompany(c){
  selectedCompany = c;
  buildPlacementTabs();
  document.getElementById('placeArea').style.display='none';
  document.getElementById('placeQuestions').innerHTML='';
  document.getElementById('placeResult').innerHTML='';
  document.getElementById('placeSubmitBtn').style.display='none';
}
function startPlacement(){
  startQuiz(placementSets[selectedCompany], 'place');
  document.getElementById('placeSubmitBtn').style.display='inline-block';
}

/* ---------- shared timed-quiz engine (used by Placement Prep) ---------- */
let quizQuestions = [], quizAnswers = [], quizTimer = null, quizSeconds = 0;
function startQuiz(questions, prefix){
  quizQuestions = questions.map(item=>{
    const idx = item.opts.map((_,i)=>i);
    for(let i=idx.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [idx[i],idx[j]]=[idx[j],idx[i]]; }
    return {q:item.q, opts:idx.map(i=>item.opts[i]), correct:idx.indexOf(item.correct)};
  });
  quizAnswers = new Array(questions.length).fill(null);
  quizSeconds = 0;
  clearInterval(quizTimer);
  quizTimer = setInterval(()=>{ quizSeconds++; updateTimerDisplay(prefix); }, 1000);
  updateTimerDisplay(prefix);
  renderQuizQuestions(prefix);
  document.getElementById(prefix+'Result').innerHTML='';
  document.getElementById(prefix+'Area').style.display='block';
}
function updateTimerDisplay(prefix){
  const m = String(Math.floor(quizSeconds/60)).padStart(2,'0');
  const s = String(quizSeconds%60).padStart(2,'0');
  document.getElementById(prefix+'Timer').textContent = m+':'+s;
}
function renderQuizQuestions(prefix){
  document.getElementById(prefix+'Questions').innerHTML = quizQuestions.map((item,i)=>`
    <div class="card">
      <b>${i+1}. ${item.q}</b>
      <div style="margin-top:10px;display:flex;flex-direction:column;gap:8px;">
        ${item.opts.map((o,j)=>`<label style="display:flex;gap:8px;align-items:center;font-size:14.5px;"><input type="radio" name="${prefix}q${i}" value="${j}" onchange="setAnswer(${i},${j})">${o}</label>`).join('')}
      </div>
    </div>`).join('');
}
function setAnswer(i,j){ quizAnswers[i]=j; }
function submitQuiz(prefix){
  clearInterval(quizTimer);
  let score = 0;
  quizQuestions.forEach((item,i)=>{ if(quizAnswers[i]===item.correct) score++; });
  const m = String(Math.floor(quizSeconds/60)).padStart(2,'0');
  const s = String(quizSeconds%60).padStart(2,'0');
  const review = quizQuestions.map((item,i)=>`<li>${quizAnswers[i]===item.correct?'✅':'❌'} <span style="flex:1;">${item.q} — <b>${item.opts[item.correct]}</b></span></li>`).join('');
  document.getElementById(prefix+'Result').innerHTML = `<div class="card"><b>Score: ${score} / ${quizQuestions.length}</b><div style="color:var(--muted);font-size:13.5px;margin:4px 0 12px;">Time taken: ${m}:${s}</div><ul class="file-list">${review}</ul></div>`;
}

/* ---------- dashboard ---------- */
const QUOTES = [
  "Small steps daily beat big leaps rarely taken.",
  "You don't need to feel ready. You just need to begin.",
  "Discipline is choosing between what you want now and what you want most.",
  "Every page you read today is a page you won't cram tomorrow.",
  "Progress, not perfection.",
  "The exam doesn't test what you know — it tests what you practiced.",
  "One focused hour beats four distracted ones."
];
function refreshDashboard(){
  const tasks = load('tasks', []);
  document.getElementById('statTasks').textContent = tasks.filter(t=>!t.done).length;
  const weekAgo = Date.now() - 7*24*60*60*1000;
  document.getElementById('statDone').textContent = tasks.filter(t=>t.done && t.doneTs && t.doneTs>weekAgo).length;

  let totalFiles = plainFileSections.reduce((n,id)=> n + load('files_'+id, []).length, 0);
  totalFiles += credentialSlots.filter((_,i)=>load('cred_'+i,null)).length;
  load('paperSubjects', []).forEach(s=>{ totalFiles += load('papers_'+s.id, []).length; });
  load('assignSubjects', []).forEach(s=>{
    load('assign_'+s.id, []).forEach(a=>{ if(a.file) totalFiles++; if(a.answerFile) totalFiles++; });
  });
  document.getElementById('statFiles').textContent = isSchool() ? streakInfo().cur : totalFiles;

  const attData = load('attData', {});
  let AP=0, AT=0;
  Object.values(attData).forEach(v=>{ AT++; if(v==='1') AP++; });
  document.getElementById('statAtt').textContent = AT ? Math.round((AP/AT)*100)+'%' : '—';

  const sem5 = (isSchool() ? getSchoolTests() : getSem5Exams()).filter(e=>new Date(e.date) >= new Date(new Date().toDateString()));
  const alertBox = document.getElementById('examAlert');
  const nextCard = document.getElementById('nextExamCard');
  if(sem5.length){
    const days = Math.ceil((new Date(sem5[0].date) - new Date(new Date().toDateString())) / 86400000);
    nextCard.innerHTML = `<b>${sem5[0].subject}</b> — ${new Date(sem5[0].date).toDateString()} (${days===0?'today':days+' day'+(days>1?'s':'')+' away'})`;
    if(days<=3){
      alertBox.style.display='block';
      alertBox.textContent = days===0 ? `⚠️ ${sem5[0].subject} is TODAY. Good luck!` : `⚠️ ${sem5[0].subject} is in ${days} day${days>1?'s':''} — time to revise.`;
    } else { alertBox.style.display='none'; }
  } else {
    nextCard.textContent = isSchool() ? 'No tests added yet — add them in Tests & Exams.' : 'No exams added yet — set your branch and add Sem 5 exams in Exam Routine.';
    alertBox.style.display='none';
  }

  let nearestAssign = null;
  load('assignSubjects', []).forEach(s=>{
    load('assign_'+s.id, []).forEach(a=>{
      if(a.done || !a.deadline) return;
      const days = Math.ceil((new Date(a.deadline) - new Date(new Date().toDateString())) / 86400000);
      if(days<=3 && (!nearestAssign || days<nearestAssign.days)) nearestAssign = {label:`${s.name}: ${a.label}`, days};
    });
  });
  const assignAlert = document.getElementById('assignAlert');
  if(nearestAssign){
    assignAlert.style.display='block';
    assignAlert.textContent = nearestAssign.days<0 ? `📁 ${nearestAssign.label} is overdue.` : nearestAssign.days===0 ? `📁 ${nearestAssign.label} is due today.` : `📁 ${nearestAssign.label} is due in ${nearestAssign.days} day${nearestAssign.days>1?'s':''}.`;
  } else { assignAlert.style.display='none'; }

  const todayStr = localDate();
  const hol = load('holidays', []).find(h=>h.date===todayStr);
  const holAlert = document.getElementById('holidayAlert');
  if(hol){ holAlert.style.display='block'; holAlert.textContent = `🎉 Today is a holiday: ${hol.name}`; }
  else { holAlert.style.display='none'; }
}

/* ================= school-student features ================= */

/* school study routine */
function autoGenerateSchoolRoutine(){
  const weekday = ['Get ready','School','School','School','Rest & snack','Homework','Play / Hobby','Revision & dinner'];
  const sat     = ['Wake up & exercise','Homework catch-up','Hobby','Lunch','Rest','Revision','Play / Friends','Dinner & reading'];
  const sun     = ['Wake up & exercise','Family time','Hobby','Lunch','Rest','Weekly revision','Plan the week','Dinner & reading'];
  const cells = {};
  SELF_DAYS.forEach((d,di)=>{
    const row = di < 5 ? weekday : di === 5 ? sat : sun;
    SELF_SLOTS.forEach((sl,si)=>{ cells[d+'|'+sl] = row[si]; });
  });
  save('selfRoutine', {cells});
  renderSelfRoutine();
}

/* tests & exams */
function getSchoolTests(){ return load('schoolTests', []).slice().sort((a,b)=>new Date(a.date)-new Date(b.date)); }
function addSchoolTest(){
  const subject = $('stSubject').value.trim(), date = $('stDate').value, topic = $('stTopic').value.trim();
  if(!subject || !date){ alert('Add at least the subject and the date.'); return; }
  const list = load('schoolTests', []);
  list.push({id:uid(), subject, date, topic});
  save('schoolTests', list);
  ['stSubject','stDate','stTopic'].forEach(id => $(id).value = '');
  renderSchoolTests(); refreshDashboard();
}
function delSchoolTest(id){
  save('schoolTests', load('schoolTests', []).filter(t=>t.id!==id));
  renderSchoolTests(); refreshDashboard();
}
function renderSchoolTests(){
  const list = getSchoolTests();
  const today = new Date(new Date().toDateString());
  $('schoolTestList').innerHTML = list.length ? list.map(t=>{
    const days = Math.ceil((new Date(t.date) - today) / 86400000);
    const tag = days < 0 ? '<span class="deadline-tag ok">Over</span>'
              : days <= 3 ? `<span class="deadline-tag soon">${days===0?'Today':'in '+days+'d'}</span>`
              : `<span class="deadline-tag ok">in ${days}d</span>`;
    return `<li><span style="flex:1;"><b>${esc(t.subject)}</b>${t.topic?' — '+esc(t.topic):''}</span><span>${new Date(t.date).toDateString()}</span>${tag}<button class="del" onclick="delSchoolTest('${t.id}')">Remove</button></li>`;
  }).join('') : '<li class="empty" style="border:none;">No tests added yet.</li>';
}

/* daily goals + streak */
const dayComplete = arr => !!arr && arr.length > 0 && arr.every(g=>g.done);
function todayGoals(){ return load('goalsDays', {})[localDate()] || []; }
function saveTodayGoals(arr){ const all = load('goalsDays', {}); all[localDate()] = arr; save('goalsDays', all); }
function addGoal(){
  const inp = $('goalInput'); const txt = inp.value.trim(); if(!txt) return;
  saveTodayGoals(todayGoals().concat([{txt, done:false}]));
  inp.value = ''; renderGoals(); refreshDashboard();
}
function toggleGoal(i){ const g = todayGoals().slice(); g[i] = {...g[i], done:!g[i].done}; saveTodayGoals(g); renderGoals(); refreshDashboard(); }
function delGoal(i){ const g = todayGoals().slice(); g.splice(i,1); saveTodayGoals(g); renderGoals(); refreshDashboard(); }
function streakInfo(){
  const all = load('goalsDays', {});
  const d = new Date(); let cur = 0;
  if(!dayComplete(all[localDate(d)])) d.setDate(d.getDate()-1);          // today still in progress doesn't break the streak
  while(dayComplete(all[localDate(d)])){ cur++; d.setDate(d.getDate()-1); }
  let best = 0, run = 0, prev = null;
  Object.keys(all).filter(k=>dayComplete(all[k])).sort().forEach(k=>{
    const t = new Date(k+'T00:00:00');
    run = (prev && Math.round((t-prev)/86400000) === 1) ? run+1 : 1;
    best = Math.max(best, run); prev = t;
  });
  return {cur, best};
}
function renderGoals(){
  const goals = todayGoals();
  $('goalList').innerHTML = goals.length ? goals.map((g,i)=>`<li class="${g.done?'done':''}"><input type="checkbox" class="chk" ${g.done?'checked':''} onchange="toggleGoal(${i})"><span>${esc(g.txt)}</span><button class="tag-btn" onclick="delGoal(${i})">Remove</button></li>`).join('')
    : '<li class="empty" style="border:none;">No goals for today yet — add your first one!</li>';
  const {cur, best} = streakInfo();
  $('goalStreak').textContent = cur; $('goalBest').textContent = best;
  $('goalToday').textContent = goals.filter(g=>g.done).length + '/' + goals.length;
  const all = load('goalsDays', {}); let dots = '';
  for(let k=6;k>=0;k--){
    const d = new Date(); d.setDate(d.getDate()-k);
    const arr = all[localDate(d)];
    const cls = dayComplete(arr) ? 'full' : (arr && arr.length ? 'part' : '');
    dots += `<div class="week-dot ${cls}"><div class="dot">${cls==='full'?'✅':cls==='part'?'🟠':'·'}</div>${d.toLocaleDateString('en-GB',{weekday:'short'})}</div>`;
  }
  $('weekDots').innerHTML = dots;
}

/* quiz zone: subject quizzes matched to the student's class band */
const schoolQuiz = {
  Maths: {
    '1–5': [
      {q:'What is 7 × 8?', opts:['56','54','48','63'], correct:0},
      {q:'What is 100 − 37?', opts:['63','73','67','57'], correct:0},
      {q:'Which shape has 4 equal sides and 4 right angles?', opts:['Square','Triangle','Circle','Rectangle (not square)'], correct:0},
    ],
    '6–8': [
      {q:'What is the value of 3² + 4²?', opts:['25','14','49','7'], correct:0},
      {q:'Simplify: 2/3 + 1/6', opts:['5/6','3/9','1/2','3/4'], correct:0},
      {q:'What is the perimeter of a rectangle 8 cm long and 5 cm wide?', opts:['26 cm','40 cm','13 cm','18 cm'], correct:0},
    ],
    '9–12': [
      {q:'Solve: 2x + 6 = 14', opts:['x = 4','x = 10','x = 3','x = 7'], correct:0},
      {q:'What is the value of sin 30°?', opts:['1/2','√3/2','1','0'], correct:0},
      {q:'What is the sum of the first 10 natural numbers?', opts:['55','45','50','100'], correct:0},
    ],
  },
  Science: {
    '1–5': [
      {q:'Which part of a plant makes its food?', opts:['Leaves','Roots','Flower','Stem'], correct:0},
      {q:'On which planet do we live?', opts:['Earth','Mars','Venus','Jupiter'], correct:0},
      {q:'When water freezes, it turns into…', opts:['Ice','Steam','Smoke','Sand'], correct:0},
    ],
    '6–8': [
      {q:'Which gas do plants take in for photosynthesis?', opts:['Carbon dioxide','Oxygen','Nitrogen','Hydrogen'], correct:0},
      {q:'Which organ pumps blood around the body?', opts:['Heart','Lungs','Liver','Kidney'], correct:0},
      {q:'What is the SI unit of force?', opts:['Newton','Joule','Watt','Pascal'], correct:0},
    ],
    '9–12': [
      {q:'What is the chemical formula of water?', opts:['H₂O','CO₂','O₂','NaCl'], correct:0},
      {q:'Which organelle is called the powerhouse of the cell?', opts:['Mitochondria','Nucleus','Ribosome','Golgi body'], correct:0},
      {q:'What is the SI unit of electric current?', opts:['Ampere','Volt','Ohm','Coulomb'], correct:0},
    ],
  },
  English: {
    '1–5': [
      {q:'Choose the correct word: She ___ to school every day.', opts:['goes','go','going','gone'], correct:0},
      {q:'What is the opposite of "hot"?', opts:['Cold','Warm','Big','Soft'], correct:0},
      {q:'What is the plural of "child"?', opts:['Children','Childs','Childes','Childrens'], correct:0},
    ],
    '6–8': [
      {q:'Which of these is a noun?', opts:['Happiness','Quickly','Run','Beautiful'], correct:0},
      {q:'What is the past tense of "run"?', opts:['Ran','Runned','Running','Runs'], correct:0},
      {q:'A word that describes a verb is called a(n)…', opts:['Adverb','Adjective','Noun','Pronoun'], correct:0},
    ],
    '9–12': [
      {q:'Choose the correct sentence.', opts:['Neither of the boys is here.','Neither of the boys are here.','Neither of the boys were here.','Neither of the boys be here.'], correct:0},
      {q:'A comparison that uses "like" or "as" is called a…', opts:['Simile','Metaphor','Hyperbole','Irony'], correct:0},
      {q:'Which word is closest in meaning to "benevolent"?', opts:['Kind','Angry','Lazy','Clever'], correct:0},
    ],
  },
  GK: {
    '1–5': [
      {q:'How many days are there in a week?', opts:['7','5','6','8'], correct:0},
      {q:'What is the national animal of India?', opts:['Tiger','Lion','Elephant','Peacock'], correct:0},
      {q:'What is the capital of India?', opts:['New Delhi','Mumbai','Kolkata','Chennai'], correct:0},
    ],
    '6–8': [
      {q:'Who wrote the Indian national anthem?', opts:['Rabindranath Tagore','Bankim Chandra Chatterjee','Sarojini Naidu','Mahatma Gandhi'], correct:0},
      {q:'Which is the largest planet in our solar system?', opts:['Jupiter','Saturn','Earth','Neptune'], correct:0},
      {q:'Which is the largest ocean?', opts:['Pacific Ocean','Atlantic Ocean','Indian Ocean','Arctic Ocean'], correct:0},
    ],
    '9–12': [
      {q:'Who is known as the Father of the Indian Constitution?', opts:['B. R. Ambedkar','Jawaharlal Nehru','Sardar Patel','Rajendra Prasad'], correct:0},
      {q:'In which year did India become independent?', opts:['1947','1950','1942','1935'], correct:0},
      {q:'What is the currency of Japan?', opts:['Yen','Won','Yuan','Ringgit'], correct:0},
    ],
  },
};
let selectedQuizSubject = 'Maths';
const gradeBand = g => g <= 5 ? '1–5' : g <= 8 ? '6–8' : '9–12';
function buildQuizTabs(){
  $('quizTabs').innerHTML = Object.keys(schoolQuiz).map(sub=>`<button class="tab-btn ${sub===selectedQuizSubject?'active':''}" onclick="selectQuizSubject('${sub}')">${sub}</button>`).join('');
  $('quizDesc').textContent = `Quick practice quizzes for Class ${currentUser.grade}. Pick a subject and see how many you get right!`;
}
function selectQuizSubject(sub){
  selectedQuizSubject = sub; buildQuizTabs();
  clearInterval(quizTimer);
  $('sqArea').style.display = 'none'; $('sqQuestions').innerHTML = ''; $('sqResult').innerHTML = ''; $('sqSubmitBtn').style.display = 'none';
}
function startSchoolQuiz(){
  startQuiz(schoolQuiz[selectedQuizSubject][gradeBand(currentUser.grade)], 'sq');
  $('sqSubmitBtn').style.display = 'inline-block';
}

/* wording / visibility that differs between school and college accounts */
const SCHOOL_TITLES = {
  credentials: ['🪪 Documents', 'Keep your ID card, report cards and other papers safe in one place.'],
  timetable:   ['🗓️ Class Timetable', 'Upload a photo or PDF of your class timetable.'],
  papers:      ['📒 Notes & Worksheets', 'Add a subject, then upload notes or worksheets and keep a list of important questions.'],
  assignments: ['📚 Homework', 'Add a subject, then add each homework with a last date. Tick it off and your to-do list updates too.'],
  selfroutine: ['⏱️ Study Routine', 'A simple daily plan for school, homework, play and revision — you can change any slot.'],
  ai:          ['💡 Doubt Book', 'Write down anything you did not understand, then ask your teacher or a parent. Cross it out once you get it!'],
};
function applyAccountType(){
  const school = isSchool();
  $('userChip').textContent = school ? `Class ${currentUser.grade} · School student` : 'College student';
  if(!school) return;
  Object.entries(SCHOOL_TITLES).forEach(([id,[title,desc]])=>{
    const t = document.querySelector('#panel-'+id+' .section-title'), d = document.querySelector('#panel-'+id+' .section-desc');
    if(t) t.textContent = title; if(d) d.textContent = desc;
  });
  $('lblFiles').textContent = 'Day streak 🔥';
  $('nextExamTitle').textContent = 'Next test';
  $('aiTiles').style.display = 'none';          // these AI services have their own age limits, so school accounts don't link out to them
}

const SCHOOL_QUOTES = [
  "Every expert was once a beginner.",
  "Little by little, a little becomes a lot.",
  "Mistakes are proof that you are trying.",
  "Ask questions — that is how smart people get smarter.",
  "Today's homework is tomorrow's confidence.",
  "You are braver than you think and smarter than you believe.",
];

/* ---------- boot ---------- */
async function boot(me){
  currentUser = me;
  cache = await api('GET','/api/data');
  signedIn = true;
  migrateLocal();
  credentialSlots = isSchool() ? credentialSlotsSchool : credentialSlotsCollege;
  $('login-screen').style.display = 'none';
  $('app').style.display = 'block';
  const first = me.name.split(' ')[0];
  $('greetLine').textContent = isSchool()
    ? `Hi ${first}! Class ${me.grade}${me.schoolName ? ' · ' + me.schoolName : ''} — here's your day.`
    : `Welcome back, ${me.name}. Here's where things stand today.`;
  const quotes = isSchool() ? SCHOOL_QUOTES : QUOTES;
  $('quoteText').textContent = quotes[Math.floor(Math.random()*quotes.length)];
  buildNav();
  buildCredentialsPanel();
  renderAllFiles();
  renderExamRoutine();
  renderPaperSubjects();
  renderAssignSubjects();
  if(!load('selfRoutine', null)) autoGenerateRoutine(); else renderSelfRoutine();
  renderTasks();
  initAttendanceForm();
  buildPlacementTabs();
  renderDoubts();
  renderYtHistory();
  if(isSchool()){ buildQuizTabs(); renderSchoolTests(); renderGoals(); }
  applyAccountType();
  showPanel('dashboard');
}
// already signed in? (cookie still valid)
api('GET','/api/me').then(me=>boot(me)).catch(()=>{});