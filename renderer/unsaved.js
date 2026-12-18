/* global $, h, ic */
// 「保存していない変更があります」バー。
// 画面の中の「保存」ボタンを見つけて、その周り(カード)の入力欄の最初の値を覚えておく。
// 値が変わったら上にバーを出す。バーから「元に戻す」「保存する」ができる。
// 保存しないまま別の画面に行こうとしたら、バーを揺らして知らせる。
const unsaved = (() => {
  const SAVE_RE = /^(保存|.+を保存|変更を保存|Save|Save .+)$/;
  const scopes = new Map(); // scope要素 → { btn, snap: Map(input → 値) }
  let bar = null;
  let scanTimer = null;

  const fields = (scope) => [...scope.querySelectorAll('input, select, textarea')].filter((el) =>
    !['search', 'file', 'button', 'submit'].includes(el.type) && !el.closest('.no-dirty') && !el.matches('.set-search input'));
  const valueOf = (el) => (el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value);
  const isDirty = (info) => [...info.snap].some(([el, v]) => el.isConnected && valueOf(el) !== v);

  function scopeOf(btn) {
    let el = btn.closest('.card, .modal');
    if (el && el.classList.contains('modal')) return null; // ダイアログの中は対象外(閉じるときに別で確認する)
    if (!el) {
      el = btn.parentElement;
      while (el && el.id !== 'main' && !fields(el).length) el = el.parentElement;
      if (!el || el.id === 'main') return null;
    }
    return el;
  }

  function scan() {
    for (const [scope] of scopes) if (!scope.isConnected) scopes.delete(scope);
    const main = $('#main');
    if (!main) return;
    for (const btn of main.querySelectorAll('button')) {
      const label = btn.textContent.replace(/\s+/g, ' ').trim();
      if (!SAVE_RE.test(label) && !btn.hasAttribute('data-save')) continue;
      const scope = scopeOf(btn);
      if (!scope || !fields(scope).length) continue;
      const known = scopes.get(scope);
      if (known && known.btn === btn) continue;
      scopes.set(scope, { btn, snap: new Map(fields(scope).map((el) => [el, valueOf(el)])) });
      btn.addEventListener('click', () => {
        // 押したら、少し待ってから今の値を「保存ずみ」として覚え直す
        setTimeout(() => { const i = scopes.get(scope); if (i) { i.snap = new Map(fields(scope).map((el) => [el, valueOf(el)])); update(); } }, 700);
      });
    }
    update();
  }

  function dirtyScopes() {
    const out = [];
    for (const [scope, info] of scopes) {
      const d = scope.isConnected && isDirty(info);
      scope.classList.toggle('is-unsaved', d);
      if (d) out.push([scope, info]);
    }
    return out;
  }

  function place() {
    if (!bar) return;
    const m = $('#main');
    if (!m) return;
    const r = m.getBoundingClientRect();
    bar.style.left = `${r.left + r.width / 2}px`;
    bar.style.maxWidth = `${Math.max(360, r.width - 40)}px`;
  }

  function update() {
    const list = dirtyScopes();
    if (!list.length) {
      document.body.classList.remove('has-unsaved');
      if (bar) { const b = bar; bar = null; b.classList.remove('show'); setTimeout(() => b.remove(), 300); }
      return;
    }
    if (!bar) {
      bar = h('div', { id: 'unsaved-bar', role: 'status' },
        h('span', { class: 'ub-ic' }, ic('alert', 16)),
        h('span', { class: 'ub-text' }),
        h('div', { class: 'ub-btns' },
          h('button', { class: 'btn small ghost', onclick: revert }, '元に戻す'),
          h('button', { class: 'btn small primary', onclick: saveAll }, ic('check', 14), '保存する')));
      document.body.append(bar);
      place();
      requestAnimationFrame(() => bar && bar.classList.add('show'));
      document.body.classList.add('has-unsaved');
    }
    bar.querySelector('.ub-text').textContent = list.length > 1 ? `保存していない変更があります（${list.length}か所）` : '保存していない変更があります';
  }

  function revert() {
    for (const [scope, info] of dirtyScopes()) {
      for (const [el, v] of info.snap) {
        if (!el.isConnected) continue;
        if (el.type === 'checkbox' || el.type === 'radio') el.checked = v; else el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      scope.classList.remove('is-unsaved');
    }
    update();
  }

  async function saveAll() {
    const list = dirtyScopes();
    for (const [, info] of list) {
      if (!info.btn.isConnected || info.btn.disabled) continue;
      info.btn.click();
      await new Promise((r) => setTimeout(r, 350));
    }
  }

  /** 保存しないまま別の画面に行こうとしたら止めて、バーを揺らす */
  function guard(ev) {
    if (!bar || !dirtyScopes().length) return;
    const nav = ev.target.closest('#sidebar .item, #sidebar .ps-btn, .tabs .tab, .sp-nav button, .sp-nav a, #btn-settings, .back-btn');
    if (!nav) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    bar.classList.remove('shake');
    void bar.offsetWidth;
    bar.classList.add('shake');
    for (const [scope] of dirtyScopes()) { scope.classList.remove('flash'); void scope.offsetWidth; scope.classList.add('flash'); }
  }

  function init() {
    const main = $('#main');
    new MutationObserver(() => { clearTimeout(scanTimer); scanTimer = setTimeout(scan, 60); }).observe(main, { childList: true, subtree: true });
    main.addEventListener('input', () => update(), true);
    main.addEventListener('change', () => update(), true);
    document.addEventListener('click', guard, true);
    window.addEventListener('resize', place);
    document.addEventListener('keydown', (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's' && bar) { ev.preventDefault(); saveAll(); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else setTimeout(init, 0);

  return { count: () => dirtyScopes().length, scan, update, forget: () => { scopes.clear(); update(); } };
})();
