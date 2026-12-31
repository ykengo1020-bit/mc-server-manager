// 統合版(Bedrock)まわり: 公式の統合版サーバーの入手・設定と、Geyserの設定の書き込み
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { download, fetchJson } = require('./net');
const { Zip } = require('./zip');

const LINKS = 'https://net-secondary.web.minecraft-services.net/api/v1.0/download/links';
const FIRST_BEDROCK_PORT = 19132;
/** 統合版がLANのサーバーを探すときに使うポート(UDP) */
const LAN_PORT = 7551;
/** 更新しても残すもの(遊んでいる人のデータと設定) */
const KEEP = /^(server\.properties|allowlist\.json|whitelist\.json|permissions\.json|worlds(\/|$))/i;

const exeName = () => (process.platform === 'win32' ? 'bedrock_server.exe' : 'bedrock_server');

/** 公式サーバーの最新版。統合版は自動で新しくなるので、いつも最新だけを使う */
async function latest() {
  const type = process.platform === 'win32' ? 'serverBedrockWindows' : process.platform === 'linux' ? 'serverBedrockLinux' : null;
  if (!type) throw new Error('統合版サーバーは Windows と Linux で使えます');
  const j = await fetchJson(LINKS);
  const link = ((j.result && j.result.links) || []).find((l) => l.downloadType === type);
  const m = link && /^https:\/\/www\.minecraft\.net\/.*bedrock-server-([\d.]+)\.zip$/.exec(link.downloadUrl);
  if (!m) throw new Error('統合版サーバーの配布先が見つかりませんでした。時間をおいてもう一度試してください');
  return { version: m[1], url: m[0] };
}

/** ダウンロードして展開する。もうあるサーバーでは、ワールドと設定を残して本体だけ入れ替える */
async function install(dir, v, { onDownload, onTask } = {}) {
  const zipPath = path.join(dir, 'bedrock-server.zip');
  await fsp.mkdir(dir, { recursive: true });
  try {
    for (let attempt = 1; ; attempt++) {
      await download(v.url, zipPath, onDownload);
      if (onTask) onTask('統合版サーバーを展開中...');
      let zip = null;
      try {
        zip = new Zip(zipPath);
        if (!zip.entries.some((e) => e.name === exeName())) throw new Error('ダウンロードした統合版サーバーの中身が正しくありません');
        // 書き始める前に全部読めるか確かめる(途中で止まって、半分だけ新しいサーバーにならないように)
        for (const e of zip.entries) if (!e.dir && zip.read(e).length !== e.size) throw new Error('ダウンロードした統合版サーバーの中身が正しくありません');
        await zip.extract(dir, (n) => (KEEP.test(n) && fs.existsSync(path.join(dir, n.split('/')[0])) ? null : n));
        break;
      } catch (e) {
        if (attempt >= 2) throw e;
        if (onTask) onTask('⚠ 中身が壊れていたので、もう一度ダウンロードします...');
      } finally {
        if (zip) zip.close();
      }
    }
    if (process.platform !== 'win32') await fsp.chmod(path.join(dir, exeName()), 0o755);
  } finally {
    await fsp.rm(zipPath, { force: true }).catch(() => {});
  }
}

/** ログの1行から、入った人・抜けた人を読む */
function parsePlayer(line) {
  const m = /Player (connected|disconnected): (.+?), xuid: (\d*)/.exec(line);
  return m && { joined: m[1] === 'connected', name: m[2], xuid: m[3] };
}

async function readJson(file) {
  try { const j = JSON.parse(await fsp.readFile(file, 'utf8')); return Array.isArray(j) ? j : []; } catch { return []; }
}

/** 入れる人(allowlist.json)とオペレーター(permissions.json)。known は { XUID: 名前 } */
async function readPlayers(dir, enabled, known = {}) {
  const allow = await readJson(path.join(dir, 'allowlist.json'));
  const perms = await readJson(path.join(dir, 'permissions.json'));
  return {
    bedrock: true,
    whitelistEnabled: enabled,
    whitelist: allow.map((p) => ({ name: p.name })),
    ops: perms.filter((p) => p.permission === 'operator').map((p) => ({ name: known[p.xuid] || p.xuid, xuid: p.xuid })),
    bans: [],
    ipbans: [],
  };
}

/** 統合版の名前(ゲーマータグ)。空白が入ることがあるので、コマンドでは "" でかこむ */
function checkName(name) {
  if (!/^[^"\\\r\n]{1,32}$/.test(name)) throw new Error('ゲーマータグの形が正しくありません');
  return name;
}

/** 止まっているときに、ファイルを直接書き換える */
async function editPlayerFile(dir, list, action, value, known = {}) {
  const same = (n) => String(n || '').toLowerCase() === value.toLowerCase();
  if (list === 'whitelist') {
    const file = path.join(dir, 'allowlist.json');
    const items = (await readJson(file)).filter((p) => !same(p.name));
    if (action === 'add') items.push({ ignoresPlayerLimit: false, name: value });
    await fsp.writeFile(file, JSON.stringify(items, null, 2));
    return;
  }
  const xuid = /^\d{10,}$/.test(value) ? value : Object.keys(known).find((x) => same(known[x]));
  if (!xuid) throw new Error(`「${value}」は、まだこのサーバーに入ったことがありません。一度入ってもらってから追加してください`);
  const file = path.join(dir, 'permissions.json');
  const items = (await readJson(file)).filter((p) => p.xuid !== xuid);
  if (action === 'add') items.push({ permission: 'operator', xuid });
  await fsp.writeFile(file, JSON.stringify(items, null, 2));
}

// ---------- Geyser の設定 ----------

/**
 * Geyserの config.yml の、ポートとログイン方法だけを書き換える(コメントやほかの設定は残す)。
 * ファイルがまだないときは最小の設定を返す。残りはGeyserが最初の起動で足す。
 */
function patchGeyserConfig(text, port) {
  if (!text || !text.trim()) return `bedrock:\n  port: ${port}\njava:\n  auth-type: floodgate\n`;
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  let section = '';
  let hasPort = false;
  let hasAuth = false;
  const out = lines.map((l) => {
    const top = /^([\w-]+):/.exec(l);
    if (top) section = top[1];
    let m;
    if (section === 'bedrock' && !hasPort && (m = /^(\s{1,4})port:/.exec(l))) { hasPort = true; return `${m[1]}port: ${port}`; }
    // 新しい版は java:、前の版は remote:
    if ((section === 'java' || section === 'remote') && !hasAuth && (m = /^(\s{1,4})auth-type:/.exec(l))) { hasAuth = true; return `${m[1]}auth-type: floodgate`; }
    return l;
  });
  const add = (name, line) => {
    const i = out.findIndex((l) => new RegExp(`^${name}:`).test(l));
    if (i >= 0) out.splice(i + 1, 0, line);
    else out.push(`${name}:`, line);
  };
  if (!hasPort) add('bedrock', `  port: ${port}`);
  if (!hasAuth) add(out.some((l) => /^remote:/.test(l)) ? 'remote' : 'java', '  auth-type: floodgate');
  return out.join(nl);
}

/** 書いてあるポートを読む(手で変えた人のため) */
function readGeyserPort(text) {
  let section = '';
  for (const l of String(text || '').split(/\r?\n/)) {
    const top = /^([\w-]+):/.exec(l);
    if (top) section = top[1];
    const m = section === 'bedrock' && /^\s{1,4}port:\s*(\d+)/.exec(l);
    if (m) return Number(m[1]);
  }
  return null;
}

/** Geyserの config.yml の場所(種類ごとに違う) */
function geyserConfigFile(dir, e) {
  if (e.id === 'proxy') return path.join(dir, 'plugins', 'Geyser-Velocity', 'config.yml');
  if (['paper', 'spigot'].includes(e.type)) return path.join(dir, 'plugins', 'Geyser-Spigot', 'config.yml');
  return path.join(dir, 'config', e.type === 'neoforge' ? 'Geyser-NeoForge' : 'Geyser-Fabric', 'config.yml');
}

async function writeGeyserConfig(dir, e, port) {
  const file = geyserConfigFile(dir, e);
  const text = await fsp.readFile(file, 'utf8').catch(() => '');
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, patchGeyserConfig(text, port));
}

module.exports = {
  latest, install, exeName, parsePlayer, readPlayers, editPlayerFile, checkName,
  patchGeyserConfig, readGeyserPort, geyserConfigFile, writeGeyserConfig, FIRST_BEDROCK_PORT, LAN_PORT,
};
