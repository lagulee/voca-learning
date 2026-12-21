// 학습 화면(클래스카드 방식): 복습 → 예습(테이프) → 암기(카드 뒤집기·밀기) → 쓰기(스펠링·반의어·뜻 쓰기).
// DAY 하나는 약 10분이 되도록 쓰기 문제 수를 고른다(plan.js).
import { createStore } from './store.js';
import { parseDay } from './parser.js';
import { DAYS } from './days.js';
import { EXTRA_CARDS } from './extra.js';
import { newState, review, dueCards, isTroubled, startOfDay, addDays, whenText } from './scheduler.js';
import { checkTyped, gradeTyped, hintFor, hintWord, makeCloze, checkCloze, MAX_HINT, normalize, hash, variants } from './answer.js';
import { checkMeaning } from './meaning.js';
import { createRun, shuffle } from './session.js';
import { TYPE_LABEL, EXTRA_BASE, isExtra, dayName, esc, cardRow, worksheetHtml, answerHtml, clozeHtml, ipaHtml, rootNote } from './render.js';
import { makeRootQuestions, makeRuleItems } from './quiz.js';
import { computeStats, weakList } from './stats.js';
import { mcqHtml, ruleHtml, statsHtml } from './views.js';
import { makeBackup, validateBackup, downloadJson } from './backup.js';
import { serializeSession, restoreSession, describeSaved } from './persist.js';
import { canSpeak, speak } from './speech.js';
import { pickWrite, estimateDay, DAY_GOAL_SEC, REVIEW_CAP_IN_DAY, EASY_SEC } from './plan.js';
import { feedback, fxOn, setFx } from './fx.js';
import { flipCardHtml, bindSwipe, ringHtml, confettiHtml } from './cardui.js';
import { makeChoice, choiceSeed } from './scaffold.js';

const store = createStore();
const root = document.getElementById('app');
const PHASE_NAME = { review: '복습', preview: '암기', recall: '암기', pick: '객관식', write: '쓰기', spell: '스펠링', roots: '어원 문제', rules: '접미사 규칙', exam: '모의시험', weak: '오답 노트', cram: '시험 대비' };

let cards = [], byId = new Map(), states = new Map();
let sess = null, timer = null, saved = null, unbind = null;

const ls = { get: (k, d = null) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* 무시 */ } } };
const srsMod = () => Number(ls.get('srsMod', '1')) || 1;
const srsOpts = () => ({ examDay: examDay(), mod: srsMod() });
const examDay = () => { const v = ls.get('examDay'); if (!v) return null; const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
// 객관식은 복습 일정(SRS)에 넣지 않으므로, DAY 진행 막대용으로 푼 카드만 따로 기억한다.
const seenIds = () => { try { return new Set(JSON.parse(ls.get('vocab.seen') ?? '[]')); } catch { return new Set(); } };
const wroteIds = () => { try { return new Set(JSON.parse(ls.get('vocab.wrote') ?? '[]')); } catch { return new Set(); } };
const markSeen = (id) => { const a = seenIds(); if (!a.has(id)) { a.add(id); ls.set('vocab.seen', JSON.stringify([...a])); } };
const ttsOn = () => ls.get('tts') === '1';
const MODES = [['c', '객관식', '보기 4개 중에서 고르기'], ['w', '주관식', '직접 쓰기']];
const modesSel = () => { const v = ls.get('vocab.modes') ?? 'c,w'; const a = v.split(',').filter((x) => 'cw'.includes(x) && x); return a.length ? a : ['c', 'w']; };
const writeDir = () => (ls.get('vocab.dir') === 'en2ko' ? 'en2ko' : 'ko2en');
const builtin = () => Object.values(DAYS).flatMap((t) => parseDay(t).cards);
const cleanup = () => { unbind?.(); unbind = null; };

async function load() {
  cards = await store.listCards();
  byId = new Map(cards.map((c) => [c.id, c]));
  states = new Map((await store.getStates()).map((s) => [s.id, s]));
}

/* ---------- 홈 ---------- */
let extraSynced = false;
async function home() {
  cleanup(); clearInterval(timer);
  // 단어장 밖에서 모은 단어는 앱에 들어 있는 목록을 열 때마다 합친다(같은 id는 내용만 갱신, 학습 기록은 그대로).
  if (!extraSynced && EXTRA_CARDS.length) { await store.putCards(EXTRA_CARDS); extraSynced = true; }
  await load();
  // 2026-12-19 사용자 요청: DAY 1~5 진행 막대를 100%로(한 번만, 기존 기록은 그대로 두고 '푼 카드'에 더함).
  if (!ls.get('vocab.seed-d1-5')) {
    const ids = cards.filter((c) => !isExtra(c.day) && c.day <= 5).map((c) => c.id);
    if (ids.length) {
      const a = seenIds(); ids.forEach((id) => a.add(id)); ls.set('vocab.seen', JSON.stringify([...a]));
      const w = wroteIds(); ids.forEach((id) => w.add(id)); ls.set('vocab.wrote', JSON.stringify([...w]));
      ls.set('vocab.seed-d1-5', '1');
    }
  }
  const mode = await store.whenReady();
  const now = Date.now();
  const raw = await store.getSession().catch(() => null);
  saved = raw && restoreSession(raw, byId, now) ? describeSaved(raw) : null;
  if (raw && !saved) await store.clearSession().catch(() => {});
  const ago = saved ? Math.max(1, Math.round((now - saved.savedAt) / 60000)) : 0;
  const due = dueCards([...states.values()], now).filter((s) => byId.has(s.id));
  const days = [...new Set(cards.map((c) => c.day))].sort((a, b) => a - b);
  const weak = weakList(cards, [...states.values()]);
  const streak = computeStats(cards, [...states.values()], await store.listLogs(), now).streak;
  const bi = builtin(); const biIds = new Set(bi.map((c) => c.id));
  const stale = bi.length && cards.length && cards.some((c) => !isExtra(c.day) && !biIds.has(c.id));
  const seen = seenIds(); const wrote = wroteIds();
  const tileOf = (d) => {
    const all = cards.filter((c) => c.day === d);
    const pc = (n) => Math.round((n / all.length) * 100);
    const pk = pc(all.filter((c) => seen.has(c.id)).length);
    const wr = pc(all.filter((c) => states.has(c.id) || wrote.has(c.id)).length);
    const full = !isExtra(d) || all.length >= 10;
    return `<button class="tile" data-day="${d}"><b>${dayName(d)}</b><span>${all.length}${full ? '장' : '/10장'}</span>
      <div class="meter pk"><i style="width:${pk}%"></i></div><div class="meter wr"><i style="width:${wr}%"></i></div>
      <small><em class="pk">객관식 ${pk}%</em><em class="wr">주관식 ${wr}%</em></small></button>`;
  };
  const tiles = days.filter((d) => !isExtra(d)).map(tileOf).join('');
  const extraTiles = days.filter(isExtra).map(tileOf).join('');
  root.innerHTML = `
    ${mode === 'memory' ? '<p class="banner ng"><b>이 방식으로 열면 기록이 저장되지 않습니다.</b> 크롬이나 삼성 인터넷으로 열어 주세요.</p>' : ''}
    <header class="hero"><div><small>위더스 일일 테스트</small><h1>오늘의 학습</h1></div>${streak ? `<div class="streak">🔥 ${streak}일</div>` : ''}</header>
    ${stale ? `<div class="panel warnp"><p><b>예전 단어가 남아 있습니다.</b> 내장된 고등 1단계 단어로 바꿀까요? (예전 단어와 그 기록은 지워집니다)</p><div class="btns"><button id="swap" class="primary">고등 1단계로 바꾸기</button></div></div>` : ''}
    ${saved ? `<div class="panel resume"><p><b>하던 학습이 있어요</b><br>${saved.day == null ? '복습·연습' : dayName(saved.day)} · ${PHASE_NAME[saved.phase]} ${saved.finished}/${saved.total} <small>${ago}분 전</small></p>
      <div class="btns"><button id="discard" class="ghostb">버리기</button><button id="resume" class="primary">이어서 하기</button></div></div>` : ''}
    <div class="panel">
      <div class="row2"><div><b>복습할 카드 ${due.length}장</b><small>틀린 카드 ${due.filter(isTroubled).length}장 중심 · DAY 학습 앞에 최대 ${REVIEW_CAP_IN_DAY}장</small></div>
      <button id="rv" class="${due.length ? 'primary' : ''}" ${due.length ? '' : 'disabled'}>복습만</button></div>
    </div>
    <h2>DAY 학습</h2>
    <div class="grid">${tiles || `<div class="panel"><p class="empty">저장된 단어가 없습니다.</p>${bi.length ? '<button id="seed" class="primary">내장 고등 1단계 DAY 1~15 불러오기</button>' : '<p class="meta">아래 "기록 가져오기"로 단어 파일(JSON)을 불러오세요.</p>'}</div>`}</div>
    ${extraTiles ? `<h2>내가 모은 단어</h2><div class="grid">${extraTiles}</div>` : ''}
    <h2>따로 연습</h2>
    <div class="btns"><button id="wk" ${weak.length ? '' : 'disabled'}>오답 노트 ${weak.length}</button><button id="st">통계</button>${cards.some((c) => c.morphs || c.type === 'suffix') ? '<button id="pr">어원·접미사</button>' : ''}</div>
    <details class="panel"><summary>시험 대비 (고른 DAY 전체를 힌트 없이)</summary>
      <div>${days.map((d) => `<label class="chk"><input type="checkbox" data-cram value="${d}"> ${dayName(d)}</label>`).join(' ')}</div>
      <div class="btns"><button id="cram" disabled>시험 대비 시작</button></div>
      <label class="chk">시험 날짜 <input type="date" id="exam" value="${esc(ls.get('examDay', ''))}"></label>
      <p class="meta">시험 날짜를 정하면 복습이 시험 전날까지 몰리도록 당겨집니다.</p>
      <label class="chk">복습 간격 <select id="srsmod" class="sel">${[['0.8', '촘촘 (복습 많이)'], ['1', '보통'], ['1.25', '느슨 (복습 적게)']].map(([v, n]) => `<option value="${v}" ${String(srsMod()) === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label></details>
    <details class="panel"><summary>설정 · 기록 관리</summary>
      <label class="sw"><input type="checkbox" id="fx-sound" ${fxOn('sound') ? 'checked' : ''}><span></span> 효과음</label>
      <label class="sw"><input type="checkbox" id="fx-haptic" ${fxOn('haptic') ? 'checked' : ''}><span></span> 진동</label>
      ${canSpeak() ? `<label class="sw"><input type="checkbox" id="tts" ${ttsOn() ? 'checked' : ''}><span></span> 카드를 뒤집으면 발음 자동 재생</label>` : ''}
      <div class="btns"><button id="exp">기록 내보내기</button><button id="imp">기록 가져오기</button><input type="file" id="impf" accept="application/json,.json" hidden></div>
      <p class="meta" id="note"></p></details>`;
  const on = (id, fn, ev = 'click') => document.getElementById(id)?.addEventListener(ev, fn);
  root.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => renderSetup(Number(b.dataset.day))));
  on('seed', async () => { await store.putCards(bi); home(); });
  on('swap', async () => {
    if (!(await askOk('예전 단어와 그 학습 기록을 지우고 고등 1단계 단어로 바꿉니다.'))) return;
    const keep = [...states.values()].filter((s) => biIds.has(s.id) || byId.get(s.id)?.day >= EXTRA_BASE);
    await store.importAll({ cards: [...bi, ...cards.filter((c) => isExtra(c.day))], states: keep, logs: await store.listLogs() });
    await store.clearSession().catch(() => {});
    home();
  });
  on('resume', resume);
  on('discard', async () => { if (await askOk('하던 학습을 버릴까요? (이미 저장된 복습 기록은 유지됩니다)', { ok: '버리기' })) { await store.clearSession(); home(); } });
  on('rv', () => start(null));
  const boxes = [...root.querySelectorAll('[data-cram]')];
  boxes.forEach((b) => b.addEventListener('change', () => { document.getElementById('cram').disabled = !boxes.some((x) => x.checked); }));
  on('cram', () => startCram(boxes.filter((x) => x.checked).map((x) => Number(x.value))));
  on('exp', exportBackup);
  on('imp', () => document.getElementById('impf').click());
  on('impf', (e) => importBackup(e.target.files[0]), 'change');
  on('tts', (e) => ls.set('tts', e.target.checked ? '1' : '0'), 'change');
  on('fx-sound', (e) => { setFx('sound', e.target.checked); if (e.target.checked) feedback('correct'); }, 'change');
  on('fx-haptic', (e) => { setFx('haptic', e.target.checked); if (e.target.checked) feedback('know'); }, 'change');
  on('wk', startWeak); on('pr', startPractice); on('st', showStats);
  on('exam', (e) => ls.set('examDay', e.target.value || null), 'change');
  on('srsmod', (e) => ls.set('srsMod', e.target.value), 'change');
}

// 학습지 표의 영어 칸마다 발음 듣기(🔊). 눌러도 뜻 테이프는 그대로 둔다.
function addSpeakers(ul) {
  if (!canSpeak()) return;
  ul.querySelectorAll('td.f:not(.root)').forEach((td) => {
    const w = td.textContent.replace(/↔/g, ',').trim();
    if (w) td.insertAdjacentHTML('beforeend', `<button class="spk inline" data-w="${esc(w)}" aria-label="발음 듣기">🔊</button>`);
  });
}

/* ---------- 세션 ---------- */
// DAY를 누르면 먼저 학습 방법(암기·객관식·주관식)과 방향(한→영·영→한)을 고른다.
function renderSetup(day) {
  const sel = new Set(modesSel());
  const list = cards.filter((c) => c.day === day);
  const n = list.length;
  const tape = ls.get('vocab.tape') !== '0';
  root.innerHTML = `<div class="dayhead"><div class="top"><button class="x" id="back" aria-label="뒤로">✕</button><b>${dayName(day)}</b><span class="cnt">${n}장</span></div>
    <label class="sw"><input type="checkbox" id="tape" ${tape ? 'checked' : ''}><span></span> 테이프(뜻 가리기)</label></div>
    <div id="pv" class="ws ${tape ? 'tape' : ''}">${worksheetHtml(list, window.innerWidth < 560)}</div>
    <div class="sheet" id="sheet"></div>`;
  const drawSheet = () => {
    const dirOn = sel.has('c') || sel.has('w');
    const sh = document.getElementById('sheet');
    sh.innerHTML = `<div class="sheet-body"><div class="modes">${MODES.map(([k, name, desc]) => `<button class="mode${sel.has(k) ? ' on' : ''}" data-k="${k}" aria-pressed="${sel.has(k)}"><b>${name}</b><small>${desc}</small></button>`).join('')}</div>
      ${dirOn ? `<div class="seg" role="group" aria-label="방향"><button data-dir="ko2en" class="${writeDir() === 'ko2en' ? 'on' : ''}">한 → 영<small>뜻을 보고 영어</small></button><button data-dir="en2ko" class="${writeDir() === 'en2ko' ? 'on' : ''}">영 → 한<small>영어를 보고 뜻</small></button></div>` : ''}
      </div>
      <div class="btns"><button id="go" class="primary" ${sel.size ? '' : 'disabled'}>테스트 시작</button></div>`;
    root.querySelectorAll('.mode').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.k; sel.has(k) ? sel.delete(k) : sel.add(k); feedback('tap'); drawSheet(); }));
    root.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => { ls.set('vocab.dir', b.dataset.dir); feedback('tap'); drawSheet(); }));
    document.getElementById('go').addEventListener('click', () => {
      ls.set('vocab.modes', MODES.map(([k]) => k).filter((k) => sel.has(k)).join(','));
      start(day, { pre: false, choose: sel.has('c'), write: sel.has('w') });
    });
  };
  const ul = document.getElementById('pv'); const box = document.getElementById('tape');
  box.addEventListener('change', () => {
    ul.classList.toggle('tape', box.checked);
    ul.querySelectorAll('.b.show').forEach((td) => td.classList.remove('show'));
    ls.set('vocab.tape', box.checked ? '1' : '0');
  });
  addSpeakers(ul);
  ul.addEventListener('click', (e) => { const sp = e.target.closest('.spk'); if (sp) { e.stopPropagation(); speak({ front: sp.dataset.w }, sp.dataset.w); feedback('tap'); return; } const td = e.target.closest('td'); const b = td && (td.classList.contains('b') ? td : td.nextElementSibling?.classList.contains('b') ? td.nextElementSibling : null); if (b) { b.classList.toggle('show'); feedback('tap'); } });
  document.getElementById('back').addEventListener('click', home);
  drawSheet();
}

function start(day, o = { pre: true, choose: false, write: true }) {
  const now = Date.now();
  let due = dueCards([...states.values()], now, 99, 3).map((s) => byId.get(s.id)).filter(Boolean);
  const todays = day == null ? [] : cards.filter((c) => c.day === day);
  if (todays.length) due = due.filter((c) => c.day !== day).slice(0, REVIEW_CAP_IN_DAY);
  const phases = [];
  if (due.length && (day == null || o.write)) phases.push({ id: 'review', items: due, mode: 'typed', hints: true, updates: true });
  if (todays.length) {
    if (o.pre) phases.push({ id: 'preview', items: todays });
    if (o.choose) phases.push({ id: 'pick', items: shuffle(todays, now + 5), mode: 'pick', rounds: true });
    if (o.write) phases.push({ id: 'write', items: [], lazy: true, mode: 'typed', hints: true, updates: true, rounds: true });
  }
  launch(day, phases, now);
}

const persist = () => { if (sess?.cur) store.putSession(serializeSession(sess, Date.now())).catch(() => {}); };
document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });
window.addEventListener('pagehide', persist);

async function resume() {
  const raw = await store.getSession();
  const s = raw && restoreSession(raw, byId, Date.now());
  if (!s) return home();
  sess = s;
  clearInterval(timer); timer = setInterval(tick, 1000);
  if (sess.cur.id === 'preview') renderPreview(sess.cur); else step();
}

async function launch(day, phases, now) {
  if (saved && !(await askOk('하던 학습이 있습니다. 새로 시작하면 그 진행은 사라집니다. 계속할까요?', { ok: '새로 시작' }))) return;
  sess = { day, phases, pi: -1, t0: now, seen: new Set(), done: [] };
  clearInterval(timer); timer = setInterval(tick, 1000);
  nextPhase();
}

async function exportBackup() {
  await load();
  const data = makeBackup({ ...(await store.exportAll()), examDay: ls.get('examDay') }, Date.now());
  const d = new Date();
  const fname = `vocab-backup-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
  try { await downloadJson(data, fname); } catch {
    document.getElementById('note').innerHTML = '파일 저장이 안 되어 글자로 보여 드립니다. 전체를 복사해 메모 앱 등에 보관하세요.<textarea readonly rows="6" style="width:100%"></textarea>';
    document.querySelector('#note textarea').value = JSON.stringify(data);
    return;
  }
  document.getElementById('note').textContent = `내보냈습니다: 카드 ${data.cards.length}장, 학습 상태 ${data.states.length}개, 세션 기록 ${data.logs.length}개`;
}

async function importBackup(file) {
  if (!file) return;
  const note = document.getElementById('note');
  let data;
  try { data = JSON.parse(await file.text()); } catch { note.textContent = '파일을 읽지 못했습니다(JSON 형식이 아님).'; return; }
  const v = validateBackup(data);
  if (!v.ok) { note.textContent = v.error; return; }
  if (!(await askOk(`지금 기록을 지우고 이 파일로 바꿉니다. (카드 ${v.counts.cards}장, 상태 ${v.counts.states}개, 기록 ${v.counts.logs}개)`))) return;
  await store.importAll(data);
  await store.clearSession().catch(() => {});
  ls.set('examDay', data.settings?.examDay || null);
  await home();
  document.getElementById('note').textContent = '가져왔습니다.';
}

function startCram(daysSel) {
  const pool = cards.filter((c) => daysSel.includes(c.day));
  const weakFirst = shuffle(pool, Date.now()).sort((a, b) => Number(states.get(b.id)?.weak ?? 0) - Number(states.get(a.id)?.weak ?? 0));
  if (weakFirst.length) launch(null, [{ id: 'cram', items: weakFirst, mode: 'typed', hints: false, updates: true }], Date.now());
}
function startWeak() {
  const items = weakList(cards, [...states.values()]);
  if (items.length) launch(null, [{ id: 'weak', items, mode: 'typed', hints: true, updates: true, rounds: true }], Date.now());
}
function startPractice() {
  const now = Date.now(); const phases = [];
  const rq = makeRootQuestions(cards, cards, 12, now); if (rq.length) phases.push({ id: 'roots', items: rq, mode: 'mcq' });
  const ri = makeRuleItems(cards, 10, now + 1); if (ri.length) phases.push({ id: 'rules', items: ri, mode: 'rule' });
  if (phases.length) launch(null, phases, now);
}
async function showStats() {
  await load();
  const s = computeStats(cards, [...states.values()], await store.listLogs(), Date.now());
  root.innerHTML = statsHtml(s, weakList(cards, [...states.values()], 30));
  document.getElementById('hm').addEventListener('click', home);
}

function tick() {
  const el = document.getElementById('timer');
  if (!el || !sess) return;
  const ms = Date.now() - sess.t0;
  const f = (v) => `${Math.floor(v / 60000)}:${String(Math.floor(v / 1000) % 60).padStart(2, '0')}`;
  el.textContent = sess.day == null ? f(ms) : `${f(ms)} / ${f(DAY_GOAL_SEC * 1000)}`;
  el.className = sess.day != null && ms > DAY_GOAL_SEC * 1000 ? 'over' : '';
}

/* ---------- 단계 전환 ---------- */
function buildWrite(p) {
  const recall = sess.phases.find((x) => x.id === 'recall');
  const grades = recall?.run?.results?.() ?? new Map();
  const todays = cards.filter((c) => c.day === sess.day);
  const review0 = sess.phases.find((x) => x.id === 'review');
  const { items } = pickWrite(todays, { recallGrades: grades, written: new Set([...states.values()].filter((s) => s.lastReview != null).map((s) => s.id)), reviewCount: review0?.items.length ?? 0, budgetSec: Infinity, leech: new Set([...states.values()].filter((s) => s.leech).map((s) => s.id)) });
  const inWrite = new Set(items.map((c) => c.id));
  // 쓰기에서 빠진 카드는 암기 결과로 복습 일정을 잡는다(알아요 → 알았다).
  for (const c of todays) if (!inWrite.has(c.id) && grades.has(c.id)) record(c, grades.get(c.id), true);
  p.items = shuffle(items, sess.t0 + 7); p.lazy = false;
}

function nextPhase() {
  cleanup();
  if (sess.cur?.run) sess.done.push(sess.cur);
  const prev = sess.cur;
  sess.pi += 1;
  const p = sess.phases[sess.pi];
  if (!p) return finish();
  sess.cur = p;
  if (p.lazy) buildWrite(p);
  if (p.id === 'preview') { persist(); return renderPreview(p); }
  if (!p.items.length) return nextPhase();
  p.run = createRun(p.items, { rounds: !!p.rounds });
  persist();
  step();
}

function shell(html, { bar = true } = {}) {
  const p = sess.cur;
  const pr = p.run ? p.run.progress() : { total: 1, finished: 0 };
  root.innerHTML = `<div class="top"><button class="x" id="quit" aria-label="나가기">✕</button>
      <div class="pbar"><i style="width:${bar ? (pr.finished / pr.total) * 100 : 0}%"></i></div>
      <span class="cnt">${bar ? `${pr.finished}/${pr.total}` : ''}</span></div>
    <div class="sub-top"><b>${PHASE_NAME[p.id]}</b></div>
    <div class="stage">${html}</div>`;
  document.getElementById('quit').addEventListener('click', () => { persist(); home(); });
  tick();
}

function step() {
  cleanup();
  const p = sess.cur;
  const card = p.run.current();
  if (!card) return nextPhase();
  if (p.mode === 'flip') return renderFlip(card);
  if (p.mode === 'mcq') return renderMcq(card);
  if (p.mode === 'pick') return renderPick(card);
  if (p.mode === 'rule') return renderRule(card);
  return renderTyped(card);
}

/* ---------- 예습(테이프) ---------- */
function renderPreview(p) {
  const tape = ls.get('vocab.tape') !== '0';
  shell(`<div id="pv" class="ws ${tape ? 'tape' : ''}">${worksheetHtml(p.items, window.innerWidth < 560)}</div>
    <div class="btns sticky tapebar"><label class="sw"><input type="checkbox" id="tape" ${tape ? 'checked' : ''}><span></span> 테이프</label><button id="go" class="primary">다 외웠어요 ▶</button></div>`, { bar: false });
  const ul = document.getElementById('pv'); const box = document.getElementById('tape');
  box.addEventListener('change', () => {
    ul.classList.toggle('tape', box.checked);
    ul.querySelectorAll('.b.show').forEach((td) => td.classList.remove('show'));
    ls.set('vocab.tape', box.checked ? '1' : '0');
  });
  addSpeakers(ul);
  ul.addEventListener('click', (e) => { const sp = e.target.closest('.spk'); if (sp) { e.stopPropagation(); speak({ front: sp.dataset.w }, sp.dataset.w); feedback('tap'); return; } const td = e.target.closest('td'); const b = td && (td.classList.contains('b') ? td : td.nextElementSibling?.classList.contains('b') ? td.nextElementSibling : null); if (b) { b.classList.toggle('show'); feedback('tap'); } });
  document.getElementById('go').addEventListener('click', nextPhase);
}

/* ---------- 암기(카드 뒤집기 + 밀기) ---------- */
function renderFlip(card) {
  const p = sess.cur;
  const again = p.run.attempts(card.id) > 0;
  shell(flipCardHtml(card, { hint: again ? '다시 나온 카드예요' : '카드를 눌러 뒤집기' }));
  const el = document.getElementById('fc');
  const sw = bindSwipe(el, {
    onFlip: (back) => { feedback('flip'); if (back && ttsOn() && card.type !== 'proverb') speak(card, card.type === 'antonym' ? card.b : undefined); },
    onSpeak: (w) => speak(card, w || undefined),
    onDecide: (g) => { p.run.submit(g); persist(); step(); },
  });
  root.querySelectorAll('.judge [data-g]').forEach((b) => b.addEventListener('click', () => sw.decide(Number(b.dataset.g))));
  unbind = () => sw.off();
}

/* ---------- 쓰기(스펠링·반의어·뜻·빈칸) ---------- */
// 쓰기 방향(한→영 / 영→한)은 단어·연결사·어원·속담·표현에 적용한다.
// 반의어(스펠링 + 뜻)와 Idioms(문장 보고 뜻)는 시험 형식 그대로라 방향과 무관하다.
function typedKind(card, dir = 'ko2en') {
  if (card.type === 'antonym') return 'antonym';
  if (card.type === 'idiom') return 'meaning';
  if (dir === 'en2ko') return 'meaning';
  if (card.type === 'proverb') return 'cloze';
  return 'spell';
}
const inputAttr = 'autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false"';
const spkBtn = (w = '') => (canSpeak() ? `<button class="spk inline" data-word="${esc(w)}" aria-label="발음 듣기">🔊</button>` : '');

function renderTyped(card) {
  const p = sess.cur;
  const kind = typedKind(card, p.id === 'write' ? writeDir() : 'ko2en');
  const cloze = kind === 'cloze' ? makeCloze(card) : null;
  const rev = kind === 'antonym' && hash(`${card.id}:${p.run.attempts(card.id)}:${sess.t0}`) % 2 === 1;
  const show = kind === 'antonym' ? (rev ? { w: card.b, ko: card.bKo } : { w: card.a, ko: card.aKo }) : null;
  const want = kind === 'antonym' ? (rev ? { w: card.a, ko: card.aKo } : { w: card.b, ko: card.bKo }) : null;
  const chip = `<span class="chip t-${card.type}">${esc(TYPE_LABEL[card.type] ?? card.type)}${card.type === 'root' && card.pos ? ` · ${esc(card.pos)}` : ''}</span>`;
  const again = p.run.attempts(card.id) > 0 ? '<span class="chip again">다시</span>' : '';
  let q = '';
  if (kind === 'spell') q = `<div class="qko">${esc(card.back)}</div><div class="hint" id="hint"></div><input class="ans" id="a1" ${inputAttr} placeholder="영어로 쓰기">`;
  if (kind === 'meaning') q = `<div class="qen">${esc(card.front)} ${spkBtn()}</div>${ipaHtml(card)}<div class="hint" id="hint"></div><input class="ans ko" id="a1" autocomplete="off" placeholder="뜻을 한국어로 쓰기">`;
  if (kind === 'antonym') q = `<div class="qen">${esc(show.w)} ${spkBtn(show.w)}</div><div class="sub">${esc(show.ko)}</div><p class="ask">반의어의 <b>스펠링</b>과 <b>뜻</b>을 쓰세요</p><div class="hint" id="hint"></div>
    <input class="ans" id="a1" ${inputAttr} placeholder="반의어 (영어)"><input class="ans ko" id="a2" autocomplete="off" placeholder="반의어의 뜻">`;
  if (kind === 'cloze') q = `<div class="qko small">${esc(card.back)}</div><div class="cloze" id="cz">${clozeHtml(cloze)}</div>`;
  const canHint = p.hints && (kind === 'spell' || kind === 'antonym');
  shell(`<div class="qcard enter">${chip}${again}${q}</div>
    <div class="btns">${canHint ? '<button id="hb">힌트</button>' : ''}<button id="idk" class="ghostb">모르겠어요</button><button id="sb" class="primary">확인</button></div>`);
  const inputs = () => [...root.querySelectorAll(cloze ? 'input.blank' : 'input.ans')];
  setTimeout(() => inputs()[0]?.focus(), 30);
  root.querySelectorAll('.spk').forEach((b) => b.addEventListener('click', () => speak(card, b.dataset.word || undefined)));
  let hints = 0;
  let overridden = false;
  const tq = Date.now();

  const judge = (vals) => {
    if (kind === 'cloze') { const r = checkCloze(cloze, vals); return { ok: r.ok, each: r.each }; }
    if (kind === 'spell') { const ok = checkTyped(card, vals[0], cards).ok; return { ok, each: [ok] }; }
    if (kind === 'meaning') { const m = checkMeaning(vals[0], card.back); return { ok: m.ok, each: [m.ok], soft: [true] }; }
    const s1 = variants(want.w).map(normalize).includes(normalize(vals[0]));
    const s2 = checkMeaning(vals[1], want.ko).ok;
    return { ok: s1 && s2, each: [s1, s2], soft: [false, true] };
  };

  const submit = (giveUp = false) => {
    document.removeEventListener('keydown', onEnter);
    const vals = inputs().map((i) => (giveUp ? '' : i.value.trim()));
    const res = judge(vals);
    let grade = gradeTyped(res.ok, hints);
    const fast = Date.now() - tq <= (EASY_SEC[kind] ?? 10) * 1000;
    const easy = () => (grade === 2 && fast && !overridden ? 3 : grade);
    feedback(res.ok ? 'correct' : 'wrong');
    const mine = vals.map((v, i) => (v ? `<span class="${res.each[i] ? 'ok' : 'ng strike'}">${esc(v)}</span>` : '<span class="ng">(빈칸)</span>')).join(' · ');
    const canOverride = !res.ok && !giveUp && (res.soft ?? []).some((s, i) => s && !res.each[i] && vals[i]) && res.each.every((e, i) => e || (res.soft ?? [])[i]);
    const body = kind === 'cloze' ? `<div class="cloze">${clozeHtml(cloze, vals, res.each)}</div><p class="meta">${esc(card.back)}</p>`
      : kind === 'antonym' ? `<p class="mine">내 답: ${mine}</p>${answerHtml(card)}`
        : `${!res.ok && vals[0] ? `<p class="mine">내 답: ${mine}</p>` : ''}${answerHtml(card)}`;
    shell(`<div class="qcard ${res.ok ? 'good' : 'bad shake'}"><div class="verdict ${res.ok ? 'ok' : 'ng'}"><span class="mark">${res.ok ? '✓' : '✕'}</span>${res.ok ? '정답' : giveUp ? '정답 확인' : '오답'}</div>${body}</div>
      <div class="btns">${canOverride ? '<button id="ov" class="ghostb">내 답도 맞아요</button>' : ''}${canSpeak() ? '<button id="sp" class="ghostb sq">🔊</button>' : ''}<button id="nx" class="primary">다음</button></div>`);
    if (p.updates && !sess.seen.has(p.id + card.id)) {
      const before = states.get(card.id) ?? newState(card.id, Date.now());
      const nx = review(before, easy(), Date.now(), srsOpts());
      document.querySelector('.qcard')?.insertAdjacentHTML('beforeend', `<p class="meta next">${easy() === 3 ? '쉬운 단어예요 · ' : ''}다음 복습 ${whenText(nx.due, Date.now())}${nx.leech && !before.leech ? '<br>자꾸 틀려서 따로 모아 둘게요' : ''}</p>`);
    }
    if (ttsOn() && kind !== 'cloze') speak(card, want?.w);
    let left = false;
    const next = () => {
      if (left) return; left = true;
      clearTimeout(auto); document.removeEventListener('keydown', onNext);
      record(card, easy());
      p.run.submit(grade); persist(); step();
    };
    const onNext = (e) => { if (e.key === 'Enter') { e.preventDefault(); next(); } };
    document.getElementById('nx').addEventListener('click', next);
    document.getElementById('sp')?.addEventListener('click', () => speak(card, want?.w));
    document.getElementById('ov')?.addEventListener('click', () => { grade = gradeTyped(true, hints); overridden = true; feedback('correct'); next(); });
    setTimeout(() => document.addEventListener('keydown', onNext), 0);
    const auto = res.ok ? setTimeout(next, kind === 'spell' ? 900 : 1600) : null;
    unbind = () => { clearTimeout(auto); document.removeEventListener('keydown', onNext); };
  };
  const onEnter = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const list = inputs(); const i = list.indexOf(document.activeElement);
    if (i >= 0 && i < list.length - 1) list[i + 1].focus(); else submit();
  };
  document.addEventListener('keydown', onEnter);
  unbind = () => document.removeEventListener('keydown', onEnter);
  document.getElementById('sb').addEventListener('click', () => submit());
  document.getElementById('idk').addEventListener('click', () => submit(true));
  document.getElementById('hb')?.addEventListener('click', () => {
    hints = Math.min(MAX_HINT, hints + 1);
    document.getElementById('hint').textContent = kind === 'antonym' ? hintWord(want.w, hints) : hintFor(card, hints);
    feedback('tap'); inputs()[0].focus();
  });
}

/* ---------- 어원 4지선다(옛 형식 카드) ---------- */
function renderMcq(q) {
  shell(`<div class="qcard">${mcqHtml(q)}</div>`);
  const pick = (i) => {
    document.removeEventListener('keydown', onKey);
    const ok = i === q.answer;
    feedback(ok ? 'correct' : 'wrong');
    sess.cur.run.submit(ok ? 2 : 0); persist();
    root.querySelectorAll('.opt').forEach((b) => {
      b.disabled = true;
      if (Number(b.dataset.i) === q.answer) b.classList.add('right'); else if (Number(b.dataset.i) === i) b.classList.add('wrong');
    });
    root.querySelector('#opts').insertAdjacentHTML('afterend', '<div class="btns"><button id="nx" class="primary">다음</button></div>');
    const nx = () => { document.removeEventListener('keydown', onNext); step(); };
    const onNext = (e) => { if (e.key === 'Enter') { e.preventDefault(); nx(); } };
    document.getElementById('nx').addEventListener('click', nx);
    setTimeout(() => document.addEventListener('keydown', onNext), 0);
  };
  const onKey = (e) => { if ('1234'.includes(e.key) && e.key) pick(Number(e.key) - 1); };
  root.querySelectorAll('.opt').forEach((b) => b.addEventListener('click', () => pick(Number(b.dataset.i))));
  document.addEventListener('keydown', onKey);
  unbind = () => document.removeEventListener('keydown', onKey);
}

/* ---------- 고르기(중간 단계): 영→한, 한→영 4지선다 ---------- */
function renderPick(card) {
  const p = sess.cur;
  const dir = writeDir() === 'en2ko' ? 'ek' : 'ke';
  const q = makeChoice(card, dir, cards, choiceSeed(card, p.run.attempts(card.id), sess.t0));
  if (!q) { p.run.submit(2); persist(); return step(); }   // 오답으로 쓸 단어가 모자라면 건너뛴다
  const chip = `<span class="chip t-${card.type}">${esc(TYPE_LABEL[card.type] ?? card.type)}</span>`;
  const again = p.run.attempts(card.id) > 0 ? '<span class="chip again">다시</span>' : '';
  const ask = dir === 'ek'
    ? `<div class="qen">${esc(card.front)} ${spkBtn()}</div>${ipaHtml(card)}<p class="ask">뜻을 고르세요</p>`
    : `<div class="qko">${esc(card.back)}</div><p class="ask">영어를 고르세요</p>`;
  const opts = q.options.map((o, i) => `<button class="opt${dir === 'ke' ? ' en' : ''}" data-i="${i}">${i + 1}. ${esc(o)}</button>`).join('');
  shell(`<div class="qcard enter">${chip}${again}${ask}<div id="opts">${opts}</div></div>`);
  root.querySelectorAll('.spk').forEach((b) => b.addEventListener('click', () => speak(card)));
  let timer2 = null; let left = false;
  const go = () => { if (left) return; left = true; clearTimeout(timer2); document.removeEventListener('keydown', onNext); step(); };
  const onNext = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
  const pick = (i) => {
    document.removeEventListener('keydown', onKey);
    const ok = i === q.answer;
    feedback(ok ? 'correct' : 'wrong');
    p.run.submit(ok ? 2 : 0); markSeen(card.id); persist();
    root.querySelectorAll('.opt').forEach((b) => {
      b.disabled = true;
      if (Number(b.dataset.i) === q.answer) b.classList.add('right'); else if (Number(b.dataset.i) === i) b.classList.add('wrong');
    });
    if (ttsOn() && dir === 'ek') speak(card);
    if (ok) { timer2 = setTimeout(go, 650); return; }
    root.querySelector('#opts').insertAdjacentHTML('afterend', '<div class="btns"><button id="nx" class="primary">다음</button></div>');
    document.getElementById('nx').addEventListener('click', go);
    setTimeout(() => document.addEventListener('keydown', onNext), 0);
  };
  const onKey = (e) => { if ('1234'.includes(e.key) && e.key) pick(Number(e.key) - 1); };
  root.querySelectorAll('.opt').forEach((b) => b.addEventListener('click', () => pick(Number(b.dataset.i))));
  document.addEventListener('keydown', onKey);
  unbind = () => { clearTimeout(timer2); document.removeEventListener('keydown', onKey); document.removeEventListener('keydown', onNext); };
}

/* ---------- 접미사 규칙(옛 형식 카드) ---------- */
function renderRule(card) {
  let hint = 0;
  shell(`<div class="qcard">${ruleHtml(card)}</div><div class="btns"><button id="hb">힌트</button><button id="idk" class="ghostb">모르겠어요</button><button id="sb" class="primary">확인</button></div>`);
  const input = document.getElementById('ans'); input.focus();
  const submit = (giveUp) => {
    document.removeEventListener('keydown', onEnter);
    const res = checkTyped(card, giveUp ? '' : input.value, cards);
    feedback(res.ok ? 'correct' : 'wrong');
    sess.cur.run.submit(gradeTyped(res.ok, hint)); persist();
    shell(`<div class="qcard ${res.ok ? 'good' : 'bad shake'}"><div class="verdict ${res.ok ? 'ok' : 'ng'}"><span class="mark">${res.ok ? '✓' : '✕'}</span>${res.ok ? '정답' : '오답'}</div>${answerHtml(card)}</div>
      <div class="btns"><button id="nx" class="primary">다음</button></div>`);
    const nx = () => { document.removeEventListener('keydown', onNext); step(); };
    const onNext = (e) => { if (e.key === 'Enter') { e.preventDefault(); nx(); } };
    document.getElementById('nx').addEventListener('click', nx);
    setTimeout(() => document.addEventListener('keydown', onNext), 0);
  };
  const onEnter = (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(false); } };
  document.addEventListener('keydown', onEnter);
  unbind = () => document.removeEventListener('keydown', onEnter);
  document.getElementById('sb').addEventListener('click', () => submit(false));
  document.getElementById('idk').addEventListener('click', () => submit(true));
  document.getElementById('hb').addEventListener('click', () => { hint = 2; document.getElementById('hint').textContent = hintFor(card, 2); input.focus(); });
}

/* ---------- 복습 일정 갱신(첫 시도만) ---------- */
async function record(card, grade, force = false) {
  const p = sess.cur;
  if (!force && (!p.updates || sess.seen.has(p.id + card.id))) return;
  sess.seen.add(p.id + card.id);
  const next = review(states.get(card.id) ?? newState(card.id, Date.now()), grade, Date.now(), srsOpts());
  states.set(card.id, next);
  await store.putState(next);
}

/* ---------- 마무리 ---------- */
async function finish() {
  cleanup(); clearInterval(timer);
  saved = null;
  await store.clearSession().catch(() => {});
  const ms = Date.now() - sess.t0;
  const get = (id) => sess.done.find((p) => p.id === id);
  const stat = (id) => {
    const r = get(id)?.run?.results();
    if (!r) return null;
    const v = [...r.values()];
    return { n: v.length, ok: v.filter((g) => g === 2).length, ids: [...r.entries()].filter(([, g]) => g === 0).map(([k]) => k) };
  };
  const rv = stat('review'), rc = stat('recall'), wr = stat('write'), rt = stat('roots'), ru = stat('rules'), wk = stat('weak'), cr = stat('cram'), pk = stat('pick');
  const main = wr ?? pk ?? cr ?? wk ?? rv ?? rt ?? rc;
  const weak = [...new Set([...(rv?.ids ?? []), ...(pk?.ids ?? []), ...(wr?.ids ?? []), ...(wk?.ids ?? []), ...(cr?.ids ?? [])])].map((id) => byId.get(id)).filter(Boolean);
  const eod = addDays(startOfDay(Date.now()), 2);
  const tomorrow = [...states.values()].filter((s) => s.due < eod && s.lastReview != null).length;
  const brief = (x) => x && { n: x.n, ok: x.ok };
  await store.putLog({ at: Date.now(), day: sess.day, ms, review: brief(rv), recall: brief(rc), exam: brief(wr), roots: brief(rt), rules: brief(ru), weak: brief(wk), cram: brief(cr) });
  const pct = (s) => (s ? `${s.ok}/${s.n}` : '-');
  const mm = `${Math.floor(ms / 60000)}분 ${Math.floor(ms / 1000) % 60}초`;
  const ratio = main ? main.ok / Math.max(1, main.n) : 1;
  feedback('done');
  root.innerHTML = `${ratio >= 0.8 ? confettiHtml() : ''}<div class="result pop"><h1>${sess.day != null ? `${dayName(sess.day)} ` : ''}완료</h1>
    ${main ? ringHtml(ratio, '첫 시도 정답') : '<div class="big-emoji">📖</div>'}
    <table class="sum"><tr><td>걸린 시간</td><td>${mm}</td></tr>
    ${rv ? `<tr><td>복습</td><td>${pct(rv)}</td></tr>` : ''}
    ${rc ? `<tr><td>암기 알아요</td><td>${pct(rc)}</td></tr>` : ''}
    ${pk ? `<tr><td>객관식 첫 시도</td><td>${pct(pk)}</td></tr>` : ''}
    ${wr ? `<tr><td>쓰기 첫 시도</td><td>${pct(wr)}</td></tr>` : ''}
    ${rt ? `<tr><td>어원 문제</td><td>${pct(rt)}</td></tr>` : ''}
    ${ru ? `<tr><td>접미사 규칙</td><td>${pct(ru)}</td></tr>` : ''}
    ${wk ? `<tr><td>오답 노트</td><td>${pct(wk)}</td></tr>` : ''}
    ${cr ? `<tr><td>시험 대비</td><td>${pct(cr)}</td></tr>` : ''}
    <tr><td>내일까지 복습</td><td>${tomorrow}장</td></tr></table></div>
    <div class="panel">${weak.length ? `<h2>틀린 단어</h2><ul>${weak.map(cardRow).join('')}</ul>` : '<p class="ok">틀린 단어 없음</p>'}
    <div class="btns"><button id="hm" class="primary">처음으로</button></div></div>`;
  requestAnimationFrame(() => setTimeout(() => root.querySelectorAll('.ring .val').forEach((c) => { c.style.strokeDashoffset = c.dataset.to; }), 60));
  document.getElementById('hm').addEventListener('click', home);
  sess = null;
}

window.__studyHome = () => home().catch((e) => { root.innerHTML = `<p class="ng">화면을 그리지 못했습니다: ${esc(e.message)}</p>`; });
window.__study = { get sess() { return sess; }, current: () => sess?.cur?.run?.current() }; // 점검용
window.__studyHome();
