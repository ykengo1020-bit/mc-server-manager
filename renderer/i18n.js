// 画面の言語切り替え (日本語 / English)
// 日本語の文字列をそのまま辞書で英語に置き換える。画面(DOM)の文字は自動で置き換わる。
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const DICT = isNode ? require('./i18n-en.js') : root.MCSM_EN;
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const JP = /[ぁ-んァ-ヶ一-龠]/;
  let exact = null, patterns = null;
  function build() {
    if (exact) return;
    exact = new Map();
    for (const [k, v] of Object.entries(DICT.exact)) exact.set(norm(k), v);
    patterns = DICT.patterns.map(([k, v]) => {
      const parts = norm(k).split('{}').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      return { re: new RegExp('^' + parts.join('([\\s\\S]*?)') + '$'), to: v, lit: norm(k).replace(/\{\}/g, '').length };
    }).sort((a, b) => b.lit - a.lit); // 決まった文字が多いものから試す
  }
  function tr(s, depth) {
    if (typeof s !== 'string' || !JP.test(s)) return s;
    build();
    const lead = s.match(/^\s*/)[0], tail = s.match(/\s*$/)[0];
    const key = norm(s);
    let out = exact.get(key);
    if (out === undefined && (depth || 0) < 3) {
      for (const p of patterns) {
        const m = key.match(p.re);
        if (!m) continue;
        let g = m.slice(1).map((x) => tr(x, (depth || 0) + 1));
        if (g.some((x) => JP.test(x))) continue; // 中身に訳せない日本語が残るなら、この型ではない
        if (p.to.startsWith('say ')) g = g.map((x) => x.toLowerCase());
        let i = 0;
        out = /\{\d\}/.test(p.to) ? p.to.replace(/\{(\d)\}/g, (_, n) => g[+n]) : p.to.replace(/\{\}/g, () => g[i++]);
        break;
      }
    }
    if (out === undefined && (depth || 0) < 3 && key.includes(' · ')) {
      // 「A · B · C」は区切りごとに訳す
      const parts = key.split(' · '), t = parts.map((x) => tr(x, (depth || 0) + 1));
      if (t.some((x, k) => x !== parts[k])) out = t.join(' · ');
    }
    if (out === undefined && (depth || 0) < 3) {
      // 「文: 詳細」「文。文」のような組み合わせは分けて訳す
      const sp = key.match(/^(.+?)([:：]\s*|。\s*)(.+)$/);
      if (sp) { const a = tr(sp[1], 3), b = tr(sp[3], (depth || 0) + 1); if (a !== sp[1] || b !== sp[3]) out = a + (sp[2].startsWith('。') ? '. ' : ': ') + b; }
    }
    return out === undefined ? s : lead + out + tail;
  }
  const api = { tr, lang: 'ja' };
  if (isNode) { module.exports = api; return; }

  // ---- ブラウザ(画面)側 ----
  root.MCSM_I18N = api;
  const lang = (root.api && root.api.lang) || 'ja';
  api.lang = lang;
  if (lang !== 'en') return;
  document.documentElement.lang = 'en';
  const ATTRS = ['placeholder', 'title', 'aria-label', 'data-tip'];
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA']);
  function doText(n) {
    const p = n.parentNode;
    if (!p || SKIP.has(p.nodeName) || (p.closest && p.closest('[contenteditable],.no-tr'))) return;
    const v = n.nodeValue;
    if (!JP.test(v)) return;
    const t = tr(v);
    if (t !== v) n.nodeValue = t;
  }
  function doEl(el) {
    if (el.closest && el.closest('.no-tr')) return;
    for (const a of ATTRS) { const v = el.getAttribute && el.getAttribute(a); if (v && JP.test(v)) { const t = tr(v); if (t !== v) el.setAttribute(a, t); } }
    if (el.tagName === 'INPUT' && (el.type === 'button' || el.type === 'submit') && JP.test(el.value)) el.value = tr(el.value);
    if (el.tagName === 'OPTION' && JP.test(el.textContent)) el.textContent = tr(el.textContent);
  }
  function walk(node) {
    if (node.nodeType === 3) return doText(node);
    if (node.nodeType !== 1 || SKIP.has(node.nodeName)) return;
    doEl(node);
    const it = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let n; while ((n = it.nextNode())) { if (n.nodeType === 3) doText(n); else doEl(n); }
  }
  const mo = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes') doEl(m.target);
      else m.addedNodes.forEach(walk);
    }
  });
  function start() { walk(document.body); document.title = tr(document.title); mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS }); }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  // alert / confirm / prompt の文も訳す
  for (const f of ['alert', 'confirm', 'prompt']) { const o = root[f]; if (o) root[f] = function (msg, ...rest) { return o.call(root, tr(String(msg ?? '')), ...rest); }; }
})(typeof window !== 'undefined' ? window : globalThis);
