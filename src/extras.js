// バックアップ・スケジュール・動作状況・ファイル・アップデート・複製・Discord・playit
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const providers = require('./providers');
const { download, fetchJson } = require('./net');
const { ensureJava } = require('./java');
const { collect, writeZip } = require('./zipwriter');
const { Zip } = require('./zip');
const sd = require('./serverdata');
const cfgFiles = require('./configfiles');

const PROXY_ID = 'proxy';
const UA = 'MCServerManager (desktop app)';
// バックアップに入れないもの(「サーバー全体」のとき)
const bedrock = require('./bedrock');
const FULL_SKIP = /^(libraries|versions|cache|logs|crash-reports|\.fabric|bundler|debug)(\/|$)|(^|\/)session\.lock$|\.(part|tmp)$/i;
// ファイル管理で中身を開けるもの
const TEXT_EXT = /\.(txt|json|json5|jsonc|ya?ml|toml|properties|cfg|conf|ini|log|md|mcmeta|sk|js|ts|zs|snbt|csv|xml|html|css|sh|bat|cmd|ps1|lang)$/i;
const pad2 = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) => `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
const DAY = ['日', '月', '火', '水', '木', '金', '土'];

class Extras {
  constructor(manager) {
    this.m = manager;
    this.players = new Map(); // id -> Set(名前)
    this.stats = new Map(); // id -> [{t, cpu, mem}]
    this.lastCpu = new Map(); // pid -> {cpuSec, t}
    this.statsWanted = 0;
    this.backingUp = new Set();
    this.discordQueue = [];
    this.joinTold = new Map();
    this.discordBusy = false;
    this.schedRan = new Set();

    manager.on('log', (id, line) => this._onLog(id, line));
    manager.on('status', (id, st) => this._onStatus(id, st));
    manager.on('exit', (id, info) => this._onExit(id, info));
    this.schedTimer = setInterval(() => this._tickSchedules().catch(() => {}), 20 * 1000);
    this.statsTimer = setInterval(() => this._sampleStats().catch(() => {}), 4000);
  }

  get cfg() { return this.m.cfg; }
  label(e) { return e.id === PROXY_ID ? (global.mcsmTr || String)('プロキシ') : e.displayName || e.name; }
  _need(id) {
    const e = this.m.entry(id);
    if (!e) throw new Error('サーバーが見つかりません');
    return e;
  }

  // ======================= ログから分かること =======================

  _onLog(id, line) {
    if (id === PROXY_ID) return;
    let m;
    const srv = this.m.entry(id);
    if (srv && srv.type === 'bedrock') {
      const p = bedrock.parsePlayer(line);
      if (!p) return;
      const set = this.players.get(id) || new Set();
      const changed = p.joined ? !set.has(p.name) && set.add(p.name) : set.delete(p.name);
      if (!changed) return;
      this.players.set(id, set);
      this.m.emit('players', id);
      this._discord(p.joined ? 'join' : 'leave', { player: p.name, server: this.label(srv) });
      return;
    }
    // 新しいMinecraftは前に「System chat: 」が付く。[ ] の中のアドレスは、IPv6だと [/[2001:...]:0] の形になる
    if ((m = /\]: (?:System chat: )?([A-Za-z0-9_.]{2,16}) joined the game/.exec(line)) || (m = /\]: ([A-Za-z0-9_.]{2,16})(?:\[\S*\])? logged in with entity id/.exec(line))) {
      const set = this.players.get(id) || new Set();
      if (!set.has(m[1])) {
        set.add(m[1]);
        this.players.set(id, set);
        this.m.emit('players', id);
      }
      // 通知は「入った」1回だけ(「logged in」の行と「joined the game」の行のどちらが来ても1回)
      const told = this.joinTold.get(id) || new Set();
      if (!told.has(m[1])) {
        told.add(m[1]);
        this.joinTold.set(id, told);
        this._discord('join', { player: m[1], server: this.label(this._need(id)) });
      }
    } else if ((m = Extras.parseChat(line, this.players.get(id)))) {
      // ゲーム内のチャット
      const msg = m[2].replace(/[\u0000-\u001f\u007f]/g, '').replace(/§[0-9a-fk-or]/gi, '').replace(/&[0-9a-fk-or]/gi, '').trim();
      if (msg) this._discord('chat', { player: m[1], message: msg.slice(0, 1500), server: this.label(this._need(id)) });
    } else if ((m = /\]: (?:System chat: )?([A-Za-z0-9_.]{2,16}) (left the game|lost connection)/.exec(line))) {
      const set = this.players.get(id);
      const told = this.joinTold.get(id);
      if (told) told.delete(m[1]);
      if (set && set.delete(m[1])) {
        this.m.emit('players', id);
        this._discord('leave', { player: m[1], server: this.label(this._need(id)) });
      }
    }
  }

  _onStatus(id, st) {
    const e = this.m.entry(id);
    if (!e) return;
    if (st === 'running') {
      this._discord('start', { server: this.label(e) });
      e._startedAt = Date.now();
    }
    if (st === 'stopped') {
      this.players.delete(id);
      this.joinTold.delete(id);
      this.stats.delete(id);
      delete e._startedAt;
    }
  }

  _onExit(id, info) {
    const e = this.m.entry(id);
    if (!e || (this.m.firstRunIds && this.m.firstRunIds.has(id))) return;
    if (info.requested) this._discord('stop', { server: this.label(e) });
    else if (info.everRunning) this._discord('crash', { server: this.label(e), code: info.code });
  }

  onlinePlayers(id) {
    return [...(this.players.get(id) || [])];
  }

  // ======================= 動作状況 =======================

  /** 画面が動作状況を見ている間だけ計測する */
  getStats() {
    this.statsWanted = Date.now();
    const out = {};
    for (const [id, arr] of this.stats) out[id] = arr;
    const players = {};
    for (const [id, set] of this.players) players[id] = [...set];
    const uptime = {};
    for (const e of [this.cfg.proxy, ...this.cfg.servers]) if (e && e._startedAt) uptime[e.id] = Date.now() - e._startedAt;
    return { stats: out, players, uptime, cores: os.cpus().length, totalMemMB: Math.floor(os.totalmem() / 1048576) };
  }

  async _sampleStats() {
    if (Date.now() - this.statsWanted > 15000) return;
    const pids = new Map();
    for (const [id, proc] of this.m.procs) if (proc && proc.pid) pids.set(proc.pid, id);
    if (!pids.size) return;
    const rows = await this._readProcs([...pids.keys()]);
    const now = Date.now();
    const cores = os.cpus().length || 1;
    for (const r of rows) {
      const id = pids.get(r.pid);
      if (!id) continue;
      let cpu = r.cpuPct;
      if (cpu == null && r.cpuSec != null) {
        const prev = this.lastCpu.get(r.pid);
        this.lastCpu.set(r.pid, { cpuSec: r.cpuSec, t: now });
        cpu = prev ? Math.max(0, ((r.cpuSec - prev.cpuSec) / ((now - prev.t) / 1000)) * 100 / cores) : null;
      }
      if (cpu == null) continue;
      const arr = this.stats.get(id) || [];
      arr.push({ t: now, cpu: Math.round(cpu * 10) / 10, mem: Math.round(r.memMB) });
      if (arr.length > 90) arr.splice(0, arr.length - 90);
      this.stats.set(id, arr);
    }
  }

  _readProcs(pids) {
    return new Promise((resolve) => {
      if (process.platform === 'win32') {
        const script = `Get-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id),$($_.CPU),$($_.WorkingSet64)" }`;
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 8000 }, (err, out) => {
          if (err) return resolve([]);
          resolve(String(out).trim().split(/\r?\n/).map((l) => l.split(',')).filter((p) => p.length === 3)
            .map(([pid, cpu, ws]) => ({ pid: Number(pid), cpuSec: Number(cpu), memMB: Number(ws) / 1048576 })));
        });
      } else {
        execFile('ps', ['-o', 'pid=,%cpu=,rss=', '-p', pids.join(',')], { timeout: 5000 }, (err, out) => {
          if (err) return resolve([]);
          const cores = os.cpus().length || 1;
          resolve(String(out).trim().split(/\n/).map((l) => l.trim().split(/\s+/)).filter((p) => p.length === 3)
            .map(([pid, cpu, rss]) => ({ pid: Number(pid), cpuPct: Number(cpu) / cores, memMB: Number(rss) / 1024 })));
        });
      }
    });
  }

  // ======================= バックアップ =======================

  backupDir(id) {
    return path.join(this.m.baseDir, 'backups', id);
  }

  async _worldFolders(id) {
    const dir = this.m.dirOf(id);
    if (this._need(id).type === 'bedrock') return fs.existsSync(path.join(dir, 'worlds')) ? ['worlds'] : [];
    const props = Object.fromEntries(await sd.readProperties(dir).catch(() => []));
    const level = props['level-name'] || 'world';
    const out = [];
    for (const f of [level, `${level}_nether`, `${level}_the_end`]) {
      if (fs.existsSync(path.join(dir, f))) out.push(f);
    }
    return out;
  }

  async listBackups(id) {
    this._need(id);
    const dir = this.backupDir(id);
    let files = [];
    try { files = (await fsp.readdir(dir)).filter((f) => f.endsWith('.zip')); } catch { return []; }
    const out = [];
    for (const f of files) {
      const st = await fsp.stat(path.join(dir, f)).catch(() => null);
      if (!st) continue;
      const m = /_(world|full)(?:_(auto|manual|before-restore))?\.zip$/.exec(f);
      out.push({ file: f, size: st.size, time: st.mtimeMs, kind: m ? m[1] : 'world', reason: (m && m[2]) || 'manual' });
    }
    return out.sort((a, b) => b.time - a.time);
  }

  /** 動いていたら保存を止めてから(壊れないように)zipにする */
  async backup(id, { kind = 'world', reason = 'manual', silent = false } = {}) {
    const e = this._need(id);
    if (id === PROXY_ID) throw new Error('プロキシはバックアップできません');
    if (this.backingUp.has(id)) throw new Error('このサーバーはバックアップ中です');
    this.backingUp.add(id);
    const log = (msg) => this.m._log(id, '[manager] ' + msg);
    const running = this.m.procs.has(id) && this.m.statusOf(id) === 'running';
    const dir = this.m.dirOf(id);
    let staged = null;
    try {
      let rels;
      if (kind === 'full') rels = (await fsp.readdir(dir)).filter((n) => !FULL_SKIP.test(n));
      else {
        rels = await this._worldFolders(id);
        if (!rels.length) throw new Error('ワールドがまだありません(一度起動するとできます)');
      }
      if (running && e.type === 'bedrock') {
        staged = path.join(this.backupDir(id), '.tmp');
        await this._stageBedrockWorld(id, dir, staged);
      } else if (running) {
        this.m.command(id, 'save-off');
        const saved = this._waitLog(id, /Saved the game|All dimensions are saved|ThreadedAnvilChunkStorage.*saved|Saving the game|save complete/i, 30000);
        this.m.command(id, 'save-all flush');
        await saved;
        await new Promise((r) => setTimeout(r, 1500));
      }
      log(`バックアップを作っています (${kind === 'full' ? 'サーバー全体' : 'ワールド'})...`);
      const skip = (rel) => /(^|\/)session\.lock$/.test(rel) || (kind === 'full' && FULL_SKIP.test(rel));
      const files = staged
        ? [...await collect(dir, rels.filter((r) => r !== 'worlds'), skip), ...await collect(staged, ['worlds'], () => false)]
        : await collect(dir, rels, skip);
      const name = `${id}_${stamp()}_${kind}_${reason}.zip`;
      let last = 0;
      const r = await writeZip(path.join(this.backupDir(id), name), files, (d, t) => {
        if (Date.now() - last > 2000) { last = Date.now(); if (!silent) this.m._task(`バックアップ中: ${d} / ${t}`); }
      });
      log(`バックアップを作りました: ${name} (${(r.bytes / 1048576).toFixed(1)} MB)`);
      await this._prune(id);
      this._discord('backup', { server: this.label(e), size: (r.bytes / 1048576).toFixed(1) + ' MB' });
      return name;
    } finally {
      if (running && this.m.procs.has(id)) { try { this.m.command(id, e.type === 'bedrock' ? 'save resume' : 'save-on'); } catch { /* */ } }
      if (staged) await fsp.rm(staged, { recursive: true, force: true }).catch(() => {});
      this.backingUp.delete(id);
    }
  }

  /**
   * 動いている統合版サーバーのワールドを、公式の手順で安全に写す。
   * save hold → save query が出すファイルの一覧と長さのぶんだけコピーする(そのあと save resume)
   */
  async _stageBedrockWorld(id, dir, staged) {
    await fsp.rm(staged, { recursive: true, force: true });
    let ready = false;
    let list = null;
    const on = (lid, line) => {
      if (lid !== id || list) return;
      if (ready) list = line;
      else if (/Files are now ready to be copied/.test(line)) ready = true;
    };
    this.m.on('log', on);
    try {
      this.m.command(id, 'save hold');
      for (let i = 0; i < 30 && !list; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        if (!ready) this.m.command(id, 'save query');
      }
    } finally {
      this.m.off('log', on);
    }
    const files = (list || '').split(', ').map((s) => /^(.+):(\d+)$/.exec(s.trim())).filter(Boolean);
    if (!files.length) throw new Error('ワールドの保存が終わらなかったので、バックアップできませんでした。サーバーを止めてからもう一度試してください');
    const from = path.join(dir, 'worlds');
    const to = path.join(staged, 'worlds');
    for (const [, rel, size] of files) {
      const dest = path.resolve(to, rel);
      if (!dest.startsWith(to + path.sep)) continue;
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.copyFile(path.join(from, rel), dest);
      await fsp.truncate(dest, Number(size));
    }
  }

  _waitLog(id, re, timeout) {
    return new Promise((resolve) => {
      const on = (lid, line) => { if (lid === id && re.test(line)) done(); };
      const timer = setTimeout(() => done(), timeout);
      const done = () => { clearTimeout(timer); this.m.off('log', on); resolve(); };
      this.m.on('log', on);
    });
  }

  async _prune(id) {
    const keep = Math.max(1, Number(this.m.settings().backupKeep) || 10);
    const list = (await this.listBackups(id)).filter((b) => b.reason !== 'before-restore');
    for (const b of list.slice(keep)) await fsp.rm(path.join(this.backupDir(id), b.file), { force: true });
  }

  async deleteBackup(id, file) {
    this._need(id);
    if (!/^[^/\\]+\.zip$/.test(file)) throw new Error('ファイル名が正しくありません');
    await fsp.rm(path.join(this.backupDir(id), file), { force: true });
  }

  /** バックアップから戻す。今のワールドも念のためバックアップしてから入れ替える */
  async restore(id, file) {
    const e = this._need(id);
    if (!/^[^/\\]+\.zip$/.test(file)) throw new Error('ファイル名が正しくありません');
    const zipPath = path.join(this.backupDir(id), file);
    if (!fs.existsSync(zipPath)) throw new Error('バックアップが見つかりません');
    if (this.m.procs.has(id)) { this.m._task('サーバーを止めています...'); await this.m.stop(id); }
    const dir = this.m.dirOf(id);
    const zip = new Zip(zipPath);
    try {
      const tops = [...new Set(zip.entries.map((x) => x.name.split('/')[0]).filter(Boolean))];
      const current = tops.filter((t) => fs.existsSync(path.join(dir, t)));
      if (current.length) {
        this.m._task('今の状態を念のためバックアップしています...');
        const files = await collect(dir, current, (rel) => /(^|\/)session\.lock$/.test(rel));
        await writeZip(path.join(this.backupDir(id), `${id}_${stamp()}_${/_full_/.test(file) ? 'full' : 'world'}_before-restore.zip`), files);
        for (const t of current) {
          const st = await fsp.stat(path.join(dir, t));
          // ワールドのフォルダは丸ごと入れ替える。ファイルは上書き
          if (st.isDirectory()) await fsp.rm(path.join(dir, t), { recursive: true, force: true });
        }
      }
      this.m._task('バックアップから戻しています...');
      let last = 0;
      await zip.extract(dir, (n) => n, (d, t) => { if (Date.now() - last > 1500) { last = Date.now(); this.m._task(`展開: ${d} / ${t}`); } });
    } finally {
      zip.close();
    }
    this.m._log(id, `[manager] バックアップ「${file}」から戻しました`);
    this.m._task(`✅ 「${this.label(e)}」をバックアップから戻しました`);
  }

  // ======================= スケジュール =======================

  setSchedules(id, list) {
    const e = this._need(id);
    const clean = [];
    for (const s of Array.isArray(list) ? list : []) {
      if (!['restart', 'backup', 'command', 'start', 'stop'].includes(s.action)) continue;
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time || '')) throw new Error('時刻は「04:00」のように入れてください');
      const days = (Array.isArray(s.days) ? s.days : []).map(Number).filter((d) => d >= 0 && d <= 6);
      clean.push({
        id: String(s.id || Math.random().toString(36).slice(2, 10)),
        action: s.action, time: s.time, days: [...new Set(days)].sort(),
        command: s.action === 'command' ? String(s.command || '').replace(/^\//, '').slice(0, 300) : undefined,
        warn: s.action === 'restart' || s.action === 'stop' ? s.warn !== false : undefined,
        enabled: s.enabled !== false,
      });
    }
    e.schedules = clean;
    this.m._save();
  }

  describeSchedule(s) {
    const days = s.days && s.days.length && s.days.length < 7 ? s.days.map((d) => DAY[d]).join('・') : '毎日';
    return `${days} ${s.time}`;
  }

  async _tickSchedules() {
    const now = new Date();
    const today = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
    const minuteOfDay = now.getHours() * 60 + now.getMinutes();
    for (const e of this.cfg.servers) {
      for (const s of e.schedules || []) {
        if (!s.enabled) continue;
        const [hh, mm] = s.time.split(':').map(Number);
        const target = hh * 60 + mm;
        const dayOk = (offsetMin) => {
          if (!s.days || !s.days.length) return true;
          const d = new Date(now.getTime() + offsetMin * 60000);
          return s.days.includes(d.getDay());
        };
        // 再起動・停止の前のお知らせ (5分前・1分前)
        if (s.warn && this.m.procs.has(e.id)) {
          for (const before of [5, 1]) {
            let diff = target - minuteOfDay;
            if (diff < 0) diff += 1440;
            const key = `${e.id}:${s.id}:warn${before}:${today}:${target}`;
            if (diff === before && dayOk(before) && !this.schedRan.has(key)) {
              this.schedRan.add(key);
              const what = s.action === 'restart' ? '再起動' : '停止';
              try { this.m.command(e.id, (global.mcsmTr || String)(`say §eあと${before}分でサーバーを${what}します`)); } catch { /* */ }
            }
          }
        }
        const key = `${e.id}:${s.id}:${today}:${target}`;
        if (minuteOfDay !== target || !dayOk(0) || this.schedRan.has(key)) continue;
        this.schedRan.add(key);
        this._runSchedule(e, s).catch((err) => this.m._log(e.id, `[manager] スケジュール「${this.describeSchedule(s)}」に失敗: ${err.message}`));
      }
    }
    if (this.schedRan.size > 2000) this.schedRan.clear();
  }

  async _runSchedule(e, s) {
    const log = (msg) => this.m._log(e.id, `[manager] ⏰ ${msg}`);
    const running = this.m.procs.has(e.id);
    if (s.action === 'restart') {
      if (!running) return;
      log('スケジュールで再起動します');
      try { this.m.command(e.id, (global.mcsmTr || String)('say §cサーバーを再起動します')); } catch { /* */ }
      await new Promise((r) => setTimeout(r, 3000));
      await this.m.restart(e.id);
    } else if (s.action === 'stop') {
      if (!running) return;
      log('スケジュールで停止します');
      await this.m.stop(e.id);
    } else if (s.action === 'start') {
      if (running) return;
      log('スケジュールで起動します');
      await this.m.start(e.id);
    } else if (s.action === 'backup') {
      log('スケジュールでバックアップします');
      await this.backup(e.id, { reason: 'auto', silent: true });
    } else if (s.action === 'command') {
      if (!running || !s.command) return;
      log(`スケジュールでコマンドを実行: /${s.command}`);
      this.m.command(e.id, s.command);
    }
  }

  // ======================= ファイル管理 =======================

  _safe(id, rel) {
    const root = path.resolve(this.m.dirOf(id));
    const abs = path.resolve(root, String(rel || '').replace(/^[/\\]+/, ''));
    if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error('サーバーのフォルダの外は開けません');
    return { root, abs };
  }

  async listFiles(id, rel = '') {
    this._need(id);
    const { abs, root } = this._safe(id, rel);
    const names = await fsp.readdir(abs);
    const out = [];
    for (const name of names) {
      const st = await fsp.stat(path.join(abs, name)).catch(() => null);
      if (!st) continue;
      out.push({ name, dir: st.isDirectory(), size: st.size, mtime: st.mtimeMs, text: !st.isDirectory() && TEXT_EXT.test(name) });
    }
    out.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
    return { path: path.relative(root, abs).split(path.sep).join('/'), entries: out };
  }

  async readFile(id, rel) {
    this._need(id);
    const { abs } = this._safe(id, rel);
    const st = await fsp.stat(abs);
    if (st.isDirectory()) throw new Error('フォルダは開けません');
    if (st.size > 2 * 1048576) throw new Error('2MBより大きいファイルはここでは開けません(フォルダを開いてほかのアプリで開いてください)');
    const buf = await fsp.readFile(abs);
    if (buf.includes(0)) throw new Error('テキストファイルではないため開けません');
    return { content: buf.toString('utf8'), mtime: st.mtimeMs };
  }

  async writeFile(id, rel, content) {
    this._need(id);
    const { abs } = this._safe(id, rel);
    if (String(content).length > 4 * 1048576) throw new Error('大きすぎます');
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, String(content), 'utf8');
  }

  // ======================= バージョンアップ =======================

  async checkUpdate(id) {
    const e = this._need(id);
    try {
      if (id === PROXY_ID) {
        const v = await providers.velocityLatest();
        return { current: `${e.version || '?'}${e.build ? ' #' + e.build : ''}`, latest: `${v.version} #${v.build}`, available: v.version !== e.version || (e.build && v.build !== e.build) };
      }
      if (e.type === 'paper') {
        const p = await providers.paperBuild(e.mcVersion);
        return { current: `build ${e.build || '?'}`, latest: `build ${p.build}`, available: !e.build || Number(p.build) > Number(e.build) };
      }
      if (e.type === 'fabric') {
        const f = await providers.fabricServer(e.mcVersion);
        return { current: `loader ${e.loaderVersion || '?'}`, latest: `loader ${f.loader}`, available: f.loader !== e.loaderVersion };
      }
      if (e.type === 'forge' || e.type === 'neoforge') {
        const inst = e.type === 'neoforge' ? await providers.neoforgeInstaller(e.mcVersion) : await providers.forgeInstaller(e.mcVersion);
        return { current: e.loaderVersion || '?', latest: inst.loader, available: inst.loader !== e.loaderVersion && !e.modpack, note: e.modpack ? 'modpackのサーバーは、MODとの相性があるのでローダーを自動では上げません' : '' };
      }
      if (e.type === 'bedrock') {
        const v = await bedrock.latest();
        return { current: e.mcVersion, latest: v.version, available: v.version !== e.mcVersion };
      }
      if (e.type === 'vanilla') return { current: e.mcVersion, latest: e.mcVersion, available: false, note: 'Vanillaは同じバージョンのまま更新はありません' };
      return { current: e.mcVersion, latest: '-', available: false, note: 'Spigotはサーバーを作り直すと最新になります' };
    } catch (err) {
      return { error: err.message };
    }
  }

  async applyUpdate(id) {
    const e = this._need(id);
    const dir = this.m.dirOf(id);
    const wasRunning = this.m.procs.has(id);
    if (wasRunning) { this.m._task('サーバーを止めています...'); await this.m.stop(id); }
    const prog = (label) => this.m._progress(label);
    if (id === PROXY_ID) {
      const v = await providers.velocityLatest();
      this.m._task(`Velocity ${v.version} #${v.build} をダウンロード中...`);
      await download(v.url, path.join(dir, 'velocity.jar'), prog('Velocity'), { sha256: v.sha256 });
      e.version = v.version;
      e.build = v.build;
    } else if (e.type === 'bedrock') {
      const v = await bedrock.latest();
      // 新しい版で開いたワールドは前の版に戻せないので、先にバックアップする
      if ((await this._worldFolders(id)).length) await this.backup(id, { reason: 'auto' });
      this.m._task(`統合版サーバー ${v.version} をダウンロード中...`);
      await bedrock.install(dir, v, { onDownload: prog('統合版サーバー'), onTask: (t) => this.m._task(t) });
      e.mcVersion = v.version;
    } else if (e.type === 'paper') {
      const p = await providers.paperBuild(e.mcVersion);
      this.m._task(`Paper ${e.mcVersion} build ${p.build} をダウンロード中...`);
      await download(p.url, path.join(dir, 'server.jar'), prog('Paper'), { sha256: p.sha256 });
      e.build = p.build;
    } else if (e.type === 'fabric') {
      const f = await providers.fabricServer(e.mcVersion);
      this.m._task(`Fabric loader ${f.loader} をダウンロード中...`);
      await download(f.url, path.join(dir, e.jar || 'fabric-server-launch.jar'), prog('Fabric'));
      e.loaderVersion = f.loader;
    } else if (e.type === 'forge' || e.type === 'neoforge') {
      const isNeo = e.type === 'neoforge';
      const inst = isNeo ? await providers.neoforgeInstaller(e.mcVersion) : await providers.forgeInstaller(e.mcVersion);
      const installer = path.join(dir, 'installer.jar');
      this.m._task(`${isNeo ? 'NeoForge' : 'Forge'} ${inst.loader} のインストーラーをダウンロード中...`);
      await download(inst.url, installer, prog(isNeo ? 'NeoForge' : 'Forge'));
      this.m._task('インストール中...(数分かかります)');
      const javaPath = await ensureJava(e.java, this.m.runtimesDir, (msg) => this.m._task(msg));
      await this.m._runInstaller(id, javaPath, dir);
      e.launchArgs = await this.m._readLaunchArgs(dir);
      for (const f of ['installer.jar', 'installer.jar.log']) await fsp.rm(path.join(dir, f), { force: true });
      e.loaderVersion = inst.loader;
    } else {
      throw new Error('この種類は自動で更新できません');
    }
    this.m._save();
    this.m._task(`✅ 「${this.label(e)}」を更新しました`);
    if (wasRunning) await this.m.start(id);
  }

  // ======================= 複製 =======================

  async cloneServer(id, { name, displayName, withWorld }) {
    const src = this._need(id);
    if (id === PROXY_ID) throw new Error('プロキシは複製できません');
    name = String(name || '').trim().toLowerCase();
    if (!/^[a-z0-9_-]{1,32}$/.test(name)) throw new Error('サーバー名は半角の英小文字・数字・「-」「_」で32文字までにしてください');
    if (name === PROXY_ID || this.m.entry(name)) throw new Error(`「${name}」はすでに使われています`);
    const isBedrock = src.type === 'bedrock';
    if (isBedrock && withWorld && this.m.procs.has(id)) throw new Error('ワールドもコピーするときは、先にサーバーを止めてください');
    const srcDir = this.m.dirOf(id);
    const destDir = this.m.dirOf(name);
    const worlds = withWorld ? [] : await this._worldFolders(id);
    const skip = new RegExp(`^(${['logs', 'crash-reports', ...worlds].map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(/|$)|(^|/)session\\.lock$`, 'i');
    this.m._task(`「${this.label(src)}」をコピーしています...${withWorld ? '(ワールドも)' : ''}`);
    await fsp.cp(srcDir, destDir, {
      recursive: true,
      filter: (from) => {
        const rel = path.relative(srcDir, from).split(path.sep).join('/');
        return !rel || !skip.test(rel);
      },
    });
    const entry = JSON.parse(JSON.stringify(src));
    for (const k of Object.keys(entry)) if (k.startsWith('_')) delete entry[k];
    entry.id = name;
    entry.name = name;
    entry.displayName = String(displayName || '').trim().slice(0, 40) || undefined;
    delete entry.isHub;
    delete entry.schedules;
    delete entry.bedrockPort;
    entry.port = isBedrock ? this.m.nextBedrockPort() : this.m._nextPort(!!entry.standalone);
    this.cfg.servers.push(entry);
    await sd.writeProperties(destDir, { 'server-port': entry.port, ...(isBedrock ? { 'server-name': entry.displayName || name } : {}) }, isBedrock);
    // Geyserも、元のサーバーと同じポートだと一緒に動かせない
    if (src.bedrockPort) {
      entry.bedrockPort = this.m.nextBedrockPort();
      await bedrock.writeGeyserConfig(destDir, entry, entry.bedrockPort);
    }
    this.m._markProxyDirty();
    this.m._save();
    await this.m.writeVelocityConfig();
    this.m._task(`✅ 「${entry.displayName || name}」を作りました (ポート ${entry.port})`);
    return name;
  }

  // ======================= Discord =======================

  /** 通知の文面。{player} {server} {code} {size} が置き換わる。設定で自由に変えられる */
  static get DISCORD_TEMPLATES() {
    return {
      start: '🟢 「{server}」が起動しました',
      stop: '🔴 「{server}」を停止しました',
      crash: '⚠️ 「{server}」が落ちました (終了コード {code})',
      join: '➡️ **{player}** が「{server}」に入りました',
      leave: '⬅️ **{player}** が「{server}」から抜けました',
      backup: '💾 「{server}」をバックアップしました ({size})',
      chat: '💬 **{player}**: {message}',
    };
  }

  static get DISCORD_TEMPLATES_EN() {
    return {
      start: '🟢 “{server}” started',
      stop: '🔴 “{server}” stopped',
      crash: '⚠️ “{server}” crashed (exit code {code})',
      join: '➡️ **{player}** joined “{server}”',
      leave: '⬅️ **{player}** left “{server}”',
      backup: '💾 Backed up “{server}” ({size})',
      chat: '💬 **{player}**: {message}',
    };
  }

  _discord(event, vars) {
    const d = this.m.settings().discord || {};
    if (!d.url || !(d.events || {})[event]) return;
    const custom = (d.templates || {})[event];
    // 自分で書いた文面があればそれ、なければ画面の言語に合わせた文面
    const en = (global.mcsmLang && global.mcsmLang()) === 'en';
    // プレイヤーの発言・入退室は、送り主をプレイヤーの名前と頭の画像にできる
    const asPlayer = d.playerAvatar !== false && vars.player && ['chat', 'join', 'leave'].includes(event);
    const tpl = custom || (asPlayer && event === 'chat' ? '{message}' : (en ? Extras.DISCORD_TEMPLATES_EN : Extras.DISCORD_TEMPLATES)[event]);
    const text = tpl.replace(/\{(\w+)\}/g, (all, k) => (k in vars ? String(vars[k]) : all));
    const item = { text, raw: true };
    if (asPlayer) { item.name = vars.player; item.avatar = Extras.headUrl(vars.player); }
    this.discordQueue.push(item);
    this._flushDiscord();
  }

  /**
   * ログの1行からチャットを取り出す。[プレイヤー名, 発言] を返す。
   *   <Steve> こんにちは              (バニラ・Paper・Fabric・Forge)
   *   [Not Secure] <Steve> こんにちは  (署名なしチャット)
   *   <[Admin] Steve> こんにちは       (ランク付き)
   *   [Admin] Steve: こんにちは / Steve » こんにちは (チャットプラグイン。今いる人の名前のときだけ)
   */
  static parseChat(line, online) {
    const body = /\]: (.*)$/.exec(String(line));
    if (!body) return null;
    let t = body[1].replace(/^\[Not Secure\] /, '').replace(/^\[(?:Async Chat Thread[^\]]*|CHAT)\] /i, '');
    let m = /^<(?:[^<>]*?[\s\]])?([A-Za-z0-9_.]{2,16})> (.+)$/.exec(t);
    if (m) return m;
    if (!online || !online.size) return null;
    m = /^(?:\[[^\]]{1,24}\] ?)*(?:[^\s:»>]{1,16} )?([A-Za-z0-9_.]{2,16}) ?(?::|»|>>|->|>) (.+)$/.exec(t);
    if (m && online.has(m[1])) return m;
    return null;
  }

  /** プレイヤーの頭の画像 (名前から) */
  static headUrl(name) { return `https://mc-heads.net/avatar/${encodeURIComponent(name)}/128`; }

  async _flushDiscord() {
    if (this.discordBusy) return;
    this.discordBusy = true;
    try {
      while (this.discordQueue.length) {
        const item = this.discordQueue.shift();
        // 同じ送り主が続くときは1つにまとめて送る (チャットが多いときにDiscordの回数制限に引っかからないように)
        while (this.discordQueue.length && this.discordQueue[0].name === item.name && this.discordQueue[0].avatar === item.avatar && (item.text + '\n' + this.discordQueue[0].text).length <= 1900) {
          item.text += '\n' + this.discordQueue.shift().text;
        }
        await this.sendDiscord(item.text, null, true, item.name, item.avatar).catch(async (err) => {
          // プレイヤー名・頭の画像で送れなかったときは、ふつうの送り主でもう一度
          if (item.name) { try { await this.sendDiscord(`**${item.name}**: ${item.text}`, null, true); return; } catch { /* */ } }
          const now = Date.now();
          if (!this.discordErrAt || now - this.discordErrAt > 60000) { this.discordErrAt = now; try { this.m._log(PROXY_ID, `[manager] Discordに送れませんでした: ${err.message}`); } catch { /* */ } }
        });
        await new Promise((r) => setTimeout(r, 1200));
      }
    } finally {
      this.discordBusy = false;
    }
  }

  async sendDiscord(content, url, raw, name, avatar) {
    const dset = this.m.settings().discord || {};
    url = url || dset.url;
    if (!/^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\//.test(url || '')) throw new Error('DiscordのWebhook URLを入れてください (https://discord.com/api/webhooks/... の形)');
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
      body: JSON.stringify({
        username: String(name != null ? name : (dset.username || '')).trim().slice(0, 80) || 'Shardhub',
        ...(avatar ? { avatar_url: avatar } : {}),
        content: String(raw ? content : (global.mcsmTr || String)(content)).slice(0, 1900),
        // ゲーム内で @everyone などと打たれても、Discordで通知が飛ばないようにする
        allowed_mentions: { parse: [] },
      }),
    });
    if (!res.ok) throw new Error(`Discordに送れませんでした (HTTP ${res.status})`);
  }

  // ======================= playit.gg =======================

  /**
   * playitの公式プログラムを開く。
   * 1) もうパソコンに入っている playit (インストール版) があれば、それを開く
   * 2) なければ GitHub の最新版から Windows 用を選んでダウンロードする
   *    - 新しい版(v1以降)は .msi のインストーラーだけのことが多いので、そのときはインストーラーを開く
   */
  async openPlayit(openPath) {
    if (process.platform !== 'win32') throw new Error('playitの自動ダウンロードはWindowsのみ対応です。https://playit.gg/download から入れてください');
    const pf = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')].filter(Boolean);
    const installed = [];
    for (const base of pf) for (const sub of ['playit_gg\\bin\\playit.exe', 'playit_gg\\playit.exe', 'playit\\playit.exe', 'playit\\bin\\playit.exe']) installed.push(path.join(base, sub));
    for (const f of installed) { try { await fsp.access(f); await openPath(f); return { exe: f, kind: 'installed' }; } catch { /* 次 */ } }

    const dir = path.join(path.dirname(this.m.runtimesDir), 'playit');
    let file = null;
    try {
      const files = (await fsp.readdir(dir)).filter((f) => /\.(exe|msi)$/i.test(f) && !/\.part$/i.test(f));
      file = files.find((f) => /\.exe$/i.test(f)) || files[0];
      if (file) file = path.join(dir, file);
    } catch { /* まだない */ }
    if (!file) {
      this.m._task('playit.gg の公式プログラムを探しています...');
      let rel;
      try { rel = await fetchJson('https://api.github.com/repos/playit-cloud/playit-agent/releases/latest'); } catch (err) {
        throw new Error(`playit の最新版を調べられませんでした (${err.message})。https://playit.gg/download から入れてください`);
      }
      const assets = rel.assets || [];
      const pick = (re) => assets.find((x) => re.test(x.name));
      const asset = pick(/^playit-windows-x86_64(-signed)?\.exe$/i)
        || pick(/windows.*(x86_64|x64|amd64).*\.exe$/i)
        || pick(/^playit-windows-x86_64(-signed)?\.msi$/i)
        || pick(/windows.*(x86_64|x64|amd64).*\.msi$/i)
        || pick(/^playit-windows-x86(-signed)?\.exe$/i)
        || pick(/windows.*\.msi$/i);
      if (!asset) throw new Error('playitのWindows版が見つかりませんでした。https://playit.gg/download から入れてください');
      file = path.join(dir, asset.name);
      this.m._task(`playit ${rel.tag_name || ''} をダウンロード中...`);
      await download(asset.browser_download_url, file, this.m._progress('playit'));
    }
    await openPath(file);
    return { exe: file, kind: /\.msi$/i.test(file) ? 'installer' : 'exe' };
  }

  setPublicAddress(id, address) {
    const e = this._need(id);
    e.publicAddress = String(address || '').trim().slice(0, 120) || undefined;
    this.m._save();
  }
}

module.exports = { Extras };
