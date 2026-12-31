/* 追加機能の画面 その2: フォルダ・取り込み・modpack書き出し・クラッシュ案内・Geyser・軽量化・ハブメニュー・スマホ・アプリ更新 */

// ===================== フォルダ =====================

function folderList() {
  return (ui.data && ui.data.folders) || [];
}
function isCollapsed(name) {
  const f = folderList().find((x) => x.name === name);
  return !!(f && f.collapsed);
}

/** サーバーをフォルダごとに分ける */
function groupByFolder(list) {
  const loose = list.filter((s) => !s.folder);
  const order = folderList().map((f) => f.name);
  const names = [...new Set([...order, ...list.map((s) => s.folder).filter(Boolean)])].filter((n) => list.some((s) => s.folder === n));
  return { loose, groups: names.map((n) => ({ name: n, items: list.filter((s) => s.folder === n) })) };
}

async function moveToFolder(ids, folder) {
  try { await api.setFolder(ids, folder); await refresh(true); } catch (err) { toast(cleanError(err), true); }
}

const DRAG_TYPE = 'application/x-mcsm-server';
function dropZone(el, folder) {
  el.addEventListener('dragover', (ev) => {
    if (![...ev.dataTransfer.types].includes(DRAG_TYPE)) return;
    ev.preventDefault();
    el.classList.add('drop-on');
  });
  el.addEventListener('dragleave', (ev) => { if (!el.contains(ev.relatedTarget)) el.classList.remove('drop-on'); });
  el.addEventListener('drop', (ev) => {
    const id = ev.dataTransfer.getData(DRAG_TYPE);
    el.classList.remove('drop-on');
    if (!id) return;
    ev.preventDefault();
    ev.stopPropagation();
    const e = findEntry(id);
    if (e && (e.folder || '') !== (folder || '')) moveToFolder([id], folder);
  });
  return el;
}
function makeDraggable(el, e) {
  if (e.id === PROXY_ID) return el;
  el.setAttribute('draggable', 'true');
  el.addEventListener('dragstart', (ev) => {
    ev.dataTransfer.setData(DRAG_TYPE, e.id);
    ev.dataTransfer.effectAllowed = 'move';
    document.body.classList.add('dragging-server');
  });
  el.addEventListener('dragend', () => document.body.classList.remove('dragging-server'));
  return el;
}

function folderHeader(g, { small = false } = {}) {
  const collapsed = isCollapsed(g.name);
  const running = g.items.filter((s) => s.status === 'running').length;
  const head = h('div', {
    class: `folder-head ${small ? 'small' : ''}`,
    onclick: () => act(() => api.toggleFolder(g.name, !collapsed)),
    oncontextmenu: (ev) => folderMenu(ev, g),
    title: 'クリックで開く/閉じる・右クリックで名前を変える',
  },
  h('span', { class: `chev ${collapsed ? '' : 'open'}` }, ic('chevron', 14)),
  ic('folder', small ? 14 : 16),
  h('span', { class: 'fname' }, g.name),
  h('span', { class: 'fcount' }, running ? `${running}/${g.items.length} 稼働` : `${g.items.length}`));
  return dropZone(head, g.name);
}

function folderMenu(ev, g) {
  ev.preventDefault();
  ev.stopPropagation();
  closeContextMenu();
  const item = (icon, label, fn) => h('div', { class: 'ctx-item', onclick: (x) => { x.stopPropagation(); closeContextMenu(); fn(); } }, ic(icon, 15), h('span', {}, label));
  const menu = h('div', { id: 'ctx-menu' },
    h('div', { class: 'ctx-title' }, g.name),
    item('edit', '名前を変える', () => renameFolderDialog(g.name)),
    item('play', 'この中を全部起動', () => g.items.forEach((s) => s.status === 'stopped' && api.start(s.id).catch((err) => toast(cleanError(err), true)))),
    item('stop', 'この中を全部停止', () => g.items.forEach((s) => s.status !== 'stopped' && api.stop(s.id).catch(() => {}))),
    h('div', { class: 'ctx-sep' }),
    item('x', 'フォルダを解除 (中身は残す)', () => moveToFolder(g.items.map((s) => s.id), '')));
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.min(ev.clientX, window.innerWidth - r.width - 8) + 'px';
  menu.style.top = Math.min(ev.clientY, window.innerHeight - r.height - 8) + 'px';
}

function renameFolderDialog(name) {
  const input = h('input', { type: 'text', value: name, maxlength: 30 });
  let close;
  const ok = h('button', { class: 'btn primary', onclick: async () => {
    close();
    try { await api.renameFolder(name, input.value); await refresh(true); } catch (err) { toast(cleanError(err), true); }
  } }, '変える');
  close = openModal(h('div', { class: 'modal' }, h('h2', {}, ic('folder', 18), 'フォルダの名前'), input,
    h('div', { class: 'footer' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'キャンセル'), ok)));
  input.select();
}

/** 「フォルダに入れる」ダイアログ */
function openFolderPicker(e) {
  const input = h('input', { type: 'text', placeholder: '新しいフォルダの名前 (例: MOD鯖, 友達用)', maxlength: 30 });
  let close;
  const choose = (name) => { close(); moveToFolder([e.id], name); };
  const existing = folderList().map((f) => f.name);
  close = openModal(h('div', { class: 'modal' },
    h('h2', {}, ic('folder', 18), `「${nameOf(e)}」をフォルダに入れる`),
    existing.length ? h('div', { class: 'folder-pick' }, existing.map((n) => h('button', { class: `btn ${e.folder === n ? 'primary' : ''}`, onclick: () => choose(n) }, ic('folder', 14), n))) : null,
    h('div', { class: 'row-btns' }, input, h('button', { class: 'btn primary', onclick: () => { if (input.value.trim()) choose(input.value.trim()); } }, ic('plus', 14), '作って入れる')),
    h('p', { class: 'hint' }, 'カードをドラッグして、フォルダの見出しに落としても入れられます。'),
    h('div', { class: 'footer' },
      e.folder ? h('button', { class: 'btn ghost', style: 'margin-right:auto', onclick: () => choose('') }, ic('x', 14), 'フォルダから出す') : null,
      h('button', { class: 'btn ghost', onclick: () => close() }, '閉じる'))));
  input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && input.value.trim()) choose(input.value.trim()); });
}

// ===================== 今あるサーバーの取り込み =====================

async function openImportFolder() {
  const dir = await api.pickServerFolder();
  if (!dir) return;
  let info;
  try { info = await api.analyzeFolder(dir); } catch (err) { toast(cleanError(err), true); return; }
  const names = nameFields({ display: info.name, id: info.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) });
  let type = info.type || 'paper';
  const typeSel = h('select', { class: 'select', onchange: (ev) => { type = ev.target.value; } },
    TYPE_DEFS.map((d) => h('option', { value: d.id, selected: d.id === type ? true : null }, typeInfo(d.id).label)));
  const ver = h('input', { type: 'text', value: info.mcVersion || '', placeholder: '例: 1.20.1' });
  const mem = memorySlider({ value: (ui.data.settings && ui.data.settings.defaultMemory) || 4096, min: 512 });
  const mode = modeSwitch('standalone', () => {});
  mode.set('standalone', !hasNetwork());
  let close;
  const ok = h('button', { class: 'btn primary', onclick: () => {
    const v = names.validate();
    if (!v) return;
    if (!ver.value.trim()) { toast('Minecraftのバージョンを入れてください', true); return; }
    close();
    runTask(`「${v.displayName || v.id}」を取り込み中`, async () => {
      const n = await api.importFolder({ dir, name: v.id, displayName: v.displayName, type, mcVersion: ver.value.trim(), memory: mem.value, standalone: mode.value === 'standalone' });
      ui.selected = n;
      ui.view = 'server';
      ui.tab = 'console';
      ui.page = mode.value === 'standalone' || ['vanilla', 'spigot'].includes(type) ? 'standalone' : 'hub';
    });
  } }, ic('download', 14), '取り込む');
  close = openModal(h('div', { class: 'modal wide scroll' },
    h('h2', {}, ic('download', 18), '今あるサーバーを取り込む'),
    h('p', { class: 'hint' }, dir),
    h('div', { class: 'pack-facts' },
      h('div', {}, h('span', {}, '種類'), h('b', {}, info.type ? typeInfo(info.type).label : '不明')),
      h('div', {}, h('span', {}, 'Minecraft'), h('b', {}, info.mcVersion || '不明')),
      h('div', {}, h('span', {}, 'ワールド'), h('b', {}, info.worlds.length ? info.worlds.join(', ') : 'なし')),
      h('div', {}, h('span', {}, info.mods ? 'MOD' : 'プラグイン'), h('b', {}, `${info.mods || info.plugins} 個`))),
    h('div', { class: 'field-row' }, names.el),
    h('div', { class: 'field-row' },
      h('div', { class: 'field' }, h('label', {}, '種類', h('small', {}, '違っていたら直してください')), typeSel),
      h('div', { class: 'field' }, h('label', {}, 'Minecraftのバージョン'), ver)),
    h('div', { class: 'field' }, h('label', {}, '接続方法'), mode.el),
    h('div', { class: 'field' }, h('label', {}, '最大メモリ'), mem.el),
    h('p', { class: 'hint' }, '元のフォルダはそのまま残して、アプリのフォルダにコピーします(ログは除きます)。'),
    h('div', { class: 'footer' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'キャンセル'), ok)));
}

// ===================== クラッシュの案内 =====================

function problemsBanner(e) {
  const lp = e.lastProblems;
  if (!lp || e.status !== 'stopped') return null;
  const actionBtn = (p) => {
    const a = p.action;
    if (!a) return null;
    if (a.type === 'disableMod') return h('button', { class: 'btn small primary', onclick: () => act(() => api.disableMod(e.id, a.file), `${a.file} をオフにしました。もう一度起動してみてください`) }, ic('x', 13), 'このMODをオフにする');
    if (a.type === 'searchMod') return h('button', { class: 'btn small primary', onclick: () => { ui.addonQuery = a.query; ui.tab = 'addons'; renderMain(); } }, ic('search', 13), `「${a.query}」を探す`);
    if (a.type === 'java') return h('button', { class: 'btn small primary', onclick: () => act(() => api.updateServer(e.id, { java: a.version, dismissProblems: true }), `Java ${a.version} にしました。もう一度起動してください`) }, ic('coffee', 13), `Java ${a.version} にする`);
    if (a.type === 'memSet') return h('button', { class: 'btn small primary', onclick: () => act(() => api.updateServer(e.id, { memory: a.memory, ...(a.minMemory ? { minMemory: a.minMemory } : {}), dismissProblems: true }), `最大メモリを ${gb(a.memory)} にしました。もう一度起動してください`) }, ic('memory', 13), `${gb(a.memory)} にする`);
    if (a.type === 'port') return h('span', { class: 'pb-btns' },
      a.freePort ? h('button', { class: 'btn small primary', onclick: () => act(async () => { await api.setPort(e.id, a.freePort); await api.updateServer(e.id, { dismissProblems: true }); }, `ポートを ${a.freePort} にしました。もう一度起動してください`) }, ic('plug', 13), `ポートを ${a.freePort} に変える`) : null,
      (a.users || []).filter((u) => u.running).map((u) => h('button', { class: 'btn small', onclick: () => act(() => api.stop(u.id), `「${u.name}」を止めました`) }, ic('stop', 13), `「${u.name}」を止める`)));
    if (a.type === 'memory') return h('button', { class: 'btn small', onclick: () => { ui.tab = 'settings'; renderMain(); } }, ic('settings', 13), '設定を開く');
    if (a.type === 'eula') return h('button', { class: 'btn small primary', onclick: () => act(() => api.start(e.id)) }, ic('play', 13), '起動する');
    return null;
  };
  return h('div', { class: 'banner problems' },
    h('div', { class: 'pb-head' }, ic('alert', 16), h('b', {}, lp.crashed ? 'サーバーが落ちました' : 'サーバーが起動できませんでした'),
      h('button', { class: 'btn ghost small', style: 'margin-left:auto', onclick: () => act(() => api.updateServer(e.id, { dismissProblems: true })) }, '閉じる')),
    lp.problems.length
      ? lp.problems.slice(0, 5).map((p) => h('div', { class: 'pb-item' },
        h('div', { class: 'pb-title' }, p.title),
        p.detail ? h('div', { class: 'hint' }, p.detail) : null,
        h('div', { class: 'pb-fix' }, '→ ', p.fix, ' ', actionBtn(p))))
      : h('div', { class: 'hint' }, '原因を自動で見つけられませんでした。コンソールの赤いエラー(ERROR / Exception)を確認してください。'));
}

// ===================== アドオンの一括操作 =====================

function addonBulkBar(e) {
  const isMod = MOD_TYPES.includes(e.type);
  return h('div', { class: 'bulk-bar' },
    h('button', { class: 'btn small', onclick: () => runTask('アドオンをまとめて更新中', async () => { await api.addonUpdateAll(e.id); }).then(() => renderMain()) }, ic('download', 13), 'すべて更新'),
    h('button', { class: 'btn small', onclick: () => runTask(`足りない前提${isMod ? 'MOD' : 'プラグイン'}を確認中`, async () => { await api.addonFixDeps(e.id); }).then(() => renderMain()) }, ic('package', 13), `足りない前提${isMod ? 'MOD' : ''}を入れる`),
    isMod ? h('button', { class: 'btn small', onclick: () => openExportPack(e) }, ic('share', 13), '友達にMODを渡す') : null);
}

// ===================== 友達にMOD構成を渡す =====================

function openExportPack(e) {
  const cfg = h('input', { type: 'checkbox', checked: true });
  const client = h('input', { type: 'checkbox', checked: true });
  const name = h('input', { type: 'text', value: `${nameOf(e)}`, maxlength: 60 });
  const ver = h('input', { type: 'text', value: '1.0.0', maxlength: 20, style: 'max-width:140px' });
  let close;
  const ok = h('button', { class: 'btn primary', onclick: async () => {
    close();
    let info = null;
    const done = await runTask('友達用のファイルを作成中', async () => {
      info = await api.shareBuild(e.id, { includeConfig: cfg.checked, includeClientOnly: client.checked, name: name.value.trim(), version: ver.value.trim() || '1.0.0' });
    });
    if (done && info) openShareResult(e, info);
  } }, ic('share', 14), '作る');
  close = openModal(h('div', { class: 'modal' },
    h('h2', {}, ic('share', 18), '友達にMODを渡す'),
    h('p', { class: 'hint' }, 'このサーバーと同じMODの入ったMinecraftを、友達がワンクリックで作れるファイルを用意します。Modrinth App・Prism・GDLauncher 用の .mrpack と、CurseForge 用の .zip の両方を作ります。'),
    h('div', { class: 'field' }, h('label', {}, '名前 (友達のランチャーに出る名前)'), name),
    h('div', { class: 'field' }, h('label', {}, 'バージョン'), ver),
    h('label', { class: 'check' }, cfg, ' 設定ファイル (config など) も入れる'),
    h('label', { class: 'check' }, client, ' サーバーでよけたクライアント専用MOD (ミニマップ・影MODなど) も入れる'),
    h('div', { class: 'footer' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'キャンセル'), ok)));
}

function openShareResult(e, info) {
  let close;
  const linkBox = h('div', { class: 'sh-link' });
  const showLink = (li) => {
    if (!li || !li.urls.length) { linkBox.replaceChildren(); return; }
    const until = new Date(li.until);
    linkBox.replaceChildren(
      h('div', { class: 'sh-url' }, h('code', {}, li.urls[0]),
        h('button', { class: 'btn small primary', onclick: () => { navigator.clipboard.writeText(li.urls[0]); toast('リンクをコピーしました。Discord などで友達に送ってください'); } }, ic('copy', 13), 'コピー')),
      li.urls.length > 1 ? h('div', { class: 'hint' }, 'つながらないときはこちら: ', ...li.urls.slice(1).map((u) => h('code', {}, u, ' '))) : '',
      h('div', { class: 'hint' }, `${String(until.getHours()).padStart(2, '0')}:${String(until.getMinutes()).padStart(2, '0')} まで使えます。同じWi-Fi(家のネットワーク)の友達だけが開けます。`,
        h('button', { class: 'btn small ghost', onclick: async () => { await api.shareLinkStop(); showLink(null); } }, 'リンクを止める')));
  };
  api.shareLinkInfo().then((li) => { if (li && li.title === info.title) showLink(li); }).catch(() => {});
  const discordOk = !!((ui.data.settings && ui.data.settings.discord && ui.data.settings.discord.url));
  const way = (icon, title, desc, btn) => h('div', { class: 'sh-way' }, h('div', { class: 'sh-ic' }, ic(icon, 18)), h('div', { class: 'sh-txt' }, h('b', {}, title), h('div', { class: 'hint' }, desc)), btn);
  const guide = [
    ['Modrinth App', '左の「＋」→「Import from file」で .mrpack を選ぶ'],
    ['Prism Launcher', '「インスタンスを追加」→「インポート」で .mrpack を選ぶ'],
    ['GDLauncher', '「インスタンスを追加」→「インポート」で .mrpack を選ぶ'],
    ['CurseForge', '「作成」→「インポート」で CurseForge 用の .zip を選ぶ'],
  ];
  close = openModal(h('div', { class: 'modal wide scroll sh-modal' },
    h('h2', {}, h('span', { class: 'res ok' }, ic('check', 18)), '友達用のファイルができました'),
    h('div', { class: 'sh-files' }, ...info.files.map((f) => h('div', { class: 'sh-file' }, ic('package', 16), h('div', {}, h('b', {}, f.label), h('div', { class: 'hint' }, `${f.name} ・ ${(f.size / 1048576).toFixed(1)} MB`))))),
    !info.hasCfKey ? h('p', { class: 'hint' }, ic('info', 13), ' CurseForge の API キーがないので、CurseForge 用の .zip にはMODのファイルを全部入れています(少し大きくなります)。') : null,
    h('h3', { class: 'sh-h' }, '友達への渡し方'),
    way('link', '同じWi-Fiならリンクを送るだけ', 'リンクを開くと、友達のブラウザに説明つきのダウンロードページが出ます。',
      h('button', { class: 'btn primary', onclick: async () => { try { showLink(await api.shareLink(e.id)); } catch (err) { toast(cleanError(err), true); } } }, ic('link', 14), 'リンクを作る')),
    linkBox,
    way('send', 'Discordに送る', discordOk ? 'お知らせ用のDiscordチャンネルに、ファイルを送ります(10MBまで)。' : 'アプリの設定でDiscordのWebhookを入れると使えます。',
      h('button', { class: 'btn', disabled: !discordOk, onclick: async (ev) => {
        const b = ev.currentTarget; b.disabled = true;
        try { const r = await api.shareDiscord(e.id); toast(r.skipped.length ? `Discordに送りました(大きすぎて送れなかったもの: ${r.skipped.join(', ')})` : 'Discordに送りました'); } catch (err) { toast(cleanError(err), true); }
        b.disabled = false;
      } }, ic('send', 14), '送る')),
    way('folder', 'ファイルを自分で送る', 'フォルダを開いて、LINE や Google ドライブなどで渡せます。',
      h('button', { class: 'btn', onclick: () => api.showFile(info.files[0].path) }, ic('folder', 14), 'フォルダを開く')),
    h('h3', { class: 'sh-h' }, '友達の入れ方'),
    h('div', { class: 'sh-guide' }, ...guide.map(([n, t]) => h('div', {}, h('span', { class: 'tag' }, n), t))),
    h('div', { class: 'footer' }, h('button', { class: 'btn primary', onclick: () => close() }, '閉じる'))));
}

// ===================== シングルのワールドを持ってくる =====================

let worldCache = null;
async function openWorldImport(e, useCache = false, onCancel = null) {
  const list = h('div', { class: 'wd-list' }, h('div', { class: 'ln-loading' }, h('div', { class: 'spinner' }), 'パソコンの中のワールドを探しています…'));
  let close;
  const choose = (w) => { close(); confirmWorld(e, w, onCancel); };
  close = openModal(h('div', { class: 'modal wide scroll wd-modal' },
    h('h2', {}, ic('globe', 18), 'シングルのワールドを持ってくる'),
    h('p', { class: 'hint' }, `選んだワールドを「${nameOf(e)}」のワールドと入れ替えます。今のワールドは自動でバックアップするので、あとから戻せます。`),
    list,
    h('div', { class: 'footer' },
      h('button', { class: 'btn ghost', style: 'margin-right:auto', onclick: async () => { const w = await api.pickWorldFolder().catch((err) => { toast(cleanError(err), true); return null; }); if (w) choose(w); } }, ic('folder', 14), 'フォルダを自分で選ぶ'),
      onCancel ? h('button', { class: 'btn ghost', onclick: () => { close(); onCancel(); } }, ic('arrowLeft', 14), 'ようこそ画面に戻る') : null,
      h('button', { class: 'btn ghost', onclick: () => { close(); if (onCancel) onCancel(); } }, 'キャンセル'))));
  let items = [];
  if (useCache && worldCache) items = worldCache;
  else { try { items = await api.scanWorlds(); worldCache = items; } catch (err) { toast(cleanError(err), true); } }
  if (!list.isConnected) return;
  if (!items.length) {
    list.replaceChildren(h('div', { class: 'empty' }, ic('globe', 28), h('div', {}, 'ワールドが見つかりませんでした'), h('div', { class: 'hint' }, '「フォルダを自分で選ぶ」から、level.dat が入っているフォルダを選んでください。')));
    return;
  }
  list.replaceChildren(...items.map((w, i) => h('button', { class: 'wd-row', style: `animation-delay:${Math.min(i, 12) * 30}ms`, onclick: () => choose(w) },
    w.icon ? h('img', { class: 'wd-icon', src: w.icon, alt: '' }) : h('div', { class: 'wd-icon none' }, ic('globe', 20)),
    h('div', { class: 'ln-main' },
      h('div', { class: 'ln-name' }, w.name, w.hardcore ? h('span', { class: 'tag hc' }, 'ハードコア') : null),
      h('div', { class: 'ln-sub' }, `${w.launcherName}${w.instance && w.instance !== 'Minecraft' ? ' / ' + w.instance : ''}`, w.lastPlayed ? ` ・ ${ago(w.lastPlayed)}に遊んだ` : '')),
    h('div', { class: 'ln-tags' }, h('span', { class: 'tag' }, w.version || 'バージョン不明')),
    h('span', { class: 'ln-go' }, ic('chevron', 16)))));
}

const statusOf = (id) => ((findEntry(id) || {}).status || 'stopped');
function verNum(v) { const m = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(v || '')); return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : null; }
function verCmp(a, b) { const x = verNum(a); const y = verNum(b); if (!x || !y) return 0; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; }

async function confirmWorld(e, w, onCancel = null) {
  const running = statusOf(e.id) !== 'stopped';
  const newer = w.version && verCmp(w.version, e.mcVersion) > 0;
  const older = w.version && verCmp(w.version, e.mcVersion) < 0;
  const body = [];
  if (newer) body.push(h('div', { class: 'banner warn' }, ic('alert', 15), `このワールドは ${w.version} で遊んだものです。サーバー(${e.mcVersion})より新しいので、開けないか、壊れることがあります。`));
  else if (older) body.push(h('p', { class: 'hint' }, ic('info', 13), ` ${w.version} のワールドを ${e.mcVersion} のサーバーで開くと、自動で新しい形に変換されます(元のワールドはそのまま)。`));
  if (running) body.push(h('div', { class: 'banner warn' }, ic('alert', 15), 'サーバーが動いています。入れ替える前に自動で止めます。'));
  body.push(h('p', { class: 'hint' }, '今のワールドはバックアップしてから消します(「バックアップ」タブから戻せます)。選んだワールドはコピーするので、シングルの方はそのまま残ります。'));
  const ok = await confirmBox({
    title: 'このワールドに入れ替えますか？', icon: 'globe', okLabel: '入れ替える', danger: !!newer, cancelLabel: '一覧に戻る',
    item: [w.icon ? h('img', { class: 'wd-icon', src: w.icon, alt: '' }) : h('div', { class: 'wd-icon none' }, ic('globe', 20)),
      h('div', { class: 'cf-item-text' }, h('div', { class: 'cf-item-title' }, w.name), h('div', { class: 'hint' }, `${w.version || 'バージョン不明'} → ${nameOf(e)} (${e.mcVersion})`))],
    body,
  });
  if (!ok) { openWorldImport(e, true, onCancel); return; }
  runTask(`ワールド「${w.name}」に入れ替え中`, async () => {
    if (statusOf(e.id) !== 'stopped') {
      await api.stop(e.id);
      for (let i = 0; i < 240 && statusOf(e.id) !== 'stopped'; i++) { await new Promise((r) => setTimeout(r, 500)); await refresh(false); }
    }
    await api.importWorld(e.id, w.dir);
  });
}

// ===================== 設定タブの追加カード =====================

function renderGeyserCard(e) {
  const isProxy = e.id === PROXY_ID;
  const box = h('div', { class: 'card' }, h('h3', {}, ic('phone', 16), '統合版から参加 (Geyser)'));
  if (!isProxy && !e.standalone) {
    box.append(h('p', { class: 'desc' }, 'ハブネットワークでは、プロキシに入れると全部のサーバーに統合版から入れます。プロキシの「設定」タブから入れてください。'));
    return box;
  }
  if (!isProxy && !['paper', 'spigot', 'fabric', 'neoforge'].includes(e.type)) {
    box.append(h('p', { class: 'desc' }, 'この種類のサーバーにはGeyserを入れられません(Paper / Spigot / Fabric / NeoForge で使えます)。'));
    return box;
  }
  const status = h('div', { class: 'hint' }, '確認中…');
  const install = () => runTask('Geyser を入れています', () => api.installGeyser(e.id)).then(async () => { await checkFirewall(); renderMain(); });
  box.append(h('p', { class: 'desc' }, 'スマホ・Switch・Xbox・PS などの統合版(Bedrock)からも入れるようにします。Geyser と Floodgate(統合版の人はJava版アカウントなしで入れる)を入れます。'), status);
  api.geyserStatus(e.id).then((s) => {
    if (!s.installed) return status.replaceChildren(h('button', { class: 'btn primary', onclick: install }, ic('download', 14), 'Geyser と Floodgate を入れる'));
    const port = h('input', { type: 'number', min: 1024, max: 65535, value: s.bedrockPort, style: 'max-width:130px' });
    status.replaceChildren(
      h('div', { class: 'ok-text' }, ic('check', 13), ` 入っています (${s.geyser})`),
      h('div', {}, '統合版の「サーバー」→「サーバーを追加」で、アドレス ', ...bedrockAddrs(), ' ポート ', h('code', {}, String(s.bedrockPort)), ' を入れてください。'),
      h('div', {}, 'ほかの機械から入れないときは、アプリの設定で「LAN接続を許可する」を押してください。家の外から入るには、ルーターでこのポートの TCP と UDP の両方を開けてください。'),
      h('div', {}, '統合版のアプリが新しくなって入れなくなったら、「Geyserを最新にする」を押してください。'),
      h('div', { class: 'row-btns', style: 'margin-top:10px' }, port,
        h('button', { class: 'btn small', onclick: () => act(async () => { await api.setBedrockPort(e.id, Number(port.value)); await checkFirewall(); }, '統合版用のポートを変えました。次の起動から反映されます') }, ic('check', 13), 'ポートを保存'),
        h('button', { class: 'btn small', onclick: install }, ic('download', 13), 'Geyserを最新にする')));
  }).catch((err) => status.replaceChildren(cleanError(err)));
  return box;
}

function renderPerfCard(e) {
  const isProxy = e.id === PROXY_ID;
  const java = h('select', { class: 'select', style: 'max-width:160px' }, [8, 11, 16, 17, 21, 25].map((v) => h('option', { value: v, selected: e.java === v ? true : null }, `Java ${v}`)));
  const radius = h('select', { class: 'select', style: 'max-width:200px' }, [[1000, '半径 1,000 (すぐ)'], [3000, '半径 3,000 (おすすめ)'], [5000, '半径 5,000'], [10000, '半径 10,000 (かなり時間がかかる)']].map(([v, l]) => h('option', { value: v, selected: v === 3000 ? true : null }, l)));
  const running = e.status === 'running';
  const canChunky = ['paper', 'spigot', ...MOD_TYPES].includes(e.type);
  const aikarOn = /using\.aikars\.flags/.test(e.javaArgs || '');
  return h('div', { class: 'card' },
    h('h3', {}, ic('zap', 16), '軽くする・Java'),
    h('div', { class: 'prop' },
      h('div', { class: 'prop-text' }, h('div', { class: 'prop-label' }, 'おすすめのJava引数 (Aikar\'s flags)', aikarOn ? h('span', { class: 'pill-on' }, '入れています') : null),
        h('div', { class: 'prop-desc' }, aikarOn
          ? (isProxy ? 'ラグの原因になるメモリ掃除(GC)を短くする設定が入っています。' : `入っている間は、起動したときから最大メモリ(${e.memory} MB)をまるごと確保します。メモリを空けたいときは「外す」で元に戻せます。`)
          : (isProxy ? 'ラグの原因になるメモリ掃除(GC)を短くする、定番の設定です。' : 'ラグの原因になるメモリ掃除(GC)を短くする、定番の設定です。入れると、起動したときから最大メモリをまるごと確保します(あとで外せます)。'))),
      h('div', { class: 'prop-control' }, aikarOn
        ? h('button', { class: 'btn small', onclick: () => act(() => api.setAikar(e.id, false), isProxy ? 'Aikar\'s flags を外しました。次の起動から反映されます' : 'Aikar\'s flags を外して、最小メモリを元に戻しました。次の起動から反映されます') }, ic('x', 13), '外す')
        : h('button', { class: 'btn small', onclick: () => act(() => api.setAikar(e.id, true), isProxy ? 'Aikar\'s flags を入れました。次の起動から反映されます' : 'Aikar\'s flags を入れました(最小メモリも最大と同じにしました)。次の起動から反映されます') }, ic('zap', 13), '入れる'))),
    !isProxy ? h('div', { class: 'prop' },
      h('div', { class: 'prop-text' }, h('div', { class: 'prop-label' }, 'Javaのバージョン'), h('div', { class: 'prop-desc' }, 'ふつうは自動で決まります。MODやプラグインが新しいJavaを必要とするときに変えます。')),
      h('div', { class: 'prop-control row-btns' }, java, h('button', { class: 'btn small primary', onclick: () => act(() => api.updateServer(e.id, { java: Number(java.value) }), `Java ${java.value} にしました。次の起動から使います(初回はダウンロードします)`) }, '保存'))) : null,
    canChunky ? h('div', { class: 'prop' },
      h('div', { class: 'prop-text' }, h('div', { class: 'prop-label' }, 'ワールドの事前生成 (Chunky)'), h('div', { class: 'prop-desc' }, running
        ? 'スポーン地点の周りを先に作っておくと、走り回ったときのラグが減ります。生成中はサーバーが重くなるので、人がいないときに。'
        : 'Chunky を入れて、サーバーを起動してから生成を始められます。')),
      h('div', { class: 'prop-control row-btns' },
        h('button', { class: 'btn small', onclick: () => runTask('Chunky を入れています', async () => { const r = await api.installChunky(e.id); if (r && !r.already && running) toast('Chunky を入れました。反映するにはサーバーを再起動してください'); }) }, ic('download', 13), 'Chunkyを入れる'),
        running ? [radius,
          h('button', { class: 'btn small primary', onclick: () => act(async () => { await api.command(e.id, `chunky radius ${radius.value}`); await api.command(e.id, 'chunky start'); }, '生成を始めました。進み具合はコンソールに出ます') }, ic('play', 13), '生成を始める'),
          h('button', { class: 'btn small ghost', onclick: () => act(() => api.command(e.id, 'chunky pause'), '一時停止しました') }, '一時停止')] : null)) : null);
}

// ===================== ハブのメニュー自動作成 (NPC・アクションタブ) =====================

function hubMenuCard(e) {
  if (!e.isHub) return null;
  const box = h('div', { class: 'card hubmenu-card' }, h('h3', {}, ic('grid', 16), 'サーバー選択メニューを自動で作る'));
  const cmd = h('input', { type: 'text', value: (ui.data.hubMenu && ui.data.hubMenu.command) || 'servers', style: 'max-width:160px' });
  const withItem = h('input', { type: 'checkbox', checked: !ui.data.hubMenu || ui.data.hubMenu.withItem !== false ? true : null });
  box.append(
    h('p', { class: 'desc' }, 'ハブにつながっているサーバーを並べたGUIメニューを作ります。押すとそのサーバーに移動します。サーバーが動いているかどうか(オンライン/オフライン)も自動で表示が変わります。'),
    h('div', { class: 'row-btns' }, h('span', {}, '開くコマンド /'), cmd,
      h('label', { class: 'check' }, withItem, ' 入ったときにコンパスを渡す(右クリックで開く)')),
    h('div', { class: 'row-btns', style: 'margin-top:10px' },
      h('button', { class: 'btn primary', onclick: async () => {
        await act(() => api.createHubMenu({ command: cmd.value.replace(/^\//, '').trim() || 'servers', withItem: withItem.checked }));
        renderMain();
      } }, ic('sparkles', 14), ui.data.hubMenu ? 'メニューを作り直す' : 'メニューを作る')),
    ...(ui.data.hubMenu ? [h('p', { class: 'hint' }, `作成済み: ハブで「/${ui.data.hubMenu.command}」と打つと開きます。サーバーを追加したら「作り直す」を押してください。`)] : []));
  return box;
}

// ===================== アプリの設定: スマホ =====================

function renderWebCard() {
  const box = h('div', { class: 'card' }, h('h3', {}, ic('phone', 16), 'スマホ・別のPCから操作'));
  const body = h('div', {}, h('div', { class: 'hint' }, '確認中…'));
  box.append(h('p', { class: 'desc' }, '同じWi-Fiのスマホやタブレットのブラウザから、このアプリを操作できます。かんたん版(合言葉つきのURL)と、秘密のコードで全部できるフル機能があります。'), body);
  const draw = (st) => {
    const port = h('input', { type: 'number', min: 1024, max: 65535, value: st.port, style: 'max-width:120px' });
    const urls = (ui.info && ui.info.addresses ? ui.info.addresses : []).map((a) => `http://${a}:${st.port}/?t=${st.token}`);
    body.replaceChildren(
      h('div', { class: 'prop' },
        h('div', { class: 'prop-text' }, h('div', { class: 'prop-label' }, 'ほかの機器から操作できるようにする'), h('div', { class: 'prop-desc' }, st.running ? `動いています (ポート ${st.port})` : st.error ? `動いていません: ${st.error}` : 'オフ')),
        h('div', { class: 'prop-control' }, switchEl(st.enabled, async (on) => { try { draw(await api.setWeb({ enabled: on, port: Number(port.value) })); if (on) toast('オンにしました。初めてなら「LAN接続を許可する」も押してください'); } catch (err) { toast(cleanError(err), true); } }))),
      h('div', { class: 'row-btns' }, h('span', {}, 'ポート'), port,
        h('button', { class: 'btn small', onclick: async () => { try { draw(await api.setWeb({ port: Number(port.value) })); toast('保存しました'); } catch (err) { toast(cleanError(err), true); } } }, '保存'),
        h('button', { class: 'btn small ghost', onclick: async () => { draw(await api.resetWebToken()); toast('合言葉を変えました。前のURLは使えなくなります'); } }, ic('refresh', 13), '合言葉を変える')),
      st.enabled && st.token ? h('div', { class: 'web-urls' },
        h('div', { class: 'hint' }, 'かんたん版(起動・停止・コンソールだけ): スマホのブラウザでこのURLを開いてください。'),
        urlListWithQr(urls)) : '',
      renderFullRemote(st, draw));
  };
  api.webStatus().then(draw).catch((err) => body.replaceChildren(cleanError(err)));
  return box;
}

// QRコード (renderer/vendor/qrcode.js を使う)
function qrSvg(text, px = 200) {
  if (typeof qrcode !== 'function') return null;
  const qr = qrcode(0, 'M');
  qr.addData(text); qr.make();
  const n = qr.getModuleCount(); const q = 3; const all = n + q * 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q} ${r + q}h1v1h-1z`;
  const el = document.createElement('div');
  el.className = 'qr';
  el.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${all} ${all}" width="${px}" height="${px}" shape-rendering="crispEdges"><rect width="${all}" height="${all}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  return el;
}
// 家のWi-Fiでよく使う住所(192.168.x / 10.x)を先にする
const bestUrl = (urls) => urls.find((u) => /\/\/192\.168\./.test(u)) || urls.find((u) => /\/\/10\./.test(u)) || urls.find((u) => !/localhost|127\.0/.test(u)) || urls[0];
function urlListWithQr(urls) {
  if (!urls.length) return null;
  let cur = bestUrl(urls);
  const qrBox = h('div', { class: 'qr-box' });
  const rows = h('div', { class: 'qr-rows' });
  const draw = () => {
    const q = qrSvg(cur, 168);
    qrBox.replaceChildren(...(q ? [q, h('div', { class: 'hint qr-cap' }, ic('phone', 12), ' スマホのカメラで読み取る')] : []));
    rows.replaceChildren(...urls.map((u) => h('div', { class: `row-btns qr-row ${u === cur ? 'on' : ''}` }, h('code', { class: 'url' }, u),
      h('button', { class: 'btn small ghost', title: 'このURLのQRコードを出す', onclick: () => { cur = u; draw(); } }, ic('grid', 13), 'QR'),
      h('button', { class: 'btn small ghost', onclick: () => { navigator.clipboard.writeText(u); toast('コピーしました'); } }, ic('copy', 13), 'コピー'))));
  };
  draw();
  return h('div', { class: 'qr-wrap' }, qrBox, rows);
}

/** フル機能: 秘密のコードを入れると、アプリと同じ画面がスマホで使える */
function renderFullRemote(st, redraw) {
  const code = h('input', { type: 'password', placeholder: st.hasCode ? '新しいコード(変えるときだけ)' : '4〜32文字', maxlength: 32, autocomplete: 'new-password', style: 'max-width:220px' });
  const show = h('button', { class: 'btn small ghost icon-only', title: '見せる', onclick: () => { code.type = code.type === 'password' ? 'text' : 'password'; } }, ic('eye', 14));
  const urls = (ui.info && ui.info.addresses ? ui.info.addresses : []).map((a) => `http://${a}:${st.port}/app/`);
  return h('div', { class: 'full-remote' },
    h('div', { class: 'fr-head' }, h('span', { class: 'fr-badge' }, 'フル機能'), h('b', {}, 'スマホ・別のパソコンから全部操作'),
      st.clients ? h('span', { class: 'tag' }, `${st.clients}台がつながっています`) : null),
    h('p', { class: 'desc' }, '「秘密のコード」を決めると、同じWi-Fiのスマホ・タブレット・別のパソコンのブラウザで、このアプリと同じ画面が使えます。サーバーの起動・停止、設定、MOD、プロパティ、コンソールまで全部できます。コードは人に教えないでください。'),
    h('div', { class: 'row-btns' }, h('span', {}, '秘密のコード'), code, show,
      h('button', { class: 'btn small primary', onclick: async () => {
        const v = code.value;
        if (v.length < 4) { toast('4文字以上にしてください', true); return; }
        try { redraw(await api.setWeb({ code: v })); toast('秘密のコードを決めました。つないでいたスマホは、もう一度入れ直しになります'); } catch (err) { toast(cleanError(err), true); }
      } }, ic('check', 13), st.hasCode ? '変える' : '決める'),
      st.hasCode ? h('button', { class: 'btn small ghost', onclick: async () => {
        if (!(await confirmBox({ title: '秘密のコードを消しますか？', icon: 'x', danger: true, okLabel: '消す', body: h('p', { class: 'hint' }, 'スマホのフル機能が使えなくなります(かんたん版はそのまま使えます)。') }))) return;
        redraw(await api.setWeb({ code: '' }));
      } }, 'コードを消す') : null),
    st.enabled && st.hasCode ? h('div', { class: 'web-urls' },
      h('div', { class: 'hint' }, 'スマホや別のパソコンのブラウザでこのURLを開いて、秘密のコードを入れてください。スマホはホーム画面に追加すると、アプリのように使えます。'),
      urlListWithQr(urls)) :
      h('div', { class: 'hint' }, st.enabled ? 'コードを決めると、ここにURLが出ます。' : '上のスイッチをオンにして、コードを決めると使えます。'));
}

// ===================== アプリの更新 =====================

async function checkAppUpdate() {
  let u = null;
  try { u = await api.appUpdateInfo(); } catch { /* */ }
  ui.appUpdate = u;
  let chip = $('#update-chip');
  if (!u) { if (chip) chip.remove(); return; }
  if (!chip) {
    chip = h('div', { id: 'update-chip' });
    $('#sidebar').insertBefore(chip, $('.sidebar-footer'));
  }
  chip.replaceChildren(ic('download', 15), h('div', { class: 'tc-text' }, h('div', { class: 'tc-title' }, `新しいバージョン v${u.version}`), h('div', { class: 'tc-sub' }, '押すと再起動して更新します')));
  chip.onclick = async () => {
    const running = ui.data.servers.filter((s) => s.status !== 'stopped').length + (ui.data.proxy && ui.data.proxy.status !== 'stopped' ? 1 : 0);
    const ok = await confirmBox({ title: `v${u.version} に更新しますか？`, icon: 'download', okLabel: '再起動して更新',
      body: h('p', { class: 'hint' }, `${running ? `動いているサーバー(${running}個)は保存して止めます。` : ''}アプリを閉じて、新しいバージョンで自動で開き直します。`) });
    if (ok) { showUpdateOverlay(u.version); setUpdateStep('prepare'); try { await api.applyAppUpdate(); } catch (err) { $('#update-overlay')?.remove(); toast(cleanError(err), true); } }
  };
}
setTimeout(checkAppUpdate, 2500);
try { api.on('app-update', () => checkAppUpdate()); } catch { /* */ }

// ---- ダウンロード中: 左下に進み具合のバーを出す ----
function updateChipLoading(v, got, total) {
  if (ui.appUpdate) return;
  let chip = $('#update-chip');
  if (!chip) { chip = h('div', { id: 'update-chip' }); $('#sidebar').insertBefore(chip, $('.sidebar-footer')); }
  chip.classList.add('loading');
  chip.onclick = null;
  const pct = total ? Math.min(100, Math.round((got / total) * 100)) : null;
  const mb = (n) => (n / 1048576).toFixed(1);
  let bar = chip.querySelector('.uc-bar i');
  if (!bar) {
    chip.replaceChildren(ic('download', 15),
      h('div', { class: 'tc-text' }, h('div', { class: 'tc-title' }, `新しいバージョン v${v}`), h('div', { class: 'tc-sub' }, 'ダウンロード中…'),
        h('div', { class: 'uc-bar' + (pct == null ? ' indet' : '') }, h('i'))));
    bar = chip.querySelector('.uc-bar i');
  }
  if (pct != null) {
    chip.querySelector('.uc-bar').classList.remove('indet');
    bar.style.width = pct + '%';
    chip.querySelector('.tc-sub').textContent = `${pct}%（${mb(got)} / ${mb(total)} MB）`;
  }
}
try {
  api.on('app-update-downloading', (v) => updateChipLoading(v, 0, 0));
  api.on('app-update-progress', (p) => updateChipLoading(p.version, p.got, p.total));
  api.on('app-update-failed', () => { const c = $('#update-chip'); if (c && c.classList.contains('loading')) c.remove(); checkAppUpdate(); });
} catch { /* */ }

// ---- 更新ボタンを押したあと: 画面いっぱいの「更新しています」 ----
function showUpdateOverlay(version) {
  let ov = $('#update-overlay');
  if (!ov) {
    ov = h('div', { id: 'update-overlay', role: 'dialog', 'aria-live': 'polite' },
      h('div', { class: 'uo-box' },
        h('img', { class: 'uo-icon', src: 'assets/logo.png', alt: '' }),
        h('div', { class: 'uo-title' }, `v${version} に更新しています`),
        h('div', { class: 'uo-bar' }, h('i')),
        h('ol', { class: 'uo-steps' },
          h('li', { 'data-step': 'prepare' }, '準備'),
          h('li', { 'data-step': 'stopping' }, 'サーバーを保存して止める'),
          h('li', { 'data-step': 'restart' }, '新しいバージョンで開き直す')),
        h('p', { class: 'uo-hint' }, 'このまま待ってください。起動画面のあと、新しいバージョンが開きます。')));
    document.body.append(ov);
    requestAnimationFrame(() => ov.classList.add('show'));
  }
  return ov;
}
function setUpdateStep(step) {
  const ov = $('#update-overlay');
  if (!ov) return;
  const order = ['prepare', 'stopping', 'restart'];
  const n = order.indexOf(step);
  ov.querySelectorAll('.uo-steps li').forEach((li, i) => { li.classList.toggle('done', i < n); li.classList.toggle('now', i === n); });
  ov.querySelector('.uo-bar i').style.width = `${Math.round(((n + 1) / order.length) * 100)}%`;
}
try {
  api.on('app-update-applying', (p) => {
    showUpdateOverlay(p.version);
    setUpdateStep(p.step);
  });
  api.on('closing', () => { if ($('#update-overlay')) setUpdateStep('restart'); });
} catch { /* */ }

// ---- 更新したあと最初に開いたとき ----
setTimeout(async () => {
  let r = null;
  try { r = await api.appUpdateResult(); } catch { /* */ }
  if (!r) return;
  if (!r.ok) { toast('更新できませんでした。もう一度左下のボタンから試してください', true); return; }
  const card = h('div', { id: 'updated-banner' },
    h('div', { class: 'ub-spark' }, ic('sparkles', 18)),
    h('div', { class: 'tc-text' }, h('div', { class: 'tc-title' }, `v${r.to} に更新しました`), h('div', { class: 'tc-sub' }, `v${r.from} から更新しました。新しい機能は「更新内容」で見られます。`)),
    h('button', { class: 'btn small', onclick: () => api.openUrl(`https://github.com/ykengo1020-bit/mc-server-manager/releases/tag/v${r.to}`) }, '更新内容'),
    h('button', { class: 'btn small ghost icon-only', 'aria-label': '閉じる', onclick: () => close() }, ic('x', 14)));
  const close = () => { card.classList.remove('show'); setTimeout(() => card.remove(), 400); };
  document.body.append(card);
  requestAnimationFrame(() => card.classList.add('show'));
  setTimeout(close, 12000);
}, 1200);

function renderAppUpdateCard() {
  const st = (ui.data && ui.data.settings) || {};
  const out = h('div', { class: 'hint' });
  return h('div', { class: 'card' },
    h('h3', {}, ic('download', 16), 'アプリの更新'),
    h('p', { class: 'desc' }, `今のバージョン: v${(ui.info && ui.info.version) || '?'}。新しい版は GitHub (ykengo1020-bit/mc-server-manager) で公開されます。`),
    h('div', { class: 'prop' },
      h('div', { class: 'prop-text' }, h('div', { class: 'prop-label' }, '自動で新しい版を確認する'), h('div', { class: 'prop-desc' }, '起動したときと6時間ごとに確認して、あればダウンロードしておきます。入れ替えは左下のボタンを押したときだけです。')),
      h('div', { class: 'prop-control' }, switchEl(st.autoUpdate !== false, (on) => act(() => api.setSettings({ autoUpdate: on }), '保存しました')))),
    h('div', { class: 'row-btns' }, h('button', { class: 'btn', onclick: async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      out.replaceChildren(h('span', { class: 'spinner sm' }), ' 確認中…');
      try {
        const r = await api.checkGithubUpdate();
        out.textContent = r.status === 'ready' ? `v${r.version} をダウンロードしました。左下の「新しいバージョン」を押すと更新します。`
          : r.status === 'none' ? 'まだ公開されている版がありません' : r.status === 'dev' ? '開発版なので確認しません' : '最新です';
        checkAppUpdate();
      } catch (err) { out.textContent = cleanError(err); }
      b.disabled = false;
    } }, ic('refresh', 14), '今すぐ確認'),
      h('button', { class: 'btn ghost', onclick: () => api.openUrl('https://github.com/ykengo1020-bit/mc-server-manager/releases') }, ic('globe', 14), '公開ページ')),
    out);
}
setInterval(checkAppUpdate, 60 * 1000);
