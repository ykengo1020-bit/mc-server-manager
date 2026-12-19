/* global $, h, ic, api, ui, toast, openLauncherImport, openWorldImport, openExportPack, openIconMaker, openFeatures, findEntry, nameOf, MOD_TYPES, renderSidebar, renderMain */
// v1.0.0 へようこそ: 今まで使っていた人に一度だけ、新しくなったところを紹介する
const WELCOME_VERSION = '1.0.0';

function welcomeFeatures() {
  const servers = (ui.data && ui.data.servers) || [];
  const modServer = servers.find((s) => MOD_TYPES.includes(s.type));
  const anyServer = servers[0];
  const go = (fn) => () => { closeWelcome(); setTimeout(fn, 380); };
  return [
    { icon: 'copy', c: '#1bd96a', title: 'ランチャーからコピー', text: 'Modrinth App・CurseForge・GDLauncher などで遊んでいるMODの組み合わせを、そのままサーバーにできます。', btn: '試してみる', on: go(() => openLauncherImport()) },
    { icon: 'share', c: '#f5a524', title: '友達にMODを渡す', text: 'サーバーと同じMODを、友達がワンクリックで入れられるファイルを作ります。同じWi-Fiならリンクを送るだけ。', btn: modServer ? '試してみる' : null, on: modServer ? go(() => openExportPack(modServer)) : null },
    { icon: 'globe', c: '#4c9dff', title: 'シングルのワールドを持ってくる', text: 'ひとりで遊んでいたワールドを、サーバーのワールドと入れ替えられます。今のワールドは自動でバックアップ。', btn: anyServer ? '試してみる' : null, on: anyServer ? go(() => openWorldImport(anyServer)) : null },
    { icon: 'phone', c: '#a78bfa', title: 'スマホ・別のPCから操作', text: '秘密のコードを決めると、同じWi-Fiのスマホや別のパソコンのブラウザで、このアプリと同じ画面が使えます。', btn: '設定する', on: go(() => { ui.view = 'settings'; ui.setPage = 'remote'; renderSidebar(); renderMain(); }) },
    { icon: 'palette', c: '#ec4899', title: 'アイコンを作る', text: '絵柄と背景の色を選ぶだけで、サーバーのアイコンが作れます。Minecraftのサーバー一覧にも出ます。', btn: anyServer ? '作ってみる' : null, on: anyServer ? go(() => openIconMaker(anyServer)) : null },
    { icon: 'grid', c: '#34d399', title: '機能一覧 (Ctrl+K)', text: 'できることを全部並べて、検索できます。押すとその画面に飛びます。起動画面つきのアップデートや、作業のバックグラウンド化も入りました。', btn: '開く', on: go(() => openFeatures()) },
  ];
}

let welcomeEl = null;
function closeWelcome() {
  if (!welcomeEl) return;
  const el = welcomeEl;
  welcomeEl = null;
  el.classList.add('leaving');
  setTimeout(() => el.remove(), 360);
  try { api.setSettings({ welcomeSeen: WELCOME_VERSION }); if (ui.data && ui.data.settings) ui.data.settings.welcomeSeen = WELCOME_VERSION; } catch { /* */ }
}

function confetti(layer) {
  const colors = ['#34d399', '#60a5fa', '#f5c451', '#f472b6', '#a78bfa', '#fb923c'];
  for (let i = 0; i < 70; i++) {
    const p = h('i', { class: 'wc-bit' });
    const x = Math.random() * 100;
    p.style.cssText = `left:${x}%;background:${colors[i % colors.length]};--dx:${(Math.random() - 0.5) * 220}px;--r:${Math.random() * 720 - 360}deg;animation-delay:${Math.random() * 0.5}s;animation-duration:${2.4 + Math.random() * 1.6}s;width:${6 + Math.random() * 6}px;height:${8 + Math.random() * 8}px`;
    layer.append(p);
  }
  setTimeout(() => layer.replaceChildren(), 5000);
}

function showWelcome(force) {
  if (welcomeEl) return;
  const feats = welcomeFeatures();
  const bits = h('div', { class: 'wc-confetti', 'aria-hidden': 'true' });
  const cards = feats.map((f, i) => h('div', { class: 'wc-card', style: `--c:${f.c};animation-delay:${0.45 + i * 0.07}s` },
    h('div', { class: 'wc-ic' }, ic(f.icon, 20)),
    h('div', { class: 'wc-t' }, f.title),
    h('div', { class: 'wc-p' }, f.text),
    f.btn ? h('button', { class: 'btn small', onclick: f.on }, f.btn, ' →') : null));
  welcomeEl = h('div', { id: 'welcome', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'wc-title' },
    bits,
    h('div', { class: 'wc-box' },
      h('button', { class: 'wc-x', 'aria-label': '閉じる', onclick: closeWelcome }, ic('x', 16)),
      h('div', { class: 'wc-hero' },
        h('div', { class: 'wc-logo' }, h('img', { src: 'assets/logo.png', alt: '' }), h('span', { class: 'wc-ring' })),
        h('div', { class: 'wc-badge' }, '正式版'),
        h('h1', { id: 'wc-title' }, 'Shardhub ', h('span', { class: 'wc-v' }, '1.0'), ' へようこそ'),
        h('p', {}, 'いつも使ってくれてありがとう。正式版になって、できることが増えました。MC Server Manager は、新しい名前「Shardhub」になりました。')),
      h('div', { class: 'wc-grid' }, ...cards),
      h('div', { class: 'wc-foot' },
        h('button', { class: 'btn ghost', onclick: () => api.openUrl('https://kengo-studio.pages.dev/changelog/') }, '更新履歴を見る'),
        h('button', { class: 'btn primary', onclick: closeWelcome }, 'はじめる'))));
  document.body.append(welcomeEl);
  requestAnimationFrame(() => { welcomeEl.classList.add('show'); if (!document.documentElement.dataset.motion || document.documentElement.dataset.motion !== 'off') confetti(bits); });
  const onKey = (ev) => { if (!welcomeEl) { document.removeEventListener('keydown', onKey); return; } if (ev.key === 'Escape') closeWelcome(); };
  document.addEventListener('keydown', onKey);
}

function maybeShowWelcome() {
  const st = ui.data && ui.data.settings;
  if (!st || !st.onboarded || st.welcomeSeen === WELCOME_VERSION) return;
  if ($('#tour') || $('#update-overlay')) return;
  setTimeout(showWelcome, 900);
}
