// 友達にMOD構成を渡す: CurseForge形式のzipを作る・同じWi-Fiにリンクで配る・Discordに送る
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const { writeZip } = require('./zipwriter');
const i18n = require('../renderer/i18n.js');

const UA = 'MCServerManager (desktop app)';
const CURSEFORGE = 'https://api.curseforge.com/v1';

/** CurseForge のファイルの指紋(murmur2, 空白文字を除いて計算する) */
function cfFingerprint(buf) {
  const b = Buffer.allocUnsafe(buf.length);
  let n = 0;
  for (let i = 0; i < buf.length; i++) {
    const x = buf[i];
    if (x !== 9 && x !== 10 && x !== 13 && x !== 32) b[n++] = x;
  }
  const m = 0x5bd1e995;
  let h = (1 ^ n) >>> 0;
  let i = 0;
  while (n - i >= 4) {
    let k = b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24);
    k = Math.imul(k, m);
    k ^= k >>> 24;
    k = Math.imul(k, m);
    h = Math.imul(h, m) ^ k;
    i += 4;
  }
  switch (n - i) {
    case 3: h ^= b[i + 2] << 16; // fallthrough
    case 2: h ^= b[i + 1] << 8; // fallthrough
    case 1: h ^= b[i]; h = Math.imul(h, m);
  }
  h ^= h >>> 13;
  h = Math.imul(h, m);
  h ^= h >>> 15;
  return h >>> 0;
}

async function collect(base, rel, out = []) {
  let list;
  try { list = await fsp.readdir(path.join(base, rel), { withFileTypes: true }); } catch { return out; }
  for (const d of list) {
    const r = path.posix.join(rel, d.name);
    if (d.isDirectory()) { if (!/^(logs|backups?)$/i.test(d.name)) await collect(base, r, out); } else if (d.isFile()) out.push(r);
  }
  return out;
}

/**
 * サーバーのMODから CurseForge 形式の zip を作る。
 * APIキーがあればCurseForgeにあるMODはダウンロード先だけを書き、ないものはファイルごと入れる。
 */
async function exportCurseforge({ e, dir, dest, name, version, includeConfig, includeClientOnly, cfKey, task }) {
  const jars = [];
  for (const sub of ['mods', ...(includeClientOnly ? ['mods-client-only'] : [])]) {
    let names = [];
    try { names = (await fsp.readdir(path.join(dir, sub))).filter((f) => /\.jar$/i.test(f)); } catch { /* */ }
    for (const f of names) jars.push({ name: f, abs: path.join(dir, sub, f) });
  }
  if (!jars.length) throw new Error('MODが入っていません');
  let matched = new Map();
  if (cfKey) {
    task('CurseForge にあるMODを調べています...');
    for (const j of jars) j.fp = cfFingerprint(await fsp.readFile(j.abs));
    try {
      const res = await fetch(`${CURSEFORGE}/fingerprints/432`, {
        method: 'POST',
        headers: { 'x-api-key': cfKey, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA },
        body: JSON.stringify({ fingerprints: jars.map((j) => j.fp) }),
      });
      if (res.ok) {
        const data = (await res.json()).data || {};
        for (const x of data.exactMatches || []) if (x.file) matched.set(x.file.fileFingerprint >>> 0, { projectID: x.id || x.file.modId, fileID: x.file.id });
      }
    } catch { /* 調べられなければ全部同梱 */ }
  }
  const files = [];
  const entries = [];
  for (const j of jars) {
    const hit = j.fp != null && matched.get(j.fp);
    if (hit) files.push({ projectID: hit.projectID, fileID: hit.fileID, required: true });
    else entries.push({ rel: `overrides/mods/${j.name}`, abs: j.abs });
  }
  if (includeConfig) {
    for (const sub of ['config', 'defaultconfigs', 'kubejs']) {
      for (const r of await collect(dir, sub)) entries.push({ rel: `overrides/${r}`, abs: path.join(dir, r) });
    }
  }
  let loader;
  const mc = e.mcVersion;
  if (e.type === 'fabric') loader = `fabric-${e.loaderVersion}`;
  else if (e.type === 'forge') loader = `forge-${String(e.loaderVersion || '').replace(new RegExp(`^${mc.replace(/\./g, '\\.')}-`), '')}`;
  else loader = `neoforge-${e.loaderVersion}`;
  const manifest = {
    minecraft: { version: mc, modLoaders: [{ id: loader, primary: true }] },
    manifestType: 'minecraftModpack', manifestVersion: 1,
    name, version, author: 'Shardhub', files, overrides: 'overrides',
  };
  entries.unshift({ rel: 'manifest.json', data: JSON.stringify(manifest, null, 2) });
  task('CurseForge 用のzipを書き出しています...');
  await writeZip(dest, entries);
  return { linked: files.length, bundled: jars.length - files.length };
}

// ---------------- 同じWi-Fiの友達にリンクで配る ----------------
let share = null;

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (/^169\.254\./.test(a.address)) continue; // 自動で付いただけのアドレス
      if (/vEthernet|VirtualBox|VMware|WSL|Hyper-V/i.test(name)) continue;
      out.push(a.address);
    }
  }
  return out.sort((a, b) => (/^192\.168\./.test(b) ? 1 : 0) - (/^192\.168\./.test(a) ? 1 : 0));
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function sharePage(s) {
  const t = (x) => (s.lang === 'en' ? i18n.tr(x) : x);
  const fileLinks = s.files.map((f) => `<a class="dl" href="files/${encodeURIComponent(f.name)}" download><b>${esc(t(f.label))}</b><span>${esc(f.name)} ・ ${(f.size / 1048576).toFixed(1)} MB</span></a>`).join('');
  return `<!DOCTYPE html><html lang="${s.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(s.title)} – ${t('MODを入れる')}</title><style>
body{margin:0;font-family:"Segoe UI","Yu Gothic UI",system-ui,sans-serif;background:#0f1218;color:#eef1f5;line-height:1.7}
main{max-width:640px;margin:0 auto;padding:40px 20px}h1{font-size:26px;margin:0 0 4px}p{color:#a9b1bd}
.dl{display:block;margin:12px 0;padding:16px 18px;border-radius:14px;background:#1a1f28;border:1px solid #2d3542;color:#eef1f5;text-decoration:none}
.dl:hover{border-color:#34d399}.dl b{display:block;font-size:17px}.dl span{font-size:13px;color:#8b93a1}
h2{font-size:17px;margin:28px 0 8px}ol{padding-left:1.3em;color:#cdd3dc}li{margin:4px 0}.tag{display:inline-block;padding:1px 8px;border-radius:6px;background:#26303d;font-size:12px;margin-right:6px}
</style></head><body><main>
<h1>${esc(s.title)}</h1><p>Minecraft ${esc(s.mc)} ・ ${esc(s.loader)} ・ ${t(`MOD ${s.mods}個。サーバーに入るには、同じMODを入れたMinecraftが必要です。`)}</p>
${fileLinks}
<h2>${t('入れ方')}</h2>
<p><span class="tag">Modrinth App</span>${t('左の「＋」→「Import from file」で .mrpack を選ぶ')}</p>
<p><span class="tag">Prism Launcher</span>${t('「インスタンスを追加」→「インポート」で .mrpack を選ぶ')}</p>
<p><span class="tag">CurseForge</span>${t('「作成」→「インポート」で CurseForge 用の .zip を選ぶ')}</p>
<p><span class="tag">GDLauncher</span>${t('「インスタンスを追加」→「インポート」で .mrpack を選ぶ')}</p>
<h2>${t('サーバーに入る')}</h2><ol><li>${t('作ったインスタンスでMinecraftを起動')}</li><li>${t('マルチプレイ →「サーバーを追加」で、教えてもらったアドレスを入れる')}</li></ol>
</main></body></html>`;
}

async function startShare({ title, mc, loader, mods, files, port = 0, lang = 'ja' }) {
  stopShare();
  const token = crypto.randomBytes(6).toString('base64url');
  const s = { token, title, mc, loader, mods, files, lang: lang === 'en' ? 'en' : 'ja', started: Date.now() };
  const server = http.createServer(async (req, res) => {
    try {
      const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (u === `/${token}` ) { res.writeHead(302, { Location: `/${token}/` }); return res.end(); }
      if (u === `/${token}/`) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(sharePage(s));
      }
      const m = u.startsWith(`/${token}/files/`) && u.slice(`/${token}/files/`.length);
      const f = m && s.files.find((x) => x.name === m);
      if (f) {
        const st = await fsp.stat(f.path);
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': st.size, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` });
        return fs.createReadStream(f.path).pipe(res);
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      const gone = 'このリンクは終わりました。もう一度リンクを作ってもらってください。';
      res.end(s.lang === 'en' ? i18n.tr(gone) : gone);
    } catch {
      res.writeHead(500); res.end();
    }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port || 0, '0.0.0.0', resolve); });
  s.server = server;
  s.port = server.address().port;
  s.timer = setTimeout(stopShare, 3 * 60 * 60 * 1000); // 3時間で自動で止める
  share = s;
  return shareInfo();
}

function stopShare() {
  if (!share) return;
  clearTimeout(share.timer);
  try { share.server.close(); } catch { /* */ }
  share = null;
}

function shareInfo() {
  if (!share) return null;
  return { title: share.title, urls: lanAddresses().map((ip) => `http://${ip}:${share.port}/${share.token}/`), until: share.started + 3 * 60 * 60 * 1000 };
}

// ---------------- Discord に送る ----------------
async function sendFilesToDiscord(url, { username, content, files }) {
  if (!/^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\//.test(url || '')) throw new Error('アプリの設定で Discord の Webhook URL を入れてください');
  const LIMIT = 10 * 1024 * 1024;
  const send = files.filter((f) => f.size <= LIMIT);
  if (!send.length) throw new Error('ファイルが大きすぎてDiscordに送れません(10MBまで)。同じWi-Fiならリンクで渡してください');
  const fd = new FormData();
  fd.append('payload_json', JSON.stringify({ username: username || 'Shardhub', content: String(content).slice(0, 1900), allowed_mentions: { parse: [] } }));
  let i = 0;
  for (const f of send) fd.append(`files[${i++}]`, new Blob([await fsp.readFile(f.path)]), f.name);
  const res = await fetch(url, { method: 'POST', body: fd, headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Discordに送れませんでした (HTTP ${res.status})`);
  return { sent: send.map((f) => f.name), skipped: files.filter((f) => f.size > LIMIT).map((f) => f.name) };
}

module.exports = { cfFingerprint, exportCurseforge, startShare, stopShare, shareInfo, sendFilesToDiscord, lanAddresses };
