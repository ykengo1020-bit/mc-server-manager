/* global $, h, ic, api, ui, toast, openModal, serverAvatar, typeInfo, openLauncherImport, openWorldImport, openExportPack, openIconMaker, openFeatures, findEntry, nameOf, MOD_TYPES, renderSidebar, renderMain */
// v1.0.0 へようこそ: 今まで使っていた人に一度だけ、新しくなったところを紹介する
const WELCOME_VERSION = '1.0.0';

// サーバーを先に選んでもらう小さな画面
function chooseServerFor(title, list, fn) {
  if (!list.length) { toast('先にサーバーを作ってください', true); return; }
  let close;
  close = openModal(h('div', { class: 'modal wc-pick' },
    h('h2', {}, ic('server', 18), title),
    h('p', { class: 'hint' }, 'どのサーバーで試しますか？'),
    h('div', { class: 'wc-pick-list' }, ...list.map((e) => h('button', { class: 'wc-pick-row', onclick: () => { close(); fn(e); } },
      serverAvatar(e, 34),
      h('div', { class: 'ln-main' }, h('div', { class: 'ln-name' }, nameOf(e)), h('div', { class: 'ln-sub' }, `${typeInfo(e.type).label} ${e.mcVersion}`)),
      h('span', { class: 'ln-go' }, ic('chevron', 16))))),
    h('div', { class: 'footer' },
      h('button', { class: 'btn ghost', style: 'margin-right:auto', onclick: () => { close(); showWelcome(true); } }, ic('arrowLeft', 14), 'ようこそ画面に戻る'),
      h('button', { class: 'btn ghost', onclick: () => close() }, 'キャンセル'))));
}

function welcomeFeatures() {
  const servers = (ui.data && ui.data.servers) || [];
  const modServers = servers.filter((s) => MOD_TYPES.includes(s.type));
  // 試したあと、右下の「ようこそ画面に戻る」からまた開ける
  const go = (fn) => () => { closeWelcome(); showBackChip(); setTimeout(fn, 380); };
  return [
    { icon: 'copy', c: '#1bd96a', title: 'ランチャーからコピー', text: 'Modrinth App・CurseForge・GDLauncher などで遊んでいるMODの組み合わせを、そのままサーバーにできます。', on: go(() => openLauncherImport(false, () => showWelcome(true))) },
    { icon: 'share', c: '#f5a524', title: '友達にMODを渡す', text: 'サーバーと同じMODを、友達がワンクリックで入れられるファイルを作ります。同じWi-Fiならリンクを送るだけ。', on: modServers.length ? go(() => chooseServerFor('友達にMODを渡す', modServers, (e) => openExportPack(e))) : null, off: 'MODサーバーを作ると使えます' },
    { icon: 'globe', c: '#4c9dff', title: 'シングルのワールドを持ってくる', text: 'ひとりで遊んでいたワールドを、サーバーのワールドと入れ替えられます。今のワールドは自動でバックアップ。', on: servers.length ? go(() => chooseServerFor('シングルのワールドを持ってくる', servers, (e) => openWorldImport(e, false, () => showWelcome(true)))) : null, off: 'サーバーを作ると使えます' },
    { icon: 'phone', c: '#a78bfa', title: 'スマホ・別のPCから操作', text: '秘密のコードを決めると、同じWi-Fiのスマホや別のパソコンのブラウザで、このアプリと同じ画面が使えます。', on: go(() => { ui.view = 'settings'; ui.setPage = 'remote'; renderSidebar(); renderMain(); }) },
    { icon: 'palette', c: '#ec4899', title: 'アイコンを作る', text: '絵柄と背景の色を選ぶだけで、サーバーのアイコンが作れます。Minecraftのサーバー一覧にも出ます。', on: servers.length ? go(() => chooseServerFor('アイコンを作る', servers, (e) => openIconMaker(e))) : null, off: 'サーバーを作ると使えます' },
    { icon: 'grid', c: '#34d399', title: '機能一覧', text: 'できることを全部並べて、検索できます。押すとその画面に飛びます。サイドバーの「機能一覧」か Ctrl+K で開けます。', on: go(() => openFeatures()) },
  ];
}

// 右下に出る「ようこそ画面に戻る」
function showBackChip() {
  const old = document.getElementById('wc-back'); if (old) old.remove();
  const chip = h('div', { id: 'wc-back' },
    h('button', { class: 'wc-back-main', onclick: () => { chip.remove(); showWelcome(true); } }, ic('arrowLeft', 14), 'ようこそ画面に戻る'),
    h('button', { class: 'wc-back-x', title: '閉じる', onclick: () => chip.remove() }, ic('x', 13)));
  document.body.append(chip);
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
  { const c = document.getElementById('wc-back'); if (c) c.remove(); }
  const feats = welcomeFeatures();
  const bits = h('div', { class: 'wc-confetti', 'aria-hidden': 'true' });
  const cards = feats.map((f, i) => h('button', { type: 'button', class: `wc-card ${f.on ? '' : 'off'}`, disabled: f.on ? null : true, onclick: f.on || null, style: `--c:${f.c};animation-delay:${0.45 + i * 0.07}s` },
    h('div', { class: 'wc-ic' }, ic(f.icon, 20)),
    h('div', { class: 'wc-t' }, f.title, f.on ? h('span', { class: 'wc-go' }, ic('arrowRight', 15)) : null),
    h('div', { class: 'wc-p' }, f.text),
    f.on ? null : h('div', { class: 'wc-off' }, f.off)));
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
        h('button', { class: 'btn primary', onclick: closeWelcome }, 'はじめる'))));
  welcomeEl.addEventListener('mousedown', (ev) => { welcomeEl._down = ev.target === welcomeEl; });
  welcomeEl.addEventListener('click', (ev) => { if (ev.target === welcomeEl && welcomeEl._down) closeWelcome(); });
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
