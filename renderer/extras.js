/* 追加機能の画面: 動作状況・ファイル・バックアップ・スケジュール・アップデート・複製・Discord・playit */

const fmtSize = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(2) + ' GB' : b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : b + ' B');
const fmtDate = (t) => new Date(t).toLocaleString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
function fmtUptime(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 60) return `${m}分`;
  const hrs = Math.floor(m / 60);
  return hrs < 24 ? `${hrs}時間${m % 60}分` : `${Math.floor(hrs / 24)}日${hrs % 24}時間`;
}

/** はい/いいえの確認 */
function confirmBox({ title, body, okLabel = 'OK', danger = false, icon = 'alert', item = null, cancelLabel = 'キャンセル' }) {
  return new Promise((resolve) => {
    let close;
    const done = (v) => { modal.classList.add('closing'); setTimeout(() => { close(); resolve(v); }, 140); };
    const ok = h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => done(true) }, danger ? ic(icon === 'alert' ? 'trash' : icon, 14) : null, okLabel);
    const cancel = h('button', { class: 'btn ghost', onclick: () => done(false) }, cancelLabel);
    const modal = h('div', { class: `modal confirm ${danger ? 'danger' : ''}` },
      h('div', { class: 'cf-icon' }, ic(icon, 24)),
      h('h2', {}, title),
      item ? h('div', { class: 'cf-item' }, item) : null,
      ...[].concat(body || []),
      h('div', { class: 'footer' }, cancel, ok));
    close = openModal(modal);
    const onKey = (ev) => {
      if (!modal.isConnected) { document.removeEventListener('keydown', onKey, true); return; }
      if (ev.key === 'Escape') { ev.preventDefault(); done(false); }
      if (ev.key === 'Enter') { ev.preventDefault(); done(true); }
    };
    document.addEventListener('keydown', onKey, true);
    setTimeout(() => (danger ? cancel : ok).focus(), 30);
  });
}

// ===================== 動作状況 =====================

function sparkline(points, { max, color, height = 90, unit = '' }) {
  const w = 600;
  if (!points.length) return h('div', { class: 'spark-empty' }, 'データを集めています…');
  const top = max || Math.max(1, ...points) * 1.15;
  const step = points.length > 1 ? w / (points.length - 1) : w;
  const xy = points.map((v, i) => [i * step, height - (Math.min(v, top) / top) * (height - 6) - 3]);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${xy[xy.length - 1][0].toFixed(1)},${height} L0,${height} Z`;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${height}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'spark');
  svg.innerHTML = `<path d="${area}" fill="${color}" fill-opacity=".14"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
  return h('div', { class: 'spark-wrap' }, svg, h('div', { class: 'spark-max' }, `${Math.round(top)}${unit}`));
}

function renderStats(e) {
  const box = h('div', { class: 'stats-tab' }, h('div', { class: 'empty' }, h('div', { class: 'spinner' }), '読み込み中…'));
  const draw = async () => {
    if (!box.isConnected && box.dataset.started) return false;
    box.dataset.started = '1';
    let s;
    try { s = await api.getStats(); } catch { return true; }
    const arr = s.stats[e.id] || [];
    const cur = arr[arr.length - 1];
    const players = s.players[e.id] || [];
    const running = e.status === 'running' || e.status === 'starting';
    const tiles = h('div', { class: 'stat-tiles' },
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, cur ? `${cur.cpu.toFixed(1)}%` : '-'), h('div', { class: 'k' }, `CPU (全${s.cores}コア中)`)),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, cur ? `${(cur.mem / 1024).toFixed(2)} GB` : '-'), h('div', { class: 'k' }, e.memory ? `メモリ (上限 ${gb(e.memory)})` : 'メモリ')),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, running ? String(players.length) : '-'), h('div', { class: 'k' }, 'オンライン')),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, s.uptime[e.id] ? fmtUptime(s.uptime[e.id]) : '-'), h('div', { class: 'k' }, '起動してから')));
    const body = !running
      ? [tiles, h('div', { class: 'empty' }, ic('activity', 22), 'サーバーが動いているときに、CPU・メモリのグラフとオンラインのプレイヤーが出ます')]
      : [tiles,
        h('div', { class: 'card' }, h('h3', {}, ic('cpu', 16), 'CPU'), sparkline(arr.map((p) => p.cpu), { max: Math.max(25, ...arr.map((p) => p.cpu)) * 1.1, color: '#4c9dff', unit: '%' })),
        h('div', { class: 'card' }, h('h3', {}, ic('memory', 16), 'メモリ'), sparkline(arr.map((p) => p.mem / 1024), { max: Math.max((e.memory || 512) / 1024, ...arr.map((p) => p.mem / 1024)) * 1.05, color: '#34d399', unit: ' GB' })),
        h('div', { class: 'card' }, h('h3', {}, ic('users', 16), `オンラインのプレイヤー (${players.length})`),
          players.length
            ? h('div', { class: 'online-list' }, players.map((n) => h('div', { class: 'online-p' },
              h('img', { class: 'head', src: `https://mc-heads.net/avatar/${encodeURIComponent(n)}/32`, alt: '', onerror: (ev) => ev.target.replaceWith(h('div', { class: 'head ph' }, ic('user', 14))) }),
              h('span', {}, n),
              h('button', { class: 'btn ghost small', title: 'キック', onclick: () => act(() => api.command(e.id, e.type === 'bedrock' ? `kick "${n}"` : `kick ${n}`)) }, 'キック'))))
            : h('p', { class: 'hint' }, 'だれも入っていません'))];
    box.replaceChildren(...body, h('p', { class: 'hint' }, 'グラフは約4秒ごとに更新されます(この画面を開いている間だけ計測します)。'));
    return true;
  };
  (async () => {
    while (await draw()) {
      await new Promise((r) => setTimeout(r, ui.data && ui.data.settings && ui.data.settings.lite ? 10000 : 4000));
      if (!box.isConnected || ui.view !== 'server' || ui.tab !== 'stats' || ui.selected !== e.id) break;
    }
  })();
  return box;
}

// ===================== ファイル =====================

function renderFiles(e) {
  ui.filePath = ui.fileServer === e.id ? ui.filePath || '' : '';
  ui.fileServer = e.id;
  const box = h('div', { class: 'files-tab' });
  const load = async () => {
    let data;
    try { data = await api.listFiles(e.id, ui.filePath); } catch (err) {
      ui.filePath = '';
      box.replaceChildren(h('div', { class: 'empty' }, cleanError(err)));
      return;
    }
    const parts = data.path ? data.path.split('/') : [];
    const crumbs = h('div', { class: 'crumbs' },
      h('a', { onclick: () => { ui.filePath = ''; load(); } }, ic('folder', 14), e.id),
      parts.map((p, i) => [h('span', {}, '/'), h('a', { onclick: () => { ui.filePath = parts.slice(0, i + 1).join('/'); load(); } }, p)]));
    const rows = data.entries.map((f) => {
      const rel = (data.path ? data.path + '/' : '') + f.name;
      return h('div', { class: `f-row ${f.dir ? 'dir' : ''}`, ondblclick: () => (f.dir ? (ui.filePath = rel, load()) : f.text ? openEditor(e, rel) : api.openFileExternal(e.id, rel)) },
        h('span', { class: 'f-ico' }, ic(f.dir ? 'folder' : f.text ? 'fileText' : 'file', 16)),
        h('span', { class: 'f-name', onclick: () => { if (f.dir) { ui.filePath = rel; load(); } else if (f.text) openEditor(e, rel); } }, f.name),
        h('span', { class: 'f-size' }, f.dir ? '' : fmtSize(f.size)),
        h('span', { class: 'f-date' }, fmtDate(f.mtime)),
        h('span', { class: 'f-act' },
          f.text ? h('button', { class: 'btn ghost small', onclick: () => openEditor(e, rel) }, ic('edit', 13), '編集') : null,
          h('button', { class: 'btn ghost small icon-only', title: 'ほかのアプリで開く', onclick: () => act(() => api.openFileExternal(e.id, rel)) }, ic('external', 13)),
          h('button', { class: 'btn ghost small icon-only', title: 'ごみ箱に移す', onclick: async () => {
            if (!(await confirmBox({ title: `「${f.name}」をごみ箱に移しますか？`, body: h('p', { class: 'hint' }, 'Windowsのごみ箱から元に戻せます。'), okLabel: 'ごみ箱に移す', danger: true, icon: 'trash' }))) return;
            await act(() => api.trashFile(e.id, rel), 'ごみ箱に移しました');
            load();
          } }, ic('trash', 13))));
    });
    box.replaceChildren(
      h('div', { class: 'toolbar' }, crumbs,
        h('div', { class: 'row-btns' },
          data.path ? h('button', { class: 'btn small', onclick: () => { ui.filePath = parts.slice(0, -1).join('/'); load(); } }, ic('arrowLeft', 14), '上へ') : null,
          h('button', { class: 'btn small', onclick: () => newFile(e, data.path, load) }, ic('plus', 14), '新しいファイル'),
          h('button', { class: 'btn small', onclick: () => act(() => api.openFileExternal(e.id, data.path || '.')) }, ic('folder', 14), 'エクスプローラーで開く'))),
      h('div', { class: 'card file-list' }, rows.length ? rows : h('div', { class: 'empty' }, '空のフォルダです')),
      h('p', { class: 'hint' }, 'テキストのファイル(.yml .json .toml .properties など)は「編集」でそのまま書き換えられます。変更はサーバーの再起動か、プラグイン・MODの再読み込みで反映されます。'));
  };
  load();
  return box;
}

async function newFile(e, dir, reload) {
  const input = h('input', { type: 'text', placeholder: '例: config.yml' });
  let close;
  const ok = h('button', { class: 'btn primary', onclick: async () => {
    const n = input.value.trim();
    if (!n || /[\\/:*?"<>|]/.test(n)) { toast('ファイル名を入れてください (\\ / : * ? " < > | は使えません)', true); return; }
    close();
    const rel = (dir ? dir + '/' : '') + n;
    await act(() => api.writeFile(e.id, rel, ''));
    reload();
    openEditor(e, rel);
  } }, '作る');
  close = openModal(h('div', { class: 'modal' }, h('h2', {}, ic('plus', 18), '新しいファイル'), input,
    h('div', { class: 'footer' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'キャンセル'), ok)));
  input.focus();
}

async function openEditor(e, rel) {
  let data;
  try { data = await api.readFile(e.id, rel); } catch (err) { toast(cleanError(err), true); return; }
  const ta = h('textarea', { class: 'code-editor', spellcheck: 'false' });
  ta.value = data.content;
  let dirty = false;
  ta.addEventListener('input', () => { dirty = true; status.textContent = '● 未保存'; });
  ta.addEventListener('keydown', (ev) => {
    if (ev.key === 'Tab') { ev.preventDefault(); const s = ta.selectionStart; ta.setRangeText('  ', s, ta.selectionEnd, 'end'); dirty = true; }
    if ((ev.ctrlKey || ev.metaKey) && ev.key === 's') { ev.preventDefault(); save(); }
  });
  const status = h('span', { class: 'hint', style: 'margin-right:auto' }, 'Ctrl+S で保存');
  const save = async () => {
    try { await api.writeFile(e.id, rel, ta.value); dirty = false; status.textContent = '✔ 保存しました'; } catch (err) { toast(cleanError(err), true); }
  };
  let close;
  const tryClose = async () => {
    if (dirty && !(await confirmBox({ title: '保存していない変更があります', body: h('p', { class: 'hint' }, '保存せずに閉じますか？'), okLabel: '保存せずに閉じる', danger: true }))) return;
    close();
  };
  close = openModal(h('div', { class: 'modal editor-modal' },
    h('h2', {}, ic('fileText', 18), h('span', { class: 'mono' }, rel)),
    ta,
    h('div', { class: 'footer' }, status, h('button', { class: 'btn ghost', onclick: tryClose }, '閉じる'), h('button', { class: 'btn primary', onclick: save }, ic('check', 14), '保存'))));
  ta.focus();
}

// ===================== バックアップ =====================

function renderBackups(e) {
  const box = h('div', { class: 'backups-tab' });
  const load = async () => {
    let list = [];
    try { list = await api.listBackups(e.id); } catch (err) { toast(cleanError(err), true); }
    const reasonLabel = { manual: '手動', auto: '自動', 'before-restore': '戻す前の保険' };
    box.replaceChildren(
      h('div', { class: 'card' },
        h('h3', {}, ic('archive', 16), 'バックアップを作る'),
        h('p', { class: 'desc' }, '動いている間でも作れます(作る間だけ自動保存を止めて、ワールドが壊れないようにします)。'),
        h('div', { class: 'row-btns' },
          h('button', { class: 'btn primary', onclick: () => runTask('ワールドをバックアップ中', async () => { await api.backup(e.id, 'world'); await load(); }) }, ic('archive', 14), 'ワールドをバックアップ'),
          h('button', { class: 'btn', onclick: () => runTask('サーバー全体をバックアップ中', async () => { await api.backup(e.id, 'full'); await load(); }) }, ic('package', 14), 'サーバー全体 (MOD・設定も)'),
          h('button', { class: 'btn ghost', onclick: () => act(() => api.openBackupFolder(e.id)) }, ic('folder', 14), '保存先を開く'),
          e.type === 'bedrock' ? null : h('button', { class: 'btn ghost', onclick: () => openWorldImport(e) }, ic('globe', 14), 'シングルのワールドを持ってくる')),
        h('p', { class: 'hint' }, `新しいものから ${(ui.data.settings && ui.data.settings.backupKeep) || 10} 個まで残します(アプリの設定で変えられます)。決まった時間に自動で作るには「スケジュール」タブを使ってください。`)),
      h('div', { class: 'card' },
        h('h3', {}, ic('history', 16), `バックアップ一覧 (${list.length})`),
        list.length ? list.map((b) => h('div', { class: 'b-row' },
          h('span', { class: `badge ${b.kind === 'full' ? 'hub' : ''}` }, b.kind === 'full' ? '全体' : 'ワールド'),
          h('div', { class: 'b-text' }, h('div', {}, fmtDate(b.time)), h('div', { class: 'hint' }, `${reasonLabel[b.reason] || b.reason} · ${fmtSize(b.size)}`)),
          h('button', { class: 'btn small', onclick: async () => {
            const ok = await confirmBox({ title: 'このバックアップに戻しますか？', icon: 'history', okLabel: '戻す',
              body: [h('p', {}, `${fmtDate(b.time)} の${b.kind === 'full' ? 'サーバー全体' : 'ワールド'}に戻します。`),
                h('p', { class: 'hint' }, '動いていたら止めます。今の状態も「戻す前の保険」として自動でバックアップするので、やり直せます。')] });
            if (ok) runTask('バックアップから戻しています', async () => { await api.restoreBackup(e.id, b.file); await load(); });
          } }, ic('history', 13), '戻す'),
          h('button', { class: 'btn ghost small icon-only', title: '削除', onclick: async () => {
            if (await confirmBox({ title: 'このバックアップを削除しますか？', body: h('p', { class: 'hint' }, `${fmtDate(b.time)} (${fmtSize(b.size)})。元に戻せません。`), okLabel: '削除', danger: true, icon: 'trash' })) {
              await act(() => api.deleteBackup(e.id, b.file), '削除しました');
              load();
            }
          } }, ic('trash', 13))))
          : h('div', { class: 'empty' }, 'まだバックアップはありません')));
  };
  load();
  return box;
}

// ===================== スケジュール =====================

const SCHED_ACTIONS = [['restart', '再起動', 'restart'], ['backup', 'バックアップ', 'archive'], ['command', 'コマンド', 'terminal'], ['start', '起動', 'play'], ['stop', '停止', 'stop']];
const DAY_NAMES = ['日', '月', '火', '水', '木', '金', '土'];

function renderSchedules(e) {
  const list = JSON.parse(JSON.stringify(e.schedules || []));
  const box = h('div', { class: 'sched-tab' });
  const save = async () => {
    try { await api.setSchedules(e.id, list); toast('保存しました'); await refresh(true); } catch (err) { toast(cleanError(err), true); }
  };
  const rowEl = (s, i) => {
    const time = h('input', { type: 'time', value: s.time, oninput: (ev) => { s.time = ev.target.value; } });
    const action = h('select', { class: 'select', onchange: (ev) => { s.action = ev.target.value; draw(); } }, SCHED_ACTIONS.map(([v, l]) => h('option', { value: v, selected: s.action === v ? true : null }, l)));
    const days = h('div', { class: 'days' }, DAY_NAMES.map((d, di) => h('button', {
      type: 'button', class: `day ${(s.days || []).includes(di) ? 'on' : ''}`,
      onclick: (ev) => { s.days = (s.days || []).includes(di) ? s.days.filter((x) => x !== di) : [...(s.days || []), di]; ev.currentTarget.classList.toggle('on'); hint.textContent = s.days.length ? '' : '毎日'; },
    }, d)));
    const hint = h('span', { class: 'hint' }, (s.days || []).length ? '' : '毎日');
    return h('div', { class: `card s-row ${s.enabled === false ? 'off' : ''}` },
      h('div', { class: 's-main' },
        switchEl(s.enabled !== false, (on) => { s.enabled = on; }),
        action, time, days, hint,
        h('button', { class: 'btn ghost small icon-only', title: '削除', onclick: () => { list.splice(i, 1); draw(); } }, ic('trash', 14))),
      s.action === 'command' ? h('input', { type: 'text', class: 's-cmd', placeholder: '例: say みんなおはよう！ (/ はいりません)', value: s.command || '', oninput: (ev) => { s.command = ev.target.value; } }) : null,
      s.action === 'restart' || s.action === 'stop'
        ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.warn !== false ? true : null, onchange: (ev) => { s.warn = ev.target.checked; } }), ' 5分前と1分前にゲーム内でお知らせする')
        : null);
  };
  const draw = () => {
    box.replaceChildren(
      h('div', { class: 'card' },
        h('h3', {}, ic('clock', 16), 'スケジュール'),
        h('p', { class: 'desc' }, '決まった時間に、再起動・バックアップ・コマンドなどを自動で実行します。曜日を選ばなければ毎日です。アプリが開いている(トレイに残っている)間だけ動きます。'),
        h('div', { class: 'row-btns' },
          h('button', { class: 'btn', onclick: () => { list.push({ action: 'restart', time: '05:00', days: [], warn: true, enabled: true }); draw(); } }, ic('plus', 14), '毎朝の再起動を追加'),
          h('button', { class: 'btn', onclick: () => { list.push({ action: 'backup', time: '04:30', days: [], enabled: true }); draw(); } }, ic('plus', 14), '毎日のバックアップを追加'),
          h('button', { class: 'btn', onclick: () => { list.push({ action: 'command', time: '12:00', days: [], command: '', enabled: true }); draw(); } }, ic('plus', 14), 'コマンドを追加'))),
      ...(list.length ? list.map(rowEl) : [h('div', { class: 'empty' }, 'まだスケジュールはありません')]),
      h('div', { class: 'row-end' }, h('button', { class: 'btn primary', onclick: save }, ic('check', 14), '保存')));
  };
  draw();
  return box;
}

// ===================== 設定タブの追加カード =====================

function renderUpdateCard(e) {
  const out = h('div', { class: 'hint' }, '');
  const btn = h('button', { class: 'btn', onclick: async () => {
    btn.disabled = true;
    out.replaceChildren(h('div', { class: 'spinner sm' }), ' 確認中…');
    const r = await api.checkUpdate(e.id).catch((err) => ({ error: cleanError(err) }));
    btn.disabled = false;
    if (r.error) { out.textContent = '確認できませんでした: ' + r.error; return; }
    out.replaceChildren(...[
      h('div', {}, `今: ${r.current} → 最新: ${r.latest}`),
      r.note ? h('div', {}, r.note) : null,
      r.available
        ? h('button', { class: 'btn primary small', style: 'margin-top:8px', onclick: () => runTask(`「${nameOf(e)}」を更新中`, () => api.applyUpdate(e.id)) }, ic('download', 13), '最新にする (動いていたら再起動します)')
        : h('div', { class: 'ok-text' }, ic('check', 13), ' 最新です')].filter(Boolean));
  } }, ic('refresh', 14), '更新を確認');
  return h('div', { class: 'card' },
    h('h3', {}, ic('download', 16), 'アップデート'),
    h('p', { class: 'desc' }, e.id === PROXY_ID ? 'Velocityを最新にします。' : e.type === 'bedrock' ? '統合版はスマホなどのアプリが自動で新しくなるので、入れなくなったらここで最新にしてください。ワールドと設定は残し、先に自動でバックアップします。' : 'Minecraftのバージョンはそのままで、サーバー本体(Paperのビルド・MODローダー)を新しくします。念のため先にバックアップを作るのがおすすめです。'),
    h('div', { class: 'row-btns' }, btn), out);
}

function renderCloneCard(e) {
  return h('div', { class: 'card' },
    h('h3', {}, ic('copy', 16), '複製 (テンプレート)'),
    h('p', { class: 'desc' }, 'このサーバーの設定・プラグイン・MODをコピーして、新しいサーバーを作ります。ワールドもコピーするか選べます。'),
    h('div', { class: 'row-btns' }, h('button', { class: 'btn', onclick: () => openClone(e) }, ic('copy', 14), '複製する')));
}

function openClone(e) {
  const names = nameFields({ display: (e.displayName || e.name) + ' のコピー', id: '' });
  const withWorld = h('input', { type: 'checkbox' });
  let close;
  const ok = h('button', { class: 'btn primary', onclick: () => {
    const v = names.validate();
    if (!v) return;
    close();
    runTask(`「${nameOf(e)}」を複製中`, async () => {
      const n = await api.cloneServer(e.id, { name: v.id, displayName: v.displayName, withWorld: withWorld.checked });
      ui.selected = n || v.id;
      ui.view = 'server';
      ui.tab = 'settings';
    });
  } }, ic('copy', 14), '複製する');
  close = openModal(h('div', { class: 'modal wide' },
    h('h2', {}, ic('copy', 18), `「${nameOf(e)}」を複製`),
    h('div', { class: 'field-row' }, names.el),
    h('label', { class: 'check' }, withWorld, ' ワールドもコピーする (しないと新しいワールドになります)'),
    h('p', { class: 'hint' }, `接続方法は元と同じ(${e.standalone ? '単体' : 'ハブ経由'})で、ポートは空いている番号になります。`),
    h('div', { class: 'footer' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'キャンセル'), ok)));
  names.focus();
}

function renderPublicCard(e) {
  if (e.type === 'bedrock') {
    return h('div', { class: 'card' },
      h('h3', {}, ic('globe', 16), '外から参加'),
      h('p', { class: 'desc' }, `家の外の友達も入れるには、ルーターでポート ${e.port} の TCP と UDP の両方を、このPCに開けてください。そのうえで「プロパティ」の「外から見たIPアドレス」に、家のグローバルIPを入れます。`));
  }
  const addr = h('input', { type: 'text', value: e.publicAddress || '', placeholder: '例: example-name.gl.joinmc.link' });
  // ハブのサーバーは、友達はプロキシ(入口)から入るので、プロキシのポートをトンネルにする
  const viaProxy = e.id !== PROXY_ID && !e.standalone && ui.data.proxy;
  const port = viaProxy ? ui.data.proxy.port : e.port;
  const openIt = () => runTask('playit.gg を準備中', async () => {
    const r = await api.openPlayit();
    if (r && r.kind === 'installer') toast('playit のインストーラーを開きました。インストールが終わると、ブラウザで playit.gg が開くので、ログインしてこのPCを登録してください');
    else toast('playit を開きました。出てきたリンクから playit.gg にログインして、このPCを登録してください');
  });
  return h('div', { class: 'card' },
    h('h3', {}, ic('globe', 16), '外から参加 (playit.gg)'),
    h('p', { class: 'desc' }, 'ポート開放なしで、家の外の友達も入れるようにします。playit.gg(無料)の公式プログラムを使います。'),
    h('ol', { class: 'steps' },
      h('li', {}, '下の「playitを開く」を押す(初回は自動でダウンロード。新しい版はインストーラーが開くので、そのまま「次へ」で入れる)'),
      h('li', {}, 'ブラウザで playit.gg が開くので、ログイン(無料登録)して「このPCを登録 (Claim)」を押す'),
      h('li', {}, ['playit.gg の「Tunnels」→「Add Tunnel」で「Minecraft Java」を選び、Local Port を ', h('b', {}, String(port)), ' にする']),
      h('li', {}, '表示された住所(○○.joinmc.link など)を下に貼って保存 → 友達に教える')),
    viaProxy ? h('p', { class: 'hint' }, ic('info', 13), ` ハブのサーバーなので、友達はプロキシ(入口)から入ります。トンネルはプロキシのポート ${port} にして、プロキシも起動しておいてください。`) : null,
    h('p', { class: 'hint' }, ic('info', 13), ' うまくいかないとき: playit のウィンドウ(またはタスクトレイのアイコン)が動いたままか、トンネルの Local Port が合っているか、サーバーが起動しているかを確かめてください。'),
    h('div', { class: 'row-btns' },
      h('button', { class: 'btn', onclick: openIt }, ic('external', 14), 'playitを開く'),
      h('button', { class: 'btn ghost', onclick: () => api.openUrl('https://playit.gg/download') }, ic('download', 14), '手動でダウンロード'),
      h('button', { class: 'btn ghost', onclick: () => api.openUrl('https://playit.gg/account/tunnels') }, ic('globe', 14), 'playit.ggのサイト')),
    h('div', { class: 'field', style: 'margin-top:12px' }, h('label', {}, '外から入るときのアドレス', h('small', {}, 'メモ用。サーバーの画面に表示されます')),
      h('div', { class: 'row-btns' }, addr, h('button', { class: 'btn primary', onclick: () => act(() => api.setPublicAddress(e.id, addr.value), '保存しました') }, ic('check', 14), '保存'))));
}

// ===================== アプリの設定の追加カード =====================

const DISCORD_DEFAULTS = {
  ja: { start: '🟢 「{server}」が起動しました', stop: '🔴 「{server}」を停止しました', crash: '⚠️ 「{server}」が落ちました (終了コード {code})', join: '➡️ **{player}** が「{server}」に入りました', leave: '⬅️ **{player}** が「{server}」から抜けました', chat: '💬 **{player}**: {message}', backup: '💾 「{server}」をバックアップしました ({size})' },
  en: { start: '🟢 “{server}” started', stop: '🔴 “{server}” stopped', crash: '⚠️ “{server}” crashed (exit code {code})', join: '➡️ **{player}** joined “{server}”', leave: '⬅️ **{player}** left “{server}”', chat: '💬 **{player}**: {message}', backup: '💾 Backed up “{server}” ({size})' },
};
const headUrl = (name) => `https://mc-heads.net/avatar/${encodeURIComponent(name || 'Steve')}/128`;

/** Discordの書き方(太字など)を、プレビュー用にHTMLにする */
function discordMarkdown(text) {
  const esc = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const codes = [];
  let t = esc.replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  t = t.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<b><i>$1</i></b>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/__([^_\n]+)__/g, '<u>$1</u>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>')
    .replace(/(^|[^\w_])_([^_\n]+)_(?!\w)/g, '$1<i>$2</i>')
    .replace(/~~([^~\n]+)~~/g, '<s>$1</s>')
    .replace(/\|\|([^|\n]+)\|\|/g, '<span class="dp-spoiler">$1</span>')
    .replace(/(^|\s)(@everyone|@here)/g, '$1<span class="dp-mention">$2</span>')
    .replace(/\n/g, '<br>');
  return t.replace(/\u0000(\d+)\u0000/g, (_, n) => `<code>${codes[n]}</code>`);
}

function renderDiscordCard() {
  const d = (ui.data.settings && ui.data.settings.discord) || { url: '', events: {} };
  const lang = (window.MCSM_I18N && MCSM_I18N.lang === 'en') ? 'en' : 'ja';
  const T = (s) => (lang === 'en' && window.MCSM_I18N ? MCSM_I18N.tr(s) : s);
  const url = h('input', { type: 'text', value: d.url || '', placeholder: 'https://discord.com/api/webhooks/...' });
  const username = h('input', { type: 'text', class: 'no-tr', value: d.username || '', placeholder: 'Shardhub', maxlength: 80, oninput: () => draw() });
  const events = { ...d.events };
  const tpls = { ...(d.templates || {}) };
  let playerAvatar = d.playerAvatar !== false;
  const firstServer = (ui.data.servers || []).find((s) => !s.standalone) || (ui.data.servers || [])[0];
  const sample = { player: 'Steve', server: firstServer ? (firstServer.displayName || firstServer.name) : T('サバイバル'), code: 1, size: '128.4 MB', message: T('こんにちは！') };
  const evLabels = [['start', '起動したとき', 'server'], ['stop', '停止したとき', 'server'], ['crash', '落ちたとき', 'server, code'], ['join', 'プレイヤーが入ったとき', 'player, server'], ['leave', 'プレイヤーが抜けたとき', 'player, server'], ['chat', 'ゲーム内のチャット', 'player, message, server'], ['backup', 'バックアップしたとき', 'server, size']];
  const order = ['start', 'join', 'chat', 'leave', 'backup', 'stop', 'crash'];
  const defaultFor = (k) => (playerAvatar && k === 'chat' ? '{message}' : DISCORD_DEFAULTS[lang][k]);
  const rows = evLabels.map(([k, l, vars]) => {
    const inp = h('input', { type: 'text', class: 'no-tr dc-tpl', value: tpls[k] || '', placeholder: defaultFor(k), oninput: (ev) => { tpls[k] = ev.target.value; draw(k); } });
    inp.dataset.k = k;
    return h('div', { class: `dc-row ${k === 'chat' ? 'is-new' : ''}` },
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: events[k] ? true : null, onchange: (ev) => { events[k] = ev.target.checked; draw(k); } }), ' ' + l, k === 'chat' ? h('span', { class: 'pill-new' }, 'NEW') : null),
      inp,
      h('span', { class: 'dc-vars no-tr' }, vars.split(', ').map((v) => `{${v}}`).join(' ')));
  });

  // ---- プレビュー ----
  const sampleName = h('input', { type: 'text', class: 'no-tr', value: 'Steve', maxlength: 16, placeholder: 'Steve', oninput: () => { sample.player = (sampleName.value.replace(/[^A-Za-z0-9_]/g, '') || 'Steve'); draw(); } });
  const sampleMsg = h('input', { type: 'text', class: 'no-tr', value: sample.message, maxlength: 200, oninput: () => { sample.message = sampleMsg.value || '…'; draw('chat'); } });
  const feed = h('div', { class: 'dp-feed' });
  const img = (src, fallback) => {
    const el = h('img', { src, alt: '', draggable: 'false' });
    el.onerror = () => { el.replaceWith(h('div', { class: 'dp-avatar-fb' }, fallback)); };
    return el;
  };
  const now = new Date();
  const time = `${T('今日')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  function draw(focus) {
    const bot = username.value.trim() || 'Shardhub';
    feed.replaceChildren();
    let last = null, n = 0;
    for (const k of order) {
      if (!events[k]) continue;
      const tpl = (tpls[k] && tpls[k].trim()) || defaultFor(k);
      const text = tpl.replace(/\{(\w+)\}/g, (all, v) => (v in sample ? String(sample[v]) : all));
      const asPlayer = playerAvatar && ['chat', 'join', 'leave'].includes(k);
      const who = asPlayer ? sample.player : bot;
      const same = last === who;
      const msg = h('div', { class: `dp-msg ${same ? 'cont' : ''} ${focus === k ? 'focus' : ''}` });
      if (!same) {
        msg.append(h('div', { class: 'dp-avatar' }, asPlayer ? img(headUrl(sample.player), sample.player[0]) : img('assets/logo.png', 'MC')),
          h('div', { class: 'dp-head' }, h('span', { class: 'dp-name' }, who), asPlayer ? null : h('span', { class: 'dp-app' }, T('アプリ')), h('span', { class: 'dp-time' }, time)));
      }
      const body = h('div', { class: 'dp-text' }); body.innerHTML = discordMarkdown(text);
      msg.append(body);
      feed.append(msg);
      last = who; n++;
    }
    if (!n) feed.append(h('div', { class: 'dp-empty' }, T('通知することが選ばれていません')));
    if (focus) { const f = feed.querySelector('.dp-msg.focus'); if (f) f.scrollIntoView({ block: 'nearest' }); }
  }
  const avatarSwitch = switchEl(playerAvatar, (on) => {
    playerAvatar = on;
    for (const r of rows) { const i = r.querySelector('.dc-tpl'); i.placeholder = defaultFor(i.dataset.k); }
    draw();
  });
  const preview = h('div', { class: 'dp no-tr' },
    h('div', { class: 'dp-bar' }, h('span', { class: 'dp-hash' }, '#'), h('b', {}, 'minecraft'), h('span', { class: 'dp-tag' }, T('プレビュー'))),
    feed,
    h('div', { class: 'dp-try' },
      h('label', {}, T('試しの名前'), sampleName),
      h('label', { class: 'grow' }, T('試しのチャット'), sampleMsg)));
  draw();

  return h('div', { class: 'card' },
    h('h3', {}, ic('bell', 16), 'Discord 通知'),
    h('p', { class: 'desc' }, 'Discordのチャンネルにお知らせを送ります。チャンネルの「設定 → 連携サービス → ウェブフック → 新しいウェブフック」で「URLをコピー」して貼ってください。'),
    h('div', {}, h('button', { class: 'btn small', onclick: openDiscordGuide }, ic('info', 14), '設定のしかたを見る')),
    h('div', { class: 'field' }, h('label', {}, 'Webhook URL'), url),
    h('div', { class: 'field' }, h('label', {}, '送り主の名前', h('small', {}, 'Discordに表示される名前。空欄なら Shardhub')), username),
    h('div', { class: 'prop' },
      h('div', { class: 'prop-text' }, h('div', { class: 'prop-label' }, 'プレイヤーの頭をアイコンにする'), h('div', { class: 'prop-desc' }, 'チャット・入った・抜けたのお知らせを、そのプレイヤーの名前と頭の画像で送ります。誰が打ったかひと目でわかります。')),
      h('div', { class: 'prop-control' }, avatarSwitch)),
    h('div', { class: 'dc-split' },
      h('div', { class: 'field' }, h('label', {}, '通知すること と 文面', h('small', {}, '文面は自由に書けます。空欄ならいつもの文面。{player} はプレイヤー名、{message} はチャットの内容、{server} はサーバー名、{code} は終了コード、{size} は大きさに置き換わります。**太字** なども使えます')),
        h('div', { class: 'dc-list' }, rows)),
      h('div', { class: 'field dc-preview' }, h('label', {}, 'プレビュー', h('small', {}, '入力するとすぐ変わります')), preview)),
    h('div', { class: 'row-end' },
      h('button', { class: 'btn ghost', onclick: () => { for (const r of rows) { const i = r.querySelector('.dc-tpl'); i.value = ''; } for (const k of Object.keys(tpls)) delete tpls[k]; username.value = ''; draw(); } }, ic('refresh', 14), '文面を元に戻す'),
      h('button', { class: 'btn ghost', onclick: () => act(() => api.testDiscord(url.value.trim(), username.value.trim(), playerAvatar ? sample.player : null), 'テスト通知を送りました') }, ic('send', 14), 'テスト送信'),
      h('button', { class: 'btn primary', onclick: async () => {
        try { await api.setSettings({ discord: { url: url.value.trim(), events, templates: tpls, username: username.value.trim(), playerAvatar } }); toast('保存しました'); await refresh(true); } catch (err) { toast(cleanError(err), true); }
      } }, ic('check', 14), '保存')));
}

function renderBackupSettingsCard() {
  const keep = h('input', { type: 'number', min: 1, max: 200, value: (ui.data.settings && ui.data.settings.backupKeep) || 10, style: 'max-width:120px' });
  return h('div', { class: 'card' },
    h('h3', {}, ic('archive', 16), 'バックアップ'),
    h('p', { class: 'desc' }, 'サーバーごとに、新しいものから何個残すか。古いものから自動で消えます(「戻す前の保険」は消しません)。'),
    h('div', { class: 'row-btns' }, keep, h('span', {}, '個まで残す'),
      h('button', { class: 'btn primary', onclick: async () => {
        try { await api.setSettings({ backupKeep: Number(keep.value) }); toast('保存しました'); await refresh(true); } catch (err) { toast(cleanError(err), true); }
      } }, ic('check', 14), '保存')));
}

// ===================== Discord 通知の設定ガイド =====================
// Discordの画面を簡単な絵にして、Webhook URL のとり方を順番に見せる
const DG_STEPS = [
  ['通知を送りたいチャンネルの歯車を押す', 'Discordで自分のサーバーを開き、通知を出したいテキストチャンネルにマウスをのせると出る「歯車(チャンネルの編集)」を押します。サーバーの管理権限が必要です。',
    `<rect x="0" y="0" width="360" height="150" rx="12" fill="#2b2d31"/><text x="18" y="30" fill="#949ba4" font-size="12" font-weight="700">テキストチャンネル</text>
     <rect x="12" y="44" width="336" height="34" rx="6" fill="#404249"/><text x="26" y="66" fill="#dbdee1" font-size="15"># minecraft-通知</text>
     <circle cx="322" cy="61" r="13" fill="none" stroke="#5FD08A" stroke-width="3"/><path d="M316 61a6 6 0 1 0 12 0a6 6 0 1 0-12 0" fill="none" stroke="#dbdee1" stroke-width="2"/>
     <text x="26" y="110" fill="#80848e" font-size="15"># 雑談</text><path d="M300 100l18-30" stroke="#5FD08A" stroke-width="3" marker-end="url(#a)"/>`],
  ['「連携サービス」を開く', 'チャンネルの設定画面の左のメニューから「連携サービス」を選びます。',
    `<rect x="0" y="0" width="360" height="150" rx="12" fill="#2b2d31"/><text x="18" y="28" fill="#949ba4" font-size="12" font-weight="700"># minecraft-通知</text>
     <text x="26" y="54" fill="#b5bac1" font-size="14">概要</text><text x="26" y="80" fill="#b5bac1" font-size="14">権限</text><text x="26" y="106" fill="#b5bac1" font-size="14">招待</text>
     <rect x="12" y="116" width="160" height="28" rx="6" fill="#404249" stroke="#5FD08A" stroke-width="2"/><text x="26" y="135" fill="#fff" font-size="14" font-weight="700">連携サービス</text>`],
  ['「ウェブフック」→「新しいウェブフック」', '「ウェブフックを作成」(すでにあるときは「ウェブフックを確認」→「新しいウェブフック」)を押します。名前とアイコンは好きなものでOKです(例: MC Server)。',
    `<rect x="0" y="0" width="360" height="150" rx="12" fill="#313338"/><text x="20" y="34" fill="#f2f3f5" font-size="16" font-weight="700">ウェブフック</text>
     <text x="20" y="58" fill="#949ba4" font-size="12">チャンネルにメッセージを送るための仕組み</text>
     <rect x="20" y="80" width="170" height="40" rx="6" fill="#5865f2" stroke="#5FD08A" stroke-width="3"/><text x="105" y="105" fill="#fff" font-size="14" font-weight="700" text-anchor="middle">新しいウェブフック</text>`],
  ['「ウェブフックURLをコピー」を押す', 'できたウェブフックを開いて「ウェブフックURLをコピー」を押します。このURLを知っている人は誰でも投稿できるので、ほかの人には見せないでください。',
    `<rect x="0" y="0" width="360" height="150" rx="12" fill="#313338"/><circle cx="44" cy="46" r="22" fill="#5FD08A"/><text x="44" y="52" fill="#0b1a10" font-size="16" font-weight="800" text-anchor="middle">MC</text>
     <text x="80" y="40" fill="#949ba4" font-size="11">名前</text><rect x="80" y="46" width="250" height="26" rx="5" fill="#1e1f22"/><text x="90" y="64" fill="#dbdee1" font-size="13">MC Server</text>
     <rect x="80" y="96" width="200" height="36" rx="6" fill="#4e5058" stroke="#5FD08A" stroke-width="3"/><text x="180" y="119" fill="#fff" font-size="13" font-weight="700" text-anchor="middle">ウェブフックURLをコピー</text>`],
  ['このアプリに貼って保存', '下の「Webhook URL」の欄に貼り付けて、通知したいことにチェックを入れて「保存」。「テスト送信」を押して、Discordにメッセージが届けば完成です。',
    `<rect x="0" y="0" width="360" height="150" rx="12" fill="#1b1e24"/><text x="20" y="30" fill="#9aa3b2" font-size="12">Webhook URL</text>
     <rect x="20" y="38" width="320" height="30" rx="6" fill="#0f1115" stroke="#5FD08A" stroke-width="2"/><text x="30" y="58" fill="#dfe3ea" font-size="12">https://discord.com/api/webhooks/...</text>
     <rect x="150" y="96" width="90" height="32" rx="8" fill="#2a2f38"/><text x="195" y="117" fill="#fff" font-size="13" text-anchor="middle">テスト送信</text>
     <rect x="250" y="96" width="90" height="32" rx="8" fill="#3aa864"/><text x="295" y="117" fill="#fff" font-size="13" font-weight="700" text-anchor="middle">保存</text>`],
];
function openDiscordGuide() {
  let i = 0, close = null;
  const pic = h('div', { class: 'dg-pic' }), title = h('h3', {}), body = h('p', { class: 'desc' }), dots = h('div', { class: 'dg-dots' });
  const prev = h('button', { class: 'btn ghost', onclick: () => { if (i > 0) { i--; show(); } } }, '戻る');
  const next = h('button', { class: 'btn primary', onclick: () => { if (i < DG_STEPS.length - 1) { i++; show(); } else close(); } });
  function show() {
    const [t, d, svg] = DG_STEPS[i];
    title.textContent = `${i + 1}. ${(window.MCSM_I18N && MCSM_I18N.lang === 'en') ? MCSM_I18N.tr(t) : t}`;
    body.textContent = d;
    pic.innerHTML = `<svg viewBox="0 0 360 150" width="100%" xmlns="http://www.w3.org/2000/svg"><defs><marker id="a" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0 0L8 4L0 8z" fill="#5FD08A"/></marker></defs>${svg}</svg>`;
    dots.replaceChildren(...DG_STEPS.map((_, k) => h('span', { class: k === i ? 'on' : '' })));
    prev.disabled = i === 0 ? true : null;
    next.textContent = i === DG_STEPS.length - 1 ? '閉じる' : '次へ';
  }
  const lang = (window.MCSM_I18N && MCSM_I18N.lang === 'en') ? 'en' : 'ja';
  const video = h('video', { class: 'dg-video', src: `assets/guide/discord-guide-${lang}.mp4`, controls: true, autoplay: true, playsinline: true });
  close = openModal(h('div', { class: 'modal wide scroll' },
    h('h2', {}, ic('bell', 18), 'Discord 通知の設定のしかた'),
    video,
    h('div', { class: 'hint' }, '動画の下で、1ステップずつ止めて見ることもできます。', h('span', { class: 'no-tr', style: 'float:right;opacity:.7' }, 'BGM: GT-K「Into the light」')),
    pic, h('div', {}, title, body), dots,
    h('div', { class: 'footer' },
      h('button', { class: 'btn ghost', style: 'margin-right:auto', onclick: () => api.openUrl('https://support.discord.com/hc/articles/228383668') }, 'Discord公式の説明を見る'),
      prev, next)));
  show();
}
