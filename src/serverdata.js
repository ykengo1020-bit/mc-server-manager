// server.properties と プレイヤー一覧(ホワイトリスト/OP/BAN)の読み書き
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { fetchJson } = require('./net');
const cfgFiles = require('./configfiles');

// ---------- server.properties ----------

/** raw: 統合版サーバーは「\:」のようなエスケープを使わないので、そのまま読み書きする */
async function readProperties(dir, raw = false) {
  const out = [];
  let text = '';
  try { text = await fsp.readFile(path.join(dir, 'server.properties'), 'utf8'); } catch { return out; }
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    // server.properties は「\:」のようなエスケープを使うので戻す
    out.push([line.slice(0, i).trim(), raw ? line.slice(i + 1) : line.slice(i + 1).replace(/\\(.)/g, '$1')]);
  }
  return out;
}

function escapeValue(v) {
  return String(v).replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/=/g, '\\=').replace(/\n/g, '\\n');
}

async function writeProperties(dir, values, raw = false) {
  const escaped = {};
  for (const [k, v] of Object.entries(values)) escaped[k] = raw ? String(v).replace(/[\r\n]+/g, ' ') : escapeValue(v);
  await cfgFiles.setProperties(path.join(dir, 'server.properties'), escaped);
}

// ---------- プレイヤー ----------

const LISTS = {
  whitelist: { file: 'whitelist.json', add: 'whitelist add', remove: 'whitelist remove' },
  ops: { file: 'ops.json', add: 'op', remove: 'deop' },
  bans: { file: 'banned-players.json', add: 'ban', remove: 'pardon' },
  ipbans: { file: 'banned-ips.json', add: 'ban-ip', remove: 'pardon-ip' },
};

async function readJson(file) {
  try {
    const j = JSON.parse(await fsp.readFile(file, 'utf8'));
    return Array.isArray(j) ? j : [];
  } catch {
    return [];
  }
}

async function readPlayers(dir) {
  const props = Object.fromEntries(await readProperties(dir));
  const out = { whitelistEnabled: props['white-list'] === 'true' };
  for (const [key, def] of Object.entries(LISTS)) out[key] = await readJson(path.join(dir, def.file));
  return out;
}

const dashed = (id) => id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

/** Mojangのアカウント情報から正しい名前とUUIDを調べる */
async function lookupPlayer(name) {
  if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) throw new Error('プレイヤー名は半角英数字と「_」の16文字までです');
  try {
    const j = await fetchJson(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(name)}`);
    if (j && j.id) return { uuid: dashed(j.id), name: j.name };
  } catch { /* 見つからない */ }
  throw new Error(`「${name}」というMinecraftアカウントが見つかりませんでした`);
}

function stamp() {
  // 例: 2026-11-26 22:30:00 +0900 (Minecraftの形式)
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} ${sign}${p(Math.floor(Math.abs(off) / 60))}${p(Math.abs(off) % 60)}`;
}

/** サーバーが止まっているときに、ファイルを直接書き換える */
async function editListFile(dir, list, action, value, reason) {
  const def = LISTS[list];
  const file = path.join(dir, def.file);
  let items = await readJson(file);
  if (list === 'ipbans') {
    if (action === 'add') {
      if (!/^[0-9a-fA-F:.]+$/.test(value)) throw new Error('IPアドレスの形式が正しくありません');
      items = items.filter((i) => i.ip !== value);
      items.push({ ip: value, created: stamp(), source: 'Shardhub', expires: 'forever', reason: reason || 'BANされました' });
    } else {
      items = items.filter((i) => i.ip !== value);
    }
  } else if (action === 'add') {
    const p = await lookupPlayer(value);
    items = items.filter((i) => i.uuid !== p.uuid);
    if (list === 'whitelist') items.push(p);
    else if (list === 'ops') items.push({ ...p, level: 4, bypassesPlayerLimit: false });
    else items.push({ ...p, created: stamp(), source: 'Shardhub', expires: 'forever', reason: reason || 'BANされました' });
  } else {
    const v = value.toLowerCase();
    items = items.filter((i) => (i.name || '').toLowerCase() !== v && i.uuid !== value);
  }
  await fsp.writeFile(file, JSON.stringify(items, null, 2));
}

module.exports = { readProperties, writeProperties, readPlayers, editListFile, lookupPlayer, LISTS };
