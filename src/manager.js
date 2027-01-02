// サーバーの作成・起動・停止・設定をまとめて扱う本体
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const EventEmitter = require('events');
const dgram = require('dgram');
const os = require('os');
const providers = require('./providers');
const { ensureJava, requiredJava } = require('./java');
const { download, hashFile } = require('./net');
const cfgFiles = require('./configfiles');
const sd = require('./serverdata');
const { AddonManager } = require('./addons');
const modpack = require('./modpack');
const launchers = require('./launchers');
const worldgen = require('./worldgen');
const bedrock = require('./bedrock');
const { diagnose, watch, portProblem } = require('./diagnose');

const PROXY_ID = 'proxy';
const FIRST_PORT = 30001;
const FIRST_STANDALONE_PORT = 25566;
// プロキシ(Velocity)の転送に対応していないので、ハブを通さず直接つなぐ種類
const STANDALONE_TYPES = ['vanilla', 'spigot', 'bedrock'];
const MAX_LOG = 2000;
const FIRST_RUN_TIMEOUT = 10 * 60 * 1000;
const PACK_FIRST_RUN_TIMEOUT = 20 * 60 * 1000;
const DEFAULT_SETTINGS = { defaultMemory: 4096, defaultMinMemory: 1024, javaArgs: '', autoRestart: false, autoStart: false, closeAction: 'quit' };
// 壊れたjarのときに出るエラー
const CORRUPT_JAR = /invalid block type|Failed to extract server libraries|Invalid or corrupt jarfile|zip END header not found|ZipException(?!: Not in GZIP)|invalid (stored|distance|code lengths)|Error: Unable to access jarfile/i;

/** 「-XX:+UseG1GC -Dfoo="a b"」のような文字列を引数の配列にする */
function splitArgs(str) {
  const tokens = String(str || '').match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
  return tokens.map((t) => t.replace(/"([^"]*)"|'([^']*)'/g, (_, a, b) => a ?? b));
}
const STOP_TIMEOUT = 90 * 1000;
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

const newSecret = () => crypto.randomBytes(16).toString('hex');

class Manager extends EventEmitter {
  constructor(baseDir, runtimesDir) {
    super();
    this.baseDir = baseDir;
    this.cfgPath = path.join(baseDir, 'manager.json');
    // JavaはOneDriveの同期で壊れやすいので、同期されない場所に置く
    this.runtimesDir = runtimesDir || path.join(baseDir, 'runtimes');
    this.procs = new Map();
    this.logs = new Map();
    this.statuses = new Map();
    this.live = new Map(); // 動いている間の困りごと { id → [問題...] }
    this.watchMemo = new Map();
    this.busy = false;
    fs.mkdirSync(baseDir, { recursive: true });
    this.cfg = this._load();
  }

  // ---------- 保存データ ----------

  _load() {
    try {
      const c = JSON.parse(fs.readFileSync(this.cfgPath, 'utf8'));
      c.servers = c.servers || [];
      c.secret = c.secret || newSecret();
      return c;
    } catch {
      return { proxy: null, servers: [], secret: newSecret(), proxyDirty: false };
    }
  }

  _save() {
    fs.writeFileSync(this.cfgPath, JSON.stringify(this.cfg, (k, v) => (k.startsWith('_') ? undefined : v), 2));
    this.emit('changed');
  }

  entry(id) {
    return id === PROXY_ID ? this.cfg.proxy : this.cfg.servers.find((s) => s.id === id);
  }

  dirOf(id) {
    return id === PROXY_ID ? path.join(this.baseDir, 'proxy') : path.join(this.baseDir, 'servers', id);
  }

  statusOf(id) {
    return this.statuses.get(id) || 'stopped';
  }

  runningCount() {
    return this.procs.size;
  }

  /** アプリ内で表示するサーバーのアイコン画像(なければnull) */
  iconOf(id) {
    const file = path.join(this.dirOf(id), '.mcsm-icon.png');
    let st;
    try { st = fs.statSync(file); } catch { return null; }
    this.iconCache = this.iconCache || new Map();
    const c = this.iconCache.get(id);
    if (c && c.mtime === st.mtimeMs) return c.data;
    const data = 'data:image/png;base64,' + fs.readFileSync(file).toString('base64');
    this.iconCache.set(id, { mtime: st.mtimeMs, data });
    return data;
  }

  settings() {
    return { ...DEFAULT_SETTINGS, ...(this.cfg.settings || {}) };
  }

  setSettings(patch) {
    patch = { ...patch };
    if (patch.defaultMode !== undefined && !['hub', 'standalone'].includes(patch.defaultMode)) delete patch.defaultMode;
    if (patch.closeAction !== undefined && !['quit', 'tray'].includes(patch.closeAction)) delete patch.closeAction;
    if (patch.lang !== undefined && !['auto', 'ja', 'en'].includes(patch.lang)) delete patch.lang;
    if (patch.theme !== undefined && !['auto', 'light', 'dark'].includes(patch.theme)) delete patch.theme;
    if (patch.animations !== undefined) patch.animations = !!patch.animations;
    if (patch.onboarded !== undefined) patch.onboarded = !!patch.onboarded;
    if (patch.welcomeSeen !== undefined) patch.welcomeSeen = String(patch.welcomeSeen).slice(0, 20);
    for (const k of ['defaultMemory', 'defaultMinMemory']) {
      if (patch[k] === undefined) continue;
      const n = Math.round(Number(patch[k]));
      if (!(n >= 256 && n <= 262144)) throw new Error('メモリは 256 MB 以上にしてください');
      patch[k] = n;
    }
    if (patch.defaultMinMemory && (patch.defaultMemory || this.settings().defaultMemory) < patch.defaultMinMemory) throw new Error('最小メモリは最大メモリ以下にしてください');
    if (patch.javaArgs !== undefined) patch.javaArgs = String(patch.javaArgs).replace(/[\r\n]+/g, ' ').trim().slice(0, 2000);
    if (patch.autoRestart !== undefined) patch.autoRestart = !!patch.autoRestart;
    if (patch.autoStart !== undefined) patch.autoStart = !!patch.autoStart;
    if (patch.autoUpdate !== undefined) patch.autoUpdate = !!patch.autoUpdate;
    if (patch.web !== undefined) {
      const w = patch.web || {};
      const port = Math.round(Number(w.port) || 8123);
      if (port < 1024 || port > 65535) throw new Error('ポートは 1024〜65535 にしてください');
      const prev = (this.cfg.settings && this.cfg.settings.web) || {};
      patch.web = {
        enabled: !!w.enabled, port,
        token: String(w.token || prev.token || '').slice(0, 64),
        codeHash: /^[0-9a-f]{64}$|^$/.test(String(w.codeHash ?? prev.codeHash ?? '')) ? String(w.codeHash ?? prev.codeHash ?? '') : '',
        salt: String(w.salt ?? prev.salt ?? '').slice(0, 32),
      };
    }
    if (patch.backupKeep !== undefined) patch.backupKeep = Math.max(1, Math.min(200, Math.round(Number(patch.backupKeep) || 10)));
    if (patch.discord !== undefined) {
      const d = patch.discord || {};
      const url = String(d.url || '').trim();
      if (url && !/^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\//.test(url)) throw new Error('DiscordのWebhook URLは https://discord.com/api/webhooks/... の形です');
      const ev = d.events || {};
      const EV = ['start', 'stop', 'crash', 'join', 'leave', 'chat', 'backup'];
      const tp = d.templates || {};
      patch.discord = {
        url,
        events: Object.fromEntries(EV.map((k) => [k, !!ev[k]])),
        templates: Object.fromEntries(EV.filter((k) => typeof tp[k] === 'string' && tp[k].trim()).map((k) => [k, tp[k].replace(/\r\n?/g, '\n').slice(0, 1500)])),
        username: String(d.username || '').trim().slice(0, 80),
        playerAvatar: d.playerAvatar !== false,
      };
    }
    if (patch.defaultProps !== undefined) {
      const clean = {};
      for (const [k, v] of Object.entries(patch.defaultProps || {})) {
        if (/^[a-z0-9.-]{1,64}$/.test(k) && !['server-port', 'server-ip'].includes(k) && v != null) clean[k] = String(v).replace(/[\r\n]/g, ' ').slice(0, 500);
      }
      patch.defaultProps = clean;
    }
    if (patch.appearance !== undefined) {
      const a = patch.appearance || {};
      const hex = (v) => (/^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v) : null);
      const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
      const presetId = (v) => (/^[a-z0-9-]{1,24}$/.test(String(v || '')) ? String(v) : 'default');
      const clean = (c = {}) => ({
        font: ['', 'system', 'yugothic', 'meiryo', 'bizud', 'mono', 'rounded'].includes(c.font) ? c.font : '',
        fontSize: num(c.fontSize, 12, 17, 14),
        accent: hex(c.accent), bg: hex(c.bg), panel: hex(c.panel), text: hex(c.text),
        radius: num(c.radius, 0, 24, 14),
        speed: ['on', 'fast', 'off'].includes(c.speed) ? c.speed : 'on',
        glass: num(c.glass, 0, 100, 0),
        blur: num(c.blur, 0, 40, 16),
        wallpaper: ['none', 'aurora', 'sunset', 'grid', 'dots'].includes(c.wallpaper) ? c.wallpaper : 'none',
      });
      const users = Array.isArray(a.userPresets) ? a.userPresets.slice(0, 30) : [];
      patch.appearance = {
        preset: presetId(a.preset),
        customOn: !!a.customOn,
        custom: clean(a.custom || {}),
        active: /^user:[a-z0-9]{1,16}$/.test(String(a.active || '')) ? a.active : null,
        userPresets: users.filter((u) => u && /^[a-z0-9]{1,16}$/.test(String(u.id || ''))).map((u) => ({
          id: String(u.id), name: String(u.name || 'マイプリセット').replace(/[\r\n]/g, ' ').slice(0, 40), base: presetId(u.base), custom: clean(u.custom || {}),
        })),
      };
    }
    if (patch.lite !== undefined) patch.lite = !!patch.lite;
    this.cfg.settings = { ...this.settings(), ...patch };
    this._save();
  }

  _need(id) {
    const e = this.entry(id);
    if (!e) throw new Error('サーバーが見つかりません');
    return e;
  }

  // ---------- server.properties ----------

  lockedProps(e) {
    return e.standalone ? [] : ['server-port', 'server-ip', 'online-mode'];
  }

  async getProperties(id) {
    const e = this._need(id);
    if (id === PROXY_ID) throw new Error('プロキシには server.properties がありません');
    return { entries: await sd.readProperties(this.dirOf(id), e.type === 'bedrock'), locked: this.lockedProps(e) };
  }

  async setProperties(id, values) {
    const e = this._need(id);
    for (const k of this.lockedProps(e)) delete values[k];
    if (values['server-port'] != null) {
      e.port = this._validPort(values['server-port']);
      values['server-port'] = e.port;
      if (!e.standalone) this._markProxyDirty();
    }
    await sd.writeProperties(this.dirOf(id), values, e.type === 'bedrock');
    this._save();
  }

  _validPort(v) {
    const port = Number(v);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('ポート番号は 1024〜65535 の数字にしてください');
    return port;
  }

  /** 同じポートを使っているほかのサーバー */
  portUsers(port, exceptId) {
    // 統合版用のポート(Geyser)も、同じ番号だとぶつかる
    return [this.cfg.proxy, ...this.cfg.servers].filter((s) => s && s.id !== exceptId && (s.port === port || s.bedrockPort === port));
  }

  /** ポート番号を変える。同じポートのサーバーがあっても保存はする(同時には起動できない) */
  async setPort(id, value) {
    const e = this._need(id);
    const port = this._validPort(value);
    if (port === e.port) return { shared: [] };
    e.port = port;
    if (id !== PROXY_ID) {
      await sd.writeProperties(this.dirOf(id), { 'server-port': port }, e.type === 'bedrock');
      if (!e.standalone) this._markProxyDirty();
    }
    this._save();
    if (id === PROXY_ID || !e.standalone) await this.writeVelocityConfig();
    return { shared: this.portUsers(port, id).map((s) => (s.id === PROXY_ID ? 'プロキシ' : s.displayName || s.name)) };
  }

  // ---------- プレイヤー ----------

  async getPlayers(id) {
    const e = this._need(id);
    if (e.type === 'bedrock') {
      const props = Object.fromEntries(await sd.readProperties(this.dirOf(id), true));
      return bedrock.readPlayers(this.dirOf(id), props['allow-list'] === 'true', e.knownPlayers);
    }
    return sd.readPlayers(this.dirOf(id));
  }

  async editPlayer(id, list, action, value, reason) {
    const e = this._need(id);
    value = String(value || '').trim();
    if (!value) throw new Error('名前(またはIP)を入力してください');
    if (e.type === 'bedrock') {
      if (!['whitelist', 'ops'].includes(list)) throw new Error('統合版サーバーにはBANの機能がありません。ホワイトリストを使ってください');
      bedrock.checkName(value);
      await bedrock.editPlayerFile(this.dirOf(id), list, action, value, e.knownPlayers);
      if (this.statusOf(id) === 'running') this.command(id, list === 'whitelist' ? 'allowlist reload' : 'permission reload');
      return;
    }
    const def = sd.LISTS[list];
    if (!def) throw new Error('不明な一覧です');
    if (this.statusOf(id) === 'running') {
      // 起動中はサーバー自身のコマンドで変更する(すぐ反映される)
      let cmd = `${action === 'add' ? def.add : def.remove} ${value}`;
      if (action === 'add' && (list === 'bans' || list === 'ipbans') && reason) cmd += ' ' + reason;
      this.command(id, cmd);
      await new Promise((r) => setTimeout(r, 1500));
    } else {
      await sd.editListFile(this.dirOf(id), list, action, value, reason);
    }
  }

  async setWhitelist(id, on) {
    const e = this._need(id);
    if (e.type === 'bedrock') {
      await sd.writeProperties(this.dirOf(id), { 'allow-list': on ? 'true' : 'false' }, true);
      if (this.statusOf(id) === 'running') this.command(id, on ? 'allowlist on' : 'allowlist off');
      return;
    }
    await sd.writeProperties(this.dirOf(id), { 'white-list': on ? 'true' : 'false', 'enforce-whitelist': on ? 'true' : 'false' });
    if (this.statusOf(id) === 'running') this.command(id, on ? 'whitelist on' : 'whitelist off');
  }

  // ---------- 自作プラグイン MCSMActions (NPC・アイテム・メニュー) ----------

  _actionsFile(id) {
    return path.join(this.dirOf(id), 'plugins', 'MCSMActions', 'actions.json');
  }

  _actionsJar(id) {
    const dir = path.join(this.dirOf(id), 'plugins');
    try {
      return fs.readdirSync(dir).find((f) => /^MCSMActions.*\.jar$/i.test(f)) || null;
    } catch {
      return null;
    }
  }

  async getActions(id) {
    const e = this._need(id);
    if (!['paper', 'spigot'].includes(e.type)) throw new Error('この機能は Paper / Spigot サーバーで使えます');
    let data = { npcs: [], items: [], menus: [] };
    try { data = { ...data, ...JSON.parse(await fsp.readFile(this._actionsFile(id), 'utf8')) }; } catch { /* まだない */ }
    return { installed: !!this._actionsJar(id), running: this.statusOf(id) === 'running', data };
  }

  /** アプリに同梱しているプラグインをサーバーに入れる(更新も同じ) */
  async installActionsPlugin(id, jarBuffer) {
    this._need(id);
    const dir = path.join(this.dirOf(id), 'plugins');
    await fsp.mkdir(dir, { recursive: true });
    const old = this._actionsJar(id);
    if (old) await fsp.rm(path.join(dir, old), { force: true });
    await fsp.writeFile(path.join(dir, 'MCSMActions.jar'), jarBuffer);
    const file = this._actionsFile(id);
    if (!fs.existsSync(file)) {
      await fsp.mkdir(path.dirname(file), { recursive: true });
      await fsp.writeFile(file, JSON.stringify({ npcs: [], items: [], menus: [] }, null, 2));
    }
  }

  /** 設定を保存。起動中ならすぐ読み直させる */
  async saveActions(id, data) {
    this._need(id);
    const clean = { npcs: data.npcs || [], items: data.items || [], menus: data.menus || [] };
    const file = this._actionsFile(id);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, JSON.stringify(clean, null, 2));
    if (this.statusOf(id) === 'running' && this._actionsJar(id)) {
      try { this.command(id, 'mcsm reload'); } catch { /* */ }
      return { reloaded: true };
    }
    return { reloaded: false };
  }

  // ---------- アドオン / MOD ----------

  addons(id) {
    const e = this._need(id);
    return new AddonManager(e, this.dirOf(id), () => this.settings().curseforgeKey);
  }

  state() {
    const wrap = (e) => e && { ...e, status: this.statusOf(e.id), icon: this.iconOf(e.id), liveProblems: this.live.get(e.id) || [] };
    return {
      baseDir: this.baseDir,
      proxy: wrap(this.cfg.proxy),
      servers: this.cfg.servers.map(wrap),
      proxyDirty: !!this.cfg.proxyDirty,
      busy: this.busy,
      settings: (() => {
        const st = this.settings();
        return {
          curseforgeKey: st.curseforgeKey ? '設定済み' : '',
          defaultMode: (this.cfg.settings && this.cfg.settings.defaultMode) || null,
          defaultMemory: st.defaultMemory, defaultMinMemory: st.defaultMinMemory, javaArgs: st.javaArgs,
          autoRestart: st.autoRestart, autoStart: st.autoStart, closeAction: st.closeAction,
          defaultProps: st.defaultProps || {},
          autoUpdate: st.autoUpdate !== false,
          lang: st.lang || 'auto',
          theme: st.theme || 'auto',
          animations: st.animations !== false,
          appearance: st.appearance || null,
          lite: !!st.lite,
          onboarded: !!st.onboarded,
          welcomeSeen: st.welcomeSeen || '',
          backupKeep: st.backupKeep || 10,
          web: { enabled: !!(st.web && st.web.enabled), port: (st.web && st.web.port) || 8123, token: (st.web && st.web.token) || '', hasCode: !!(st.web && st.web.codeHash) },
          discord: st.discord || { url: '', events: { start: true, stop: true, crash: true, join: true, leave: true, backup: false } },
        };
      })(),
      busyTarget: this.busyTarget || null,
      folders: this.cfg.folders || [],
      hubMenu: this.cfg.hubMenu || null,
    };
  }

  /** 動いている間に見つけた困りごとを、画面に出す (同じ物は1つだけ。多くても5つ) */
  _addLive(id, p) {
    const list = (this.live.get(id) || []).filter((x) => x.id !== p.id);
    if (list.length !== (this.live.get(id) || []).length) return; // もう出ている
    this.live.set(id, [p, ...list].slice(0, 5));
    this._log(id, `[manager] 🔎 ${p.title} (画面上の案内を見てください)`);
    this.emit('changed');
  }

  clearLive(id, problemId) {
    const list = this.live.get(id);
    if (!list) return;
    const rest = problemId ? list.filter((x) => x.id !== problemId) : [];
    if (rest.length) this.live.set(id, rest); else this.live.delete(id);
    this.emit('changed');
  }

  /** 直し方を決めるのに使う、パソコンとサーバーの今の様子 */
  _problemCtx(id, e) {
    const backups = path.join(this.baseDir, 'backups', id);
    return {
      freePort: (() => { try { return this._nextPort(e.standalone); } catch { return null; } })(),
      portUsers: this.portUsers(e.port, id).map((s) => ({ id: s.id, name: s.id === PROXY_ID ? 'プロキシ' : s.displayName || s.name, running: this.statusOf(s.id) !== 'stopped' })),
      totalMemMB: Math.floor(os.totalmem() / 1048576),
      freeMemMB: Math.floor(os.freemem() / 1048576),
      hasBackup: (() => { try { return fs.readdirSync(backups).some((f) => /\.zip$/.test(f) && !/before-restore/.test(f)); } catch { return false; } })(),
      hasArgs: !!(e.javaArgs || this.settings().javaArgs),
    };
  }

  getLogs(id) {
    return this.logs.get(id) || [];
  }

  _setStatus(id, st) {
    this.statuses.set(id, st);
    this._lanBroadcast();
    this.emit('status', id, st);
  }

  /** 同じLANのMinecraftの「LAN」欄に、動いているプロキシと単体サーバーを表示させる(全部のネットワークに送る) */
  _lanBroadcast() {
    const ads = [];
    if (this.cfg.proxy && this.statusOf(PROXY_ID) === 'running') ads.push(`[MOTD]Shardhub (${os.hostname()})[/MOTD][AD]${this.cfg.proxy.port}[/AD]`);
    for (const s of this.cfg.servers) {
      // 統合版サーバーは、Java版の「LAN」欄には出さない(入れないため)
      if (s.standalone && s.type !== 'bedrock' && this.statusOf(s.id) === 'running') ads.push(`[MOTD]${s.displayName || s.name}[/MOTD][AD]${s.port}[/AD]`);
    }
    this.lanAds = ads.map((a) => Buffer.from(a));
    if (ads.length && !this.lanTimer) {
      this.lanSocks = [];
      for (const list of Object.values(os.networkInterfaces())) {
        for (const a of list || []) {
          if (a.family !== 'IPv4') continue;
          try {
            const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
            sock.on('error', () => {});
            sock.bind(0, a.address, () => {
              try { sock.setMulticastInterface(a.address); sock.setMulticastTTL(2); } catch { /* */ }
            });
            this.lanSocks.push(sock);
          } catch { /* */ }
        }
      }
      this.lanTimer = setInterval(() => {
        for (const sock of this.lanSocks) for (const msg of this.lanAds) sock.send(msg, 4445, '224.0.2.60', () => {});
      }, 1500);
    } else if (!ads.length && this.lanTimer) {
      clearInterval(this.lanTimer);
      this.lanTimer = null;
      for (const sock of this.lanSocks || []) { try { sock.close(); } catch { /* */ } }
      this.lanSocks = [];
    }
  }

  _log(id, line) {
    let arr = this.logs.get(id);
    if (!arr) this.logs.set(id, (arr = []));
    arr.push(line);
    if (arr.length > MAX_LOG) arr.splice(0, arr.length - MAX_LOG);
    this.emit('log', id, line);
    if (line.startsWith('[manager]')) {
      const stamp = new Date().toLocaleString('ja-JP');
      fs.appendFile(path.join(this.baseDir, 'manager.log'), `${stamp} [${id}] ${line}\n`, () => {});
    }
  }

  _task(msg) {
    this.emit('task', msg);
  }

  _progress(label) {
    let last = 0;
    return (got, total) => {
      const now = Date.now();
      if (now - last < 700) return;
      last = now;
      const mb = (n) => (n / 1048576).toFixed(1);
      this._task(`${label}: ${mb(got)} MB${total ? ` / ${mb(total)} MB` : ''}`);
    };
  }

  async _withBusy(fn) {
    if (this.busy) throw new Error('別の作業が実行中です。終わるまで待ってください');
    this.busy = true;
    this.emit('changed');
    try {
      return await fn();
    } finally {
      this.busy = false;
      this.busyTarget = null;
      this.emit('changed');
      this.emit('busy-end');
    }
  }

  _markProxyDirty() {
    if (this.procs.has(PROXY_ID)) this.cfg.proxyDirty = true;
  }

  // ---------- 作成 ----------

  /** プロキシ(Velocity)とハブ(Paper)をまとめて作る */
  createNetwork({ hubVersion, port = 25565, proxyMemory = 512, hubMemory = 2048 }) {
    return this._withBusy(async () => {
      if (!this.cfg.proxy) {
        const clash = this.cfg.servers.find((s) => s.port === (Number(port) || 25565));
        if (clash) throw new Error(`ポート ${port} は単体サーバー「${clash.name}」が使っています。別のポートにするか、そのサーバーのポートを変えてください`);
        const dir = this.dirOf(PROXY_ID);
        await fsp.mkdir(path.join(dir, 'plugins'), { recursive: true });

        this._task('Java 25 を準備中...');
        await ensureJava(25, this.runtimesDir, (m) => this._task(m));

        this._task('Velocity(プロキシ)の最新版を確認中...');
        const v = await providers.velocityLatest();
        this._task(`Velocity ${v.version} をダウンロード中...`);
        await download(v.url, path.join(dir, 'velocity.jar'), this._progress('Velocity'));

        for (const slug of ['viaversion', 'viabackwards']) {
          try {
            this._task(`${slug} をダウンロード中...`);
            const m = await providers.modrinthLatest(slug, { loaders: ['velocity'] });
            if (m) await download(m.url, path.join(dir, 'plugins', m.filename), this._progress(slug));
            else this._task(`⚠ ${slug} が見つからなかったのでスキップしました`);
          } catch (e) {
            this._task(`⚠ ${slug} の取得に失敗したのでスキップしました: ${e.message}`);
          }
        }

        await fsp.writeFile(path.join(dir, 'forwarding.secret'), this.cfg.secret);
        this.cfg.proxy = {
          id: PROXY_ID,
          name: 'プロキシ',
          type: 'velocity',
          version: v.version,
          port: Number(port) || 25565,
          memory: Number(proxyMemory) || 512,
          java: 25,
        };
        this._save();
      }

      if (!this.cfg.servers.some((s) => s.isHub)) {
        await this._createServer({ name: 'hub', type: 'paper', mcVersion: hubVersion, memory: hubMemory, isHub: true });
      }
      await this.writeVelocityConfig();
      this._task('✅ ネットワークの作成が完了しました');
    });
  }

  createServer(opts) {
    return this._withBusy(async () => {
      const standalone = !!opts.standalone || STANDALONE_TYPES.includes(opts.type);
      if (!this.cfg.proxy && !standalone) throw new Error('ハブ経由のサーバーを作るには、先にネットワーク(プロキシとハブ)を作成してください');
      await this._createServer({ ...opts, standalone, isHub: false });
      await this.writeVelocityConfig();
      this._task('✅ サーバーの作成が完了しました');
      const e = this.entry(String(opts.name).trim().toLowerCase());
      if (e && e.type === 'bedrock') this._task(`ℹ 統合版の「サーバー」→「サーバーを追加」で、このPCのIPアドレスとポート ${e.port} を入れると入れます`);
      else if (standalone && e) this._task(`ℹ Minecraftのマルチプレイで「localhost:${e.port}」(LANの人はこのPCのIPアドレス:${e.port})を追加すると入れます`);
      else if (this.procs.has(PROXY_ID)) this._task('ℹ プロキシを再起動すると、新しいサーバーに移動できるようになります');
    });
  }

  /** modpackのzipを調べる(作成前の確認画面用) */
  analyzeModpack(file) {
    const info = modpack.analyze(file, { cfKey: this.settings().curseforgeKey });
    return { ...info, suggestedName: this._freeName(modpack.slugify(info.name)) };
  }

  /** ほかのランチャーのインスタンスを探す */
  scanLaunchers() {
    return launchers.scan();
  }

  /** インスタンスのフォルダを調べる(作成前の確認画面用) */
  async analyzeInstance(dir, hint) {
    const info = await launchers.inspect(dir, hint || {});
    return { ...info, suggestedName: this._freeName(modpack.slugify(info.name)) };
  }

  _freeName(base) {
    let name = base;
    for (let i = 2; this.entry(name) || name === PROXY_ID; i++) name = `${base.slice(0, 29)}-${i}`;
    return name;
  }

  /** modpackのzipからサーバーを作る */
  importModpack(opts) {
    return this._withBusy(async () => {
      const standalone = opts.standalone !== false;
      if (!this.cfg.proxy && !standalone) throw new Error('ハブ経由にするには、先にネットワーク(プロキシとハブ)を作成してください');
      this._task(opts.instanceDir ? 'コピー元のMOD構成を調べています...' : 'modpackを調べています...');
      const info = opts.instanceDir
        ? await launchers.inspect(opts.instanceDir, opts.hint || {})
        : modpack.analyze(opts.file, { cfKey: this.settings().curseforgeKey });
      if (info.unsupported) throw new Error(info.unsupported);
      const type = info.type || opts.type;
      const mcVersion = info.mcVersion || opts.mcVersion;
      if (!modpack.MOD_TYPES.includes(type)) throw new Error('MODローダー(Fabric / Forge / NeoForge)を選んでください');
      if (!mcVersion) throw new Error('Minecraftのバージョンを選んでください');
      this._task(`📦 ${info.name}${info.packVersion ? ' ' + info.packVersion : ''} (${type} ${mcVersion}${info.loaderVersion && type === info.type ? ' / ' + info.loaderVersion : ''}, MOD ${info.modCount}個)`);
      await this._createServer({
        name: opts.name, type, mcVersion, memory: opts.memory, minMemory: opts.minMemory, standalone, isHub: false,
        wantLoader: type === info.type ? info.loaderVersion : null,
        pack: info,
        displayName: opts.displayName != null ? opts.displayName : info.name,
      });
      await this.writeVelocityConfig();
      this._task('✅ modpackサーバーの作成が完了しました');
      const e = this.entry(String(opts.name).trim().toLowerCase());
      if (standalone && e) this._task(`ℹ 入る人は同じmodpackを入れたMinecraftで「localhost:${e.port}」(LANの人はこのPCのIPアドレス:${e.port})に接続してください`);
    });
  }

  _usedPorts() {
    return new Set([this.cfg.proxy, ...this.cfg.servers].filter(Boolean).flatMap((s) => [s.port, s.bedrockPort]).filter(Boolean));
  }

  /** 統合版用の空いているポート(標準は19132) */
  nextBedrockPort() {
    const used = this._usedPorts();
    let p = bedrock.FIRST_BEDROCK_PORT;
    while (used.has(p)) p++;
    return p;
  }

  _nextPort(standalone) {
    const used = this._usedPorts();
    // ハブがないときは、Minecraftの標準ポート25565から使う
    let p = standalone ? (this.cfg.proxy ? FIRST_STANDALONE_PORT : 25565) : FIRST_PORT;
    while (used.has(p)) p++;
    return p;
  }

  async _createServer({ name, type, mcVersion, memory, minMemory, isHub, standalone, wantLoader, pack, displayName, world }) {
    name = String(name || '').trim().toLowerCase();
    if (!/^[a-z0-9_-]{1,32}$/.test(name)) {
      throw new Error('名前は半角の英小文字・数字・「-」「_」で32文字までにしてください');
    }
    if (name === PROXY_ID || this.entry(name)) throw new Error(`「${name}」という名前はすでに使われています`);
    if (!mcVersion) throw new Error('バージョンを選んでください');
    if (!['paper', 'fabric', 'forge', 'neoforge', 'vanilla', 'spigot', 'bedrock'].includes(type)) throw new Error('未対応の種類です: ' + type);
    standalone = !!standalone || STANDALONE_TYPES.includes(type);
    if (standalone && isHub) throw new Error('ハブには Paper を使ってください');
    if (pack && !['fabric', 'forge', 'neoforge'].includes(type)) throw new Error('modpackは Fabric / Forge / NeoForge のみ対応しています');

    if (world) worldgen.clean(world, type, mcVersion); // ダウンロードの前に確かめる
    if (type === 'bedrock') return this._createBedrock({ name, displayName, world });

    const dir = this.dirOf(name);
    const entry = {
      id: name,
      name,
      type,
      mcVersion,
      memory: Number(memory) || 2048,
      port: this._nextPort(standalone),
      isHub: !standalone && (!!isHub || !this.cfg.servers.some((s) => s.isHub)),
      standalone,
      java: requiredJava(mcVersion),
    };
    if (displayName && String(displayName).trim()) entry.displayName = String(displayName).trim().slice(0, 40);
    {
      const min = Math.round(Number(minMemory) || this.settings().defaultMinMemory || entry.memory);
      entry.minMemory = Math.max(256, Math.min(min, entry.memory));
    }
    if (wantLoader) entry.wantLoader = wantLoader;
    if (pack) entry.modpack = { name: pack.name, version: pack.packVersion || '', format: pack.format };

    this.cfg.servers.push(entry);
    this.busyTarget = entry.id;
    try {
      await fsp.mkdir(dir, { recursive: true });
      this._task(`Java ${entry.java} を準備中...`);
      await ensureJava(entry.java, this.runtimesDir, (m) => this._task(m));

      await fsp.writeFile(path.join(dir, 'eula.txt'), 'eula=true\n');
      // 設定の「初期プロパティ」→ アプリが決める接続設定 の順に書く
      const defaults = { ...(this.settings().defaultProps || {}) };
      delete defaults['server-port'];
      delete defaults['server-ip'];
      defaults.motd = String(defaults.motd || '{name}').replace(/\{name\}/g, entry.displayName || name);
      await cfgFiles.setProperties(
        path.join(dir, 'server.properties'),
        standalone
          // 新しいMinecraftは最初からホワイトリストがオンで、だれも入れないので、オフから始める
          ? { 'online-mode': 'true', 'white-list': 'false', ...defaults, 'server-port': entry.port, 'server-ip': '' }
          : { 'white-list': 'false', ...defaults, 'server-port': entry.port, 'server-ip': '127.0.0.1', 'online-mode': 'false', 'enforce-secure-profile': 'false' }
      );

      // ハブ用のサーバーは作る途中で1回起動するので、ワールドの設定はその前に書く
      if (world) await worldgen.apply({ dir, type, version: mcVersion, world });

      const opt = { pack: !!pack };
      if (type === 'paper') await this._setupPaper(entry, dir);
      else if (type === 'fabric') await this._setupFabric(entry, dir, opt);
      else if (type === 'vanilla') await this._setupVanilla(entry, dir);
      else if (type === 'spigot') await this._setupSpigot(entry, dir);
      else await this._setupForgeLike(entry, dir, opt);
      delete entry.wantLoader;

      if (pack) await this._installPack(entry, dir, pack);

      this._markProxyDirty();
      this._save();
    } catch (e) {
      if (this.procs.has(name)) this.procs.get(name).kill();
      this.cfg.servers = this.cfg.servers.filter((s) => s.id !== name);
      this._save();
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
      throw e;
    }
  }

  /** 統合版(Bedrock)の公式サーバー。Javaは使わない */
  async _createBedrock({ name, displayName, world }) {
    const dir = this.dirOf(name);
    this._task('統合版サーバーの最新版を確認中...');
    const v = await bedrock.latest();
    const entry = { id: name, name, type: 'bedrock', mcVersion: v.version, port: this.nextBedrockPort(), isHub: false, standalone: true };
    if (displayName && String(displayName).trim()) entry.displayName = String(displayName).trim().slice(0, 40);
    this.cfg.servers.push(entry);
    this.busyTarget = entry.id;
    try {
      this._task(`統合版サーバー ${v.version} をダウンロード中...`);
      await bedrock.install(dir, v, { onDownload: this._progress('統合版サーバー'), onTask: (t) => this._task(t) });
      await sd.writeProperties(dir, {
        'server-name': entry.displayName || name,
        'server-port': entry.port,
        // 公式の初期値は「一覧の人だけ入れる」。ほかの種類と同じく、最初はだれでも入れるようにする
        'allow-list': 'false',
        'level-name': 'world',
      }, true);
      if (world) await worldgen.apply({ dir, type: 'bedrock', version: v.version, world });
      this._save();
    } catch (e) {
      this.cfg.servers = this.cfg.servers.filter((s) => s.id !== name);
      this._save();
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
      throw e;
    }
  }

  async _setupVanilla(entry, dir) {
    this._task(`Minecraft ${entry.mcVersion} (公式サーバー) をダウンロード中...`);
    const m = await providers.mojangServer(entry.mcVersion);
    await download(m.url, path.join(dir, 'server.jar'), this._progress('Minecraft本体'), { sha1: m.sha1 });
    entry.jarSha1 = m.sha1;
  }

  /** SpigotはBuildToolsで自分でビルドする必要がある(公式の配布jarがないため) */
  async _setupSpigot(entry, dir) {
    const work = path.join(dir, '.buildtools');
    await fsp.mkdir(work, { recursive: true });
    this._task('Spigot BuildTools をダウンロード中...');
    await download('https://hub.spigotmc.org/jenkins/job/BuildTools/lastSuccessfulBuild/artifact/target/BuildTools.jar', path.join(work, 'BuildTools.jar'), this._progress('BuildTools'));
    const javaPath = await ensureJava(entry.java, this.runtimesDir, (m) => this._task(m));
    this._task(`Spigot ${entry.mcVersion} をビルド中...(初回は5〜15分かかります。そのままお待ちください)`);
    await new Promise((resolve, reject) => {
      const proc = spawn(javaPath, ['-Djava.net.useSystemProxies=true', '-jar', 'BuildTools.jar', '--rev', entry.mcVersion, '--output-dir', dir], { cwd: work, windowsHide: true });
      let last = 0;
      const onData = (buf) => {
        for (const line of buf.toString('utf8').split(/\r?\n/)) {
          if (!line.trim()) continue;
          this._log(entry.id, line);
          const now = Date.now();
          if (now - last > 1500) { last = now; this._task('  ' + line.slice(0, 120)); }
        }
      };
      proc.stdout.on('data', onData);
      proc.stderr.on('data', onData);
      proc.on('error', reject);
      proc.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`Spigotのビルドに失敗しました (コード ${code})\n` + this.getLogs(entry.id).slice(-8).join('\n')))));
    });
    const jar = (await fsp.readdir(dir)).find((f) => /^spigot-.*\.jar$/i.test(f));
    if (!jar) throw new Error('ビルドしたSpigotのjarが見つかりません');
    await fsp.rename(path.join(dir, jar), path.join(dir, 'server.jar'));
    this._task('ビルド用の一時ファイルを片付けています...');
    await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
  }

  async _setupPaper(entry, dir) {
    this._task(`Paper ${entry.mcVersion} を探しています...`);
    const p = await providers.paperBuild(entry.mcVersion);
    entry.build = p.build;
    this._task(`Paper ${entry.mcVersion} (build ${p.build}) をダウンロード中...`);
    await download(p.url, path.join(dir, 'server.jar'), this._progress('Paper'), { sha256: p.sha256 });

    // Paperが自分でダウンロードするMojangの本体を、先にアプリ側で入れておく
    try {
      this._task(`Minecraft ${entry.mcVersion} の本体をダウンロード中...`);
      const m = await providers.mojangServer(entry.mcVersion);
      await download(m.url, path.join(dir, 'cache', `mojang_${entry.mcVersion}.jar`), this._progress('Minecraft本体'), { sha1: m.sha1 });
    } catch (e) {
      this._task(`⚠ Minecraft本体の事前ダウンロードに失敗しました(Paperに任せます): ${e.message}`);
    }

    if (entry.standalone) return; // 単体ならハブ用の設定はいらない

    this._task('初回起動して設定ファイルを作っています...(数分かかることがあります)');
    await this._firstRun(entry.id);

    const file = await cfgFiles.patchVelocityForwarding(dir, this.cfg.secret);
    if (file) this._task(`Velocity転送を有効にしました (${path.basename(file)})`);
    else this._task('⚠ Velocity転送の設定が見つかりませんでした。ハブから移動できない場合は手動設定が必要です');
  }

  async _setupFabric(entry, dir, { pack } = {}) {
    this._task(`Fabric ${entry.mcVersion} を探しています...`);
    const f = await providers.fabricServer(entry.mcVersion, entry.wantLoader);
    entry.loaderVersion = f.loader;
    this._task(`Fabric サーバー (loader ${f.loader}) をダウンロード中...`);
    entry.jar = 'fabric-server-launch.jar';
    await download(f.url, path.join(dir, entry.jar), this._progress('Fabric'));

    // Fabricが読み込むバニラ本体(server.jar)も先に入れておく
    this._task(`Minecraft ${entry.mcVersion} の本体をダウンロード中...`);
    const m = await providers.mojangServer(entry.mcVersion);
    await download(m.url, path.join(dir, 'server.jar'), this._progress('Minecraft本体'), { sha1: m.sha1 });
    entry.jarSha1 = m.sha1;

    const modsDir = path.join(dir, 'mods');
    await fsp.mkdir(modsDir, { recursive: true });
    // modpackならFabric APIはパックに入っている。単体ならプロキシ用MODはいらない
    const slugs = [...(pack ? [] : ['fabric-api']), ...(entry.standalone ? [] : ['fabricproxy-lite'])];
    for (const slug of slugs) {
      this._task(`${slug} をダウンロード中...`);
      const m = await providers.modrinthLatest(slug, { loaders: ['fabric'], gameVersions: [entry.mcVersion] });
      if (m) {
        await download(m.url, path.join(modsDir, m.filename), this._progress(slug));
      } else if (slug === 'fabricproxy-lite') {
        this._task(`⚠ FabricProxy-Lite が ${entry.mcVersion} に対応していないため、ハブから移動できない可能性があります`);
      } else {
        this._task(`⚠ ${slug} が ${entry.mcVersion} に見つかりませんでした`);
      }
    }

    if (entry.standalone) return;
    await fsp.mkdir(path.join(dir, 'config'), { recursive: true });
    await fsp.writeFile(path.join(dir, 'config', 'FabricProxy-Lite.toml'), cfgFiles.fabricProxyToml(this.cfg.secret));
  }

  async _setupForgeLike(entry, dir, { pack } = {}) {
    const isNeo = entry.type === 'neoforge';
    const label = isNeo ? 'NeoForge' : 'Forge';
    this._task(`${label} ${entry.mcVersion} を探しています...`);
    const inst = isNeo ? await providers.neoforgeInstaller(entry.mcVersion, entry.wantLoader) : await providers.forgeInstaller(entry.mcVersion, entry.wantLoader);
    entry.loaderVersion = inst.loader;
    const installer = path.join(dir, 'installer.jar');
    this._task(`${label} ${inst.loader} のインストーラーをダウンロード中...`);
    await download(inst.url, installer, this._progress(label));

    this._task(`${label} をインストール中...(ライブラリのダウンロードで数分かかります)`);
    const javaPath = await ensureJava(entry.java, this.runtimesDir, (m) => this._task(m));
    await this._runInstaller(entry.id, javaPath, dir);
    entry.launchArgs = await this._readLaunchArgs(dir);
    for (const f of ['installer.jar', 'installer.jar.log']) await fsp.rm(path.join(dir, f), { force: true });

    const modsDir = path.join(dir, 'mods');
    await fsp.mkdir(modsDir, { recursive: true });
    if (entry.standalone) return; // 単体ならプロキシ用MODも初回起動もいらない(最初の起動で作られる)

    // Velocityの転送に対応させるMOD (Proxy Compatible Forge)
    this._task('Proxy Compatible Forge (プロキシ対応MOD) をダウンロード中...');
    let pcf = null;
    try {
      pcf = await providers.modrinthLatest('proxy-compatible-forge', { loaders: [entry.type], gameVersions: [entry.mcVersion] });
    } catch (e) {
      this._task('⚠ Proxy Compatible Forge の検索に失敗: ' + e.message);
    }
    if (pcf) await download(pcf.url, path.join(modsDir, pcf.filename), this._progress('PCF'));
    else this._task(`⚠ Proxy Compatible Forge が ${entry.mcVersion} に見つからないため、ハブから移動できない可能性があります`);
    if (pack) return; // modpackはMODを入れてから初回起動する

    this._task('初回起動して設定ファイルを作っています...(MODサーバーは数分かかります)');
    await this._firstRun(entry.id);
    if (pcf) {
      const f = await cfgFiles.patchPcfConfig(dir, this.cfg.secret);
      if (f) this._task(`Velocity転送を有効にしました (${path.basename(f)})`);
      else this._task('⚠ Proxy Compatible Forge の設定ファイルが見つかりませんでした');
    }
  }

  _runInstaller(id, javaPath, dir) {
    return new Promise((resolve, reject) => {
      const proc = spawn(javaPath, ['-Djava.net.useSystemProxies=true', '-jar', 'installer.jar', '--installServer'], { cwd: dir, windowsHide: true });
      let last = 0;
      const onData = (buf) => {
        for (const line of buf.toString('utf8').split(/\r?\n/)) {
          if (!line.trim()) continue;
          this._log(id, line);
          const now = Date.now();
          if (now - last > 800) { last = now; this._task('  ' + line.slice(0, 120)); }
        }
      };
      proc.stdout.on('data', onData);
      proc.stderr.on('data', onData);
      proc.on('error', reject);
      proc.on('exit', (code) => {
        if (code === 0) return resolve();
        const tail = this.getLogs(id).filter((l) => !/^\s+at /.test(l)).slice(-10).join('\n');
        reject(new Error(`インストーラーが失敗しました (コード ${code})\n${tail}`));
      });
    });
  }

  /** run.bat / run.sh から起動に必要な引数を読み取る(バージョンごとの違いを吸収) */
  async _readLaunchArgs(dir) {
    const script = path.join(dir, process.platform === 'win32' ? 'run.bat' : 'run.sh');
    try {
      const text = await fsp.readFile(script, 'utf8');
      for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (!/^java(\.exe)?\s/i.test(line)) continue;
        const tokens = line.split(/\s+/).slice(1).filter((t) => !/^@user_jvm_args\.txt$/i.test(t) && !/^(%\*|"\$@"|\$@|nogui)$/i.test(t));
        if (tokens.length) return tokens;
      }
    } catch { /* 古い形式 */ }
    const jar = (await fsp.readdir(dir)).find((f) => /^(neo)?forge-.*\.jar$/i.test(f) && !/installer/i.test(f));
    if (jar) return ['-jar', jar];
    throw new Error('起動方法(run.bat)が見つかりませんでした');
  }

  /** modpackの中身を入れて、一度起動して確かめる */
  async _installPack(entry, dir, pack) {
    const r = await modpack.install(pack, dir, { task: (m) => this._task(m), cfKey: this.settings().curseforgeKey });
    if (r.clientOnly.length) this._task(`ℹ サーバーでは動かないクライアント専用MODを ${r.clientOnly.length} 個よけました (mods-client-only フォルダ): ${r.clientOnly.slice(0, 8).join(', ')}${r.clientOnly.length > 8 ? ' ほか' : ''}`);
    if (r.failed.length) this._task(`⚠ ダウンロードできなかったファイルが ${r.failed.length} 個あります: ${r.failed.slice(0, 8).join(', ')}${r.failed.length > 8 ? ' ほか' : ''}`);
    // パックに入っていた server.properties より、アプリの接続設定を優先する
    await cfgFiles.setProperties(
      path.join(dir, 'server.properties'),
      entry.standalone
        ? { 'server-port': entry.port, 'server-ip': '' }
        : { 'server-port': entry.port, 'server-ip': '127.0.0.1', 'online-mode': 'false', 'enforce-secure-profile': 'false' }
    );
    await fsp.writeFile(path.join(dir, 'eula.txt'), 'eula=true\n');
    this._save();

    this._task('初回起動して、ちゃんと動くか確かめています...(MODが多いと10分以上かかることがあります)');
    try {
      await this._firstRun(entry.id, PACK_FIRST_RUN_TIMEOUT);
      if (!entry.standalone && ['forge', 'neoforge'].includes(entry.type)) await cfgFiles.patchPcfConfig(dir, this.cfg.secret);
      this._task('✔ 起動できました');
    } catch (e) {
      // modpackはサーバー作成をやり直すのが大変なので、失敗してもサーバーは残す
      this._task('⚠ 初回起動でエラーが出ました。サーバーは作成済みなので、コンソールで原因を確認してください(MODの追加・削除で直ることが多いです)');
      this._task(String(e.message).split('\n').slice(0, 12).join('\n'));
    }
  }

  /** 一度起動して「Done」が出たら止める(設定ファイル生成のため) */
  async _firstRun(id, timeout = FIRST_RUN_TIMEOUT) {
    this.firstRunIds = this.firstRunIds || new Set();
    this.firstRunIds.add(id);
    try {
      return await this._firstRunInner(id, timeout);
    } finally {
      this.firstRunIds.delete(id);
    }
  }

  async _firstRunInner(id, timeout) {
    const result = new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.off('status', onStatus);
        const p = this.procs.get(id);
        if (p) p.kill();
        resolve('timeout');
      }, timeout);
      const onStatus = (sid, st) => {
        if (sid !== id || (st !== 'running' && st !== 'stopped')) return;
        clearTimeout(timer);
        this.off('status', onStatus);
        resolve(st);
      };
      this.on('status', onStatus);
    });
    await this.start(id);
    const st = await result;
    if (st === 'running') {
      await this.stop(id);
      return;
    }
    const logs = this.getLogs(id);
    // スタックトレースの「at ...」行は省いて、原因が書いてある行を優先して見せる
    const important = logs.filter((l) => !/^\s+at |^\s+\.\.\. \d+ more/.test(l)).slice(-15).join('\n');
    throw new Error(`初回起動に失敗しました。\n--- ログ(要点) ---\n${important}`);
  }

  // ---------- 変更・削除 ----------

  async updateServer(id, patch) {
    const e = this.entry(id);
    if (!e) throw new Error('サーバーが見つかりません');
    if (patch.entry !== undefined && id === PROXY_ID) {
      const target = patch.entry ? this.entry(patch.entry) : null;
      if (patch.entry && (!target || target.standalone || patch.entry === PROXY_ID)) throw new Error('そのサーバーは入口にできません');
      e.entry = patch.entry || undefined;
      this._markProxyDirty();
      this._save();
      await this.writeVelocityConfig();
    }
    if (patch.displayName != null) {
      const n = String(patch.displayName).trim().slice(0, 40);
      e.displayName = n || undefined;
    }
    if (patch.memory != null) {
      const mem = Number(patch.memory);
      if (!(mem >= 256 && mem <= 262144)) throw new Error('メモリは 256 MB 以上で指定してください');
      e.memory = Math.round(mem);
    }
    if (patch.minMemory != null) {
      const mem = Math.round(Number(patch.minMemory));
      if (!(mem >= 256)) throw new Error('最小メモリは 256 MB 以上で指定してください');
      e.minMemory = Math.min(mem, e.memory);
    }
    if (e.minMemory && e.minMemory > e.memory) e.minMemory = e.memory;
    if (patch.java != null && id !== PROXY_ID) {
      const j = Number(patch.java);
      if (![8, 11, 16, 17, 21, 25].includes(j)) throw new Error('Javaのバージョンが正しくありません');
      e.java = j;
    }
    if (patch.dismissProblems) { delete e.lastProblems; this.clearLive(id); }
    if (patch.javaArgs != null) e.javaArgs = String(patch.javaArgs).replace(/[\r\n]+/g, ' ').trim().slice(0, 2000) || undefined;
    this._save();
  }

  deleteServer(id) {
    return this._withBusy(async () => {
      const e = this.entry(id);
      if (!e || id === PROXY_ID) throw new Error('このサーバーは削除できません');
      if (e.isHub) throw new Error('ハブは削除できません');
      await this.stop(id);
      await fsp.rm(this.dirOf(id), { recursive: true, force: true });
      this.cfg.servers = this.cfg.servers.filter((s) => s.id !== id);
      if (this.cfg.proxy && this.cfg.proxy.entry === id) delete this.cfg.proxy.entry;
      this.logs.delete(id);
      this.statuses.delete(id);
      this._markProxyDirty();
      this._save();
      await this.writeVelocityConfig();
    });
  }

  async writeVelocityConfig() {
    const p = this.cfg.proxy;
    if (!p) return;
    const dir = this.dirOf(PROXY_ID);
    const hub = this.cfg.servers.find((s) => s.isHub);
    // 最初に入るサーバー(入れなかったらハブへ)
    const entry = p.entry && this.cfg.servers.some((s) => s.id === p.entry && !s.standalone) ? p.entry : null;
    const tryList = [...new Set([entry, hub && hub.id].filter(Boolean))];
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(
      path.join(dir, 'velocity.toml'),
      cfgFiles.velocityToml({ port: p.port, servers: this.cfg.servers.filter((s) => !s.standalone), tryList })
    );
    await fsp.writeFile(path.join(dir, 'forwarding.secret'), this.cfg.secret);
  }

  // ---------- 起動・停止 ----------

  async start(id) {
    const e = this.entry(id);
    if (!e) throw new Error('サーバーが見つかりません');
    if (this.procs.has(id)) return;
    const dir = this.dirOf(id);
    const isProxy = id === PROXY_ID;
    // 同じポートのサーバーが動いていたら起動しない
    const clashPort = [e.port, e.bedrockPort].filter(Boolean).find((p) => this.portUsers(p, id).some((s) => this.procs.has(s.id)));
    const clash = clashPort && this.portUsers(clashPort, id).find((s) => this.procs.has(s.id));
    if (clash && !isProxy && clashPort === e.port) {
      // 画面に「ポートを変えて起動」のボタンを出す
      e.lastProblems = { time: Date.now(), crashed: false, problems: [portProblem(e, this._problemCtx(id, e))] };
      this._save();
    }
    if (clash) throw new Error(`ポート ${clashPort} は「${clash.displayName || clash.name || 'プロキシ'}」が使っています。そちらを止めるか、設定でポートを変えてください`);

    if (isProxy) {
      await this.writeVelocityConfig();
      this.cfg.proxyDirty = false;
      this._save();
    }
    // ハブ経由か単体かに合わせて設定を直す。設定ファイルがまだないときは、起動後に書いて再起動する
    const configReady = isProxy ? true : await this._applyConnectionConfig(e, dir);
    // 本体のjarが壊れていないか確かめる(壊れていたらダウンロードし直す)
    if (!isProxy && e.jarSha1) {
      const jar = path.join(dir, 'server.jar');
      const ok = await hashFile(jar).then((h) => h === e.jarSha1).catch(() => false);
      if (!ok) {
        this._log(id, '[manager] server.jar が壊れていたので、ダウンロードし直します...');
        await this._repairJar(e).catch((err) => this._log(id, '[manager] ダウンロードし直せませんでした: ' + err.message));
      }
    }

    this._setStatus(id, 'starting');
    const isBedrock = e.type === 'bedrock';
    let javaPath;
    if (!isBedrock) try {
      javaPath = await ensureJava(e.java || 21, this.runtimesDir, (m) => this._log(id, '[manager] ' + m));
    } catch (err) {
      this._log(id, '[manager] Javaの準備に失敗: ' + err.message);
      this._setStatus(id, 'stopped');
      throw err;
    }

    const minMem = Math.max(256, Math.min(e.minMemory || e.memory, e.memory)) || 256;
    const extra = [...splitArgs(this.settings().javaArgs), ...splitArgs(e.javaArgs)];
    const args = [
      `-Xms${minMem}M`,
      `-Xmx${e.memory}M`,
      ...extra,
      '-Dfile.encoding=UTF-8',
      '-Dstdout.encoding=UTF-8',
      '-Dstderr.encoding=UTF-8',
      '-Djava.net.useSystemProxies=true',
    ];
    if (e.launchArgs) args.push(...e.launchArgs);
    else args.push('-jar', isProxy ? 'velocity.jar' : e.jar || 'server.jar');
    if (!isProxy) args.push('nogui');

    this._log(id, isBedrock ? `[manager] 起動します: 統合版サーバー ${e.mcVersion}` : `[manager] 起動します: java ${args.join(' ')}`);
    const proc = isBedrock
      ? spawn(path.join(dir, bedrock.exeName()), [], { cwd: dir, windowsHide: true, env: { ...process.env, LD_LIBRARY_PATH: '.' } })
      : spawn(javaPath, args, { cwd: dir, windowsHide: true });
    this.procs.set(id, proc);
    const runLines = [];
    let everRunning = false;

    const reader = () => {
      let rest = '';
      return (buf) => {
        const text = rest + buf.toString('utf8');
        const lines = text.split(/\r?\n/);
        rest = lines.pop();
        for (const raw of lines) {
          const line = raw.replace(ANSI, '');
          if (!line.trim()) continue;
          this._log(id, line);
          if (runLines.length < 400) runLines.push(line);
          if (isBedrock) this._bedrockLine(e, line);
          else if (!isProxy && !line.startsWith('[manager]') && !(this.firstRunIds && this.firstRunIds.has(id))) {
            const memo = this.watchMemo.get(id) || {};
            this.watchMemo.set(id, memo);
            const p = watch(line, e, memo);
            if (p) this._addLive(id, p);
          }
          if (this.statusOf(id) === 'starting' && (isBedrock ? /\bServer started\.\s*$/ : /Done \(\d/).test(line)) {
            everRunning = true;
            if (e.lastProblems) { delete e.lastProblems; this._save(); }
            this._setStatus(id, 'running');
            this.watchMemo.set(id, {});
            if (!configReady) this._afterFirstStart(id, e, dir);
          }
        }
      };
    };
    proc.stdout.on('data', reader());
    proc.stderr.on('data', reader());

    const finish = (msg, code) => {
      if (this.procs.get(id) !== proc) return;
      const requested = this.statusOf(id) === 'stopping';
      this.procs.delete(id);
      this.live.delete(id);
      this.watchMemo.delete(id);
      this._log(id, msg);
      this._setStatus(id, 'stopped');
      this.emit('exit', id, { requested, code, everRunning });
      // 本体のjarが壊れている時は、下で自動で入れ直す。直している間は、直すボタンを出さない(二重に動くとぶつかる)
      const autoRepair = !everRunning && !e._repairTried && CORRUPT_JAR.test(runLines.join('\n'));
      // 起動できなかった・落ちたときは原因を調べる
      if (autoRepair) delete e.lastProblems;
      else if (!requested && !isProxy && (!everRunning || code !== 0) && !(this.firstRunIds && this.firstRunIds.has(id))) {
        const ctx = this._problemCtx(id, e);
        // 前に起動した時のログをまぜると、もう直した問題をまた出してしまう。今回の分だけを見る
        const all = this.logs.get(id) || [];
        const from = all.findLastIndex((l) => l.startsWith('[manager] 起動します'));
        const problems = diagnose(all.slice(Math.max(0, from)).slice(-900), e, ctx);
        e.lastProblems = { time: Date.now(), crashed: everRunning, problems };
        if (problems.length) this._log(id, `[manager] 🔎 原因の候補: ${problems.map((p) => p.title).join(' / ')} (画面上の案内を見てください)`);
        this._save();
      }
      if (requested || isProxy || (this.firstRunIds && this.firstRunIds.has(id))) return;
      // jarが壊れていて起動できなかった → 直してもう一度
      if (autoRepair) {
        e._repairTried = true;
        this._log(id, '[manager] サーバー本体のファイルが壊れているようです。ダウンロードし直して、もう一度起動します...');
        this._repairJar(e)
          .then(() => this.start(id))
          .catch((err) => this._log(id, '[manager] 直せませんでした: ' + err.message))
          .finally(() => { setTimeout(() => { delete e._repairTried; }, 60000); });
        return;
      }
      // 落ちたら自動で再起動 (設定でONのとき。10分に3回まで)
      if (everRunning && code !== 0 && this.settings().autoRestart) {
        const now = Date.now();
        e._crashes = (e._crashes || []).filter((t) => now - t < 10 * 60 * 1000);
        if (e._crashes.length >= 3) { this._log(id, '[manager] 短い時間に何度も落ちたので、自動再起動をやめました'); return; }
        e._crashes.push(now);
        this._log(id, '[manager] サーバーが落ちたので、5秒後に自動で再起動します');
        setTimeout(() => { if (!this.procs.has(id)) this.start(id).catch(() => {}); }, 5000);
      }
    };
    proc.on('error', (err) => finish('[manager] 起動エラー: ' + err.message, -1));
    proc.on('exit', (code) => finish(`[manager] 終了しました (コード ${code})`, code));
  }

  /** 入った人の名前とXUIDを覚えておく(オペレーターの設定に使う) */
  _bedrockLine(e, line) {
    const p = bedrock.parsePlayer(line);
    if (!p || !p.joined || !p.xuid || (e.knownPlayers || {})[p.xuid] === p.name) return;
    e.knownPlayers = { ...e.knownPlayers, [p.xuid]: p.name };
    this._save();
  }

  stop(id) {
    const proc = this.procs.get(id);
    if (!proc) return Promise.resolve();
    this._setStatus(id, 'stopping');
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this._log(id, '[manager] 応答がないので強制終了します');
        proc.kill();
      }, STOP_TIMEOUT);
      proc.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
      try {
        proc.stdin.write((id === PROXY_ID ? 'end' : 'stop') + '\n');
      } catch {
        proc.kill();
      }
    });
  }

  /** サーバーを起動して、プロキシが止まっていればプロキシも起動する(入れない事故を防ぐ) */
  async startWithProxy(id) {
    await this.start(id);
    const e = this.entry(id);
    if (id !== PROXY_ID && !(e && e.standalone) && this.cfg.proxy && !this.procs.has(PROXY_ID)) {
      this._log(id, '[manager] 起動が終わったら、プレイヤーが入れるようにプロキシも起動します');
      await this.waitRunning(id);
      await this.start(PROXY_ID);
    }
  }

  /** サーバーが「稼働中」になるまで待つ(最大10分) */
  waitRunning(id, timeout = 10 * 60 * 1000) {
    if (this.statusOf(id) === 'running') return Promise.resolve(true);
    return new Promise((resolve) => {
      const t = setTimeout(() => { this.off('status', on); resolve(false); }, timeout);
      const on = (sid, st) => {
        if (sid !== id || (st !== 'running' && st !== 'stopped')) return;
        clearTimeout(t);
        this.off('status', on);
        resolve(st === 'running');
      };
      this.on('status', on);
    });
  }

  /** 壊れたサーバー本体(server.jar)をダウンロードし直す */
  async _repairJar(e) {
    const dir = this.dirOf(e.id);
    const log = (m) => this._log(e.id, '[manager] ' + m);
    if (e.type === 'vanilla' || e.type === 'fabric') {
      const m = await providers.mojangServer(e.mcVersion);
      log(`Minecraft ${e.mcVersion} の本体をダウンロードし直しています...`);
      await download(m.url, path.join(dir, 'server.jar'), null, { sha1: m.sha1 });
      e.jarSha1 = m.sha1;
    } else if (e.type === 'paper') {
      const p = await providers.paperBuild(e.mcVersion);
      log(`Paper ${e.mcVersion} (build ${p.build}) をダウンロードし直しています...`);
      await download(p.url, path.join(dir, 'server.jar'), null, { sha256: p.sha256 });
      e.build = p.build;
      const m = await providers.mojangServer(e.mcVersion).catch(() => null);
      if (m) await download(m.url, path.join(dir, 'cache', `mojang_${e.mcVersion}.jar`), null, { sha1: m.sha1 }).catch(() => {});
    } else {
      throw new Error(`${e.type} は自動で直せません。サーバーを作り直してください`);
    }
    this._save();
    log('ダウンロードし直しました');
  }

  /** サーバー名(フォルダ名・/server の名前)を変える */
  renameServer(id, newName) {
    return this._withBusy(async () => {
      const e = this.entry(id);
      if (!e || id === PROXY_ID) throw new Error('このサーバーは名前を変えられません');
      const name = String(newName || '').trim().toLowerCase();
      if (!/^[a-z0-9_-]{1,32}$/.test(name)) throw new Error('サーバー名は半角の英小文字・数字・「-」「_」で32文字までにしてください');
      if (name === id) return;
      if (name === PROXY_ID || this.entry(name)) throw new Error(`「${name}」はすでに使われています`);
      if (this.procs.has(id)) { this._task('サーバーを止めています...'); await this.stop(id); }
      this.busyTarget = id;
      await fsp.rename(this.dirOf(id), this.dirOf(name)).catch((err) => {
        throw new Error('フォルダの名前を変えられませんでした(ファイルを開いているアプリがあれば閉じてください): ' + err.message);
      });
      e.id = name;
      e.name = name;
      for (const map of [this.logs, this.statuses]) if (map.has(id)) { map.set(name, map.get(id)); map.delete(id); }
      if (this.iconCache) this.iconCache.delete(id);
      if (this.cfg.proxy && this.cfg.proxy.entry === id) this.cfg.proxy.entry = name;
      this._markProxyDirty();
      this._save();
      await this.writeVelocityConfig();
      this._task(`✅ サーバー名を「${name}」に変えました${e.standalone ? '' : `。プロキシを再起動すると /server ${name} で入れます`}`);
    });
  }

  /** ハブ経由か単体かに合わせて、Paperの転送設定 / PCFの設定を書く。設定ファイルがなければ false */
  async _applyConnectionConfig(e, dir) {
    try {
      if (e.type === 'paper') return !!(await cfgFiles.patchVelocityForwarding(dir, this.cfg.secret, !e.standalone));
      if (['forge', 'neoforge'].includes(e.type) && !e.standalone) return !!(await cfgFiles.patchPcfConfig(dir, this.cfg.secret));
    } catch { /* */ }
    return true;
  }

  async _afterFirstStart(id, e, dir) {
    if (this.firstRunIds && this.firstRunIds.has(id)) return;
    if (!(await this._applyConnectionConfig(e, dir))) return;
    this._log(id, `[manager] ${e.standalone ? '単体' : 'ハブ経由'}用の設定を書き込みました。反映するために自動で再起動します`);
    // 待っている間に止められたら、起動し直さない
    setTimeout(() => { if (this.statusOf(id) === 'running') this.restart(id).catch((err) => this._log(id, '[manager] 再起動に失敗: ' + err.message)); }, 1000);
  }

  /** サーバーを「ハブ経由」と「単体」の間で移動する */
  setConnection(id, standalone) {
    standalone = !!standalone;
    return this._withBusy(async () => {
      const e = this.entry(id);
      if (!e || id === PROXY_ID) throw new Error('このサーバーは移動できません');
      if (e.isHub) throw new Error('ハブは単体に移動できません');
      if (!!e.standalone === standalone) return;
      if (!standalone) {
        if (!this.cfg.proxy) throw new Error('ハブネットワークがまだありません。先にネットワークを作成してください');
        if (STANDALONE_TYPES.includes(e.type)) throw new Error(`${{ vanilla: 'Vanilla', spigot: 'Spigot', bedrock: '統合版サーバー' }[e.type]} はハブの転送に対応していないため、ハブに移動できません(Paper なら移動できます)`);
      }
      const label = e.displayName || e.name;
      this.busyTarget = id;
      if (this.procs.has(id)) {
        this._task(`「${label}」を止めています...`);
        await this.stop(id);
      }
      const dir = this.dirOf(id);
      const oldPort = e.port;
      e.standalone = standalone;
      e.port = this._nextPort(standalone);
      this._task(`「${label}」を${standalone ? '単体' : 'ハブ経由'}に移動しています... (ポート ${oldPort} → ${e.port})`);

      await cfgFiles.setProperties(
        path.join(dir, 'server.properties'),
        standalone
          ? { 'server-port': e.port, 'server-ip': '', 'online-mode': 'true' }
          : { 'server-port': e.port, 'server-ip': '127.0.0.1', 'online-mode': 'false', 'enforce-secure-profile': 'false' }
      );
      if (e.type === 'fabric') {
        await this._toggleProxyMod(e, dir, 'fabricproxy-lite', /^fabricproxy[-_ ]?lite/i, !standalone);
        if (!standalone) {
          await fsp.mkdir(path.join(dir, 'config'), { recursive: true });
          await fsp.writeFile(path.join(dir, 'config', 'FabricProxy-Lite.toml'), cfgFiles.fabricProxyToml(this.cfg.secret));
        }
      } else if (['forge', 'neoforge'].includes(e.type)) {
        await this._toggleProxyMod(e, dir, 'proxy-compatible-forge', /^(proxy[-_ ]?compatible[-_ ]?forge|pcf)[-_.]/i, !standalone);
      }
      await this._applyConnectionConfig(e, dir);
      if (standalone && this.cfg.proxy && this.cfg.proxy.entry === id) delete this.cfg.proxy.entry;

      this._markProxyDirty();
      this._save();
      await this.writeVelocityConfig();
      this._task(standalone
        ? `✅ 「${label}」を単体サーバーにしました。Minecraftから「localhost:${e.port}」で入れます`
        : `✅ 「${label}」をハブ経由にしました。プロキシを再起動すると /server ${e.name} で移動できます`);
    });
  }

  /** プロキシ用MOD(FabricProxy-Lite / PCF)を入れる・外す */
  async _toggleProxyMod(e, dir, slug, re, on) {
    const modsDir = path.join(dir, 'mods');
    await fsp.mkdir(modsDir, { recursive: true });
    const files = (await fsp.readdir(modsDir)).filter((f) => re.test(f) && /\.jar(\.disabled)?$/i.test(f));
    if (on) {
      if (files.some((f) => /\.jar$/i.test(f))) return;
      const off = files.find((f) => /\.disabled$/i.test(f));
      if (off) {
        await fsp.rename(path.join(modsDir, off), path.join(modsDir, off.replace(/\.disabled$/i, '')));
        return;
      }
      this._task(`${slug} (プロキシ対応MOD) をダウンロード中...`);
      const m = await providers.modrinthLatest(slug, { loaders: [e.type], gameVersions: [e.mcVersion] }).catch(() => null);
      if (m) await download(m.url, path.join(modsDir, m.filename), this._progress(slug));
      else this._task(`⚠ ${slug} が ${e.mcVersion} に見つからないため、ハブから移動できない可能性があります`);
    } else {
      for (const f of files.filter((x) => /\.jar$/i.test(x))) {
        await fsp.rename(path.join(modsDir, f), path.join(modsDir, f + '.disabled')).catch(() => {});
      }
    }
  }

  async restart(id) {
    await this.stop(id);
    await this.start(id);
  }

  command(id, cmd) {
    const proc = this.procs.get(id);
    if (!proc) throw new Error('サーバーが起動していません');
    cmd = String(cmd || '').replace(/^\//, '').trim();
    if (!cmd) return;
    this._log(id, '> ' + cmd);
    proc.stdin.write(cmd + '\n');
  }

  /** scope: 'hub' = ハブ側だけ / 'standalone' = 単体だけ / なし = 全部 */
  async startAll(scope) {
    const inScope = (s) => !scope || (scope === 'standalone' ? !!s.standalone : !s.standalone);
    const order = this.cfg.servers.filter(inScope).sort((a, b) => (b.isHub ? 1 : 0) - (a.isHub ? 1 : 0));
    for (const s of order) await this.start(s.id).catch(() => {});
    if (scope === 'standalone') return;
    // ハブ側のサーバーが起動しきってからプロキシを起動する
    await Promise.all(order.filter((s) => !s.standalone).map((s) => this.waitRunning(s.id)));
    if (this.cfg.proxy) await this.start(PROXY_ID).catch(() => {});
  }

  async stopAll(scope) {
    if (scope !== 'standalone') await this.stop(PROXY_ID);
    const ids = [...this.procs.keys()].filter((id) => {
      if (!scope || id === PROXY_ID) return true;
      const e = this.entry(id);
      return e && (scope === 'standalone' ? !!e.standalone : !e.standalone);
    });
    await Promise.all(ids.map((id) => this.stop(id)));
  }
}

module.exports = { Manager, PROXY_ID, STANDALONE_TYPES };
