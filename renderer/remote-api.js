// スマホ・別のパソコンのブラウザから、アプリと同じ画面を使うときの window.api。
// パソコンのアプリ(preload.js)と同じ名前の関数を、HTTP でパソコンに送って動かす。
(function () {
  if (window.api) return; // パソコンのアプリの中では何もしない
  const boot = window.MCSM_REMOTE || {};
  const listeners = new Map();
  let es = null;
  const connect = () => {
    es = new EventSource('events');
    es.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      for (const cb of listeners.get(m.c) || []) { try { cb(...(m.a || [])); } catch (err) { console.error(err); } }
    };
    es.onerror = () => {
      document.documentElement.classList.add('remote-offline');
      if (es.readyState === 2) setTimeout(connect, 3000);
    };
    es.onopen = () => document.documentElement.classList.remove('remote-offline');
  };
  connect();

  async function rpc(name, args) {
    const res = await fetch('rpc/' + encodeURIComponent(name), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ args }), credentials: 'same-origin',
    });
    if (res.status === 401) { location.href = './'; throw new Error('もう一度ログインしてください'); }
    const j = await res.json();
    if (j.error) throw new Error(j.error);
    return j.result;
  }

  const base = {
    remote: true,
    lang: boot.lang || 'ja',
    look: boot.look || { theme: 'auto', motion: true },
    pathForFile: () => '',
    on: (channel, cb) => {
      if (!listeners.has(channel)) listeners.set(channel, []);
      listeners.get(channel).push(cb);
    },
  };
  window.api = new Proxy(base, {
    get(t, name) {
      if (name in t) return t[name];
      if (typeof name !== 'string') return undefined;
      return (...args) => rpc(name, args);
    },
  });

  // スマホの画面: サイドバーを引き出し式にする
  document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.classList.add('remote');
    const btn = document.createElement('button');
    btn.id = 'remote-menu';
    btn.setAttribute('aria-label', 'メニュー');
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
    const shade = document.createElement('div');
    shade.id = 'remote-shade';
    const toggle = (on) => document.documentElement.classList.toggle('drawer-open', on);
    btn.onclick = () => toggle(!document.documentElement.classList.contains('drawer-open'));
    shade.onclick = () => toggle(false);
    document.body.append(btn, shade);
    // サイドバーで何か選んだら閉じる
    document.addEventListener('click', (ev) => {
      if (ev.target.closest('#sidebar .item, #sidebar .ps-btn, #sidebar .server-item, #sidebar [data-id]')) setTimeout(() => toggle(false), 120);
    });
    const bar = document.createElement('div');
    bar.id = 'remote-offline-bar';
    bar.textContent = 'パソコンとつながっていません… 同じWi-Fiか、パソコンのアプリが開いているか確かめてください';
    document.body.append(bar);
  });
})();
