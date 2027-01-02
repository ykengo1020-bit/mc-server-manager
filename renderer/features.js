/* global $, h, ic, ui, api, toast, renderSidebar, renderMain, openModal, findEntry, allEntries, tabsFor, openAddServer, openModpackImport, openLauncherImport, openExportPack, openWorldImport, openWorldRemake, openIconMaker, startTour, showWelcome, MOD_TYPES, PROXY_ID */
// 機能一覧: アプリでできることを全部並べて、検索して、押すとその画面に飛ぶ(Ctrl+K)

const FEATURE_CATS = [
  ['make', 'サーバーを作る', '#7CC456'], ['mods', 'MOD・プラグイン', '#F5A524'], ['play', 'みんなで遊ぶ', '#4C9DFF'],
  ['manage', '管理する', '#A78BFA'], ['safe', '守る・直す', '#FF6B6B'], ['app', 'アプリ', '#34D399'],
];

/** 今見ているサーバー(なければ条件に合う最初のサーバー)の、そのタブを開く */
function goServerTab(tab, filter) {
  const all = allEntries();
  const ok = (e) => e && (!filter || filter(e)) && tabsFor(e).some((t) => t[0] === tab);
  let e = ok(findEntry(ui.selected)) ? findEntry(ui.selected) : all.find(ok);
  if (!e) { toast(filter ? 'この機能が使えるサーバーがまだありません' : 'サーバーがまだありません', true); return; }
  ui.view = 'server'; ui.selected = e.id; ui.tab = tab;
  renderSidebar(); renderMain();
  // ログをまだ読んでいない時は、読んでから出し直す(読まないと、動いていてもコンソールが空のままになる)
  if (!ui.logs.has(e.id)) loadLogs(e.id).then(() => { if (ui.view === 'server' && ui.selected === e.id && ui.tab === 'console') renderMain(); }).catch(() => {});
}
function goSettingsPage(page) {
  ui.view = 'settings'; ui.setPage = page;
  try { localStorage.setItem('mcsm-set-page', page); } catch { /* */ }
  renderSidebar(); renderMain();
}
const withServer = (fn, filter) => () => {
  const all = allEntries().filter((e) => e.id !== PROXY_ID);
  const cur = findEntry(ui.selected);
  const e = cur && cur.id !== PROXY_ID && (!filter || filter(cur)) ? cur : all.find((x) => !filter || filter(x));
  if (!e) { toast('この機能が使えるサーバーがまだありません', true); return; }
  fn(e);
};
const isMod = (e) => MOD_TYPES.includes(e.type);

const FEATURES = [
  { cat: 'make', icon: 'plus', title: 'サーバーを作る', desc: 'Paper・Fabric・Forge などを選んで新しいサーバーを作る', keys: 'new add 追加 作成', go: () => openAddServer() },
  { cat: 'make', icon: 'package', title: 'modpack から作る', desc: 'zip や .mrpack からサーバーを作る', keys: 'mrpack curseforge modrinth', go: () => openModpackImport() },
  { cat: 'make', icon: 'copy', title: 'ランチャーからコピー', desc: 'Modrinth App・CurseForge・GDLauncher などのMOD構成をサーバーに', keys: 'launcher prism multimc gd', go: () => openLauncherImport() },
  { cat: 'make', icon: 'palette', title: 'アイコンを作る', desc: '絵柄と色を選んでサーバーのアイコンを作る', keys: 'icon アイコン 色 画像', go: withServer((e) => openIconMaker(e)) },
  { cat: 'mods', icon: 'search', title: 'MOD・プラグインを探す', desc: 'Modrinth と CurseForge から検索して入れる', keys: 'mod plugin install 導入', go: () => goServerTab('addons') },
  { cat: 'mods', icon: 'refresh', title: 'MODをまとめて更新', desc: '入っているMODの新しい版を探して更新する', keys: 'update アップデート', go: () => goServerTab('addons') },
  { cat: 'mods', icon: 'share', title: '友達にMODを渡す', desc: '.mrpack と CurseForge用 zip を作ってリンクやDiscordで渡す', keys: 'export share 書き出す 共有', go: withServer((e) => openExportPack(e), isMod) },
  { cat: 'play', icon: 'link', title: 'ハブ・単体の切り替え', desc: 'ハブ鯖モードと単体モードを選ぶ', keys: 'hub proxy velocity', go: () => { ui.view = 'home'; renderSidebar(); renderMain(); } },
  { cat: 'play', icon: 'globe', title: 'LAN・ファイアウォール', desc: '同じWi-Fiの友達が入れるようにする', keys: 'lan firewall network ネットワーク', go: () => goSettingsPage('network') },
  { cat: 'play', icon: 'phone', title: 'スマホ・別のPCから全部操作', desc: '秘密のコードで、ほかの機器のブラウザからこのアプリを使う', keys: 'remote web phone pc スマホ パソコン リモート 遠隔', go: () => goSettingsPage('remote') },
  { cat: 'play', icon: 'send', title: 'Discord にお知らせ', desc: '起動・停止・参加・チャットを Discord に送る', keys: 'discord webhook 通知', go: () => goSettingsPage('discord') },
  { cat: 'manage', icon: 'terminal', title: 'コンソール', desc: 'ログを見て、コマンドを送る', keys: 'console log command コマンド', go: () => goServerTab('console') },
  { cat: 'manage', icon: 'sliders', title: 'プロパティ', desc: '難易度・PvP・最大人数などを変える', keys: 'server.properties difficulty pvp', go: () => goServerTab('props') },
  { cat: 'manage', icon: 'users', title: 'プレイヤー', desc: 'ホワイトリスト・OP・BAN', keys: 'whitelist op ban', go: () => goServerTab('players') },
  { cat: 'manage', icon: 'activity', title: '状況グラフ', desc: 'CPU・メモリ・人数を見る', keys: 'stats cpu memory グラフ', go: () => goServerTab('stats') },
  { cat: 'manage', icon: 'folder', title: 'ファイル', desc: '設定ファイルを開いて書きかえる', keys: 'file editor config', go: () => goServerTab('files') },
  { cat: 'manage', icon: 'clock', title: 'スケジュール', desc: '自動で再起動・バックアップ・コマンド', keys: 'schedule cron 予約', go: () => goServerTab('schedule') },
  { cat: 'manage', icon: 'sparkles', title: 'NPC・メニュー', desc: '押すとコマンドが動くNPCやメニューを作る', keys: 'npc actions menu', go: () => goServerTab('actions') },
  { cat: 'safe', icon: 'archive', title: 'バックアップ', desc: 'ワールドを保存して、いつでも戻す', keys: 'backup restore 復元', go: () => goServerTab('backups') },
  { cat: 'safe', icon: 'globe', title: 'シングルのワールドを持ってくる', desc: 'ひとりで遊んだワールドをサーバーに', keys: 'world saves ワールド', go: withServer((e) => openWorldImport(e)) },
  { cat: 'safe', icon: 'layers', title: 'ワールドを作り直す', desc: 'フラットの地層やバイオームを選んで、新しいワールドに', keys: 'flat superflat amplified biome world 地層 フラット バイオーム', go: withServer((e) => openWorldRemake(e)) },
  { cat: 'safe', icon: 'zap', title: '軽くする・メモリ', desc: "Aikar's flags とメモリの大きさ", keys: 'aikar memory java 重い', go: () => goServerTab('settings') },
  { cat: 'app', icon: 'sun', title: 'ライト・ダーク', desc: '見た目とアニメーション', keys: 'theme dark light 外観', go: () => goSettingsPage('look') },
  { cat: 'app', icon: 'palette', title: '見た目のプリセット', desc: 'ミッドナイト・サクラ・ガラスなど', keys: 'theme preset color 色 テーマ ガラス', go: () => goSettingsPage('look') },
  { cat: 'app', icon: 'sliders', title: '見た目を細かく決める', desc: 'フォント・色・角・アニメーション・ぼかし', keys: 'font color radius blur glass フォント 色 角 ぼかし', go: () => goSettingsPage('look') },
  { cat: 'app', icon: 'zap', title: '軽量化モード', desc: 'アニメーションやぼかしを止めて軽くする', keys: 'lite light performance 軽い 重い', go: () => goSettingsPage('look') },
  { cat: 'app', icon: 'history', title: '更新履歴', desc: 'これまでのアップデートの内容', keys: 'changelog history', go: () => api.openUrl('https://kengo-studio.pages.dev/changelog/') },
  { cat: 'app', icon: 'globe', title: '言語 / Language', desc: '日本語と英語', keys: 'language english 英語', go: () => goSettingsPage('look') },
  { cat: 'app', icon: 'download', title: 'アプリの更新', desc: '新しいバージョンを確かめる', keys: 'update version', go: () => goSettingsPage('app') },
  { cat: 'app', icon: 'info', title: '使い方の案内', desc: '最初の案内をもう一度見る', keys: 'tour help ヘルプ', go: () => startTour() },
  { cat: 'app', icon: 'sparkles', title: 'v1.0 の新機能', desc: 'ようこそ画面をもう一度見る', keys: 'welcome new 新機能', go: () => showWelcome(true) },
];

let featureClose = null;
function openFeatures() {
  if (featureClose) return;
  const q = h('input', { type: 'search', class: 'fe-q', placeholder: 'やりたいことを入れて探す(例: バックアップ、MOD、スマホ)', autocomplete: 'off' });
  const list = h('div', { class: 'fe-list' });
  let sel = 0;
  let shown = [];
  const norm = (s) => String(s).toLowerCase().normalize('NFKC');
  const run = (f) => { close(); setTimeout(f.go, 200); };
  const draw = () => {
    const words = norm(q.value).split(/\s+/).filter(Boolean);
    shown = FEATURES.filter((f) => { const hay = norm(`${f.title} ${f.desc} ${f.keys}`); return words.every((w) => hay.includes(w)); });
    const groups = FEATURE_CATS.map(([id, label, c]) => [label, c, shown.filter((f) => f.cat === id)]).filter((g) => g[2].length);
    // 名前に入っているものを最初に選ぶ
    const order = groups.flatMap((g) => g[2]);
    shown = order;
    if (words.length) { const k = order.findIndex((f) => words.every((w) => norm(f.title).includes(w))); sel = k >= 0 ? k : 0; }
    if (sel >= shown.length) sel = 0;
    let i = 0;
    list.replaceChildren(...(shown.length ? groups.map(([label, c, items]) => h('div', { class: 'fe-group' },
      h('div', { class: 'fe-cat', style: `--c:${c}` }, label),
      h('div', { class: 'fe-grid' }, ...items.map((f) => {
        const idx = i++;
        return h('button', { class: `fe-item ${idx === sel ? 'sel' : ''}`, style: `--c:${c}`, onclick: () => run(f), onmousemove: () => { if (sel !== idx) { sel = idx; mark(); } } },
          h('span', { class: 'fe-ic' }, ic(f.icon, 17)),
          h('span', { class: 'fe-txt' }, h('b', {}, f.title), h('span', {}, f.desc)));
      })))) : [h('div', { class: 'empty' }, ic('search', 26), h('div', {}, '見つかりませんでした'), h('div', { class: 'hint' }, 'ちがう言葉で探してみてください'))]));
  };
  const mark = () => list.querySelectorAll('.fe-item').forEach((b, k) => b.classList.toggle('sel', k === sel));
  q.addEventListener('input', () => draw());
  q.addEventListener('keydown', (ev) => {
    const cols = Math.max(1, Math.round(list.clientWidth / 300));
    if (ev.key === 'ArrowDown') { sel = Math.min(shown.length - 1, sel + cols); mark(); ev.preventDefault(); }
    else if (ev.key === 'ArrowUp') { sel = Math.max(0, sel - cols); mark(); ev.preventDefault(); }
    else if (ev.key === 'ArrowRight' && !q.value) { sel = Math.min(shown.length - 1, sel + 1); mark(); }
    else if (ev.key === 'ArrowLeft' && !q.value) { sel = Math.max(0, sel - 1); mark(); }
    else if (ev.key === 'Enter' && shown[sel]) { ev.preventDefault(); run(shown[sel]); }
    const cur = list.querySelector('.fe-item.sel');
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  });
  const closeModal = openModal(h('div', { class: 'modal wide fe-modal', 'data-backdrop': 'close' },
    h('div', { class: 'fe-head' }, ic('grid', 18), h('b', {}, '機能一覧'), h('span', { class: 'hint' }, `${FEATURES.length}個 ・ Ctrl+K でいつでも開けます`)),
    q, list));
  const close = () => { closeModal(); featureClose = null; };
  featureClose = close;
  draw();
  setTimeout(() => q.focus(), 30);
  const obs = new MutationObserver(() => { if (!q.isConnected) { featureClose = null; obs.disconnect(); } });
  obs.observe(document.body, { childList: true, subtree: true });
}

document.addEventListener('keydown', (ev) => {
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); if (featureClose) featureClose(); else openFeatures(); }
});
{ const b = document.getElementById('btn-features'); if (b) b.addEventListener('click', () => openFeatures()); }
