// 한국어 뜻 채점(순수 함수). 영어 철자처럼 한 글자까지 같을 필요는 없으므로
// "핵심 뜻 하나를 맞게 썼는가"를 너그럽게 본다. 애매하면 화면에서 "내 답도 맞아요"로 바로잡는다.

const POS_HEAD = /(^|\s)(n|v|a|ad|adv|prep|conj)\.\s*/gi;

// 비교용 정규화: 품사 표시·괄호·기호·띄어쓰기를 지운다.
export function normKo(s) {
  return String(s ?? '').normalize('NFC')
    .replace(POS_HEAD, ' ')
    .replace(/[~∼\-–—.,!?;:'"“”‘’·…()[\]{}<>/]/g, '')
    .replace(/\s+/g, '')
    .trim();
}

// 흔한 끝말 차이(하는/한/인, 하다/한다)를 맞춘다.
export function stemKo(s) {
  return normKo(s).replace(/(스러운|스럽다|하는|하다|한다|했다|해요|합니다|적인|적|인|한|의|은|는|다|요|함)$/, '');
}

// 정답 뜻을 "인정할 수 있는 뜻 조각" 목록으로 나눈다.
// 예: "n. 골동품 a. 고대의" → [골동품, 고대의, 골동품 고대의]
export function meaningParts(back) {
  const raw = String(back ?? '');
  const out = new Set([raw]);
  const noParen = raw.replace(/\([^)]*\)/g, ' ');
  out.add(noParen);
  for (const m of raw.matchAll(/\(([^)]+)\)/g)) out.add(m[1]);                 // 괄호 속 풀이도 정답
  for (const piece of noParen.split(POS_HEAD).filter((x) => x && !/^(n|v|a|ad|adv|prep|conj)$/i.test(x.trim()))) {
    for (const p of piece.split(/[,，;/]|\s{2,}/)) out.add(p);
  }
  return [...out].map((p) => p.trim()).filter((p) => normKo(p).length > 0);
}

function bigrams(s) {
  const a = [];
  for (let i = 0; i < s.length - 1; i++) a.push(s.slice(i, i + 2));
  return a.length ? a : [s];
}

// 두 글의 글자쌍 겹침(Dice 계수, 0~1)
export function similarity(x, y) {
  const a = bigrams(normKo(x)); const b = bigrams(normKo(y));
  if (!a[0] || !b[0]) return 0;
  const pool = new Map();
  for (const g of b) pool.set(g, (pool.get(g) ?? 0) + 1);
  let hit = 0;
  for (const g of a) { const n = pool.get(g) ?? 0; if (n > 0) { hit++; pool.set(g, n - 1); } }
  return (2 * hit) / (a.length + b.length);
}

// 반대 뜻을 비슷하다고 잘못 인정하지 않도록 막는다: 정확한/부정확한, 있는/없는.
export function contradicts(x, y) {
  const a = normKo(x); const b = normKo(y);
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (l.length === s.length + 1 && /^[부불비무미반]/.test(l) && l.slice(1) === s) return true;
  const has = (t, ch) => t.includes(ch);
  if ((has(a, '없') && !has(b, '없') && has(b, '있')) || (has(b, '없') && !has(a, '없') && has(a, '있'))) return true;
  return false;
}

// 입력한 뜻이 정답 뜻과 맞는가. long = 문장(관용어·속담)처럼 긴 뜻.
export function checkMeaning(input, back) {
  const got = normKo(input);
  if (!got) return { ok: false, score: 0 };
  const parts = meaningParts(back);
  const long = normKo(back).length > 12;
  let best = 0;
  for (const p of parts) {
    const want = normKo(p);
    if (!want || contradicts(input, p)) continue;
    if (got === want || stemKo(input) === stemKo(p)) return { ok: true, score: 1 };
    if (!long && want.length >= 2 && got.length >= 2 && (want.includes(got) || got.includes(want))
      && Math.min(got.length, want.length) / Math.max(got.length, want.length) >= 0.5) return { ok: true, score: 0.9 };
    best = Math.max(best, similarity(input, p));
  }
  return { ok: best >= (long ? 0.45 : 0.7), score: best };
}
