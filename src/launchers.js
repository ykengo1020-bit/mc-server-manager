// ほかのランチャー(Modrinth App / CurseForge / GDLauncher / Prism・MultiMC / 公式ランチャー)の
// インスタンスを探して、MOD構成(ローダー・バージョン・MOD)を読み取る。
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { Zip } = require('./zip');

const APPDATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const LOCAL = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const HOME = os.homedir();

const LAUNCHERS = {
  modrinth: 'Modrinth App',
  curseforge: 'CurseForge',
  gdlauncher: 'GDLauncher',
  prism: 'Prism Launcher',
  multimc: 'MultiMC',
  official: 'Minecraft ランチャー',
  folder: 'フォルダ',
};

const readJson = async (f) => { try { return JSON.parse(await fsp.readFile(f, 'utf8')); } catch { return null; } };
const readText = async (f) => { try { return await fsp.readFile(f, 'utf8'); } catch { return null; } };
const isDir = async (d) => { try { return (await fsp.stat(d)).isDirectory(); } catch { return false; } };
const subdirs = async (d) => { try { return (await fsp.readdir(d, { withFileTypes: true })).filter((x) => x.isDirectory()).map((x) => path.join(d, x.name)); } catch { return []; } };

/** "forge-47.2.0" / "fabric-0.15.11-1.20.1" / "neoforge-21.1.77" などを読む */
function parseLoaderId(id, mc) {
  const s = String(id || '').toLowerCase();
  let m;
  if ((m = /^neoforge-(.+)$/.exec(s))) return { type: 'neoforge', loaderVersion: m[1] };
  if ((m = /^forge-(.+)$/.exec(s))) return { type: 'forge', loaderVersion: m[1].replace(new RegExp('^' + (mc || '').replace(/\./g, '\\.') + '-'), '') };
  if ((m = /^fabric-([\d.]+)(?:-.*)?$/.exec(s))) return { type: 'fabric', loaderVersion: m[1] };
  if (/^quilt/.test(s)) return { type: 'quilt' };
  return {};
}

/** 公式ランチャーの lastVersionId を読む ("fabric-loader-0.16.9-1.21.1", "1.20.1-forge-47.2.0", "neoforge-21.1.77") */
function parseVersionId(id) {
  const s = String(id || '');
  let m;
  if ((m = /^fabric-loader-([\d.]+)-(.+)$/.exec(s))) return { type: 'fabric', loaderVersion: m[1], mcVersion: m[2] };
  if ((m = /^quilt-loader-/.exec(s))) return { type: 'quilt' };
  if ((m = /^(1\.[\d.]+)-forge-?(.+)$/i.exec(s))) return { type: 'forge', mcVersion: m[1], loaderVersion: m[2] };
  if ((m = /^neoforge-(.+)$/i.exec(s))) {
    const { neoToMc } = require('./modpack');
    return { type: 'neoforge', loaderVersion: m[1], mcVersion: neoToMc(m[1]) };
  }
  if ((m = /^(1\.[\d.]+|\d{2}\.\d+(?:\.\d+)?)$/.exec(s))) return { type: null, mcVersion: m[1] };
  return {};
}

/** mods フォルダの有効なjarを数える(.disabled は数えない) */
async function modsIn(gameDir) {
  try {
    return (await fsp.readdir(path.join(gameDir, 'mods'))).filter((f) => /\.jar$/i.test(f));
  } catch { return []; }
}

/** MODのjarを数個読んで、ローダーとバージョンを推測する */
async function guessFromMods(gameDir, jars) {
  const { _inspectModJar: inspect } = require('./modpack');
  const loaders = new Map();
  const mcs = new Map();
  for (const f of jars.slice(0, 40)) {
    let zip;
    try {
      zip = new Zip(path.join(gameDir, 'mods', f));
      const r = inspect(zip);
      if (!r) continue;
      loaders.set(r.loader, (loaders.get(r.loader) || 0) + 1);
      if (r.mc) mcs.set(r.mc, (mcs.get(r.mc) || 0) + 1);
    } catch { /* */ } finally { if (zip) zip.close(); }
  }
  const top = (m) => [...m].sort((a, b) => b[1] - a[1])[0];
  return { type: (top(loaders) || [])[0] || null, mcVersion: (top(mcs) || [])[0] || null };
}

async function lastUsed(gameDir) {
  for (const f of ['mods', 'options.txt', '.']) {
    try { return (await fsp.stat(path.join(gameDir, f))).mtimeMs; } catch { /* */ }
  }
  return 0;
}

// ---------------- 各ランチャー ----------------

async function scanCurseForge() {
  const roots = [path.join(HOME, 'curseforge', 'minecraft', 'Instances'), path.join(HOME, 'Documents', 'Curse', 'Minecraft', 'Instances')];
  // 保存先を変えているときは設定ファイルに書いてある
  const cfg = await readJson(path.join(APPDATA, 'CurseForge', 'storage', 'settings.json')) || await readJson(path.join(LOCAL, 'Overwolf', 'CurseForge', 'storage', 'settings.json'));
  const custom = cfg && (cfg.minecraftRoot || (cfg.minecraftSettings && cfg.minecraftSettings.minecraftRoot));
  if (custom) roots.unshift(path.join(custom, 'Instances'));
  const out = [];
  for (const root of [...new Set(roots)]) {
    for (const dir of await subdirs(root)) {
      const j = await readJson(path.join(dir, 'minecraftinstance.json'));
      if (!j) continue;
      const mc = j.gameVersion || null;
      const l = parseLoaderId(j.baseModLoader && j.baseModLoader.name, mc);
      out.push({ launcher: 'curseforge', name: j.name || path.basename(dir), gameDir: dir, mcVersion: mc, ...l });
    }
  }
  return out;
}

async function scanModrinth() {
  const roots = [path.join(APPDATA, 'ModrinthApp'), path.join(APPDATA, 'com.modrinth.theseus')];
  const out = [];
  for (const root of roots) {
    // 新しい Modrinth App は app.db(SQLite)に情報がある
    const meta = new Map();
    try {
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(path.join(root, 'app.db'), { readOnly: true });
      for (const r of db.prepare('SELECT path, name, game_version, mod_loader, mod_loader_version FROM profiles').all()) meta.set(r.path, r);
      db.close();
    } catch { /* 古い形式か、SQLiteが使えない */ }
    for (const dir of await subdirs(path.join(root, 'profiles'))) {
      const key = path.basename(dir);
      const r = meta.get(key);
      const pj = r ? null : await readJson(path.join(dir, 'profile.json'));
      const m = pj && pj.metadata;
      const loader = String((r && r.mod_loader) || (m && m.loader) || '').toLowerCase();
      out.push({
        launcher: 'modrinth',
        name: (r && r.name) || (m && m.name) || key,
        gameDir: dir,
        mcVersion: (r && r.game_version) || (m && m.game_version) || null,
        type: ['fabric', 'forge', 'neoforge', 'quilt'].includes(loader) ? loader : null,
        loaderVersion: (r && r.mod_loader_version) || (m && m.loader_version && (m.loader_version.id || m.loader_version)) || null,
      });
    }
  }
  return out;
}

async function scanGD() {
  const out = [];
  // 新しい GDLauncher (Carbon)
  for (const dir of await subdirs(path.join(APPDATA, 'gdlauncher_carbon', 'data', 'instances'))) {
    const j = await readJson(path.join(dir, 'instance.json'));
    if (!j) continue;
    const std = j.game_configuration && j.game_configuration.version && j.game_configuration.version.Standard;
    const ml = std && (std.modloaders || [])[0];
    const type = ml && String(ml.type_ || ml.type || '').toLowerCase();
    out.push({ launcher: 'gdlauncher', name: j.name || path.basename(dir), gameDir: path.join(dir, 'instance'), mcVersion: std && std.release, type: type || null, loaderVersion: ml && ml.version });
  }
  // 前の GDLauncher
  for (const dir of await subdirs(path.join(APPDATA, 'gdlauncher_next', 'instances'))) {
    const j = await readJson(path.join(dir, 'config.json'));
    if (!j) continue;
    const l = j.loader || {};
    out.push({ launcher: 'gdlauncher', name: path.basename(dir), gameDir: dir, mcVersion: l.mcVersion, type: String(l.loaderType || '').toLowerCase() || null, loaderVersion: l.loaderVersion });
  }
  return out;
}

async function scanMMC(kind, roots) {
  const out = [];
  for (const root of roots) {
    for (const dir of await subdirs(path.join(root, 'instances'))) {
      const cfg = await readText(path.join(dir, 'instance.cfg'));
      if (cfg == null) continue;
      const name = (/^name=(.*)$/m.exec(cfg) || [])[1] || path.basename(dir);
      const pack = await readJson(path.join(dir, 'mmc-pack.json'));
      const comps = (pack && pack.components) || [];
      const ver = (uid) => (comps.find((c) => c.uid === uid) || {}).version;
      let type = null;
      let loaderVersion = null;
      for (const [uid, t] of [['net.neoforged', 'neoforge'], ['net.minecraftforge', 'forge'], ['net.fabricmc.fabric-loader', 'fabric'], ['org.quiltmc.quilt-loader', 'quilt']]) {
        if (ver(uid)) { type = t; loaderVersion = ver(uid); break; }
      }
      const gameDir = (await isDir(path.join(dir, '.minecraft'))) ? path.join(dir, '.minecraft') : path.join(dir, 'minecraft');
      out.push({ launcher: kind, name, gameDir, mcVersion: ver('net.minecraft') || null, type, loaderVersion });
    }
  }
  return out;
}

async function scanOfficial() {
  const root = path.join(APPDATA, '.minecraft');
  const j = await readJson(path.join(root, 'launcher_profiles.json'));
  if (!j || !j.profiles) return [];
  const out = [];
  for (const p of Object.values(j.profiles)) {
    const v = parseVersionId(p.lastVersionId);
    if (!v.type) continue; // MODの入っていないプロフィールは出さない
    out.push({ launcher: 'official', name: p.name || p.lastVersionId, gameDir: p.gameDir || root, ...v });
  }
  return out;
}

/** すべてのランチャーのゲームフォルダ(MODがなくても)を返す。ワールド探し用 */
async function scanGameDirs() {
  const groups = await Promise.all([
    scanModrinth(), scanCurseForge(), scanGD(),
    scanMMC('prism', [path.join(APPDATA, 'PrismLauncher')]),
    scanMMC('multimc', [path.join(APPDATA, 'MultiMC'), path.join(HOME, 'MultiMC')]),
  ].map((p) => p.catch(() => [])));
  const out = [{ launcher: 'official', launcherName: LAUNCHERS.official, name: 'Minecraft', gameDir: path.join(APPDATA, '.minecraft') }];
  const j = await readJson(path.join(APPDATA, '.minecraft', 'launcher_profiles.json'));
  for (const p of Object.values((j && j.profiles) || {})) if (p.gameDir) out.push({ launcher: 'official', launcherName: LAUNCHERS.official, name: p.name || 'Minecraft', gameDir: p.gameDir });
  for (const it of groups.flat()) out.push({ ...it, launcherName: LAUNCHERS[it.launcher] });
  const seen = new Set();
  return out.filter((x) => { const k = path.resolve(x.gameDir).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}

/** すべてのランチャーのインスタンスを探す(MODが入っているものだけ) */
async function scan() {
  const groups = await Promise.all([
    scanModrinth(), scanCurseForge(), scanGD(),
    scanMMC('prism', [path.join(APPDATA, 'PrismLauncher')]),
    scanMMC('multimc', [path.join(APPDATA, 'MultiMC'), path.join(HOME, 'MultiMC')]),
    scanOfficial(),
  ].map((p) => p.catch(() => [])));
  const seen = new Set();
  const out = [];
  for (const it of groups.flat()) {
    const key = `${path.resolve(it.gameDir)}|${it.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const jars = await modsIn(it.gameDir);
    if (!jars.length) continue;
    if (!it.type || !it.mcVersion) {
      const g = await guessFromMods(it.gameDir, jars.slice(0, 12));
      it.type = it.type || g.type;
      it.mcVersion = it.mcVersion || g.mcVersion;
    }
    out.push({ ...it, launcherName: LAUNCHERS[it.launcher], modCount: jars.length, lastUsed: await lastUsed(it.gameDir) });
  }
  return out.sort((a, b) => b.lastUsed - a.lastUsed);
}

/** 1つのインスタンス(またはゲームのフォルダ)を詳しく調べる。modpack.install にそのまま渡せる形で返す */
async function inspect(gameDir, hint = {}) {
  if (!(await isDir(gameDir))) throw new Error('フォルダが見つかりません: ' + gameDir);
  // フォルダを直接選んだとき、インスタンスのフォルダなら中の .minecraft / minecraft を使う
  for (const sub of ['.minecraft', 'minecraft', 'instance']) {
    if (!(await modsIn(gameDir)).length && (await modsIn(path.join(gameDir, sub))).length) { gameDir = path.join(gameDir, sub); break; }
  }
  const jars = await modsIn(gameDir);
  if (!jars.length) throw new Error('このフォルダには mods フォルダ(MODのjar)が見つかりませんでした');
  const info = {
    format: 'instance', dir: gameDir, file: null, prefix: '',
    name: hint.name || path.basename(gameDir.replace(/[\\/](\.?minecraft|instance)$/i, '')),
    packVersion: '', launcher: hint.launcher || 'folder', launcherName: LAUNCHERS[hint.launcher || 'folder'],
    mcVersion: hint.mcVersion || null, type: hint.type || null, loaderVersion: hint.loaderVersion || null,
    modCount: jars.length, warnings: [], unsupported: null,
  };
  if (!info.type || !info.mcVersion) {
    const g = await guessFromMods(gameDir, jars);
    if (!info.type) info.type = g.type;
    if (!info.mcVersion) info.mcVersion = g.mcVersion;
  }
  if (info.type === 'quilt') info.unsupported = 'Quilt にはまだ対応していません';
  else if (info.type && !['fabric', 'forge', 'neoforge'].includes(info.type)) info.type = null;
  if (!info.type || !info.mcVersion) info.warnings.push('MODローダーかバージョンを自動で判定できませんでした。下で選んでください');
  const extras = [];
  for (const d of ['config', 'defaultconfigs', 'kubejs', 'scripts']) if (await isDir(path.join(gameDir, d))) extras.push(d);
  info.extras = extras;
  return info;
}

module.exports = { scan, scanGameDirs, inspect, LAUNCHERS, parseVersionId, parseLoaderId };
