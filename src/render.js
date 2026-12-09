// 카드 표시용 HTML 조각. DOM에 직접 접근하지 않는다.
import { IPA } from './ipa.js';
export const TYPE_LABEL = { connective: '연결사', mood: '심경', proverb: '속담', root: '어원', suffix: '접미사', idiom: 'Idioms', antonym: '반의어', expression: '표현' };

export function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

export function morphHtml(c) {
  return c.morphs.map((m, i) => `<span class="m m${i % 3}">${esc(m)}</span>`).join('<i>/</i>');
}

export const ipaOf = (word, c = {}) => (c.ipa && c.front === word ? c.ipa : IPA[word] ?? '');
export function ipaHtml(c, word = c.front) { const v = ipaOf(word, c); return v ? `<span class="ipa">${esc(v)}</span>` : ''; }

export function frontHtml(c) {
  if (c.type === 'antonym') return `${esc(c.a)} <i>↔</i> ${esc(c.b)}`;
  return (c.type === 'root' && c.morphs ? morphHtml(c) : esc(c.front)) + ipaHtml(c);
}

// 어원 묶음 표시: 옛 형식(조각 뜻·품사) 또는 고등 형식(어근 = 뜻)
export function rootNote(c) {
  if (c.type === 'root' && c.morphs) return `${esc(c.morphGloss)} · ${esc(c.pos)}`;
  if (c.type === 'root') return `어원 <b>${esc(c.root)}</b> ${esc(c.rootMean)}`;
  if (c.type === 'suffix') return `${esc(c.base)} (${esc(c.baseBack)}) ${esc(c.suffix)}`;
  return '';
}

// 학습지 원본 그대로: 섹션 제목(연결사·어원 ante- = 먼저…·Idioms 등) 아래에 "영어 | 뜻" 줄. 뜻 칸은 테이프로 가린다.
export function worksheetHtml(cards) {
  const left = (c) => (c.type === 'antonym' ? `${esc(c.a)} ↔ ${esc(c.b)}` : c.type === 'root' && c.morphs ? c.morphs.map(esc).join(' / ') : esc(c.front));
  const right = (c) => (c.type === 'antonym' ? `${esc(c.aKo)} ↔ ${esc(c.bKo)}` : esc(c.back));
  let out = ''; let key = null;
  for (const c of cards) {
    const k = `${c.type}|${c.group ?? ''}`;
    if (k !== key) { key = k; out += `<h3 class="sec t-${c.type}">${esc(TYPE_LABEL[c.type] ?? c.type)}${c.group ? ` <span>${esc(c.group)}</span>` : ''}</h3>`; }
    out += `<div class="r"><div class="f">${left(c)}</div><div class="b">${right(c)}</div></div>`;
  }
  return out;
}

export function cardRow(c) {
  const sub = rootNote(c);
  return `<li><b class="tag">${TYPE_LABEL[c.type] ?? c.type}</b><div class="f">${frontHtml(c)}${sub ? `<small>${sub}</small>` : ''}</div><div class="b">${esc(c.back)}</div></li>`;
}

// 정답 공개: 영어 + 발음 + (어원이면) 묶음 + 뜻
export function answerHtml(c) {
  if (c.type === 'antonym') {
    return `<div class="pair"><div><div class="big">${esc(c.a)}</div>${ipaHtml(c, c.a)}<div class="ko">${esc(c.aKo)}</div></div><i>↔</i>
      <div><div class="big">${esc(c.b)}</div>${ipaHtml(c, c.b)}<div class="ko">${esc(c.bKo)}</div></div></div>`;
  }
  const extra = rootNote(c);
  return `<div class="big">${frontHtml(c)}</div>${extra ? `<small class="note">${extra}</small>` : ''}<div class="ko">${esc(c.back)}</div>`;
}

export function clozeHtml(cloze, values = [], marks = null) {
  let bi = 0;
  return cloze.tokens.map((t) => {
    if (!t.blank) return esc(t.pre + t.text + t.post);
    const i = bi++;
    const cls = marks ? (marks[i] ? 'ok' : 'ng') : '';
    const val = marks ? esc(values[i] ?? '') : '';
    const body = marks
      ? `<span class="${cls}">${esc(t.text)}</span>`
      : `<input class="blank" data-i="${i}" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" size="${t.text.length + 1}">`;
    return `${esc(t.pre)}${body}${esc(t.post)}${marks && !marks[i] && val ? `<small class="ng"> (${val})</small>` : ''}`;
  }).join(' ');
}
