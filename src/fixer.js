// 「ボタン1つで直して起動」の中身。何を直すかは diagnose.js が決めて、ここで実際に直す
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { execFile } = require('child_process');
const { Zip } = require('./zip');
const { requiredJava } = require('./java');
const sd = require('./serverdata');

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const stamp = () => new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const IGNORE_IDS = new Set(['minecraft', 'java', 'fabricloader', 'forge', 'neoforge']);

/** 版の番号をくらべる。aが新しければ正の数 */
function cmpVer(a, b) {
  const p = (s) => (String(s || '').match(/\d+/g) || []).map(Number);
  const x = p(a); const y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}

/** MOD・プラグインのjarから、名前(ID)と版を読む。壊れていれば { broken: true } */
function readJar(file) {
  let zip;
  try {
    zip = new Zip(file);
    const fab = zip.readJson('fabric.mod.json') || (() => { const q = zip.readJson('quilt.mod.json'); return q && q.quilt_loader && { id: q.quilt_loader.id, version: q.quilt_loader.version }; })();
    if (fab) return { ids: [fab.id, ...(Array.isArray(fab.provides) ? fab.provides : [])], version: fab.version };
    for (const f of ['META-INF/neoforge.mods.toml', 'META-INF/mods.toml']) {
      const t = zip.readText(f);
      if (t == null) continue;
      const own = t.split(/\[\[\s*dependencies/)[0];
      return { ids: [...own.matchAll(/^\s*modId\s*=\s*["']([^"']+)["']/gm)].map((m) => m[1]), version: (/^\s*version\s*=\s*["']([^"']+)["']/m.exec(own) || [])[1] };
    }
    for (const f of ['paper-plugin.yml', 'plugin.yml']) {
      const t = zip.readText(f);
      if (t == null) continue;
      const g = (k) => ((new RegExp(`^${k}:\\s*["']?([^"'\\r\\n#]+)`, 'm').exec(t) || [])[1] || '').trim();
      return { ids: [g('name')], version: g('version') };
    }
    return { ids: [], version: null };
  } catch {
    return { broken: true, ids: [], version: null };
  } finally {
    if (zip) zip.close();
  }
}

/** そのファイルを今つかんでいるプログラムを調べる (Windowsの Restart Manager) */
function whoLocks(file) {
  const ps = `
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Collections.Generic;
public static class RM {
  [StructLayout(LayoutKind.Sequential)] public struct UP { public int pid; public System.Runtime.InteropServices.ComTypes.FILETIME t; }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct PI { public UP p; [MarshalAs(UnmanagedType.ByValTStr,SizeConst=256)] public string app; [MarshalAs(UnmanagedType.ByValTStr,SizeConst=64)] public string svc; public int type; public uint st; public uint ts; [MarshalAs(UnmanagedType.Bool)] public bool r; }
  [DllImport("rstrtmgr.dll",CharSet=CharSet.Unicode)] static extern int RmStartSession(out uint h,int f,string k);
  [DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint h);
  [DllImport("rstrtmgr.dll",CharSet=CharSet.Unicode)] static extern int RmRegisterResources(uint h,uint n,string[] f,uint a,IntPtr b,uint c,string[] d);
  [DllImport("rstrtmgr.dll")] static extern int RmGetList(uint h,out uint need,ref uint n,[In,Out] PI[] a,ref uint why);
  public static List<int> Who(string f){ uint h; var o=new List<int>(); if(RmStartSession(out h,0,Guid.NewGuid().ToString("N"))!=0) return o;
    try{ if(RmRegisterResources(h,1,new[]{f},0,IntPtr.Zero,0,null)!=0) return o; uint need=0,n=16,why=0; var a=new PI[16]; if(RmGetList(h,out need,ref n,a,ref why)==0) for(int i=0;i<n;i++) o.Add(a[i].p.pid); } finally{ RmEndSession(h);} return o; }
}
'@
[RM]::Who($env:MCSM_LOCK_FILE) | ForEach-Object { $p=Get-Process -Id $_ -ErrorAction SilentlyContinue; if($p){ "$($p.Id)|$($p.ProcessName)" } }`;
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve([]);
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 30000, env: { ...process.env, MCSM_LOCK_FILE: file } },
      (err, out) => resolve(err ? [] : String(out).split(/\r?\n/).filter((l) => /^\d+\|/.test(l)).map((l) => { const [pid, name] = l.split('|'); return { pid: Number(pid), name }; })));
  });
}

class Fixer {
  constructor(manager, extras) {
    this.m = manager;
    this.ex = extras;
  }

  /** 画面からは「どのサーバーの、どの問題か」だけを受け取る。直す中身は保存してある物を使う */
  async fix(id, problemId) {
    const e = this.m.entry(id);
    if (!e) throw new Error('サーバーが見つかりません');
    const list = [...((e.lastProblems && e.lastProblems.problems) || []), ...(this.m.live.get(id) || [])];
    const p = list.find((x) => x.id === problemId);
    if (!p || !p.action || p.action.type !== 'fix') throw new Error('この問題は、もう直っているか、自動では直せません');
    const a = p.action;
    const run = this['_' + a.kind];
    if (typeof run !== 'function' || !/^[a-zA-Z]+$/.test(a.kind)) throw new Error('この問題は自動では直せません');
    const stopFirst = a.live && a.kind !== 'allow';
    if (stopFirst && this.m.procs.has(id)) { this._task('サーバーを止めています...'); await this.m.stop(id); }
    const msg = await run.call(this, e, this.m.dirOf(id), a);
    if (msg) { this.m._log(id, '[manager] 🔧 ' + msg); this._task('🔧 ' + msg); }
    this.m.clearLive(id, problemId);
    if (e.lastProblems && !a.live) delete e.lastProblems;
    this.m._save();
    if (a.kind !== 'allow') await this.m.startWithProxy(id);
    return msg || '';
  }

  _task(t) { this.m._task(t); }

  // ---------- 設定 ----------

  _start() { return ''; }
  async _java(e, dir, a) { await this.m.updateServer(e.id, { java: a.version }); return `Java ${a.version} にしました`; }
  async _memory(e, dir, a) { await this.m.updateServer(e.id, { memory: a.memory, ...(a.minMemory ? { minMemory: a.minMemory } : {}) }); return `最大メモリを ${a.memory} MB にしました`; }
  async _port(e, dir, a) { await this.m.setPort(e.id, a.port); return `ポートを ${a.port} に変えました`; }
  async _clearIp(e, dir) { await sd.writeProperties(dir, { 'server-ip': '' }, e.type === 'bedrock'); return 'server-ip を空にしました'; }

  async _clearArgs(e) {
    const st = this.m.settings();
    if (e.javaArgs) {
      e.javaArgs = undefined;
      delete e.aikarPrevMin;
      return 'このサーバーの、Javaの追加設定を消しました';
    }
    if (st.javaArgs) this.m.setSettings({ javaArgs: '' });
    return 'アプリ全体の、Javaの追加設定を消しました';
  }

  async _light(e, dir) {
    const now = Object.fromEntries(await sd.readProperties(dir, e.type === 'bedrock').catch(() => []));
    const low = (k, to, min) => Math.max(min, Math.min(to, (Number(now[k]) || to + 2) - 2));
    const view = low('view-distance', 8, 4);
    const v = { 'view-distance': String(view) };
    if (e.type === 'bedrock') v['tick-distance'] = '4';
    else v['simulation-distance'] = String(Math.min(view, low('simulation-distance', 6, 3)));
    await sd.writeProperties(dir, v, e.type === 'bedrock');
    return `見える広さを ${view} に下げて、軽くしました`;
  }

  async _allow(e, dir, a) {
    // スマホの人(Floodgate)は名前の前に「.」が付き、専用のコマンドで足す
    if (a.player.startsWith('.') && this.m.statusOf(e.id) === 'running') this.m.command(e.id, `fwhitelist add ${a.player.slice(1)}`);
    else await this.m.editPlayer(e.id, 'whitelist', 'add', a.player);
    return `「${a.player}」を許可しました。もう一度入ってもらってください`;
  }

  /** ちがうバージョンの人も入れるようにする (ViaVersion = 新しい人、ViaBackwards = 古い人) */
  async _via(e) {
    const ad = this.m.addons(e.id);
    for (const slug of ['viaversion', 'viabackwards']) await ad.install({ source: 'modrinth', id: slug }, (t) => this._task(t));
    return 'ViaVersion と ViaBackwards を入れました';
  }

  // ---------- MOD・プラグイン ----------

  _jars(e, dir) {
    const folder = this.m.addons(e.id).folder;
    let files = [];
    try { files = fs.readdirSync(folder).filter((f) => /\.jar$/i.test(f)); } catch { /* ない */ }
    return files.map((file) => ({ file, full: path.join(folder, file), ...readJar(path.join(folder, file)) }));
  }

  _find(jars, id) { return jars.find((j) => j.ids.some((x) => norm(x) === norm(id))) || jars.find((j) => norm(id).length > 3 && norm(j.file).startsWith(norm(id))); }

  async _off(e, files) {
    const ad = this.m.addons(e.id);
    for (const f of files) await ad.setEnabled(path.basename(f), false);
    return files;
  }

  /** 合う版に入れかえる。なければオフにする。返り値: { up: [], off: [] } */
  async _swapFiles(e, files) {
    const ad = this.m.addons(e.id);
    this._task('合う版を探しています...');
    const ups = await ad.checkUpdates().catch(() => ({}));
    const up = []; const off = [];
    for (const f of files) {
      if (ups[f]) {
        try { await ad.update(f, (t) => this._task(t)); up.push(f); continue; } catch { /* オフにする */ }
      }
      await this._off(e, [f]);
      off.push(f);
    }
    if (up.length) await ad.fixDependencies((t) => this._task(t)).catch(() => []);
    return { up, off };
  }

  _said({ up, off }) { return [up.length ? `${up.join('、')} を合う版に入れかえました` : '', off.length ? `${off.join('、')} をオフにしました` : ''].filter(Boolean).join('。'); }

  async _swapMods(e, dir, a) {
    const jars = this._jars(e, dir);
    const hit = (ids) => [...new Set((ids || []).filter((i) => !IGNORE_IDS.has(i)).map((i) => this._find(jars, i)).filter(Boolean).map((j) => j.file))];
    const files = hit(a.mods);
    if (a.orOff) {
      // 前提の版が合わない時: 前提を新しくできなければ、必要としている側をオフにする
      const ad = this.m.addons(e.id);
      const ups = await ad.checkUpdates().catch(() => ({}));
      const can = files.filter((f) => ups[f]);
      if (can.length) return this._said(await this._swapFiles(e, can));
      const need = hit(a.orOff);
      if (!need.length) throw new Error('原因のMODのファイルが見つかりませんでした。MODタブで確認してください');
      return this._said(await this._swapFiles(e, need));
    }
    if (!files.length) throw new Error('原因のMODのファイルが見つかりませんでした。MODタブで確認してください');
    return this._said(await this._swapFiles(e, files));
  }

  async _swapPlugin(e, dir, a) {
    const ad = this.m.addons(e.id);
    const files = a.files.map((f) => path.basename(f)).filter((f) => fs.existsSync(path.join(ad.folder, f)));
    if (!files.length) throw new Error('そのプラグインが見つかりませんでした');
    this._task('足りない前提を調べています...');
    const added = await ad.fixDependencies((t) => this._task(t)).catch(() => []);
    if (added.length) return `足りなかった前提を ${added.length} 個入れました`;
    return this._said(await this._swapFiles(e, files));
  }

  async _offClient(e, dir, a) {
    const jars = this._jars(e, dir);
    const files = [...a.files.filter((f) => jars.some((j) => j.file === f)), ...a.mods.filter((i) => !IGNORE_IDS.has(i)).map((i) => this._find(jars, i)).filter(Boolean).map((j) => j.file)];
    // ほかにもサーバーで動かない物があれば、まとめてオフにする
    const { _inspectModJar } = require('./modpack');
    for (const j of jars) {
      let z;
      try { z = new Zip(j.full); const r = _inspectModJar(z); if (r && r.client) files.push(j.file); } catch { /* 壊れている */ } finally { if (z) z.close(); }
    }
    const all = [...new Set(files)];
    if (!all.length) throw new Error('原因のMODを見つけられませんでした。MODタブで、ミニマップ・シェーダー・見た目系のMODをオフにしてみてください');
    await this._off(e, all);
    return `${all.join('、')} をオフにしました`;
  }

  async _dedupe(e, dir) {
    const groups = new Map();
    for (const j of this._jars(e, dir)) { const k = norm(j.ids[0]); if (k) groups.set(k, [...(groups.get(k) || []), j]); }
    const old = [];
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      g.sort((a, b) => cmpVer(b.version, a.version) || fs.statSync(b.full).mtimeMs - fs.statSync(a.full).mtimeMs);
      old.push(...g.slice(1).map((j) => j.file));
    }
    if (!old.length) throw new Error('同じMODが見つかりませんでした。MODタブで確認してください');
    await this._off(e, old);
    return `${old.join('、')} をオフにしました`;
  }

  async _deps(e, dir, a) {
    const ad = this.m.addons(e.id);
    this._task('足りない物を探しています...');
    await ad.fixDependencies((t) => this._task(t)).catch(() => []);
    // ほかの足りない物も、まとめて入れる
    const all = ((e.lastProblems && e.lastProblems.problems) || []).filter((p) => p.action && p.action.kind === 'deps').map((p) => ({ id: p.action.mods[0], name: p.action.names[0] }));
    if (!all.length) a.mods.forEach((id, i) => all.push({ id, name: a.names[i] }));
    const miss = [];
    for (const d of all) {
      if (this._find(this._jars(e, dir), d.id)) continue;
      const hit = await this._search(ad, d);
      if (!hit) { miss.push(d.name); continue; }
      try { await ad.install({ source: 'modrinth', id: hit }, (t) => this._task(t)); } catch { miss.push(d.name); }
    }
    if (miss.length) throw new Error(`「${miss.join('」「')}」は自動で見つけられませんでした。「探す」のボタンから入れてください`);
    return `足りなかった物を入れました: ${all.map((d) => d.name).join('、')}`;
  }

  /** IDか名前がぴったり同じ物だけを選ぶ(ちがうMODを入れないため) */
  async _search(ad, d) {
    for (const q of [...new Set([d.id, d.name])]) {
      const r = await ad.search({ query: q }).catch(() => null);
      const h = r && r.hits.find((x) => [d.id, d.name].some((n) => norm(n) === norm(x.slug) || norm(n) === norm(x.title)));
      if (h) return h.id;
    }
    return null;
  }

  // ---------- ファイル ----------

  async _repair(e, dir) {
    const done = [];
    let bad = [];
    try { bad = this._jars(e, dir).filter((j) => j.broken); } catch { /* MODを使わない種類 */ }
    if (bad.length) {
      const ad = this.m.addons(e.id);
      const meta = await ad._meta();
      for (const j of bad) {
        const k = meta[j.file];
        await fsp.rename(j.full, `${j.full}.broken-${stamp()}`);
        if (k) { try { await ad.install({ source: k.source, id: k.projectId }, (t) => this._task(t)); done.push(`${j.file} を入れ直しました`); continue; } catch { /* よけたままにする */ } }
        done.push(`壊れていた ${j.file} をよけました`);
      }
    }
    const jar = path.join(dir, e.jar || 'server.jar');
    const jarBad = !e.launchArgs && e.type !== 'bedrock' && (!fs.existsSync(jar) || readJar(jar).broken);
    if (jarBad || !done.length) {
      if (['paper', 'vanilla'].includes(e.type)) await this.m._repairJar(e);
      else if (e.type === 'fabric') { await this.m._repairJar(e); await this.ex.applyUpdate(e.id); }
      else if (['forge', 'neoforge', 'bedrock'].includes(e.type)) await this.ex.applyUpdate(e.id);
      else if (e.type === 'spigot') await this.m._setupSpigot(e, dir);
      done.push('サーバー本体を入れ直しました');
    }
    return done.join('。');
  }

  async _resetConfig(e, dir, a) {
    const want = path.basename(String(a.file).replace(/\\/g, '/')).toLowerCase();
    const found = [];
    const walk = async (d, depth) => {
      for (const x of await fsp.readdir(d, { withFileTypes: true }).catch(() => [])) {
        const f = path.join(d, x.name);
        if (x.isDirectory() && depth < 4) await walk(f, depth + 1);
        else if (x.isFile() && x.name.toLowerCase() === want) found.push(f);
      }
    };
    const worlds = await this.ex._worldFolders(e.id).catch(() => []);
    for (const d of ['config', 'plugins', ...worlds.map((w) => path.join(w, 'serverconfig'))]) await walk(path.join(dir, d), 0);
    if (!found.length) throw new Error(`「${want}」が見つかりませんでした`);
    for (const f of found) await fsp.rename(f, `${f}.broken-${stamp()}`);
    return `「${want}」をよけました。起動すると新しく作られます`;
  }

  async _offDatapacks(e, dir) {
    let n = 0;
    for (const w of await this.ex._worldFolders(e.id)) {
      const from = path.join(dir, w, 'datapacks');
      // 「bukkit」はサーバーが自分で作る物なので残す
      const list = (await fsp.readdir(from).catch(() => [])).filter((f) => f !== 'bukkit');
      if (!list.length) continue;
      const to = path.join(dir, w, `datapacks-off-${stamp()}`);
      await fsp.mkdir(to, { recursive: true });
      for (const f of list) { await fsp.rename(path.join(from, f), path.join(to, f)); n++; }
    }
    if (!n) throw new Error('データパックが見つかりませんでした');
    return `データパックを ${n} 個よけました`;
  }

  // ---------- ワールド ----------

  async _restore(e) {
    const list = (await this.ex.listBackups(e.id)).filter((b) => !/before-restore/.test(b.file)).sort((a, b) => b.time - a.time);
    if (!list.length) throw new Error('バックアップがありません');
    await this.ex.restore(e.id, list[0].file);
    return `バックアップ「${list[0].file}」から戻しました`;
  }

  async _matchWorld(e, dir) {
    const { readLevel } = require('./worlds');
    const w = (await this.ex._worldFolders(e.id))[0];
    const lv = w && (await readLevel(path.join(dir, w)).catch(() => null));
    const v = lv && lv.version;
    if (!v || !/^\d+\.\d+(\.\d+)?$/.test(v)) throw new Error(`ワールドのバージョンが分からないか、正式な版ではありません${v ? ` (${v})` : ''}`);
    if (cmpVer(v, e.mcVersion) <= 0) throw new Error(`ワールドは ${v} でした。サーバー(${e.mcVersion})のほうが新しいか同じなので、別の原因です`);
    await this.ex.backup(e.id, { reason: 'auto' });
    const old = { mcVersion: e.mcVersion, java: e.java, build: e.build, jarSha1: e.jarSha1 };
    try {
      e.mcVersion = v;
      e.java = requiredJava(v);
      if (e.type === 'paper') await this.m._setupPaper(e, dir);
      else await this.m._setupVanilla(e, dir);
    } catch (err) {
      Object.assign(e, old);
      throw err;
    }
    return `サーバーを ${v} に上げました`;
  }

  async _unlock(e, dir) {
    const mine = new Set([process.pid, ...[...this.m.procs.values()].map((p) => p.pid)]);
    const killed = [];
    for (const w of await this.ex._worldFolders(e.id)) {
      for (const p of await whoLocks(path.join(dir, w, 'session.lock'))) {
        if (mine.has(p.pid) || killed.includes(p.pid)) continue;
        // サーバーの残りだけを止める。ほかのソフトは止めない
        if (!/^(java|bedrock_server)$/i.test(p.name)) throw new Error(`「${p.name}」がこのワールドを使っています。先にそちらを閉じてください`);
        try { process.kill(p.pid); killed.push(p.pid); } catch { /* もう終わっている */ }
      }
    }
    await new Promise((r) => setTimeout(r, killed.length ? 2500 : 500));
    return killed.length ? `残っていたサーバーを ${killed.length} 個止めました` : '残っている物はありませんでした。もう一度起動します';
  }
}

module.exports = { Fixer, whoLocks, readJar, cmpVer };
