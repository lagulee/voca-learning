// 암기와 쓰기 사이의 "중간 계단": 4지선다 고르기(영→한, 한→영)와 힌트 쓰기. 순수 함수.
// 근거(조사 문서 research/단계적_단어학습법_조사.md): 첫 떠올리기가 쉬워야 효과가 크고(Qu 외 2024),
// 영→한(뜻 알기)이 한→영(쓰기)보다 쉬운 지식이며(Schmitt), 시험 보듯 떠올리기가 다시 읽기보다 강하다(Dunlosky 외 2013).
// 한 번에 SCAFFOLD_GROUP개씩 묶어 [영→한 고르기 → 한→영 고르기 → 힌트 쓰기]를 돌고 다음 묶음으로 넘어간다.
import { shuffle } from './session.js';
import { hash } from './answer.js';

export const SCAFFOLD_TYPES = ['connective', 'mood', 'root', 'suffix'];
export const SCAFFOLD_GROUP = 6;     // 한 묶음 단어 수
export const SCAFFOLD_GROUPS = 2;    // 묶음 수(한 DAY에 최대 12단어)

const eligible = (c) => SCAFFOLD_TYPES.includes(c.type) && !c.morphs;

// 오늘 DAY에서 중간 단계로 연습할 단어를 묶음으로 고른다.
// 우선순위: 취약 → 아직 한 번도 복습 안 한 단어 → 나머지(시드로 섞음). 묶음 안은 원래 순서를 섞는다.
export function pickScaffold(todays, states, seed, groupSize = SCAFFOLD_GROUP, groups = SCAFFOLD_GROUPS) {
  const rank = (c) => { const s = states.get(c.id); return s?.weak ? 0 : s?.lastReview == null ? 1 : 2; };
  const pool = shuffle(todays.filter(eligible), seed).map((c, i) => ({ c, i, r: rank(c) }))
    .sort((a, b) => a.r - b.r || a.i - b.i).slice(0, groupSize * groups).map((x) => x.c);
  const out = [];
  for (let k = 0; k < pool.length; k += groupSize) out.push(shuffle(pool.slice(k, k + groupSize), seed + k + 1));
  return out;
}

// 4지선다 한 문제. dir 'ek' = 영어를 보고 뜻 고르기, 'ke' = 뜻을 보고 영어 고르기.
// 오답은 같은 종류·같은 DAY 단어에서 먼저 고르고, 같은 뜻(동의어)인 단어는 오답에서 뺀다.
export function makeChoice(card, dir, pool, seed) {
  const ask = dir === 'ek' ? card.front : card.back;
  const correct = dir === 'ek' ? card.back : card.front;
  const same = (c) => c.id !== card.id && c.back !== card.back && c.front !== card.front && c.type === card.type;
  const rest = (c) => c.id !== card.id && c.back !== card.back && c.front !== card.front;
  const val = (c) => (dir === 'ek' ? c.back : c.front);
  const prefer = shuffle(pool.filter((c) => same(c) && c.day === card.day), seed);
  const wide = shuffle(pool.filter((c) => same(c) && c.day !== card.day), seed + 1);
  const any = shuffle(pool.filter(rest), seed + 2);
  const wrong = [];
  for (const c of [...prefer, ...wide, ...any]) {
    const v = val(c);
    if (v !== correct && !wrong.includes(v)) wrong.push(v);
    if (wrong.length === 3) break;
  }
  if (wrong.length < 3) return null;
  const options = shuffle([correct, ...wrong], seed + 3);
  return { id: `c-${dir}-${card.id}`, dir, ask, cardId: card.id, options, answer: options.indexOf(correct) };
}

// 같은 카드·같은 시도 횟수에는 같은 문제가 나오도록 시드를 정한다(앱을 나갔다 와도 같은 보기).
export const choiceSeed = (card, attempts, t0) => hash(`${card.id}:${attempts}:${t0}`);
