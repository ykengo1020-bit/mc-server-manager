// 起動の入り口。
// 1) 小さな起動画面(スプラッシュ)を出す
// 2) 新しいバージョンがあればダウンロードする(進み具合のバー付き)
// 3) いちばん新しいバージョンのアプリを読み込む
//
// 新しいバージョンは %APPDATA%\MC Server Manager\versions\app-X.Y.Z.asar に別のファイルとして置く。
// 動いているファイルを入れ替えないので、cmd や入れ替え用のプログラムがいらない。
const { app, BrowserWindow, nativeTheme } = require('electron');
const path = require('path');
const ofs = require('original-fs'); // .asar をただのファイルとして扱う fs
const OWN_VERSION = require('./package.json').version;
const REPO = 'ykengo1020-bit/mc-server-manager';
// 名前を Shardhub に変えても、設定やダウンロードした版の場所は前と同じにする
try { app.setPath('userData', path.join(app.getPath('appData'), 'MC Server Manager')); } catch { /* */ }

const cmp = (a, b) => {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};

function bootLog(msg) {
  try {
    const dir = app.getPath('userData');
    ofs.mkdirSync(dir, { recursive: true });
    ofs.appendFileSync(path.join(dir, 'boot.log'), `[${new Date().toISOString()}] ${msg}\n`);
  } catch { /* */ }
}

const versionsDir = () => path.join(app.getPath('userData'), 'versions');

/** asar の中の package.json の version を読む */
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

/** versions の中で、いま入っている版より新しくて壊れていないもの */
function installedVersions() {
  const out = [];
  try {
    for (const f of ofs.readdirSync(versionsDir())) {
      const m = /^app-(\d+\.\d+\.\d+)\.asar$/.exec(f);
      if (!m) continue;
      if (ofs.existsSync(path.join(versionsDir(), `app-${m[1]}.bad`))) continue;
      out.push({ version: m[1], file: path.join(versionsDir(), f) });
    }
  } catch { /* まだフォルダがない */ }
  return out.sort((a, b) => cmp(b.version, a.version));
}
function newestUsable() {
  const v = installedVersions().find((x) => cmp(x.version, OWN_VERSION) > 0);
  return v || { version: OWN_VERSION, file: null };
}

/** 古い版のファイルを片付ける(使う版と、そのひとつ前だけ残す) */
function cleanup(keep) {
  try {
    const older = installedVersions().filter((v) => cmp(v.version, keep) < 0);
    for (const v of older.slice(1)) ofs.rmSync(v.file, { force: true });
    for (const f of ofs.readdirSync(versionsDir())) if (/\.(download|part)$/.test(f)) ofs.rmSync(path.join(versionsDir(), f), { force: true });
  } catch { /* */ }
}

function readSettings() {
  try {
    const cfg = JSON.parse(ofs.readFileSync(path.join(app.getPath('documents'), 'MCServerManager', 'manager.json'), 'utf8'));
    return cfg.settings || {};
  } catch { return {}; }
}

/** GitHub から新しい版の app.asar を versions にダウンロードする */
async function fetchUpdate(current, onStatus) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 3500);
  let rel;
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { signal: ctl.signal, headers: { 'User-Agent': 'MCServerManager', Accept: 'application/vnd.github+json' } });
    if (!res.ok) return null;
    rel = await res.json();
  } finally { clearTimeout(t); }
  const version = String(rel.tag_name || '').replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(version) || cmp(version, current) <= 0) return null;
  const asset = (rel.assets || []).find((a) => a.name === 'app.asar');
  if (!asset) return null;
  onStatus({ key: 'download', version, pct: 0 });
  const res = await fetch(asset.browser_download_url, { headers: { 'User-Agent': 'MCServerManager' }, redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);
  const total = Number(res.headers.get('content-length')) || asset.size || 0;
  const chunks = [];
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value));
    got += value.length;
    onStatus({ key: 'download', version, pct: total ? got / total : 0, got, total });
  }
  const buf = Buffer.concat(chunks);
  if (total && buf.length !== total) throw new Error('ダウンロードが途中で切れました');
  const sha = /^sha256:([0-9a-f]{64})$/.exec(asset.digest || '');
  if (sha && require('crypto').createHash('sha256').update(buf).digest('hex') !== sha[1]) throw new Error('ファイルが壊れています');
  ofs.mkdirSync(versionsDir(), { recursive: true });
  const tmp = path.join(versionsDir(), `app-${version}.download`);
  ofs.writeFileSync(tmp, buf);
  if (asarVersion(tmp) !== version) { ofs.rmSync(tmp, { force: true }); throw new Error('バージョンが合いません'); }
  ofs.renameSync(tmp, path.join(versionsDir(), `app-${version}.asar`));
  return version;
}

// ---------- 起動画面 ----------
let splash = null;
let splashReady = null;
function openSplash(lang, dark) {
  splash = new BrowserWindow({
    width: 340, height: 380, frame: false, resizable: false, maximizable: false, fullscreenable: false,
    transparent: true, backgroundColor: '#00000000', show: false, center: true, skipTaskbar: false,
    title: 'Shardhub',
    icon: path.join(__dirname, 'renderer', 'assets', process.platform === 'win32' ? 'icon.ico' : 'logo.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  splash.loadFile(path.join(__dirname, 'renderer', 'splash.html'), { query: { lang, theme: dark ? 'dark' : 'light', v: OWN_VERSION } });
  splashReady = new Promise((r) => splash.once('ready-to-show', () => { splash.show(); r(); }));
  setTimeout(() => { if (splash && !splash.isDestroyed() && !splash.isVisible()) splash.show(); }, 1500);
}
function splashStatus(s) {
  if (!splash || splash.isDestroyed()) return;
  splash.webContents.executeJavaScript(`window.setStatus && window.setStatus(${JSON.stringify(s)})`).catch(() => {});
}
function closeSplash() {
  if (!splash || splash.isDestroyed()) return;
  const w = splash;
  splash = null;
  w.webContents.executeJavaScript('window.leave && window.leave()').catch(() => {});
  setTimeout(() => { if (!w.isDestroyed()) w.destroy(); }, 260);
}

// ---------- アプリ本体を読み込む ----------
function loadApp(target, info) {
  global.MCSM_BOOT = info;
  // 本体のウィンドウが表示されたら起動画面を閉じる
  app.on('browser-window-created', (_e, w) => {
    if (w === splash) return;
    w.once('show', () => setTimeout(closeSplash, 120));
  });
  setTimeout(closeSplash, 20000);
  if (target.file) {
    try {
      require(path.join(target.file, 'main.js'));
      bootLog(`loaded ${target.version} from versions`);
      return;
    } catch (err) {
      bootLog(`failed to load ${target.version}: ${err.stack || err.message}`);
      try { ofs.writeFileSync(path.join(versionsDir(), `app-${target.version}.bad`), String(err.message)); } catch { /* */ }
      global.MCSM_BOOT = { ...info, version: OWN_VERSION, updatedFrom: null };
    }
  }
  require('./main.js');
}

async function start() {
  const settings = readSettings();
  const lang = settings.lang === 'en' || settings.lang === 'ja' ? settings.lang : (/^ja/i.test(app.getLocale()) ? 'ja' : 'en');
  const dark = settings.theme === 'dark' || (settings.theme !== 'light' && nativeTheme.shouldUseDarkColors);
  // Windows の自動起動など、隠れて起動するときは起動画面を出さない
  const quiet = process.argv.includes('--hidden') || process.argv.includes('--tray');
  if (!quiet) openSplash(lang, dark);

  let target = newestUsable();
  let last = null;
  try { last = JSON.parse(ofs.readFileSync(path.join(versionsDir(), 'last-run.json'), 'utf8')).version; } catch { /* */ }

  if (settings.autoUpdate !== false) {
    if (splashReady) await Promise.race([splashReady, new Promise((r) => setTimeout(r, 800))]);
    splashStatus({ key: 'check' });
    try {
      const v = await fetchUpdate(target.version, splashStatus);
      if (v) target = newestUsable();
    } catch (err) {
      bootLog('update check: ' + err.message);
    }
  }
  const updatedFrom = last && cmp(target.version, last) > 0 ? last : null;
  splashStatus({ key: updatedFrom ? 'updated' : 'start', version: target.version });
  try {
    ofs.mkdirSync(versionsDir(), { recursive: true });
    ofs.writeFileSync(path.join(versionsDir(), 'last-run.json'), JSON.stringify({ version: target.version }));
  } catch { /* */ }
  cleanup(target.version);
  if (updatedFrom) await new Promise((r) => setTimeout(r, 700));
  loadApp(target, { version: target.version, updatedFrom, ownVersion: OWN_VERSION });
}

if (!app.isPackaged) {
  require('./main.js'); // 開発中はそのまま
} else if (!app.requestSingleInstanceLock()) {
  app.quit(); // main.js 側で、すでに開いているウィンドウを前に出す
} else {
  app.on('window-all-closed', () => { /* 起動画面を閉じただけで終わらないように(本体が自分の処理を足す) */ });
  app.whenReady().then(start).catch((err) => {
    bootLog('boot error: ' + (err.stack || err.message));
    require('./main.js');
  });
}
