// 클래스카드식 카드 화면 조각: 3D 뒤집기 카드, 좌우로 밀기(알아요/몰라요), 결과 고리, 꽃가루.
// HTML 문자열을 만들고, bindSwipe 만 DOM 이벤트를 단다.
import { esc, TYPE_LABEL, ipaHtml, rootNote } from './render.js';
import { canSpeak } from './speech.js';
import { feedback } from './fx.js';

const spk = (word) => (canSpeak() ? `<button class="spk" data-word="${esc(word ?? '')}" aria-label="발음 듣기">🔊</button>` : '');

// 카드 앞면(영어)과 뒷면(뜻)
export function flipFaces(c) {
  const chip = `<span class="chip t-${c.type}">${esc(TYPE_LABEL[c.type] ?? c.type)}</span>`;
  if (c.type === 'antonym') {
    return {
      front: `${chip}<div class="w">${esc(c.a)}</div>${ipaHtml(c, c.a)}<div class="sub">${esc(c.aKo)}</div><div class="q">↔ 반의어는?</div>${spk(c.a)}`,
      back: `${chip}<div class="w">${esc(c.b)}</div>${ipaHtml(c, c.b)}<div class="mean">${esc(c.bKo)}</div><div class="sub">${esc(c.a)} (${esc(c.aKo)}) ↔ ${esc(c.b)}</div>${spk(c.b)}`,
    };
  }
  const long = c.front.length > 22;
  const note = rootNote(c);
  return {
    front: `${chip}<div class="w${long ? ' long' : ''}">${c.type === 'root' && c.morphs ? c.morphs.map(esc).join('<i>/</i>') : esc(c.front)}</div>${ipaHtml(c)}${spk()}`,
    back: `${chip}<div class="mean${c.back.length > 24 ? ' long' : ''}">${esc(c.back)}</div>${note ? `<div class="sub">${note}</div>` : ''}<div class="sub en">${esc(c.front)}</div>${spk()}`,
  };
}

export function flipCardHtml(c, { hint = '카드를 눌러 뒤집기' } = {}) {
  const f = flipFaces(c);
  return `<div class="deck">
    <div class="card ghost2"></div><div class="card ghost"></div>
    <div class="card fc enter" id="fc" tabindex="0">
      <div class="inner"><div class="face front">${f.front}</div><div class="face back">${f.back}</div></div>
      <div class="stamp know">알아요</div><div class="stamp dunno">몰라요</div>
    </div></div>
    <p class="tip">${esc(hint)} · 오른쪽으로 밀면 <b class="c-know">알아요</b>, 왼쪽은 <b class="c-dunno">몰라요</b></p>
    <div class="judge"><button class="dunno" data-g="0">몰라요</button><button class="know" data-g="2">알아요</button></div>`;
}

// 카드 끌기·뒤집기. onFlip(뒤집힘), onDecide(grade)를 부른다. 정리 함수를 돌려준다.
export function bindSwipe(el, { onFlip, onDecide, onSpeak }) {
  let x0 = 0, y0 = 0, dx = 0, drag = false, moved = false, done = false;
  const know = el.querySelector('.stamp.know'); const dunno = el.querySelector('.stamp.dunno');
  const paint = () => {
    el.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
    know.style.opacity = Math.max(0, Math.min(1, dx / 90));
    dunno.style.opacity = Math.max(0, Math.min(1, -dx / 90));
  };
  const flip = () => { el.classList.toggle('flipped'); onFlip?.(el.classList.contains('flipped')); };
  const decide = (g) => {
    if (done) return; done = true;
    feedback(g === 2 ? 'know' : 'dunno');
    const dir = g === 2 ? 1 : -1;
    el.classList.remove('enter'); el.classList.add('fly');
    if (g === 2) know.style.opacity = 1; else dunno.style.opacity = 1;
    el.style.transform = `translateX(${dir * (window.innerWidth + 200)}px) rotate(${dir * 28}deg)`;
    setTimeout(() => onDecide(g), 260);
  };
  const down = (e) => {
    if (e.target.closest('.spk')) return;
    drag = true; moved = false; x0 = e.clientX; y0 = e.clientY; dx = 0;
    el.classList.remove('enter', 'snap'); el.setPointerCapture?.(e.pointerId);
  };
  const move = (e) => {
    if (!drag) return;
    dx = e.clientX - x0;
    if (Math.abs(dx) > 8 || Math.abs(e.clientY - y0) > 8) moved = true;
    if (moved) paint();
  };
  const up = () => {
    if (!drag) return; drag = false;
    if (!moved) return flip();
    if (Math.abs(dx) > 90) return decide(dx > 0 ? 2 : 0);
    dx = 0; el.classList.add('snap'); paint();
  };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.querySelectorAll('.spk').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); onSpeak?.(b.dataset.word || null); }));
  const key = (e) => {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); }
    else if (e.key === 'ArrowRight' || e.key === '2') decide(2);
    else if (e.key === 'ArrowLeft' || e.key === '1') decide(0);
  };
  document.addEventListener('keydown', key);
  return { decide, flip, off: () => document.removeEventListener('keydown', key) };
}

// 결과 고리(0~1)
export function ringHtml(p, label) {
  const r = 52; const len = 2 * Math.PI * r;
  return `<div class="ring"><svg viewBox="0 0 120 120"><circle class="trk" cx="60" cy="60" r="${r}"/>
    <circle class="val" cx="60" cy="60" r="${r}" stroke-dasharray="${len.toFixed(1)}" stroke-dashoffset="${len.toFixed(1)}" data-to="${(len * (1 - p)).toFixed(1)}"/></svg>
    <div class="ring-t"><b>${Math.round(p * 100)}%</b><small>${esc(label)}</small></div></div>`;
}

export function confettiHtml(n = 36) {
  const colors = ['#1f4fd8', '#e03a2f', '#ffe35a', '#0b8a6a', '#14213d'];
  let s = '';
  for (let i = 0; i < n; i++) {
    const left = (i * 37) % 100; const delay = (i % 9) * 0.07; const rot = (i * 53) % 360; const dur = 1.1 + (i % 5) * 0.18;
    s += `<i style="left:${left}%;background:${colors[i % colors.length]};animation-delay:${delay}s;animation-duration:${dur}s;transform:rotate(${rot}deg)"></i>`;
  }
  return `<div class="confetti" aria-hidden="true">${s}</div>`;
}
