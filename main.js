const { app, BrowserWindow, ipcMain, shell, dialog, nativeImage, Tray, Menu, Notification } = require('electron');
// MCSM_USERDATA: 名前を変えてもデータの場所は前のまま
try { app.setPath('userData', require('path').join(app.getPath('appData'), 'MC Server Manager')); } catch { /* */ }
const fs = require('fs');
const { execFile } = require('child_process');
const path = require('path');
const os = require('os');
const { Manager, PROXY_ID } = require('./src/manager');
const { Extras } = require('./src/extras');
const { More } = require('./src/more');
const { Fixer } = require('./src/fixer');
const { WebPanel } = require('./src/webpanel');
const share = require('./src/share');
const worldgen = require('./src/worldgen');
const worldParse = require('./renderer/worldparse.js');
const worlds = require('./src/worlds');
const sdata = require('./src/serverdata');
const { spawn } = require('child_process');
const { download } = require('./src/net');
const providers = require('./src/providers');
const bedrock = require('./src/bedrock');
const i18n = require('./renderer/i18n.js');
const APP_VERSION = require('./package.json').version;
/** 画面の言語: 設定の lang (ja / en)。自動ならWindowsの言語が日本語かどうかで決める */
function currentLang() {
  const l = manager && manager.settings && manager.settings().lang;
  if (l === 'ja' || l === 'en') return l;
  try { return /^ja/i.test(app.getLocale()) ? 'ja' : 'en'; } catch { return 'ja'; }
}
const tr = (s) => (currentLang() === 'en' ? i18n.tr(s) : s);
global.mcsmTr = tr;
global.mcsmLang = currentLang;
ipcMain.on('mcsm-lang', (e) => { e.returnValue = currentLang(); });
/** 見た目: 自動 / ライト / ダーク と アニメーション */
function currentLook() {
  const st = (manager && manager.settings && manager.settings()) || {};
  return { theme: ['light', 'dark'].includes(st.theme) ? st.theme : 'auto', animations: st.animations !== false, appearance: st.appearance || null, lite: !!st.lite };
}
function applyNativeTheme() {
  try {
    const { nativeTheme } = require('electron');
    const t = currentLook().theme;
    nativeTheme.themeSource = t === 'auto' ? 'system' : t;
    const dark = t === 'dark' || (t === 'auto' && nativeTheme.shouldUseDarkColors);
    if (win && !win.isDestroyed()) win.setBackgroundColor(dark ? '#16181c' : '#f3f5f9');
  } catch { /* */ }
}
ipcMain.on('mcsm-look', (e) => { e.returnValue = currentLook(); });

let win = null;
const startHidden = false;
let manager = null;
let closing = false;

let remoteBroadcast = null; // スマホのフル機能につないでいるときに使う
function send(channel, ...args) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
  if (remoteBroadcast) remoteBroadcast(channel, args);
}

// ログは量が多いので100msごとにまとめて送る
const logBuffer = new Map();
setInterval(() => {
  if (logBuffer.size === 0) return;
  for (const [id, lines] of logBuffer) send('logs', id, lines);
  logBuffer.clear();
}, 100);

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push(a.address);
    }
  }
  return out;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 620,
    backgroundColor: (() => { try { applyNativeTheme(); const { nativeTheme } = require('electron'); return nativeTheme.shouldUseDarkColors ? '#16181c' : '#f3f5f9'; } catch { return '#16181c'; } })(),
    title: 'Shardhub',
    show: false,
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'renderer', 'assets', process.platform === 'win32' ? 'icon.ico' : 'logo.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (!startHidden) win.show(); });
  setTimeout(() => { if (win && !win.isDestroyed() && !win.isVisible() && !startHidden) win.show(); }, 8000);
  win.webContents.on('console-message', (_e, level, message, line, source) => {
    if (level >= 3) crashLog(`[renderer error] ${message} (${source}:${line})`);
  });
  win.webContents.on('did-fail-load', (_e, code, desc) => crashLog(`[load failed] ${code} ${desc}`));
  // ファイルをドロップしたときに、ウィンドウがそのファイルの表示に切り替わらないようにする
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => crashLog('[window closed]'));

  // 作業中、または設定が「タスクトレイに残す」なら、閉じてもバックグラウンドで続ける
  win.on('close', (e) => {
    if (closing) return;
    if (manager.busy || manager.settings().closeAction === 'tray') {
      e.preventDefault();
      win.hide();
      ensureTray();
      notify(manager.busy
        ? '作業をバックグラウンドで続けています。終わったらお知らせします(タスクバー右下のアイコンから開けます)'
        : 'バックグラウンドで動いています。タスクバー右下のアイコンから開けます');
      return;
    }
    // サーバーが動いていたら全部止めてから閉じる
    if (manager.runningCount() === 0) return;
    e.preventDefault();
    closing = true;
    send('closing');
    manager.stopAll().finally(() => {
      win.destroy();
      app.quit();
    });
  });
}

// ---------- アプリ自体の更新 ----------
// 新しい版は %APPDATA%\MC Server Manager\versions\app-X.Y.Z.asar に別のファイルとしてダウンロードする。
// 再起動すると boot.js がいちばん新しい版を読み込む(起動画面つき)。動いているファイルは入れ替えない。
const ofs = require('original-fs');
const BOOT = global.MCSM_BOOT || {};
const versionsDir = () => path.join(app.getPath('userData'), 'versions');
/** asarの中の package.json から version を読む */
function asarVersion(file) {
  const fd = ofs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(16);
    ofs.readSync(fd, head, 0, 16, 0);
    const headerSize = head.readUInt32LE(4);
    const jsonLen = head.readUInt32LE(12);
    const json = Buffer.alloc(jsonLen);
    ofs.readSync(fd, json, 0, jsonLen, 16);
    const header = JSON.parse(json.toString('utf8'));
    const pj = header.files && header.files['package.json'];
    if (!pj) return null;
    const buf = Buffer.alloc(Number(pj.size));
    ofs.readSync(fd, buf, 0, buf.length, 8 + headerSize + Number(pj.offset));
    return JSON.parse(buf.toString('utf8')).version || null;
  } finally {
    ofs.closeSync(fd);
  }
}
const cmpVersion = (a, b) => {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};
/** ダウンロードずみで、まだ使っていない新しい版 */
function pendingUpdate() {
  try {
    let best = null;
    for (const f of ofs.readdirSync(versionsDir())) {
      const m = /^app-(\d+\.\d+\.\d+)\.asar$/.exec(f);
      if (!m || ofs.existsSync(path.join(versionsDir(), `app-${m[1]}.bad`))) continue;
      if (cmpVersion(m[1], APP_VERSION) > 0 && (!best || cmpVersion(m[1], best) > 0)) best = m[1];
    }
    return best ? { version: best, current: APP_VERSION } : null;
  } catch { return null; }
}
/** 起動画面で更新したとき、最初の1回だけ「更新しました」を出す */
let lastUpdateResult = BOOT.updatedFrom ? { ok: true, from: BOOT.updatedFrom, to: APP_VERSION } : null;

// GitHubのリリースから新しい版を探して、versions フォルダにダウンロードしておく
const UPDATE_REPO = 'ykengo1020-bit/mc-server-manager';
let updateChecking = null;
function checkGithubUpdate(manual) {
  if (updateChecking) return updateChecking;
  updateChecking = (async () => {
    try {
      if (!app.isPackaged) return { status: 'dev' };
      const res = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, { headers: { 'User-Agent': 'MCServerManager', Accept: 'application/vnd.github+json' } });
      if (res.status === 404) return { status: 'none' };
      if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
      const rel = await res.json();
      const version = String(rel.tag_name || '').replace(/^v/, '');
      if (!version || cmpVersion(version, APP_VERSION) <= 0) return { status: 'latest', version: APP_VERSION };
      const pending = pendingUpdate();
      if (pending && cmpVersion(pending.version, version) >= 0) return { status: 'ready', version: pending.version };
      const asset = (rel.assets || []).find((a) => a.name === 'app.asar');
      if (!asset) return { status: 'latest', version: APP_VERSION };
      const sha256 = /^sha256:([0-9a-f]{64})$/.exec(asset.digest || '');
      ofs.mkdirSync(versionsDir(), { recursive: true });
      const tmp = path.join(versionsDir(), `app-${version}.download`);
      send('app-update-downloading', version);
      let lastSent = 0;
      const onProgress = (got, total) => {
        const now = Date.now();
        if (now - lastSent < 150 && got !== total) return;
        lastSent = now;
        send('app-update-progress', { version, got, total: total || asset.size || 0 });
      };
      await download(asset.browser_download_url, tmp, onProgress, sha256 ? { sha256: sha256[1] } : {});
      if (asarVersion(tmp) !== version) { ofs.rmSync(tmp, { force: true }); throw new Error('ダウンロードしたファイルのバージョンが合いません'); }
      ofs.renameSync(tmp, path.join(versionsDir(), `app-${version}.asar`));
      crashLog(`[update] downloaded ${version}`);
      send('app-update');
      return { status: 'ready', version, notes: rel.body || '' };
    } catch (err) {
      crashLog('[update] ' + err.message);
      send('app-update-failed');
      if (manual) throw new Error('更新を確認できませんでした: ' + err.message);
      return { status: 'error' };
    } finally {
      setTimeout(() => { updateChecking = null; }, 0);
    }
  })();
  return updateChecking;
}

/** サーバーを止めてから、アプリを開き直す(開き直すと起動画面で新しい版になる) */
async function applyAppUpdate() {
  const u = pendingUpdate();
  if (!u) throw new Error('新しいバージョンが見つかりません');
  if (manager.busy) throw new Error('作業中です。終わってから更新してください');
  crashLog(`[update] restart ${u.current} -> ${u.version}`);
  send('app-update-applying', { step: 'stopping', version: u.version, running: manager.runningCount() });
  await new Promise((r) => setTimeout(r, 300));
  app.relaunch();
  quitAll();
  return true;
}

// ---------- タスクトレイ(バックグラウンド) ----------
let tray = null;
function showWindow() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
function quitAll() {
  closing = true;
  send('closing');
  manager.stopAll().finally(() => {
    if (tray) { tray.destroy(); tray = null; }
    if (win && !win.isDestroyed()) win.destroy();
    app.quit();
  });
}
function ensureTray() {
  if (tray) return;
  const iconFile = path.join(__dirname, 'renderer', 'assets', process.platform === 'win32' ? 'icon.ico' : 'logo.png');
  tray = new Tray(nativeImage.createFromPath(iconFile).resize({ width: 16, height: 16 }));
  tray.setToolTip('Shardhub');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: tr('開く'), click: showWindow },
    { type: 'separator' },
    { label: tr('終了 (サーバーを止めて終了)'), click: () => { if (manager.busy) { showWindow(); dialog.showMessageBox(win, { type: 'info', message: tr('作業中です'), detail: tr('作業が終わってから終了してください。') }); return; } quitAll(); } },
  ]));
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
}
function notify(body) {
  try { if (Notification.isSupported()) new Notification({ title: 'Shardhub', body: tr(body) }).show(); } catch { /* */ }
}

// デスクトップとスタートメニューにショートカットを作る(Windowsのみ)
function createShortcuts() {
  if (process.platform !== 'win32' || !app.isPackaged) return { ok: false, reason: '開発モードでは作れません' };
  const exe = process.execPath;
  const opts = {
    target: exe,
    cwd: path.dirname(exe),
    icon: fs.existsSync(path.join(path.dirname(exe), 'icon.ico')) ? path.join(path.dirname(exe), 'icon.ico') : exe,
    iconIndex: 0,
    description: 'Shardhub',
    appUserModelId: APP_ID,
  };
  const dirs = [app.getPath('desktop'), path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs')];
  // 前の名前 (MC Server Manager) のショートカットは消しておく
  for (const d of dirs) { try { fs.rmSync(path.join(d, 'MC Server Manager.lnk'), { force: true }); } catch { /* */ } }
  const places = dirs.map((d) => path.join(d, 'Shardhub.lnk'));
  const done = [];
  for (const lnk of places) {
    const op = fs.existsSync(lnk) ? 'replace' : 'create';
    if (shell.writeShortcutLink(lnk, op, opts)) done.push(lnk);
  }
  return { ok: done.length > 0, places: done };
}

// ---------- ファイアウォール(LANの友達が入れるようにする) ----------

const ruleName = (port) => `MC Server Manager ${port}`;

function powershell(command) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], { windowsHide: true }, (err, stdout) =>
      resolve({ ok: !err, out: String(stdout || '').trim() })
    );
  });
}

/** Geyserを入れたサーバーの、統合版用ポート。今の統合版は最初にTCPでつなぎ、そのあとUDPで遊ぶので両方いる */
function geyserPorts() {
  return [manager.cfg.proxy, ...manager.cfg.servers].filter((s) => s && s.bedrockPort && (s.id === PROXY_ID || s.standalone)).map((s) => s.bedrockPort);
}
function publicPorts() {
  const web = manager.settings().web || {};
  return [...new Set([manager.cfg.proxy && manager.cfg.proxy.port, ...manager.cfg.servers.filter((s) => s.standalone).map((s) => s.port), ...geyserPorts(), web.enabled && (web.port || 8123)].filter(Boolean))];
}
/** 統合版(Geyserと統合版サーバー)用のUDPポート */
function udpPorts() {
  const own = manager.cfg.servers.filter((s) => s.type === 'bedrock').map((s) => s.port);
  return [...new Set([...geyserPorts(), ...own, ...(own.length ? [bedrock.LAN_PORT] : [])])];
}
const udpRule = (p) => `MC Server Manager UDP ${p}`;

async function firewallStatus() {
  const ports = publicPorts();
  if (process.platform !== 'win32' || !ports.length) return { supported: false };
  const checks = [...ports.map((p) => `[bool](Get-NetFirewallRule -DisplayName '${ruleName(p)}' -ErrorAction SilentlyContinue)`), ...udpPorts().map((p) => `[bool](Get-NetFirewallRule -DisplayName '${udpRule(p)}' -ErrorAction SilentlyContinue)`)].join(' -and ');
  const r = await powershell(`if (${checks}) { 'yes' } else { 'no' }`);
  return { supported: true, open: r.out === 'yes', port: ports.join(', ') };
}

/** 管理者権限(UACの確認)でポートを開放し、Javaへのブロック設定があれば消す */
async function openFirewall() {
  if (process.platform !== 'win32' || !publicPorts().length) return { ok: false };
  const javas = [];
  try {
    for (const d of fs.readdirSync(manager.runtimesDir)) {
      const stack = [path.join(manager.runtimesDir, d)];
      while (stack.length) {
        const cur = stack.pop();
        for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
          const p = path.join(cur, e.name);
          if (e.isDirectory()) stack.push(p);
          else if (/^javaw?\.exe$/i.test(e.name)) javas.push(p);
        }
      }
    }
  } catch (_) { /* */ }
  // 統合版サーバーのプログラムも同じように、ブロックの設定があれば消す
  for (const s of manager.cfg.servers) if (s.type === 'bedrock') javas.push(path.join(manager.dirOf(s.id), bedrock.exeName()));
  const q = (s) => `'${s.replace(/'/g, "''")}'`;
  const script = [
    `$javas = @(${javas.map(q).join(',')})`,
    'foreach ($j in $javas) {',
    '  Get-NetFirewallApplicationFilter -Program $j -ErrorAction SilentlyContinue | Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object { $_.Action -eq "Block" } | Remove-NetFirewallRule -ErrorAction SilentlyContinue',
    `  New-NetFirewallRule -DisplayName ('MC Server Manager Java') -Direction Inbound -Program $j -Action Allow -Profile Any -ErrorAction SilentlyContinue | Out-Null`,
    '}',
    ...publicPorts().flatMap((p) => [
      `Remove-NetFirewallRule -DisplayName ${q(ruleName(p))} -ErrorAction SilentlyContinue`,
      `New-NetFirewallRule -DisplayName ${q(ruleName(p))} -Direction Inbound -Protocol TCP -LocalPort ${p} -Action Allow -Profile Any | Out-Null`,
    ]),
    ...udpPorts().flatMap((p) => [
      `Remove-NetFirewallRule -DisplayName ${q(udpRule(p))} -ErrorAction SilentlyContinue`,
      `New-NetFirewallRule -DisplayName ${q(udpRule(p))} -Direction Inbound -Protocol UDP -LocalPort ${p} -Action Allow -Profile Any | Out-Null`,
    ]),
  ].join('\r\n');
  const file = path.join(app.getPath('temp'), 'mcsm-firewall.ps1');
  fs.writeFileSync(file, '\ufeff' + script, 'utf8'); // BOM付きUTF-8(日本語パス対策)
  await powershell(`Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File "${file}"'`);
  return firewallStatus();
}

const handlers = new Map(); // スマホのフル機能からも同じ処理を呼べるように覚えておく
function handle(channel, fn) {
  handlers.set(channel, fn);
  ipcMain.handle(channel, async (_e, ...args) => fn(...args));
}

// ---------- 落ちたときの記録 (AppData\\Roaming\\MC Server Manager\\crash.log) ----------
function crashLog(msg) {
  try {
    fs.appendFileSync(path.join(app.getPath('userData'), 'crash.log'), `${new Date().toLocaleString('ja-JP')} ${msg}\n`);
  } catch (_) { /* */ }
}
process.on('uncaughtException', (e) => crashLog('[main] ' + (e && e.stack || e)));
process.on('unhandledRejection', (e) => crashLog('[main promise] ' + (e && e.stack || e)));
app.on('render-process-gone', (_e, _wc, d) => crashLog(`[renderer gone] ${d.reason} code=${d.exitCode}`));
app.on('child-process-gone', (_e, d) => crashLog(`[child gone] ${d.type} ${d.reason} code=${d.exitCode}`));

const APP_ID = 'local.mcservermanager';

// 2つ目を起動しようとしたら、新しく開かずに今のウィンドウを前に出す(設定ファイルの取り合いを防ぐ)
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
}
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

app.whenReady().then(() => {
  if (!app.hasSingleInstanceLock()) return;
  crashLog(`[start] v${APP_VERSION} exe=${process.execPath}`);
  // 初回起動時だけショートカットを自動で作る

  manager = new Manager(
    path.join(app.getPath('documents'), 'MCServerManager'),
    path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'MCServerManager', 'runtimes')
  );

  manager.on('log', (id, line) => {
    if (!logBuffer.has(id)) logBuffer.set(id, []);
    logBuffer.get(id).push(line);
  });
  manager.on('status', (id, status) => send('status', id, status));
  manager.on('task', (msg) => send('task', msg));
  manager.on('changed', () => send('changed'));
  // ウィンドウを閉じている間に作業が終わったら知らせる
  manager.on('busy-end', () => {
    if (win && !win.isDestroyed() && !win.isVisible()) notify('作業が終わりました。トレイのアイコンから開いて確認してください');
  });

  handle('state', () => manager.state());
  handle('info', () => ({
    baseDir: manager.baseDir,
    addresses: lanAddresses(),
    totalMemMB: Math.floor(os.totalmem() / 1048576),
    version: APP_VERSION,
  }));
  handle('logs', (id) => manager.getLogs(id));
  handle('versions', async (type) => {
    if (type === 'paper') return providers.paperVersions();
    if (type === 'fabric') return providers.fabricVersions();
    if (type === 'forge') return providers.forgeVersions();
    if (type === 'neoforge') return providers.neoforgeVersions();
    if (type === 'vanilla') return providers.vanillaVersions();
    if (type === 'spigot') return providers.spigotVersions();
    if (type === 'bedrock') return [(await bedrock.latest()).version];
    throw new Error('未対応の種類です: ' + type);
  });
  handle('createNetwork', (opts) => manager.createNetwork(opts));
  handle('createServer', (opts) => manager.createServer(opts));
  handle('renameServer', (id, name) => manager.renameServer(id, name));
  // ---- 追加機能 ----
  const extras = new Extras(manager);
  const busyTask = (fn) => manager._withBusy(fn);
  handle('listBackups', (id) => extras.listBackups(id));
  handle('backup', (id, kind) => busyTask(async () => { const n = await extras.backup(id, { kind }); manager._task(`✅ バックアップを作りました: ${n}`); }));
  handle('restoreBackup', (id, file) => busyTask(() => extras.restore(id, file)));
  handle('deleteBackup', (id, file) => extras.deleteBackup(id, file));
  handle('openBackupFolder', async (id) => { const d = extras.backupDir(id); fs.mkdirSync(d, { recursive: true }); return shell.openPath(d); });
  handle('setSchedules', (id, list) => extras.setSchedules(id, list));
  handle('getStats', () => extras.getStats());
  handle('listFiles', (id, rel) => extras.listFiles(id, rel));
  handle('readFile', (id, rel) => extras.readFile(id, rel));
  handle('writeFile', (id, rel, content) => extras.writeFile(id, rel, content));
  handle('trashFile', async (id, rel) => { const { abs, root } = extras._safe(id, rel); if (abs === root) throw new Error('サーバーのフォルダそのものは消せません'); await shell.trashItem(abs); });
  handle('openFileExternal', async (id, rel) => { const { abs } = extras._safe(id, rel); const err = await shell.openPath(abs); if (err) throw new Error(err); });
  handle('checkUpdate', (id) => extras.checkUpdate(id));
  handle('applyUpdate', (id) => busyTask(() => extras.applyUpdate(id)));
  handle('cloneServer', (id, opts) => busyTask(() => extras.cloneServer(id, opts)));
  handle('testDiscord', (url, name, player) => player
    ? extras.sendDiscord(tr('💬 Shardhub からのテスト通知です'), url, true, player, extras.constructor.headUrl(player))
    : extras.sendDiscord(tr('✅ Shardhub からのテスト通知です'), url, true, name));
  handle('openPlayit', () => busyTask(() => extras.openPlayit(async (p) => { const err = await shell.openPath(p); if (err) throw new Error(err); })));
  handle('setPublicAddress', (id, addr) => extras.setPublicAddress(id, addr));
  manager.on('players', (id) => send('players', id));
  // ---- 追加機能 その2 ----
  manager.bundledActionsJar = path.join(__dirname, 'bundled', 'MCSMActions.jar');
  const more = new More(manager);
  const fixer = new Fixer(manager, extras);
  fixer.more = more;
  const web = new WebPanel(manager, extras);
  web.attachFull({ handlers, lang: () => currentLang(), look: () => currentLook(), rendererDir: path.join(__dirname, 'renderer') });
  remoteBroadcast = (c, a) => web.broadcast(c, a);
  web.apply().catch((err) => crashLog('[web] ' + err.message));
  handle('exportMrpack', async (id, opts) => {
    const e = manager.entry(id);
    const r = await dialog.showSaveDialog(win, { title: tr('友達用のmodpackを保存'), defaultPath: path.join(app.getPath('desktop'), `${(e && (e.displayName || e.name) || id).replace(/[\\/:*?"<>|]/g, '_')}.mrpack`), filters: [{ name: 'Modrinth modpack', extensions: ['mrpack'] }] });
    if (r.canceled || !r.filePath) return null;
    return busyTask(async () => { const out = await more.exportMrpack(id, r.filePath, opts || {}); shell.showItemInFolder(r.filePath); return out; });
  });
  // ---- 友達にMOD構成を渡す ----
  const shareBuilt = new Map(); // サーバー → 作ったファイル
  handle('shareBuild', (id, opts = {}) => busyTask(async () => {
    const e = manager.entry(id);
    if (!e) throw new Error('サーバーが見つかりません');
    const label = e.displayName || e.name;
    const name = String(opts.name || label).trim().slice(0, 60) || label;
    const version = String(opts.version || '1.0.0').trim().slice(0, 20) || '1.0.0';
    const safe = name.replace(/[\\/:*?"<>|]/g, '_');
    const outDir = path.join(manager.baseDir, 'exports', `${safe} ${version}`);
    fs.mkdirSync(outDir, { recursive: true });
    const mr = path.join(outDir, `${safe} ${version}.mrpack`);
    const cf = path.join(outDir, `${safe} ${version} (CurseForge).zip`);
    const o = { includeConfig: opts.includeConfig !== false, includeClientOnly: opts.includeClientOnly !== false, name, version };
    const r1 = await more.exportMrpack(id, mr, o);
    const r2 = await share.exportCurseforge({ e, dir: manager.dirOf(id), dest: cf, ...o, cfKey: manager.settings().curseforgeKey, task: (m) => manager._task(m) });
    const files = [
      { label: 'Modrinth App・Prism・GDLauncher 用 (.mrpack)', name: path.basename(mr), path: mr, size: fs.statSync(mr).size },
      { label: 'CurseForge 用 (.zip)', name: path.basename(cf), path: cf, size: fs.statSync(cf).size },
    ];
    const info = { dir: outDir, files, mods: r1.total, title: name, mc: e.mcVersion, loader: `${e.type} ${e.loaderVersion || ''}`.trim(), cfLinked: r2.linked, cfBundled: r2.bundled, hasCfKey: !!manager.settings().curseforgeKey };
    shareBuilt.set(id, info);
    manager._task(`✅ 友達用のファイルを作りました (MOD ${r1.total}個)`);
    return info;
  }));
  handle('shareLink', async (id) => {
    const info = shareBuilt.get(id);
    if (!info) throw new Error('先にファイルを作ってください');
    return share.startShare({ title: info.title, mc: info.mc, loader: info.loader, mods: info.mods, files: info.files, lang: currentLang() });
  });
  handle('shareLinkInfo', () => share.shareInfo());
  handle('shareLinkStop', () => { share.stopShare(); return true; });
  handle('shareDiscord', async (id) => {
    const info = shareBuilt.get(id);
    if (!info) throw new Error('先にファイルを作ってください');
    const d = manager.settings().discord || {};
    const content = tr(`🎮 **${info.title}** のMODです (Minecraft ${info.mc} / ${info.loader} / MOD ${info.mods}個)\nModrinth App・Prism・GDLauncher は .mrpack、CurseForge は .zip をインポートしてください。`);
    return share.sendFilesToDiscord(d.url, { username: d.username, content, files: info.files });
  });
  handle('showFile', (p) => { shell.showItemInFolder(p); return true; });

  // ---- シングルのワールドを持ってくる ----
  handle('scanWorlds', () => worlds.scanWorlds());
  handle('pickWorldFolder', async () => {
    const r = await dialog.showOpenDialog(win, { title: tr('ワールドのフォルダを選択 (level.dat があるフォルダ)'), properties: ['openDirectory'] });
    return r.canceled ? null : worlds.inspectWorld(r.filePaths[0]);
  });
  handle('importWorld', (id, src) => busyTask(async () => {
    const e = manager.entry(id);
    if (!e) throw new Error('サーバーが見つかりません');
    if (e.type === 'bedrock') throw new Error('統合版サーバーには、Java版のワールドを入れられません');
    if (manager.statusOf(id) !== 'stopped') throw new Error('サーバーを止めてから入れ替えてください');
    const dir = manager.dirOf(id);
    const props = Object.fromEntries(await sdata.readProperties(dir).catch(() => []));
    const level = props['level-name'] || 'world';
    if (fs.existsSync(path.join(dir, level))) {
      manager._task('念のため、今のワールドをバックアップしています...');
      const n = await extras.backup(id, { kind: 'world', reason: 'before-restore', silent: true });
      manager._task(`✔ バックアップしました: ${n}`);
    }
    await worlds.importWorld({ dir, level, type: e.type, src, task: (m) => manager._task(m) });
    manager._task('✅ ワールドを入れ替えました。起動すると新しいワールドで遊べます');
    return true;
  }));
  /** 今のワールドをバックアップしてから、選んだ種類で作り直す */
  handle('worldOptions', async (id) => {
    const e = manager.entry(id);
    if (!e) throw new Error('サーバーが見つかりません');
    return worldParse.fromProps(Object.fromEntries(await sdata.readProperties(manager.dirOf(id), e.type === 'bedrock').catch(() => [])), e.type);
  });
  handle('remakeWorld', (id, world) => busyTask(async () => {
    const e = manager.entry(id);
    if (!e) throw new Error('サーバーが見つかりません');
    if (manager.statusOf(id) !== 'stopped') throw new Error('サーバーを止めてから作り直してください');
    const dir = manager.dirOf(id);
    const bed = e.type === 'bedrock';
    worldgen.clean(world, e.type, e.mcVersion);
    const props = Object.fromEntries(await sdata.readProperties(dir, bed).catch(() => []));
    const level = path.join(bed ? 'worlds' : '', props['level-name'] || (bed ? 'Bedrock level' : 'world'));
    if (fs.existsSync(path.join(dir, level))) {
      manager._task('念のため、今のワールドをバックアップしています...');
      const n = await extras.backup(id, { kind: 'world', reason: 'before-restore', silent: true });
      manager._task(`✔ バックアップしました: ${n}`);
    }
    await worldgen.reset({ dir, type: e.type, version: e.mcVersion, world });
    manager._task('✅ 準備ができました。次に起動すると、新しいワールドが作られます');
    return true;
  }));
  handle('pickServerFolder', async () => {
    const r = await dialog.showOpenDialog(win, { title: tr('取り込むサーバーのフォルダを選択'), properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('analyzeFolder', (dir) => more.analyzeFolder(dir));
  handle('importFolder', (opts) => busyTask(() => more.importFolder(opts)));
  handle('hubMenuInfo', () => more.hubMenuInfo());
  handle('createHubMenu', (opts) => more.createHubMenu(opts || {}));
  handle('geyserStatus', (id) => more.geyserStatus(id));
  handle('installGeyser', (id) => busyTask(() => more.installGeyser(id)));
  handle('setBedrockPort', (id, port) => more.setBedrockPort(id, port));
  handle('aikarFlags', () => more.aikarFlags());
  handle('setAikar', (id, on) => more.setAikar(id, !!on));
  handle('installChunky', (id) => busyTask(() => more.installChunky(id)));
  handle('sparkStatus', (id) => more.sparkStatus(id));
  handle('installSpark', (id) => busyTask(() => more.installSpark(id)));
  handle('setFolder', (ids, folder) => more.setFolder(ids, folder));
  handle('renameFolder', (a, b) => more.renameFolder(a, b));
  handle('toggleFolder', (name, collapsed) => more.toggleFolder(name, collapsed));
  handle('addonUpdateAll', (id) => busyTask(async () => { const r = await manager.addons(id).updateAll((m) => manager._task(m)); manager._task(`✅ ${r.updated}個を更新しました${r.deps.length ? ` / 前提を${r.deps.length}個追加しました` : ''}`); return r; }));
  handle('addonFixDeps', (id) => busyTask(async () => { const r = await manager.addons(id).fixDependencies((m) => manager._task(m)); manager._task(r.length ? `✅ 足りなかった前提を ${r.length} 個入れました` : '✅ 足りない前提はありませんでした'); return r; }));
  handle('fixProblem', (id, problemId) => busyTask(() => fixer.fix(id, problemId)));
  handle('disableMod', async (id, file) => {
    const dir = path.join(manager.dirOf(id), 'mods');
    const safe = path.basename(file);
    fs.renameSync(path.join(dir, safe), path.join(dir, safe + '.disabled'));
    await manager.updateServer(id, { dismissProblems: true });
  });
  handle('webStatus', () => web.status());
  handle('setWeb', async (opts = {}) => {
    const cur = manager.settings().web || {};
    const next = { ...cur };
    if (opts.enabled !== undefined) next.enabled = !!opts.enabled;
    if (opts.port !== undefined) next.port = opts.port;
    if (opts.code !== undefined) {
      const code = String(opts.code);
      if (code && !/^.{4,32}$/.test(code)) throw new Error('秘密のコードは4〜32文字にしてください');
      next.salt = require('crypto').randomBytes(8).toString('hex');
      next.codeHash = code ? require('crypto').createHash('sha256').update(next.salt + code).digest('hex') : '';
    }
    manager.setSettings({ web: next });
    return web.apply();
  });
  handle('resetWebToken', async () => { manager.setSettings({ web: { ...(manager.settings().web || {}), token: require('crypto').randomBytes(12).toString('base64url') } }); return web.apply(); });
  // ---- アプリの更新 (resources\\app.asar.new があれば再起動で入れ替える) ----
  handle('appUpdateInfo', () => pendingUpdate());
  handle('appUpdateResult', () => { const r = lastUpdateResult; lastUpdateResult = null; return r; });
  handle('applyAppUpdate', () => applyAppUpdate());
  handle('checkGithubUpdate', () => checkGithubUpdate(true));
  // 起動して少ししてから・その後6時間ごとに確認
  if (manager.settings().autoUpdate !== false) {
    setTimeout(() => checkGithubUpdate(false), 3 * 1000);
    setInterval(() => { if (manager.settings().autoUpdate !== false) checkGithubUpdate(false); }, 6 * 3600 * 1000);
  }
  handle('setPort', (id, port) => manager.setPort(id, port));
  handle('setConnection', (id, standalone) => manager.setConnection(id, standalone));
  // modpack (zip / mrpack)
  handle('pickModpack', async () => {
    const r = await dialog.showOpenDialog(win, { title: tr('modpackのファイルを選択'), properties: ['openFile'], filters: [{ name: 'modpack', extensions: ['zip', 'mrpack'] }] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('analyzeModpack', (file) => manager.analyzeModpack(file));
  handle('scanLaunchers', () => manager.scanLaunchers());
  handle('analyzeInstance', (dir, hint) => manager.analyzeInstance(dir, hint));
  handle('pickInstanceFolder', async () => {
    const r = await dialog.showOpenDialog(win, { title: tr('MODが入っているフォルダ(インスタンス)を選択'), properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('importModpack', (opts) => manager.importModpack(opts));
  handle('deleteServer', (id) => manager.deleteServer(id));
  handle('updateServer', (id, patch) => manager.updateServer(id, patch));
  handle('start', (id) => manager.startWithProxy(id));
  handle('stop', (id) => manager.stop(id));
  handle('restart', (id) => manager.restart(id));
  handle('command', (id, cmd) => manager.command(id, cmd));
  handle('startAll', (scope) => manager.startAll(scope));
  handle('stopAll', (scope) => manager.stopAll(scope));
  handle('createShortcuts', () => createShortcuts());
  handle('firewallStatus', () => firewallStatus());
  handle('openFirewall', () => openFirewall());
  // server.properties / プレイヤー
  handle('getProperties', (id) => manager.getProperties(id));
  handle('setProperties', (id, values) => manager.setProperties(id, values));
  handle('getPlayers', (id) => manager.getPlayers(id));
  handle('editPlayer', (id, list, action, value, reason) => manager.editPlayer(id, list, action, value, reason));
  handle('setWhitelist', (id, on) => manager.setWhitelist(id, on));

  // 自作プラグイン MCSMActions
  handle('getActions', async (id) => {
    const info = await manager.getActions(id);
    // 入っているプラグインがアプリ同梱のものより古ければ知らせる
    const jar = manager._actionsJar(id);
    if (jar) {
      try {
        const a = fs.readFileSync(path.join(manager.dirOf(id), 'plugins', jar));
        const b = fs.readFileSync(path.join(__dirname, 'bundled', 'MCSMActions.jar'));
        info.outdated = !a.equals(b);
      } catch (_) { /* */ }
    }
    return info;
  });
  handle('installActions', (id) => manager.installActionsPlugin(id, fs.readFileSync(path.join(__dirname, 'bundled', 'MCSMActions.jar'))));
  handle('saveActions', (id, data) => manager.saveActions(id, data));

  // アドオン / MOD
  handle('addonList', (id) => manager.addons(id).list());
  handle('addonSearch', (id, opts) => manager.addons(id).search(opts));
  handle('addonInstall', (id, target) => manager.addons(id).install(target, (m) => send('task', { addon: true, msg: m })));
  handle('addonSetEnabled', (id, file, on) => manager.addons(id).setEnabled(file, on));
  handle('addonRemove', (id, file) => manager.addons(id).remove(file));
  handle('addonCheckUpdates', (id) => manager.addons(id).checkUpdates());
  handle('addonUpdate', (id, file) => manager.addons(id).update(file, (m) => send('task', { addon: true, msg: m })));
  handle('addonAddFiles', async (id) => {
    const r = await dialog.showOpenDialog(win, { title: tr('jarファイルを選択'), properties: ['openFile', 'multiSelections'], filters: [{ name: 'jar', extensions: ['jar'] }] });
    if (r.canceled) return false;
    await manager.addons(id).addFiles(r.filePaths);
    return true;
  });
  handle('openUrl', (url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

  // アイコン画像 (アプリ用 256px と、Minecraftのサーバーリスト用 64px の server-icon.png)
  handle('setIcon', async (id) => {
    manager._need(id);
    const r = await dialog.showOpenDialog(win, { title: tr('アイコンにする画像を選択'), properties: ['openFile'], filters: [{ name: tr('画像'), extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico'] }] });
    if (r.canceled || !r.filePaths[0]) return false;
    let img = nativeImage.createFromPath(r.filePaths[0]);
    if (img.isEmpty()) throw new Error('この画像は読み込めませんでした(PNGかJPGを使ってください)');
    // 正方形に切り抜く
    const { width, height } = img.getSize();
    const side = Math.min(width, height);
    img = img.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side });
    const dir = manager.dirOf(id);
    fs.writeFileSync(path.join(dir, '.mcsm-icon.png'), img.resize({ width: 256, height: 256, quality: 'best' }).toPNG());
    fs.writeFileSync(path.join(dir, 'server-icon.png'), img.resize({ width: 64, height: 64, quality: 'best' }).toPNG());
    manager.emit('changed');
    return true;
  });
  // バニラのアイテムの絵 (パソコンの Minecraft から読む)
  handle('itemTextures', (list) => require('./src/textures').textures(list));
  // 見た目のプリセットをファイルに書き出す / 読み込む
  handle('exportTheme', async (theme) => {
    const name = String((theme && theme.name) || 'theme').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
    const r = await dialog.showSaveDialog(win, { title: tr('見た目のプリセットを書き出す'), defaultPath: path.join(app.getPath('desktop'), `${name}.shardtheme`), filters: [{ name: 'Shardhub theme', extensions: ['shardtheme'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, JSON.stringify({ ...theme, type: 'shardhub-theme', v: 1 }, null, 2));
    return r.filePath;
  });
  handle('importTheme', async () => {
    const r = await dialog.showOpenDialog(win, { title: tr('見た目のプリセットを読み込む'), properties: ['openFile'], filters: [{ name: 'Shardhub theme', extensions: ['shardtheme', 'json'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const st = fs.statSync(r.filePaths[0]);
    if (st.size > 64 * 1024) throw new Error('ファイルが大きすぎます');
    const j = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    if (!j || j.type !== 'shardhub-theme') throw new Error('Shardhub の見た目のファイルではありません');
    return j;
  });
  // アイコン用の画像を選ぶ (切り取りはアプリの画面で行う)
  handle('pickImage', async () => {
    const r = await dialog.showOpenDialog(win, { title: tr('アイコンにする画像を選択'), properties: ['openFile'], filters: [{ name: tr('画像'), extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    let img = nativeImage.createFromPath(r.filePaths[0]);
    if (img.isEmpty()) throw new Error('この画像は読み込めませんでした(PNGかJPGを使ってください)');
    const { width, height } = img.getSize();
    const max = Math.max(width, height);
    if (max > 1600) img = img.resize(width >= height ? { width: 1600, quality: 'best' } : { height: 1600, quality: 'best' });
    const sz = img.getSize();
    return { dataUrl: img.toDataURL(), width: sz.width, height: sz.height };
  });
  // 作ったアイコン(画像のdata URL)をそのまま使う
  handle('setIconData', (id, dataUrl) => {
    manager._need(id);
    if (!/^data:image\/png;base64,/.test(String(dataUrl)) || dataUrl.length > 3 * 1024 * 1024) throw new Error('画像を読み込めませんでした');
    const img = nativeImage.createFromDataURL(dataUrl);
    if (img.isEmpty()) throw new Error('画像を読み込めませんでした');
    const dir = manager.dirOf(id);
    fs.writeFileSync(path.join(dir, '.mcsm-icon.png'), img.resize({ width: 256, height: 256, quality: 'best' }).toPNG());
    fs.writeFileSync(path.join(dir, 'server-icon.png'), img.resize({ width: 64, height: 64, quality: 'best' }).toPNG());
    manager.emit('changed');
    return true;
  });
  handle('clearIcon', (id) => {
    const dir = manager.dirOf(id);
    for (const f of ['.mcsm-icon.png', 'server-icon.png']) fs.rmSync(path.join(dir, f), { force: true });
    manager.emit('changed');
  });

  // アプリ全体の設定
  handle('setSettings', (patch) => { const r = manager.setSettings(patch); if (patch && (patch.theme !== undefined)) applyNativeTheme(); return r; });
  handle('reloadWindow', () => { if (win && !win.isDestroyed()) win.webContents.reloadIgnoringCache(); });

  handle('openFolder', (id) => shell.openPath(id ? manager.dirOf(id) : manager.baseDir));

  createWindow();
  // 設定で「アプリを開いたらサーバーを起動」がONなら、最初に開くページのサーバーを起動する
  const st = manager.settings();
  if (st.autoStart && (manager.cfg.servers.length || manager.cfg.proxy)) {
    setTimeout(() => manager.startAll(st.defaultMode || undefined).catch(() => {}), 1500);
  }
});

app.on('window-all-closed', () => { crashLog('[quit] all windows closed'); app.quit(); });
