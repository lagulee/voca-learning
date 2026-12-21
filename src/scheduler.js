// 간격 반복 스케줄러(SM-2 변형). 순수 함수만 둔다: 시간(now)은 인자로 받는다.
// 평가(grade): 0 = 몰랐다, 1 = 헷갈렸다(힌트를 썼거나 애매), 2 = 알았다, 3 = 쉬웠다(힌트 없이 빨리 맞힘).
// Anki 에서 가져온 원리: ① 쉬움 보너스 ② 늦게 복습해도 맞히면 늦은 만큼 간격에 반영 ③ 같은 날 몰리지 않게 예정일 흩뿌리기(fuzz)
// ④ 자꾸 틀리는 카드(leech) 따로 관리 ⑤ 복습 간격 배율(interval modifier) ⑥ 앞으로의 복습량 예측.

export const SCHED = {
  EF0: 2.5, EF_MIN: 1.3, EF_MAX: 2.8,
  STEPS: [1, 3, 7, 16], // 연속 성공 횟수별 간격(일). 그 뒤는 간격 × EF
  REVIEW_CAP: 12,        // 하루 복습 상한(시간 절약)
  OK_QUOTA: 3,           // 틀리지 않은 카드는 하루 이만큼만 섞는다(틀린 카드 중심)
  EASY_BONUS: 1.3,       // 쉬움: 간격 × 1.3
  LATE_SHARE: 0.5,       // 예정일보다 늦게 맞혔을 때 늦은 일수의 절반을 간격에 더한다
  FUZZ: 0.05, FUZZ_MIN: 7, // 간격 7일 이상이면 예정일을 ±5% 흩뿌린다
  LEECH: 6,              // 6번 틀리면 '자주 틀리는 카드'
  LEECH_CAP: 4,          // 리치는 연속 4번 성공할 때까지 간격 4일 이하
  LEECH_CLEAR_REPS: 4,
};

const DAY_MS = 86400000;
const dayGap = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / DAY_MS);
function hash32(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
// 다음 복습까지 며칠(오늘 기준)을 말로
export function whenText(due, now) {
  const d = Math.round((due - startOfDay(now)) / DAY_MS);
  return d <= 0 ? '오늘 안에' : d === 1 ? '내일' : d < 30 ? `${d}일 뒤` : `${Math.round(d / 30)}개월 뒤`;
}

export function startOfDay(ts) { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); }
export function addDays(ts, n) { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); }

export function newState(id, now) {
  return { id, ef: SCHED.EF0, interval: 0, reps: 0, lapses: 0, due: startOfDay(now), lastReview: null, weak: false };
}

// examDay: 시험 날짜(자정 ms). 있으면 복습 예정일이 시험 전날을 넘지 않게 당긴다(벼락치기 모드).
export function review(state, grade, now, { examDay = null, mod = 1 } = {}) {
  const s = { ...state };
  if (grade === 0) {
    s.lapses += 1; s.reps = 0; s.interval = 1;
    s.ef = Math.max(SCHED.EF_MIN, s.ef - 0.2); s.weak = true;
    if (s.lapses >= SCHED.LEECH) s.leech = true;
  } else if (grade === 1) {
    s.interval = Math.max(1, Math.round(s.interval * 1.2));
    s.ef = Math.max(SCHED.EF_MIN, s.ef - 0.15);
  } else {
    s.reps += 1;
    let prev = s.interval;
    if (state.lastReview != null && prev > 0) { const late = dayGap(state.lastReview, now) - prev; if (late > 0) prev = Math.round(prev + late * SCHED.LATE_SHARE); }
    s.interval = s.reps <= SCHED.STEPS.length
      ? Math.max(prev, SCHED.STEPS[s.reps - 1])
      : Math.max(prev + 1, Math.round(prev * s.ef));
    if (grade === 3) s.interval = Math.max(s.interval + 1, Math.round(s.interval * SCHED.EASY_BONUS));
    if (mod !== 1) s.interval = Math.max(1, Math.round(s.interval * mod));
    s.ef = Math.min(SCHED.EF_MAX, s.ef + (grade === 3 ? 0.15 : 0.05));
    if (s.reps >= 2) s.weak = false;
    if (s.leech) { if (s.reps >= SCHED.LEECH_CLEAR_REPS) s.leech = false; else s.interval = Math.min(s.interval, SCHED.LEECH_CAP); }
  }
  const today = startOfDay(now);
  let days = s.interval;
  if (days >= SCHED.FUZZ_MIN) { const u = (hash32(`${state.id}:${s.reps}:${s.lapses}`) / 4294967295) * 2 - 1; days = Math.max(1, days + Math.round(days * SCHED.FUZZ * u)); }
  let due = addDays(today, days);
  if (examDay != null) {
    const eve = addDays(examDay, -1);
    if (due > eve) due = Math.max(eve, today);
  }
  s.due = due;
  s.lastReview = now;
  return s;
}

// 앞으로 n일 동안 날마다 복습할 카드 수(첫째 칸에는 밀린 카드 포함)
export function forecast(states, now, n = 7) {
  const out = new Array(n).fill(0); const t = startOfDay(now);
  for (const s of states) {
    if (s.lastReview == null) continue;
    const i = Math.max(0, Math.round((s.due - t) / DAY_MS));
    if (i < n) out[i] += 1;
  }
  return out;
}

// 틀린 카드: 최근 틀려 취약 표시가 있거나, 자주 틀리는 카드, 또는 틀린 적 있고 아직 익숙하지 않은 카드
export const isTroubled = (s) => !!(s.weak || s.leech || (s.lapses > 0 && s.reps < 3));

// 오늘 안에 복습할 카드: 틀린 카드가 먼저(오래 밀린 순), 틀리지 않은 카드는 okMax장까지만
export function dueCards(states, now, cap = SCHED.REVIEW_CAP, okMax = SCHED.OK_QUOTA) {
  const end = addDays(startOfDay(now), 1);
  const due = states.filter((s) => s.due < end && s.lastReview != null)
    .sort((a, b) => Number(isTroubled(b)) - Number(isTroubled(a)) || Number(b.weak) - Number(a.weak) || a.due - b.due || b.lapses - a.lapses);
  const bad = due.filter(isTroubled).slice(0, cap);
  const ok = due.filter((s) => !isTroubled(s)).slice(0, Math.min(okMax, cap - bad.length));
  return [...bad, ...ok];
}
