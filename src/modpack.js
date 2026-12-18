// modpackのzip(Modrinthの.mrpack / CurseForgeのzip / サーバーパック)を読んでサーバーに入れる
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { Zip } = require('./zip');
const { download } = require('./net');

const UA = 'MCServerManager/0.6 (desktop app)';
const CURSEFORGE = 'https://api.curseforge.com/v1';
const MOD_TYPES = ['fabric', 'forge', 'neoforge'];
// サーバーには要らないフォルダ・ファイル(クライアント用)
const CLIENT_STUFF = /^(resourcepacks|shaderpacks|screenshots|saves|logs|crash-reports|journeymap\/data)\/|^(options\.txt|optionsof\.txt|optionsshaders\.txt|servers\.dat|usercache\.json)$/i;
// サーバーパックの中で、アプリが自分で用意するもの(入れ直すと壊れるもの)
const SERVERPACK_SKIP = /^(libraries|versions|\.fabric|runtime|jre|java)\/|^[^/]+\.(jar|bat|sh|cmd|command|ps1|exe)$|^(user_jvm_args\.txt|eula\.txt|run\.(bat|sh)|startserver.*|variables\.txt|server-setup-config\.yaml)$/i;

/** NeoForgeのバージョン → Minecraftのバージョン */
function neoToMc(v) {
  if (/^1\.\d+(\.\d+)?-/.test(v)) return v.split('-')[0]; // 1.20.1用の旧NeoForge
  const p = v.split(/[-+]/)[0].split('.');
  if (p.length >= 4) return p[2] === '0' ? `${p[0]}.${p[1]}` : `${p[0]}.${p[1]}.${p[2]}`;
  return p[1] === '0' ? `1.${p[0]}` : `1.${p[0]}.${p[1]}`;
}

function slugify(name) {
  const s = String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 32);
  return s || 'modpack';
}

/** zipの中身が1つのフォルダに入っているときは、そのフォルダを基準にする */
function findPrefix(zip) {
  const files = zip.entries.filter((e) => !e.dir).map((e) => e.name);
  for (const marker of ['modrinth.index.json', 'manifest.json']) {
    const hit = files.find((n) => n === marker || n.endsWith('/' + marker));
    if (hit && hit.split('/').length <= 2) return hit.slice(0, hit.length - marker.length);
  }
  let prefix = '';
  for (;;) {
    const tops = new Set(files.filter((n) => n.startsWith(prefix)).map((n) => n.slice(prefix.length).split('/')[0]));
    const only = [...tops][0];
    if (tops.size === 1 && files.some((n) => n.startsWith(prefix + only + '/'))) prefix += only + '/';
    else return prefix;
  }
}

function majority(votes) {
  let best = null;
  let n = 0;
  for (const [k, c] of votes) if (c > n) { best = k; n = c; }
  return best;
}

/** MODのjarから、ローダーと対応するMinecraftのバージョンを読む */
function inspectModJar(zip) {
  const fab = zip.readJson('fabric.mod.json');
  if (fab) {
    let mc = fab.depends && fab.depends.minecraft;
    if (Array.isArray(mc)) mc = mc[0];
    const m = /(\d+\.\d+(?:\.\d+)?)/.exec(String(mc || ''));
    return { loader: 'fabric', mc: m && m[1], client: fab.environment === 'client' };
  }
  if (zip.byName.has('quilt.mod.json')) return { loader: 'quilt' };
  for (const [file, loader] of [['META-INF/neoforge.mods.toml', 'neoforge'], ['META-INF/mods.toml', 'forge']]) {
    const t = zip.readText(file);
    if (t == null) continue;
    let mc = null;
    const blocks = t.split(/\[\[\s*dependencies[^\]]*\]\]/);
    for (const b of blocks) {
      if (!/modId\s*=\s*["']minecraft["']/.test(b)) continue;
      const r = /versionRange\s*=\s*["']([^"']+)["']/.exec(b);
      const m = r && /(\d+\.\d+(?:\.\d+)?)/.exec(r[1]);
      if (m) mc = m[1];
    }
    return { loader, mc, client: /clientSideOnly\s*=\s*true/.test(t) };
  }
  return null;
}

/** zipを調べて、何のmodpackか返す */
function analyze(file, { cfKey } = {}) {
  const zip = new Zip(file);
  try {
    const prefix = findPrefix(zip);
    const info = { file, prefix, name: path.basename(file).replace(/\.(zip|mrpack)$/i, ''), packVersion: '', mcVersion: null, type: null, loaderVersion: null, modCount: 0, warnings: [], unsupported: null };

    const mr = zip.readJson(prefix + 'modrinth.index.json');
    if (mr) {
      info.format = 'mrpack';
      info.name = mr.name || info.name;
      info.packVersion = mr.versionId || '';
      const d = mr.dependencies || {};
      info.mcVersion = d.minecraft || null;
      if (d['neoforge']) { info.type = 'neoforge'; info.loaderVersion = d['neoforge']; }
      else if (d['forge']) { info.type = 'forge'; info.loaderVersion = d['forge']; }
      else if (d['fabric-loader']) { info.type = 'fabric'; info.loaderVersion = d['fabric-loader']; }
      else if (d['quilt-loader']) info.unsupported = 'Quilt のmodpackにはまだ対応していません';
      const server = (mr.files || []).filter((f) => !(f.env && f.env.server === 'unsupported'));
      info.modCount = server.filter((f) => /^mods\//.test(f.path)).length;
      info.skippedClient = (mr.files || []).length - server.length;
      return info;
    }

    const cf = zip.readJson(prefix + 'manifest.json');
    if (cf && cf.minecraft) {
      info.format = 'curseforge';
      info.name = cf.name || info.name;
      info.packVersion = cf.version || '';
      info.mcVersion = cf.minecraft.version || null;
      const loaders = cf.minecraft.modLoaders || [];
      const l = (loaders.find((x) => x.primary) || loaders[0] || {}).id || '';
      const m = /^(neoforge|forge|fabric|quilt)-(.+)$/i.exec(l);
      if (m) {
        const kind = m[1].toLowerCase();
        if (kind === 'quilt') info.unsupported = 'Quilt のmodpackにはまだ対応していません';
        else { info.type = kind; info.loaderVersion = m[2]; }
      }
      info.modCount = (cf.files || []).length;
      if (info.modCount && !cfKey) info.needsKey = true;
      return info;
    }

    // サーバーパック(mods/ や config/ がそのまま入っているzip)
    info.format = 'serverpack';
    if (prefix) info.name = prefix.replace(/\/$/, '').split('/').pop().replace(/[-_ ]*server(pack)?[-_ ]*$/i, '') || info.name;
    const names = zip.entries.filter((e) => !e.dir && e.name.startsWith(prefix)).map((e) => e.name.slice(prefix.length));
    const modJars = names.filter((n) => /^mods\/[^/]+\.jar$/i.test(n));
    info.modCount = modJars.length;
    const set = (type, mc, loader) => {
      if (!info.type) info.type = type;
      if (!info.mcVersion && mc) info.mcVersion = mc;
      if (!info.loaderVersion && loader && info.type === type) info.loaderVersion = loader;
    };

    const vars = zip.readText(prefix + 'variables.txt');
    if (vars) {
      const kv = Object.fromEntries(vars.split(/\r?\n/).map((l) => /^\s*([A-Z_]+)\s*=\s*"?([^"\r\n]*)"?/.exec(l)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
      const kind = String(kv.MODLOADER || '').toLowerCase();
      if (MOD_TYPES.includes(kind)) set(kind, kv.MINECRAFT_VERSION, kv.MODLOADER_VERSION);
      else if (kind === 'quilt') info.unsupported = 'Quilt のmodpackにはまだ対応していません';
    }
    for (const n of names) {
      let m;
      if ((m = /^libraries\/net\/neoforged\/neoforge\/([^/]+)\//.exec(n))) set('neoforge', neoToMc(m[1]), m[1]);
      else if ((m = /^libraries\/net\/neoforged\/forge\/(1\.[\d.]+)-([^/]+)\//.exec(n))) set('neoforge', m[1], `${m[1]}-${m[2]}`);
      else if ((m = /^libraries\/net\/minecraftforge\/forge\/(1\.[\d.]+)-([^/]+)\//.exec(n))) set('forge', m[1], m[2]);
      else if ((m = /^neoforge-([\d.]+(?:-beta)?)-installer\.jar$/i.exec(n))) set('neoforge', neoToMc(m[1]), m[1]);
      else if ((m = /^forge-(1\.[\d.]+)-([\d.]+)(?:-[a-z]+)?\.jar$/i.exec(n))) set('forge', m[1], m[2]);
      else if ((m = /^fabric-server-mc\.([^-]+)-loader\.([^-]+)-launcher/i.exec(n))) set('fabric', m[1], m[2]);
      else if ((m = /^libraries\/net\/fabricmc\/fabric-loader\/([^/]+)\//.exec(n))) set('fabric', null, m[1]);
    }
    if (!info.type || !info.mcVersion) {
      // MODの中身から推測する
      const loaders = new Map();
      const mcs = new Map();
      for (const n of modJars.slice(0, 60)) {
        try {
          const r = inspectModJar(Zip.fromBuffer(zip.read(prefix + n)));
          if (!r) continue;
          loaders.set(r.loader, (loaders.get(r.loader) || 0) + 1);
          if (r.mc) mcs.set(r.mc, (mcs.get(r.mc) || 0) + 1);
        } catch { /* 読めないjarは飛ばす */ }
      }
      const kind = majority(loaders);
      if (kind === 'quilt' && !info.type) info.unsupported = 'Quilt のmodpackにはまだ対応していません';
      else if (kind) set(kind, majority(mcs), null);
      if (!info.type || !info.mcVersion) info.warnings.push('MODローダーかバージョンを自動で判定できませんでした。下で選んでください');
    }
    if (!info.modCount && !names.some((n) => /^(config|kubejs|defaultconfigs)\//.test(n))) {
      throw new Error('このzipはmodpackではないようです(modrinth.index.json / manifest.json / modsフォルダが見つかりません)');
    }
    return info;
  } finally {
    zip.close();
  }
}

/** 同時にいくつかずつダウンロードする */
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

function sha1File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

async function cfPost(url, key, body) {
  const res = await fetch(CURSEFORGE + url, {
    method: 'POST',
    headers: { 'x-api-key': key, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA },
    body: JSON.stringify(body),
  });
  if (res.status === 403 || res.status === 401) throw new Error('CurseForge の API キーが正しくないようです(アプリの設定で確認してください)');
  if (!res.ok) throw new Error(`CurseForge HTTP ${res.status}`);
  return (await res.json()).data || [];
}

/**
 * modpackの中身をサーバーのフォルダに入れる
 * ctx: { task(msg), cfKey }
 */
/** ほかのランチャーのインスタンス(フォルダ)から、MODと設定をコピーする */
async function installFromFolder(info, dir, task) {
  const src = info.dir;
  const jars = (await fsp.readdir(path.join(src, 'mods'))).filter((f) => /\.jar$/i.test(f));
  task(`MOD ${jars.length} 個をコピーしています...`);
  await fsp.mkdir(path.join(dir, 'mods'), { recursive: true });
  let done = 0;
  let last = 0;
  for (const f of jars) {
    await fsp.copyFile(path.join(src, 'mods', f), path.join(dir, 'mods', f));
    done++;
    if (Date.now() - last > 400 || done === jars.length) { last = Date.now(); task(`コピー: ${done} / ${jars.length}`); }
  }
  for (const d of info.extras || []) {
    task(`${d} フォルダをコピーしています...`);
    await fsp.cp(path.join(src, d), path.join(dir, d), { recursive: true, force: true, errorOnExist: false });
  }
}

async function install(info, dir, ctx) {
  const task = ctx.task || (() => {});
  if (info.format === 'instance') {
    await installFromFolder(info, dir, task);
    const clientOnly = await moveClientOnly(dir, { task, useModrinth: true });
    return { failed: [], clientOnly };
  }
  const zip = new Zip(info.file);
  const failed = [];
  try {
    const p = info.prefix;
    const progress = (label) => {
      let last = 0;
      return (done, total) => {
        const now = Date.now();
        if (now - last < 500 && done !== total) return;
        last = now;
        task(`${label}: ${done} / ${total}`);
      };
    };
    const strip = (name, folder) => (name.startsWith(p + folder + '/') ? name.slice((p + folder + '/').length) : null);

    if (info.format === 'mrpack') {
      const mr = zip.readJson(p + 'modrinth.index.json');
      const files = (mr.files || []).filter((f) => !(f.env && f.env.server === 'unsupported'));
      task(`MODなど ${files.length} 個のファイルをダウンロードします`);
      let done = 0;
      const tick = progress('ダウンロード');
      await pool(files, 6, async (f) => {
        const dest = path.resolve(dir, f.path);
        if (!dest.startsWith(path.resolve(dir) + path.sep)) return;
        let ok = false;
        for (const url of f.downloads || []) {
          try {
            await download(url, dest);
            if (f.hashes && f.hashes.sha1 && (await sha1File(dest)) !== f.hashes.sha1) throw new Error('ハッシュ不一致');
            ok = true;
            break;
          } catch { /* 次のURLを試す */ }
        }
        if (!ok) failed.push(path.basename(f.path));
        tick(++done, files.length);
      });
      task('設定ファイルなどを展開中...');
      await zip.extract(dir, (n) => {
        const rel = strip(n, 'server-overrides') ?? strip(n, 'overrides');
        return rel && !CLIENT_STUFF.test(rel) ? rel : null;
      });
      // server-overrides を overrides より優先する
      await zip.extract(dir, (n) => strip(n, 'server-overrides'));
    } else if (info.format === 'curseforge') {
      const cf = zip.readJson(p + 'manifest.json');
      const list = cf.files || [];
      if (list.length) {
        if (!ctx.cfKey) throw new Error('CurseForgeのmodpackを入れるには、アプリの設定で CurseForge の API キーを入れてください');
        task(`CurseForge から ${list.length} 個のMODの情報を取得中...`);
        const fileInfo = new Map();
        const modInfo = new Map();
        for (let i = 0; i < list.length; i += 200) {
          const ids = list.slice(i, i + 200);
          for (const f of await cfPost('/mods/files', ctx.cfKey, { fileIds: ids.map((x) => x.fileID) })) fileInfo.set(f.id, f);
          for (const m of await cfPost('/mods', ctx.cfKey, { modIds: ids.map((x) => x.projectID) })) modInfo.set(m.id, m);
        }
        const todo = [];
        for (const x of list) {
          const f = fileInfo.get(x.fileID);
          if (!f) { failed.push(`project ${x.projectID} / file ${x.fileID}`); continue; }
          const m = modInfo.get(x.projectID);
          const classId = m && m.classId;
          if (classId && classId !== 6) continue; // リソースパック・シェーダーなどはサーバーに要らない
          todo.push(f);
        }
        task(`MOD ${todo.length} 個をダウンロードします`);
        let done = 0;
        const tick = progress('ダウンロード');
        await pool(todo, 6, async (f) => {
          const dest = path.join(dir, 'mods', f.fileName);
          const urls = [f.downloadUrl, `https://edge.forgecdn.net/files/${Math.floor(f.id / 1000)}/${f.id % 1000}/${encodeURIComponent(f.fileName)}`, `https://mediafilez.forgecdn.net/files/${Math.floor(f.id / 1000)}/${f.id % 1000}/${encodeURIComponent(f.fileName)}`].filter(Boolean);
          let ok = false;
          for (const url of urls) {
            try { await download(url, dest); ok = true; break; } catch { /* 次 */ }
          }
          if (!ok) failed.push(f.fileName);
          tick(++done, todo.length);
        });
      }
      task('設定ファイルなどを展開中...');
      const ov = (cf.overrides || 'overrides').replace(/\/$/, '');
      await zip.extract(dir, (n) => {
        const rel = strip(n, ov);
        return rel && !CLIENT_STUFF.test(rel) ? rel : null;
      });
    } else {
      task('サーバーパックを展開中...');
      await zip.extract(dir, (n) => {
        if (!n.startsWith(p)) return null;
        const rel = n.slice(p.length);
        return rel && !SERVERPACK_SKIP.test(rel) && !CLIENT_STUFF.test(rel) ? rel : null;
      }, progress('展開'));
    }
  } finally {
    zip.close();
  }

  // サーバーで動かないクライアント専用MODをよける(サーバーパックは作者が選んでいるのでそのまま)
  let clientOnly = [];
  if (info.format !== 'serverpack') clientOnly = await moveClientOnly(dir, { task, useModrinth: info.format === 'curseforge' });
  return { failed, clientOnly };
}

/** クライアント専用のMODを mods-client-only フォルダに移す */
async function moveClientOnly(dir, { task, useModrinth }) {
  const modsDir = path.join(dir, 'mods');
  let files;
  try { files = (await fsp.readdir(modsDir)).filter((f) => /\.jar$/i.test(f)); } catch { return []; }
  task('クライアント専用MODがないか調べています...');
  const client = new Set();
  for (const f of files) {
    let zip;
    try {
      zip = new Zip(path.join(modsDir, f));
      const r = inspectModJar(zip);
      if (r && r.client) client.add(f);
    } catch { /* */ } finally { if (zip) zip.close(); }
  }
  if (useModrinth) {
    // CurseForgeのMODはサーバー対応の情報がないので、Modrinthに同じファイルがあれば調べる
    try {
      const hashes = new Map();
      for (const f of files) if (!client.has(f)) hashes.set(await sha1File(path.join(modsDir, f)), f);
      const res = await fetch('https://api.modrinth.com/v2/version_files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
        body: JSON.stringify({ hashes: [...hashes.keys()], algorithm: 'sha1' }),
      });
      if (res.ok) {
        const versions = await res.json();
        const byProject = new Map();
        for (const [hash, v] of Object.entries(versions)) byProject.set(v.project_id, hashes.get(hash));
        const ids = [...byProject.keys()];
        for (let i = 0; i < ids.length; i += 100) {
          const chunk = ids.slice(i, i + 100);
          const r2 = await fetch(`https://api.modrinth.com/v2/projects?ids=${encodeURIComponent(JSON.stringify(chunk))}`, { headers: { 'User-Agent': UA } });
          if (!r2.ok) continue;
          for (const proj of await r2.json()) if (proj.server_side === 'unsupported' && byProject.has(proj.id)) client.add(byProject.get(proj.id));
        }
      }
    } catch { /* 調べられなくても続ける */ }
  }
  if (!client.size) return [];
  const out = path.join(dir, 'mods-client-only');
  await fsp.mkdir(out, { recursive: true });
  for (const f of client) await fsp.rename(path.join(modsDir, f), path.join(out, f)).catch(() => {});
  return [...client];
}

module.exports = { analyze, install, slugify, neoToMc, MOD_TYPES, _inspectModJar: inspectModJar };
