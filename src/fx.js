// 효과음(Web Audio로 직접 합성, 음원 파일 없음)과 진동. 설정은 이 기기에 기억한다.
// 소리·진동이 막힌 기기에서도 학습 흐름은 멈추지 않도록 모든 호출을 감싼다.

const FX_KEYS = { sound: 'vocab.sound', haptic: 'vocab.haptic' };
export function fxOn(kind) { try { return localStorage.getItem(FX_KEYS[kind]) !== '0'; } catch { return true; } }
export function setFx(kind, on) { try { localStorage.setItem(FX_KEYS[kind], on ? '1' : '0'); } catch { /* 무시 */ } }

let actx = null;
function audio() {
  if (actx) return actx;
  const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AC) return null;
  try { actx = new AC(); } catch { actx = null; }
  return actx;
}

// 음 하나: 주파수, 시작(초), 길이(초), 파형, 크기
function tone(ctx, f, at, dur, type = 'sine', vol = 0.18, slideTo = null) {
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, ctx.currentTime + at);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + at + dur);
  g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
  g.gain.exponentialRampToValueAtTime(vol, ctx.currentTime + at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + dur);
  o.connect(g); g.connect(ctx.destination);
  o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + dur + 0.02);
}

function noise(ctx, at, dur, vol = 0.06, from = 1800, to = 600) {
  const n = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = ctx.createBufferSource(); const f = ctx.createBiquadFilter(); const g = ctx.createGain();
  f.type = 'bandpass'; f.frequency.setValueAtTime(from, ctx.currentTime + at);
  f.frequency.exponentialRampToValueAtTime(to, ctx.currentTime + at + dur);
  g.gain.value = vol;
  src.buffer = buf; src.connect(f); f.connect(g); g.connect(ctx.destination);
  src.start(ctx.currentTime + at);
}

const SOUNDS = {
  correct: (c) => { tone(c, 880, 0, 0.12, 'sine', 0.16); tone(c, 1318.5, 0.08, 0.22, 'sine', 0.16); },
  wrong: (c) => { tone(c, 196, 0, 0.18, 'square', 0.07); tone(c, 155.6, 0.12, 0.26, 'square', 0.07); },
  flip: (c) => noise(c, 0, 0.12, 0.08, 2600, 900),
  know: (c) => { noise(c, 0, 0.14, 0.05, 1200, 3200); tone(c, 1046.5, 0.02, 0.1, 'triangle', 0.08); },
  dunno: (c) => { noise(c, 0, 0.14, 0.05, 1400, 500); },
  tap: (c) => tone(c, 1200, 0, 0.04, 'triangle', 0.06),
  done: (c) => { [523.3, 659.3, 784, 1046.5].forEach((f, i) => tone(c, f, i * 0.09, 0.28, 'triangle', 0.14)); },
};

export function sfx(name) {
  if (!fxOn('sound')) return;
  const c = audio(); if (!c || !SOUNDS[name]) return;
  try { if (c.state === 'suspended') c.resume(); SOUNDS[name](c); } catch { /* 무시 */ }
}

const PATTERN = { correct: 18, wrong: [40, 50, 40], know: 12, dunno: 12, done: [20, 60, 20, 60, 40], tap: 8 };

export function buzz(name) {
  if (!fxOn('haptic')) return;
  const p = PATTERN[name]; if (p == null) return;
  try {
    const H = typeof window !== 'undefined' && window.Capacitor?.Plugins?.Haptics;     // 앱(APK)에서는 기기 진동 모듈
    if (H) {
      if (name === 'wrong') H.notification({ type: 'ERROR' }).catch(() => {});
      else if (name === 'done') H.notification({ type: 'SUCCESS' }).catch(() => {});
      else H.impact({ style: name === 'correct' ? 'MEDIUM' : 'LIGHT' }).catch(() => {});
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(p);
  } catch { /* 무시 */ }
}

export function feedback(name) { sfx(name); buzz(name); }
