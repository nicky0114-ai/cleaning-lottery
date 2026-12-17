const DEFAULT_STATE = {
  jobs: [
    { id: 'sweep', name: '掃地', area: 'indoor', count: 5, prev: [12, 10, 3, 2, 5] },
    { id: 'mop', name: '拖地', area: 'indoor', count: 5, prev: [25, 23, 17, 16, 14] },
    { id: 'hall_sweep', name: '走廊掃地', area: 'indoor', count: 1, prev: [9] },
    { id: 'hall_mop', name: '走廊拖地', area: 'indoor', count: 1, prev: [6] },
    { id: 'sink', name: '洗手台', area: 'indoor', count: 2, prev: [15, 7] },
    { id: 'water', name: '提水', area: 'indoor', count: 1, prev: [13] },
    { id: 'window', name: '窗戶', area: 'indoor', count: 1, prev: [1] },
    { id: 'board_recycle', name: '黑板＋回收', area: 'indoor', count: 2, prev: [22, 28] },
    { id: 'stairs', name: '樓梯', area: 'outdoor', count: 6, prev: [20, 19, 11, 4, 21, 8] },
    { id: 'coop', name: '合作教室', area: 'outdoor', count: 2, prev: [18, 24] },
    { id: 'art', name: '美勞教室', area: 'outdoor', count: 2, prev: [27, 26] }
  ],
  gA: [2, 5, 7, 9, 12, 13, 23, 25],
  gB: [1, 3, 6, 8, 15, 19, 20, 22, 26, 27, 28],
  gBJobs: ['coop', 'art']
};

const STORAGE_KEY = 'class_duty_state_v1';

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return deepClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.jobs) || parsed.jobs.length !== DEFAULT_STATE.jobs.length) {
      return deepClone(DEFAULT_STATE);
    }
    return parsed;
  } catch {
    return deepClone(DEFAULT_STATE);
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors in private browsing
  }
}

let state = loadState();
let currentResult = null;
let isDrawing = false;
let soundEnabled = true;
let audioCtx = null;

function randInt(max) {
  if (max <= 1) return 0;
  const arr = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / max) * max;
  let val;
  do {
    crypto.getRandomValues(arr);
    val = arr[0];
  } while (val >= limit);
  return val % max;
}

function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function generateAssignment(cfg) {
  const jobs = cfg.jobs;
  const prevJobOf = new Map();
  const allStudents = [];

  for (const job of jobs) {
    for (const s of job.prev) {
      prevJobOf.set(s, job.id);
      allStudents.push(s);
    }
  }

  const setA = new Set(cfg.gA);
  const setB = new Set(cfg.gB);
  const setBJobs = new Set(cfg.gBJobs);

  function canAssign(student, job) {
    if (prevJobOf.get(student) === job.id) return false;
    if (job.area === 'outdoor' && setA.has(student)) return false;
    if (setBJobs.has(job.id) && !setB.has(student)) return false;
    return true;
  }

  const slots = [];
  for (const job of jobs) {
    for (let i = 0; i < job.count; i++) {
      slots.push({ job });
    }
  }

  if (slots.length !== allStudents.length) {
    throw new Error('人數與工作名額總數不一致');
  }

  const n = slots.length;
  const students = shuffle(allStudents);
  const slotOrder = shuffle(Array.from({ length: n }, (_, i) => i));

  const adj = students.map((student) => {
    const allowed = [];
    for (const slotIdx of slotOrder) {
      if (canAssign(student, slots[slotIdx].job)) {
        allowed.push(slotIdx);
      }
    }
    return shuffle(allowed);
  });

  const matchSlot = new Array(n).fill(-1);

  function dfs(u, visited) {
    for (const v of adj[u]) {
      if (visited[v]) continue;
      visited[v] = true;
      if (matchSlot[v] === -1 || dfs(matchSlot[v], visited)) {
        matchSlot[v] = u;
        return true;
      }
    }
    return false;
  }

  let matched = 0;
  for (let u = 0; u < n; u++) {
    const visited = new Array(n).fill(false);
    if (dfs(u, visited)) matched++;
  }

  if (matched !== n) {
    throw new Error('找不到符合所有條件的分配方式，請檢查名單與條件設定');
  }

  const assigned = matchSlot.map((u) => students[u]);

  const SWAP_STEPS = 3000;
  for (let step = 0; step < SWAP_STEPS; step++) {
    const i = randInt(n);
    const j = randInt(n);
    if (i === j) continue;
    const jobI = slots[i].job;
    const jobJ = slots[j].job;
    if (jobI.id === jobJ.id) continue;
    const sI = assigned[i];
    const sJ = assigned[j];
    if (canAssign(sI, jobJ) && canAssign(sJ, jobI)) {
      assigned[i] = sJ;
      assigned[j] = sI;
    }
  }

  const result = new Map();
  for (const job of jobs) result.set(job.id, []);
  for (let idx = 0; idx < n; idx++) {
    const s = assigned[idx];
    const job = slots[idx].job;
    if (!canAssign(s, job)) {
      throw new Error('驗證失敗');
    }
    result.get(job.id).push(s);
  }

  for (const [, arr] of result.entries()) {
    arr.sort((a, b) => a - b);
  }

  return result;
}

/* Web Audio Sound Effects */
function ensureAudio() {
  if (!soundEnabled) return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

function playTick() {
  const ctx = ensureAudio();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(520 + Math.random() * 240, ctx.currentTime);
  gain.gain.setValueAtTime(0.035, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.045);
}

function playLockChime(stepIdx) {
  const ctx = ensureAudio();
  if (!ctx) return;
  const notes = [523.25, 587.33, 659.25, 698.46, 783.99, 880.0, 987.77, 1046.5];
  const freq = notes[stepIdx % notes.length];
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, ctx.currentTime);
  gain.gain.setValueAtTime(0.075, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.19);
}

function playFanfare() {
  const ctx = ensureAudio();
  if (!ctx) return;
  const chord = [523.25, 659.25, 783.99, 1046.5];
  chord.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = ctx.currentTime + idx * 0.055;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.08, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.48);
  });
}

/* Confetti celebration */
function launchConfetti() {
  const canvas = document.getElementById('confettiCanvas');
  const ctx = canvas.getContext('2d');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colors = ['#4f46e5', '#0284c7', '#10b981', '#f59e0b', '#ec4899', '#38bdf8'];
  const particles = Array.from({ length: 85 }, () => ({
    x: Math.random() * canvas.width,
    y: -20 - Math.random() * 140,
    w: 7 + Math.random() * 6,
    h: 4 + Math.random() * 5,
    vx: (Math.random() - 0.5) * 4,
    vy: 3 + Math.random() * 4.5,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.2,
    color: colors[Math.floor(Math.random() * colors.length)],
    alpha: 1
  }));

  let frame = 0;
  function animate() {
    frame++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = false;
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.08;
      p.rot += p.vrot;
      if (frame > 70) p.alpha -= 0.025;
      if (p.alpha > 0 && p.y < canvas.height + 30) {
        alive = true;
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
    }
    if (alive && frame < 140) {
      requestAnimationFrame(animate);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
  requestAnimationFrame(animate);
}

/* UI Rendering */
function getAllStudentNumbers() {
  const nums = [];
  for (const job of state.jobs) {
    for (const s of job.prev) nums.push(s);
  }
  return nums.sort((a, b) => a - b);
}

function getPrevJobMap() {
  const map = new Map();
  for (const job of state.jobs) {
    for (const s of job.prev) map.set(s, job);
  }
  return map;
}

function renderJobCards(resultMap) {
  const indoorGrid = document.getElementById('indoorGrid');
  const outdoorGrid = document.getElementById('outdoorGrid');
  indoorGrid.innerHTML = '';
  outdoorGrid.innerHTML = '';

  for (const job of state.jobs) {
    const card = document.createElement('div');
    card.className = `job-card ${job.area}`;
    card.dataset.jobId = job.id;

    const seats = resultMap ? resultMap.get(job.id) : null;
    const chipsHtml = seats
      ? seats.map((num) => `<span class="seat-chip ${job.area}" data-seat="${num}">${num}</span>`).join('')
      : Array.from({ length: job.count }, () => `<span class="seat-chip placeholder">?</span>`).join('');

    const prevSorted = job.prev.slice().sort((a, b) => a - b).join('、');
    card.innerHTML = `
      <div class="job-card-head">
        <div class="job-name">${job.name}</div>
        <span class="job-count">${job.count} 人</span>
      </div>
      <div class="seats-wrap">${chipsHtml}</div>
      <div class="job-prev-line">上次：${prevSorted}</div>
    `;

    if (job.area === 'indoor') {
      indoorGrid.appendChild(card);
    } else {
      outdoorGrid.appendChild(card);
    }
  }
}

function renderSeatBoard(resultMap) {
  const grid = document.getElementById('seatGrid');
  grid.innerHTML = '';
  const allNums = getAllStudentNumbers();
  const prevMap = getPrevJobMap();
  const newMap = new Map();

  if (resultMap) {
    for (const job of state.jobs) {
      for (const s of resultMap.get(job.id)) {
        newMap.set(s, job);
      }
    }
  }

  for (const num of allNums) {
    const prevJob = prevMap.get(num);
    const newJob = newMap.get(num);
    const tile = document.createElement('div');
    tile.className = `student-tile ${newJob ? newJob.area : ''}`;

    tile.innerHTML = `
      <div class="tile-top">
        <span class="tile-num">${num} 號</span>
        ${newJob ? `<span class="tile-area-tag ${newJob.area}">${newJob.area === 'indoor' ? '內掃區' : '外掃區'}</span>` : ''}
      </div>
      <div class="tile-job">${newJob ? newJob.name : '尚未抽籤'}</div>
      <div class="tile-prev">上次：${prevJob ? prevJob.name : '—'}</div>
    `;
    grid.appendChild(tile);
  }
}

function renderPrevModal() {
  const tbody = document.getElementById('prevTableBody');
  tbody.innerHTML = '';
  for (const job of state.jobs) {
    const tr = document.createElement('tr');
    const areaText = job.area === 'indoor' ? '內掃區' : '外掃區';
    const sortedPrev = job.prev.slice().sort((a, b) => a - b).join('、');
    tr.innerHTML = `
      <td><span class="tile-area-tag ${job.area}">${areaText}</span></td>
      <td style="font-weight:700;">${job.name}</td>
      <td>${job.count} 人</td>
      <td style="font-variant-numeric:tabular-nums;">${sortedPrev}</td>
    `;
    tbody.appendChild(tr);
  }
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.remove('show'), 2400);
}

async function runDraw() {
  if (isDrawing) return;
  let nextResult;
  try {
    nextResult = generateAssignment(state);
  } catch (err) {
    showToast(err.message || '抽籤發生錯誤');
    return;
  }

  isDrawing = true;
  const drawBtn = document.getElementById('drawBtn');
  const statusDot = document.getElementById('statusDot');
  const statusMsg = document.getElementById('statusMsg');

  setView('jobs');

  drawBtn.disabled = true;
  drawBtn.textContent = '🎲 抽籤中...';
  statusDot.className = 'status-dot rolling';
  statusMsg.textContent = '正在隨機分配所有打掃工作...';

  const allNums = getAllStudentNumbers();
  const cards = Array.from(document.querySelectorAll('.job-card'));

  cards.forEach((card) => {
    card.classList.remove('locked');
    const chips = card.querySelectorAll('.seat-chip');
    chips.forEach((chip) => {
      chip.className = 'seat-chip rolling';
    });
  });

  const lockedSet = new Set();

  const spinInterval = setInterval(() => {
    let ticked = false;
    cards.forEach((card) => {
      const jobId = card.dataset.jobId;
      if (lockedSet.has(jobId)) return;
      const chips = card.querySelectorAll('.seat-chip');
      chips.forEach((chip) => {
        chip.textContent = allNums[randInt(allNums.length)];
      });
      ticked = true;
    });
    if (ticked) playTick();
  }, 65);

  await new Promise((r) => setTimeout(r, 680));

  for (let i = 0; i < state.jobs.length; i++) {
    const job = state.jobs[i];
    lockedSet.add(job.id);
    const card = document.querySelector(`.job-card[data-job-id="${job.id}"]`);
    const seats = nextResult.get(job.id);
    const wrap = card.querySelector('.seats-wrap');
    wrap.innerHTML = seats
      .map((num) => `<span class="seat-chip ${job.area}" data-seat="${num}">${num}</span>`)
      .join('');
    card.classList.add('locked');
    playLockChime(i);
    await new Promise((r) => setTimeout(r, 95));
  }

  clearInterval(spinInterval);
  currentResult = nextResult;
  renderSeatBoard(currentResult);

  statusDot.className = 'status-dot ready';
  statusMsg.textContent = '抽籤完成！所有同學皆已輪替至新工作，無重複上次工作。';
  document.getElementById('roundInfo').textContent = `本次抽籤時間：${new Date().toLocaleTimeString('zh-TW', { hour12: false })}`;

  drawBtn.disabled = false;
  drawBtn.textContent = '🎲 重新抽籤';
  isDrawing = false;

  playFanfare();
  launchConfetti();
}

function setView(mode) {
  const jobsView = document.getElementById('jobsView');
  const seatsView = document.getElementById('seatsView');
  const viewJobsBtn = document.getElementById('viewJobsBtn');
  const viewSeatsBtn = document.getElementById('viewSeatsBtn');

  if (mode === 'seats') {
    jobsView.classList.add('hidden');
    seatsView.classList.add('active');
    viewJobsBtn.classList.remove('active');
    viewSeatsBtn.classList.add('active');
  } else {
    jobsView.classList.remove('hidden');
    seatsView.classList.remove('active');
    viewJobsBtn.classList.add('active');
    viewSeatsBtn.classList.remove('active');
  }
}

function formatCopyText() {
  if (!currentResult) return '';
  const indoorLines = [];
  const outdoorLines = [];
  for (const job of state.jobs) {
    const line = `${job.name} ${currentResult.get(job.id).join('、')}`;
    if (job.area === 'indoor') indoorLines.push(line);
    else outdoorLines.push(line);
  }
  return `【班級打掃工作名單】\n\n內掃區\n${indoorLines.join('\n')}\n\n外掃區\n${outdoorLines.join('\n')}`;
}

function parseNumList(str) {
  return Array.from(
    new Set(
      String(str)
        .split(/[,，、.\s]+/)
        .map((s) => parseInt(s.trim(), 10))
        .filter((n) => Number.isFinite(n) && n > 0)
    )
  ).sort((a, b) => a - b);
}

function openCfgModal() {
  document.getElementById('cfgIndoorOnly').value = state.gA.join('、');
  document.getElementById('cfgRoomPool').value = state.gB.join('、');
  document.getElementById('cfgPrevJson').value = state.jobs
    .map((j) => `${j.name}: ${j.prev.join('、')}`)
    .join('\n');
  document.getElementById('cfgModal').classList.add('open');
}

document.getElementById('drawBtn').addEventListener('click', runDraw);
document.getElementById('viewJobsBtn').addEventListener('click', () => setView('jobs'));
document.getElementById('viewSeatsBtn').addEventListener('click', () => setView('seats'));

document.getElementById('soundBtn').addEventListener('click', (e) => {
  soundEnabled = !soundEnabled;
  e.currentTarget.textContent = soundEnabled ? '🔊 音效開' : '🔇 音效關';
});

document.getElementById('prevBtn').addEventListener('click', () => {
  renderPrevModal();
  document.getElementById('prevModal').classList.add('open');
});

document.getElementById('closePrevModal').addEventListener('click', () => {
  document.getElementById('prevModal').classList.remove('open');
});

document.getElementById('prevModal').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) e.currentTarget.classList.remove('open');
});

document.getElementById('copyBtn').addEventListener('click', async () => {
  if (!currentResult) {
    showToast('請先點擊「一鍵抽籤」產生結果');
    return;
  }
  const text = formatCopyText();
  try {
    await navigator.clipboard.writeText(text);
    showToast('已複製最新打掃名單！');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast('已複製最新打掃名單！');
  }
});

document.getElementById('printBtn').addEventListener('click', () => window.print());

document.addEventListener('keydown', (e) => {
  if (e.altKey && e.shiftKey && (e.key === 'T' || e.key === 't' || e.code === 'KeyT')) {
    e.preventDefault();
    openCfgModal();
  }
  if (e.key === 'Escape') {
    document.getElementById('prevModal').classList.remove('open');
    document.getElementById('cfgModal').classList.remove('open');
  }
});

document.getElementById('closeCfgModal').addEventListener('click', () => {
  document.getElementById('cfgModal').classList.remove('open');
});

document.getElementById('cfgModal').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) e.currentTarget.classList.remove('open');
});

document.getElementById('applyCurrentAsPrevBtn').addEventListener('click', () => {
  if (!currentResult) {
    showToast('尚未抽籤，無本次結果可套用');
    return;
  }
  for (const job of state.jobs) {
    job.prev = currentResult.get(job.id).slice();
  }
  saveState();
  currentResult = null;
  renderJobCards(null);
  renderSeatBoard(null);
  openCfgModal();
  showToast('已將本次結果存為「上次名單」');
});

document.getElementById('resetCfgBtn').addEventListener('click', () => {
  state = deepClone(DEFAULT_STATE);
  saveState();
  currentResult = null;
  renderJobCards(null);
  renderSeatBoard(null);
  openCfgModal();
  showToast('已恢復預設名單與條件');
});

document.getElementById('saveCfgBtn').addEventListener('click', () => {
  const nextA = parseNumList(document.getElementById('cfgIndoorOnly').value);
  const nextB = parseNumList(document.getElementById('cfgRoomPool').value);
  const lines = document.getElementById('cfgPrevJson').value
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const nextJobs = deepClone(state.jobs);
  const byName = new Map(nextJobs.map((j) => [j.name, j]));

  for (const line of lines) {
    const idx = line.indexOf(':');
    const idxFull = line.indexOf('：');
    const splitIdx = idx !== -1 ? idx : idxFull;
    if (splitIdx === -1) continue;
    const name = line.slice(0, splitIdx).trim();
    const nums = parseNumList(line.slice(splitIdx + 1));
    if (byName.has(name)) {
      byName.get(name).prev = nums;
      byName.get(name).count = nums.length;
    }
  }

  const testCfg = { ...state, jobs: nextJobs, gA: nextA, gB: nextB };
  try {
    generateAssignment(testCfg);
  } catch (err) {
    showToast('設定無解：' + err.message);
    return;
  }

  state = testCfg;
  saveState();
  currentResult = null;
  renderJobCards(null);
  renderSeatBoard(null);
  document.getElementById('cfgModal').classList.remove('open');
  showToast('設定已儲存並通過驗證');
});

renderJobCards(null);
renderSeatBoard(null);
