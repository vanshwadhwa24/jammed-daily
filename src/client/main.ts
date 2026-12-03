import { type Car, type Move, N, RED, range, withMove, isSolved, solve } from '../shared/game';

type Row = { rank: number; user: string; moves: number; secs: number };
type BoardData = { top: Row[]; total: number; you: { rank: number; moves: number; secs: number } | null; perfect: number; starts: number };
type Init = { day: string; no: number; name: string; cars: Car[]; par: number; user: string | null; streak: { count: number; best: number }; board: BoardData; isToday: boolean };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const COLORS = ['', '#3aa0ff', '#3ddc84', '#ffc233', '#b06cff', '#ff8fb1', '#27c7c7', '#f08a3c', '#8fd14f', '#6d7cff', '#e0b07a', '#c0c7d6', '#58d6a6', '#d96bd2'];

let init: Init;
let start: Car[] = [];
let cars: Car[] = [];
let history: Move[] = [];
let hints = 0;
let t0 = 0;
let timer = 0;
let done = false;
let cell = 56;
const els = new Map<number, HTMLDivElement>();

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const secs = () => (t0 ? Math.max(1, Math.round((Date.now() - t0) / 1000)) : 0);

function layout() {
  const stage = $('stage');
  const w = stage.clientWidth - 14, h = stage.clientHeight - 20;
  cell = Math.max(32, Math.floor(Math.min(w - 20, h) / N));
  document.documentElement.style.setProperty('--cell', cell + 'px');
  for (const c of cars) place(c);
}
function place(c: Car, el = els.get(c.id)!) {
  el.style.width = (c.h ? c.len : 1) * cell - 6 + 'px';
  el.style.height = (c.h ? 1 : c.len) * cell - 6 + 'px';
  el.style.left = '3px'; el.style.top = '3px';
  el.style.transform = `translate(${c.x * cell}px,${c.y * cell}px)`;
}

function build() {
  const b = $('board');
  els.forEach((e) => e.remove()); els.clear();
  for (const c of cars) {
    const el = document.createElement('div');
    el.className = `car ${c.h ? 'h' : 'v'}${c.id === RED ? ' red' : ''}`;
    if (c.id !== RED) el.style.background = `linear-gradient(${COLORS[((c.id - 1) % 13) + 1]},${COLORS[((c.id - 1) % 13) + 1]}cc)`;
    el.dataset.id = String(c.id);
    b.appendChild(el); els.set(c.id, el);
    attach(el, c.id);
  }
  layout();
}

function attach(el: HTMLDivElement, id: number) {
  el.addEventListener('pointerdown', (e) => {
    if (done) return;
    e.preventDefault();
    clearHint();
    const car = cars.find((c) => c.id === id)!;
    const [lo, hi] = range(cars, car);
    const p0 = car.h ? car.x : car.y;
    const sx = e.clientX, sy = e.clientY;
    let cur = p0;
    el.setPointerCapture(e.pointerId);
    el.classList.add('drag');
    const mv = (ev: PointerEvent) => {
      const d = ((car.h ? ev.clientX - sx : ev.clientY - sy)) / cell;
      cur = Math.min(hi, Math.max(lo, p0 + d));
      el.style.transform = car.h ? `translate(${cur * cell}px,${car.y * cell}px)` : `translate(${car.x * cell}px,${cur * cell}px)`;
    };
    const up = () => {
      el.removeEventListener('pointermove', mv);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.classList.remove('drag');
      const to = Math.round(cur);
      if (to !== p0) apply({ id, to }); else place(car, el);
    };
    el.addEventListener('pointermove', mv);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  });
}

function apply(m: Move) {
  if (!t0) { t0 = Date.now(); timer = window.setInterval(tick, 500); }
  cars = withMove(cars, m);
  history.push(m);
  place(cars.find((c) => c.id === m.id)!);
  ui();
  if (isSolved(cars)) win();
}

function undo() {
  if (done || !history.length) return;
  history.pop();
  cars = start.map((c) => ({ ...c }));
  for (const m of history) cars = withMove(cars, m);
  clearHint();
  for (const c of cars) place(c);
  ui();
}
function reset() {
  if (done) return;
  history = []; cars = start.map((c) => ({ ...c })); hints = 0; t0 = 0; clearInterval(timer);
  clearHint(); for (const c of cars) place(c); ui(); $('time').textContent = '0:00';
}
function clearHint() { els.forEach((e) => e.classList.remove('hint')); }
function hint() {
  if (done) return;
  const sol = solve(cars);
  if (!sol || !sol.length) return;
  hints++;
  clearHint();
  els.get(sol[0]!.id)!.classList.add('hint');
  const c = cars.find((k) => k.id === sol[0]!.id)!;
  const cur = c.h ? c.x : c.y;
  const dir = c.h ? (sol[0]!.to > cur ? 'right' : 'left') : sol[0]!.to > cur ? 'down' : 'up';
  $('msg').textContent = `Hint: slide the glowing car ${dir}. ${sol.length} moves left from here at best.`;
  ui();
}
function tick() { if (!done && t0) $('time').textContent = fmt(secs()); }
function ui() {
  $('moves').textContent = String(history.length);
  ($('undo') as HTMLButtonElement).disabled = !history.length || done;
  ($('reset') as HTMLButtonElement).disabled = !history.length || done;
  if (history.length && !$('msg').textContent?.startsWith('Hint')) $('msg').textContent = history.length >= init.par ? 'Fewer moves beats a faster time.' : '';
}

async function win() {
  done = true; clearInterval(timer);
  const s = secs(); const m = history.length;
  tick();
  const red = els.get(RED)!;
  red.classList.add('escape');
  red.style.transform = `translate(${(N + 2) * cell}px,${cars[RED]!.y * cell}px)`;
  confetti();
  let res: { ok?: boolean; improved?: boolean; streak?: { count: number; best: number }; board?: BoardData; error?: string } = {};
  try {
    const r = await fetch('/api/submit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ moves: history, secs: s, hints }) });
    res = await r.json();
  } catch { res = { error: 'offline' }; }
  if (res.board) { init.board = res.board; renderBoard(); }
  if (res.streak) { init.streak = res.streak; $('streak').textContent = `🔥 ${res.streak.count}`; }
  setTimeout(() => showResult(m, s, res), 650);
}

function shareText(m: number, s: number): string {
  const diff = m - init.par;
  const bar = '🟥' + Array.from({ length: Math.min(m, 24) }, (_, i) => (i < init.par ? '🟧' : '⬜')).join('');
  const tag = diff === 0 ? 'PERFECT, matched par' : `${diff} over par`;
  return `**Jammed #${init.no}** (${init.name})\n\n${bar}\n\n🚗 ${m} moves (par ${init.par}), ${tag}\n⏱ ${fmt(s)}${hints ? `  💡 ${hints} hint${hints > 1 ? 's' : ''}` : ''}\n🔥 ${init.streak.count}-day streak\n\nCan you beat it? Spoilers: no solutions in replies, please.`;
}

function showResult(m: number, s: number, res: { improved?: boolean; board?: BoardData; error?: string }) {
  const diff = m - init.par;
  const modal = $('modal'), card = $('card');
  const you = res.board?.you ?? init.board.you;
  const title = diff === 0 ? 'Perfect. Par!' : diff <= 2 ? 'Nice and clear' : 'Free at last';
  card.innerHTML = `<h2>${title}</h2><div class="big">${m} <span style="font-size:16px;color:var(--dim)">/ par ${init.par}</span></div>
  <div class="grid"><div><small>TIME</small><b>${fmt(s)}</b></div><div><small>RANK</small><b>${you ? '#' + you.rank : '–'}</b></div><div><small>STREAK</small><b>🔥${init.streak.count}</b></div></div>
  ${res.error ? `<p>Score not saved: ${res.error}</p>` : ''}
  ${init.board.perfect ? `<p>${init.board.perfect} of ${init.board.total} solvers hit par today.</p>` : ''}
  <div class="btns"><button class="btn primary" id="share">Share in comments</button><button class="btn" id="board2">Board</button></div>
  <p id="shareMsg">${hints ? 'Hints are marked in your share.' : 'New puzzle every day at 00:00 UTC.'}</p>`;
  modal.hidden = false;
  $('board2').onclick = () => { modal.hidden = true; tab('board'); };
  $('share').onclick = async () => {
    const b = $('share') as HTMLButtonElement; b.disabled = true; b.textContent = 'Posting…';
    try {
      const r = await fetch('/api/share', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: shareText(m, s) }) });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error);
      b.textContent = 'Shared ✓'; $('shareMsg').textContent = 'Posted to the comments. Go cheer on others!';
    } catch { b.disabled = false; b.textContent = 'Share in comments'; $('shareMsg').textContent = 'Could not post. Try again.'; }
  };
  card.onclick = (e) => e.stopPropagation();
  modal.onclick = () => (modal.hidden = true);
}

function renderBoard() {
  const b = init.board;
  const rows = b.top.map((r) => `<div class="row${init.user && r.user === init.user ? ' me' : ''}"><span class="rk">${r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : r.rank}</span><span class="nm">u/${esc(r.user)}</span><span class="sc"><b>${r.moves}</b> moves · ${fmt(r.secs)}</span></div>`).join('');
  const meOut = b.you && b.you.rank > 10 ? `<div class="row me"><span class="rk">${b.you.rank}</span><span class="nm">u/${esc(init.user ?? '')} (you)</span><span class="sc"><b>${b.you.moves}</b> moves · ${fmt(b.you.secs)}</span></div>` : '';
  $('lb').innerHTML = `<p class="summary">${b.total} solved · ${b.perfect} at par · ${b.starts} tried today. Fewest moves wins, time breaks ties.</p>${rows || '<div class="empty">Nobody has cleared this jam yet. Be first on the board.</div>'}${meOut}`;
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function tab(t: 'play' | 'board') {
  $('playView').hidden = t !== 'play'; $('boardView').hidden = t !== 'board';
  $('tabPlay').classList.toggle('on', t === 'play'); $('tabBoard').classList.toggle('on', t === 'board');
  if (t === 'play') requestAnimationFrame(layout);
  else fetch('/api/board').then((r) => r.json()).then((b) => { init.board = b; renderBoard(); }).catch(() => {});
}

function confetti() {
  const cv = $('fx') as unknown as HTMLCanvasElement;
  cv.width = cv.clientWidth * devicePixelRatio; cv.height = cv.clientHeight * devicePixelRatio;
  const g = cv.getContext('2d')!; g.scale(devicePixelRatio, devicePixelRatio);
  const W = cv.clientWidth, H = cv.clientHeight;
  const ps = Array.from({ length: 90 }, () => ({ x: W / 2 + (Math.random() - .5) * 60, y: H * .45, vx: (Math.random() - .5) * 9, vy: -Math.random() * 10 - 3, r: Math.random() * 5 + 3, c: ['#ff4500', '#ffc233', '#3ddc84', '#3aa0ff', '#fff'][Math.floor(Math.random() * 5)]!, a: Math.random() * 6 }));
  let f = 0;
  const step = () => {
    g.clearRect(0, 0, W, H);
    for (const p of ps) { p.vy += .35; p.x += p.vx; p.y += p.vy; p.a += .2; g.fillStyle = p.c; g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); g.restore(); }
    if (++f < 110) requestAnimationFrame(step); else g.clearRect(0, 0, W, H);
  };
  step();
}

async function main() {
  $('tabPlay').onclick = () => tab('play');
  $('tabBoard').onclick = () => tab('board');
  $('undo').onclick = undo; $('reset').onclick = reset; $('hint').onclick = hint;
  window.addEventListener('resize', layout);
  try {
    init = await (await fetch('/api/init')).json();
  } catch {
    $('sub').textContent = 'could not load'; return;
  }
  start = init.cars.map((c) => ({ ...c })); cars = start.map((c) => ({ ...c }));
  $('sub').textContent = `#${init.no} · ${init.name}`;
  $('par').textContent = `Par ${init.par}`;
  $('streak').textContent = `🔥 ${init.streak.count}`;
  build(); renderBoard(); ui();
  if (init.board.you) $('msg').textContent = `You cleared this in ${init.board.you.moves} moves (rank #${init.board.you.rank}). Replay to beat it.`;
  else if (!init.isToday) $('msg').textContent = 'An older puzzle. Solve it for the board; streaks count today only.';
}
main();
