// 카드 표시용 HTML 조각. DOM에 직접 접근하지 않는다.
import { IPA } from './ipa.js';
export const TYPE_LABEL = { connective: '연결사', mood: '심경', proverb: '속담', root: '어원', suffix: '접미사', idiom: 'Idioms', antonym: '반의어', expression: '표현', word: '추가 단어' };

// 단어장 밖에서 모은 단어는 day 번호 101부터 10개씩 그룹(추가 1, 추가 2 …)
export const EXTRA_BASE = 101;
export const isExtra = (d) => d >= EXTRA_BASE;
export const dayName = (d) => (d >= EXTRA_BASE ? `추가 ${d - EXTRA_BASE + 1}` : `DAY ${d}`);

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

// 학습지 원본 그대로: 4칸 표(영어|뜻|영어|뜻). 연결사·심경은 두 줄을 한 행에, 어원은 어근·뜻을 세로로 합친 칸,
// Idioms·속담·반의어·표현은 영어 칸(2칸) | 뜻 칸(2칸). 뜻 칸(.b)은 테이프로 가리고 눌러서 하나씩 연다.
const SHEET_TITLE = { connective: '자주 출제되는 연결사', mood: '심경 변화에 자주 나오는 어휘', root: '어원', idiom: 'Idioms', proverb: '속담', antonym: '자주 출제되는 반의어', expression: '표현', word: '내가 모은 단어' };
export function worksheetHtml(cards, narrow = false) {
  const f = (c, n = 1) => `<td class="f"${n > 1 ? ` colspan="${n}"` : ''}>${esc(c)}</td>`;
  const b = (c, n = 1) => `<td class="b"${n > 1 ? ` colspan="${n}"` : ''}>${esc(c)}</td>`;
  let out = '<table class="wt"><colgroup><col style="width:25%"><col style="width:25%"><col style="width:25%"><col style="width:25%"></colgroup>';
  for (let i = 0; i < cards.length;) {
    const c = cards[i];
    const t = c.type;
    let j = i;
    while (j < cards.length && cards[j].type === t && (t !== 'expression' || cards[j].group === c.group)) j++;
    const run = cards.slice(i, j);
    out += `<tr class="sec t-${t}"><th colspan="4">${esc(SHEET_TITLE[t] ?? t)}${t === 'expression' && c.group ? ` <span>${esc(c.group)}</span>` : ''}</th></tr>`;
    if (narrow && (t === 'connective' || t === 'mood' || t === 'word')) {
      for (const x of run) out += `<tr>${f(x.front, 2)}${b(x.back, 2)}</tr>`;
    } else if (narrow && t === 'root' && !run[0].morphs) {
      let last = null;
      for (const x of run) {
        const key = `${x.root}|${x.rootMean}`;
        if (key !== last) { last = key; out += `<tr class="rootrow">${f(x.root, 2).replace('class="f"', 'class="f root"')}${b(x.rootMean, 2).replace('class="b"', 'class="b root"')}</tr>`; }
        out += `<tr>${f(x.front, 2)}${b(x.back, 2)}</tr>`;
      }
    } else if (t === 'connective' || t === 'mood' || t === 'word') {
      for (let k = 0; k < run.length; k += 2) {
        const x = run[k], y = run[k + 1];
        out += `<tr>${f(x.front)}${b(x.back)}${y ? f(y.front) + b(y.back) : '<td></td><td></td>'}</tr>`;
      }
    } else if (t === 'root' && !run[0].morphs) {
      for (let k = 0; k < run.length;) {
        let m = k;
        while (m < run.length && run[m].root === run[k].root && run[m].rootMean === run[k].rootMean) m++;
        const n = m - k;
        for (let q = k; q < m; q++) {
          out += '<tr>' + (q === k ? `<td class="f root" rowspan="${n}">${esc(run[k].root)}</td><td class="b root" rowspan="${n}">${esc(run[k].rootMean)}</td>` : '') + `${f(run[q].front)}${b(run[q].back)}</tr>`;
        }
        k = m;
      }
    } else {
      for (const x of run) {
        out += x.type === 'antonym' ? `<tr>${f(`${x.a} ↔ ${x.b}`, 2)}${b(`${x.aKo} ↔ ${x.bKo}`, 2)}</tr>` : `<tr>${f(x.type === 'root' && x.morphs ? x.morphs.join(' / ') : x.front, 2)}${b(x.back, 2)}</tr>`;
      }
    }
    i = j;
  }
  return out + '</table>';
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
