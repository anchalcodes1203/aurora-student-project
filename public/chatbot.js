/* =========================================================
   AURORA BOT — built-in assistant. No external AI service.
   It matches keywords and reads the signed-in user's own data.
   ========================================================= */

const chatLog = () => load('chat', []);

/* Arithmetic only: + - * / % ( ). No eval (blocked by the site's security policy). */
function calculate(text) {
  const tokens = text.match(/\d+(\.\d+)?|[-+*/()%]/g) || [];
  let i = 0;
  const factor = () => {
    const t = tokens[i++];
    if (t === '-') return -factor();
    if (t === '(') { const v = expr(); i++; return v; }
    return Number(t);
  };
  const term = () => {
    let v = factor();
    while (['*', '/', '%'].includes(tokens[i])) {
      const op = tokens[i++], n = factor();
      v = op === '*' ? v * n : op === '/' ? v / n : v % n;
    }
    return v;
  };
  function expr() {
    let v = term();
    while (tokens[i] === '+' || tokens[i] === '-') {
      v = tokens[i++] === '+' ? v + term() : v - term();
    }
    return v;
  }
  const result = expr();
  return i >= tokens.length && Number.isFinite(result)
    ? Math.round(result * 10000) / 10000
    : null;
}

const listOr = (items, empty) =>
  items.length ? items.map(x => '• ' + x).join('\n') : empty;

function botReply(message) {
  const text = message.trim();
  const low = text.toLowerCase();
  const nav = isSchool() ? navSchool : currentUser.accountType === 'college' ? navMain : professionNav();
  const firstName = currentUser.name.split(' ')[0];
  let m;

  if (/suicid|kill myself|end my life|self.?harm|hurt myself|want to die/.test(low)) {
    return 'I am really glad you said this. I am only a simple app bot, so please talk to a person now. In India call Tele-MANAS on 14416 (free, 24×7), or 112 if you are in immediate danger. Please also tell someone near you that you trust and ask them to stay with you.';
  }

  if ((m = text.match(/^(?:add )?(?:task|todo|to-do)\s*:?\s+(.+)/i) || text.match(/^remind me to\s+(.+)/i))) {
    save('tasks', load('tasks', []).concat({ id: uid(), txt: m[1], done: false, ts: Date.now(), doneTs: null, type: 'manual', link: null }));
    renderTasks();
    refreshDashboard();
    return `Added to your To-do: "${m[1]}". (I cannot send notifications.)`;
  }

  if ((m = text.match(/^(?:add )?goal\s*:?\s+(.+)/i))) {
    saveTodayGoals(todayGoals().concat({ txt: m[1], done: false }));
    renderGoals();
    return `Added today's goal: "${m[1]}".`;
  }

  if ((m = text.match(/^(?:note|doubt)\s*:?\s+(.+)/i))) {
    save('doubts', [{ txt: m[1], ts: new Date().toLocaleString() }].concat(load('doubts', [])));
    return 'Saved to your notes. Type "my notes" to see them.';
  }

  if ((m = low.match(/^(?:open|go to|show me)\s+(.+)/))) {
    const page = nav.find(n => n.label.toLowerCase().includes(m[1].trim()));
    if (page) {
      setTimeout(() => showPanel(page.id), 500);
      return `Opening ${page.label}…`;
    }
  }

  if (/my notes|my doubts/.test(low)) {
    return listOr(load('doubts', []).slice(0, 10).map(n => n.txt), 'No notes yet. Type "note: ..." to save one.');
  }

  if (/\b(tasks?|to-?do|pending)\b/.test(low)) {
    return listOr(load('tasks', []).filter(t => !t.done).map(t => t.txt), 'Nothing pending. Nice work!');
  }

  if (/\bgoals?\b|streak/.test(low)) {
    return `Streak: ${streakInfo().cur} day(s).\n` +
      listOr(todayGoals().map(g => (g.done ? '✅ ' : '') + g.txt), 'No goals today. Type "goal: ..." to add one.');
  }

  if (/routine|today.?s (plan|schedule)|timetable|my day/.test(low)) {
    const day = SELF_DAYS[(new Date().getDay() + 6) % 7];
    const cells = load('selfRoutine', { cells: {} }).cells;
    return `Your ${day} routine:\n` +
      listOr(SELF_SLOTS.filter(s => cells[day + '|' + s]).map(s => `${s}: ${cells[day + '|' + s]}`), 'No routine set yet.');
  }

  if (/upcoming|next|exam|test|deadline/.test(low)) {
    const items = isStudent()
      ? (isSchool() ? getSchoolTests() : getSem5Exams())
          .filter(e => e.date >= localDate()).map(e => `${e.subject} — ${e.date}`)
      : upcomingRows().map(r => `${r.name} (${r.module}) — ${r.date}`);
    return listOr(items.slice(0, 8), 'Nothing upcoming is saved.');
  }

  const tool = modules().find(x => low.includes(x.label.toLowerCase()) || low.includes(x.id));
  if (tool) {
    return `${tool.label}:\n` + listOr(rowsOf(tool.id).filter(r => !r.done).slice(-10)
      .map(r => r.name + (r.date ? ' — ' + r.date : '')), 'Nothing added yet.');
  }

  const sum = low.replace(/^(what is|what's|calculate|calc|solve)\s*/, '').replace(/[?=\s]+$/, '').replace(/(\d)\s*x\s*(\d)/g, '$1*$2');
  if ((m = sum.match(/^([\d.]+)\s*% of\s*([\d.]+)$/))) return `${m[1]}% of ${m[2]} = ${m[1] * m[2] / 100}`;
  if (/^[\d\s.+\-*/()%]+$/.test(sum) && /\d\s*[-+*/%]/.test(sum)) {
    const result = calculate(sum);
    if (result !== null) return `${sum} = ${result}`;
  }

  if (/\b(date|time|day)\b/.test(low)) return new Date().toLocaleString('en-IN', { dateStyle: 'full', timeStyle: 'short' });
  if (/stress|tired|anxious|sad|worried|motivat/.test(low)) {
    return 'That sounds heavy. Take a few slow breaths, then pick just one small thing to do. If it keeps weighing on you, please talk to someone you trust, or call Tele-MANAS on 14416.';
  }
  if (/\btips?\b|advice/.test(low)) {
    const tips = profile().tips || ['Study in 25-minute blocks with 5-minute breaks.', 'Test yourself instead of only re-reading.'];
    return tips[Math.floor(Math.random() * tips.length)];
  }
  if (/^(hi|hii+|hello|hey|namaste|good (morning|evening|afternoon))\b/.test(low)) return `Hi ${firstName}! Type "help" to see what I can do.`;
  if (/thank/.test(low)) return 'You are welcome!';
  if (/who are you|your name/.test(low)) return 'I am Aurora Bot, built into this app. I am a simple helper, not a general AI.';
  if (/help|what can you/.test(low)) {
    return 'Try:\n• my tasks\n• add task call the bank\n• goal: walk 20 minutes\n• today\'s routine\n• upcoming\n• open documents\n• note: something to remember\n• 15% of 2400\n• tip' +
      (modules().length ? '\n• ' + modules().map(x => x.label.toLowerCase()).join('\n• ') : '');
  }

  return 'I do not know that one yet. I can help with your tasks, goals, routine, saved entries and simple maths. Type "help" for examples.';
}

function renderChat() {
  const box = $('chatBox');
  if (!box) return;

  const messages = chatLog();
  const shown = messages.length
    ? messages
    : [{ who: 'bot', text: `Hi ${currentUser.name.split(' ')[0]}! I am Aurora Bot. Type "help" to see what I can do.` }];

  box.innerHTML = shown.map(x =>
    `<div class="chat-msg ${x.who === 'me' ? 'me' : 'bot'}">${esc(x.text)}</div>`).join('');
  box.scrollTop = box.scrollHeight;
}

function sendChat(preset) {
  const input = $('chatInput');
  const text = (preset || input.value).trim();
  if (!text) return;

  input.value = '';
  const reply = botReply(text);
  save('chat', chatLog().concat({ who: 'me', text }, { who: 'bot', text: reply }).slice(-60));
  renderChat();
}

function clearChat() {
  save('chat', []);
  renderChat();
}
