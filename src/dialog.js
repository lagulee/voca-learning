// 확인 창. 브라우저 기본 confirm()은 앱 보기·미리보기 화면에서 막혀 아무 말 없이 취소되므로 화면 안에서 직접 띄운다.
export function askOk(message, { ok = '확인', cancel = '취소' } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'dlg';
    wrap.innerHTML = `<div class="dlg-box" role="dialog" aria-modal="true"><p></p><div class="btns"><button class="ghostb" data-r="0"></button><button class="primary" data-r="1"></button></div></div>`;
    wrap.querySelector('p').textContent = message;
    const [c, o] = wrap.querySelectorAll('button'); c.textContent = cancel; o.textContent = ok;
    const done = (v) => { document.removeEventListener('keydown', key); wrap.remove(); resolve(v); };
    const key = (e) => { if (e.key === 'Escape') done(false); else if (e.key === 'Enter') done(true); };
    wrap.addEventListener('click', (e) => { if (e.target === wrap) done(false); });
    c.addEventListener('click', () => done(false)); o.addEventListener('click', () => done(true));
    document.addEventListener('keydown', key);
    document.body.appendChild(wrap);
    o.focus();
  });
}
