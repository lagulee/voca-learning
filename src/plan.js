// 하루 학습을 약 10분에 맞추는 계획(순수 함수).
// 카드 유형마다 한 장에 드는 시간을 어림잡고, 남는 시간만큼 "쓰기" 문제를 고른다.

export const DAY_GOAL_SEC = 600;          // 목표: DAY 하나 10분
export const PREVIEW_SEC = 240;           // 암기(학습지 + 테이프)
export const FLIP_SEC = 3.5;              // 암기 카드 한 장(뒤집고 넘기기)
export const FLIP_REPEAT = 1.3;           // 몰라요로 다시 보는 몫
export const REVIEW_CAP_IN_DAY = 12;      // DAY 학습 앞에 붙는 복습 상한(나머지는 "복습만 하기"로)
export const WRITE_SEC = { connective: 9, mood: 9, root: 9, suffix: 9, antonym: 16, idiom: 14, expression: 12, proverb: 16, word: 10 };
export const EASY_SEC = { spell: 8, meaning: 8, antonym: 16, cloze: 12 }; // 힌트 없이 이 시간 안에 맞히면 '쉬움'
export const RETRY = 1.25;                // 틀린 문제를 다시 푸는 몫

export const writeCost = (c) => (WRITE_SEC[c.type] ?? 10) * RETRY;

// 오늘 DAY의 쓰기 문제 고르기.
// 우선순위: ① 암기에서 몰라요였던 카드 ② 반의어(스펠링+뜻)·Idioms(문장 보고 뜻) — 시험 형식 그대로
// ③ 한 번도 쓰기를 안 한 카드 ④ 나머지. 시간이 모자라도 ①과 ②는 모두 넣는다. 결과는 원래 순서를 섞지 않고 우선순위 순.
export function pickWrite(todays, { recallGrades = new Map(), written = new Set(), reviewCount = 0, budgetSec, leech = new Set() } = {}) {
  const budget = budgetSec ?? (DAY_GOAL_SEC - PREVIEW_SEC - reviewCount * 10);
  const rank = (c) => {
    if ((recallGrades.get(c.id) ?? 2) < 2) return 0;
    if (c.type === 'antonym' || c.type === 'idiom' || leech.has(c.id)) return 1;
    if (!written.has(c.id)) return 2;
    return 3;
  };
  const sorted = todays.map((c, i) => ({ c, i, r: rank(c) })).sort((x, y) => x.r - y.r || x.i - y.i);
  const out = []; let used = 0;
  for (const { c, r } of sorted) {
    const cost = writeCost(c);
    if (r <= 1 || used + cost <= budget) { out.push(c); used += cost; }
  }
  return { items: out, estSec: Math.round(used), budgetSec: Math.round(budget) };
}

// 세션 전체 예상 시간(초)
export function estimateDay(todays, reviewCount = 0) {
  const write = pickWrite(todays, { reviewCount }).estSec;
  return Math.round(PREVIEW_SEC + write + reviewCount * 10);
}
