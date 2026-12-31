// modpack書き出し・サーバー取り込み・ハブメニュー自動作成・Geyser・Chunky・フォルダ
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { download, fetchJson } = require('./net');
const providers = require('./providers');
const { collect, writeZip } = require('./zipwriter');
const { Zip } = require('./zip');
const sd = require('./serverdata');
const bedrock = require('./bedrock');
const { cmpVer } = require('./versions');
const { requiredJava } = require('./java');

const PROXY_ID = 'proxy';
const UA = 'MCServerManager (desktop app)';
const MODRINTH = 'https://api.modrinth.com/v2';
const MOD_TYPES = ['fabric', 'forge', 'neoforge'];
const AIKAR = '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:G1HeapWastePercent=5 -XX:G1MixedGCCountTarget=4 -XX:InitiatingHeapOccupancyPercent=15 -XX:G1MixedGCLiveThresholdPercent=90 -XX:G1RSetUpdatingPauseTimePercent=5 -XX:SurvivorRatio=32 -XX:+PerfDisableSharedMem -XX:MaxTenuringThreshold=1 -Dusing.aikars.flags=https://mcflags.emc.gs -Daikars.new.flags=true';
/** 最新のGeyserよりこれ以上古い版は、今の統合版に対応していないとみなす(日) */
const GEYSER_OLD_DAYS = 60;
/** Geyserを動かすのに必要なJava */
const GEYSER_JAVA = 21;
const MENU_ID = 'mcsm-servers';

const hashOf = (buf, algo) => crypto.createHash(algo).update(buf).digest('hex');

class More {
  constructor(manager) {
    this.m = manager;
    // サーバーの状態が変わったら、ハブの自動メニューの表示を書き換える
    manager.on('status', (id, st) => {
      if (st === 'running' || st === 'stopped') {
        clearTimeout(this._menuTimer);
        this._menuTimer = setTimeout(() => this.refreshHubMenu().catch(() => {}), 3000);
      }
    });
  }

  get cfg() { return this.m.cfg; }
  label(e) { return e.id === PROXY_ID ? 'プロキシ' : e.displayName || e.name; }
  _need(id) {
    const e = this.m.entry(id);
    if (!e) throw new Error('サーバーが見つかりません');
    return e;
  }

  // ======================= 1. 友達用modpack =======================

  /** サーバーのMODから .mrpack を作る */
  async exportMrpack(id, dest, { includeConfig = true, includeClientOnly = true, name, version = '1.0.0' } = {}) {
    const e = this._need(id);
    if (!MOD_TYPES.includes(e.type)) throw new Error('MODサーバー(Fabric / Forge / NeoForge)で使えます');
    const dir = this.m.dirOf(id);
    const task = (msg) => this.m._task(msg);
    const jars = [];
    for (const sub of ['mods', ...(includeClientOnly ? ['mods-client-only'] : [])]) {
      let names = [];
      try { names = (await fsp.readdir(path.join(dir, sub))).filter((f) => /\.jar$/i.test(f)); } catch { /* */ }
      for (const f of names) jars.push({ name: f, abs: path.join(dir, sub, f), clientOnly: sub !== 'mods' });
    }
    if (!jars.length) throw new Error('MODが入っていません');
    task(`MOD ${jars.length} 個を調べています...`);
    for (const j of jars) {
      const buf = await fsp.readFile(j.abs);
      j.sha1 = hashOf(buf, 'sha1');
      j.sha512 = hashOf(buf, 'sha512');
      j.size = buf.length;
    }
    // Modrinthにあるものはダウンロード先を書くだけ。ないものはファイルごと入れる
    let found = {};
    try {
      const res = await fetch(`${MODRINTH}/version_files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
        body: JSON.stringify({ hashes: jars.map((j) => j.sha1), algorithm: 'sha1' }),
      });
      if (res.ok) found = await res.json();
    } catch { /* オフラインなら全部同梱 */ }
    // サーバーでいらないMOD(クライアント専用)は client だけ required にする
    const projectIds = [...new Set(Object.values(found).map((v) => v.project_id))];
    const projects = {};
    for (let i = 0; i < projectIds.length; i += 100) {
      try {
        const r = await fetch(`${MODRINTH}/projects?ids=${encodeURIComponent(JSON.stringify(projectIds.slice(i, i + 100)))}`, { headers: { 'User-Agent': UA } });
        if (r.ok) for (const p of await r.json()) projects[p.id] = p;
      } catch { /* */ }
    }
    const files = [];
    const entries = [];
    let linked = 0;
    for (const j of jars) {
      const v = found[j.sha1];
      const file = v && (v.files || []).find((f) => f.hashes && f.hashes.sha1 === j.sha1);
      if (file) {
        const p = projects[v.project_id] || {};
        files.push({
          path: `mods/${j.name}`,
          hashes: { sha1: j.sha1, sha512: j.sha512 },
          env: { client: p.client_side === 'unsupported' ? 'unsupported' : 'required', server: j.clientOnly || p.server_side === 'unsupported' ? 'unsupported' : 'required' },
          downloads: [file.url],
          fileSize: j.size,
        });
        linked++;
      } else {
        entries.push({ rel: `overrides/mods/${j.name}`, abs: j.abs });
      }
    }
    if (includeConfig) {
      for (const sub of ['config', 'defaultconfigs', 'kubejs', 'resourcepacks']) {
        if (!fs.existsSync(path.join(dir, sub))) continue;
        const list = await collect(dir, [sub], (rel) => /(^|\/)(logs|backups?)(\/|$)/i.test(rel));
        for (const f of list) entries.push({ rel: `overrides/${f.rel}`, abs: f.abs, mtime: f.mtime });
      }
    }
    const deps = { minecraft: e.mcVersion };
    if (e.type === 'fabric') deps['fabric-loader'] = e.loaderVersion;
    if (e.type === 'forge') deps.forge = String(e.loaderVersion || '').replace(new RegExp(`^${e.mcVersion.replace(/\./g, '\\.')}-`), '');
    if (e.type === 'neoforge') deps.neoforge = e.loaderVersion;
    const index = {
      formatVersion: 1,
      game: 'minecraft',
      versionId: version,
      name: name || `${this.label(e)} (サーバー用)`,
      summary: `Shardhub で「${this.label(e)}」から作ったmodpack`,
      files,
      dependencies: deps,
    };
    entries.unshift({ rel: 'modrinth.index.json', data: JSON.stringify(index, null, 2) });
    task('modpackを書き出しています...');
    await writeZip(dest, entries);
    task(`✅ modpackを書き出しました (MOD ${jars.length}個: Modrinthから ${linked}個 / 同梱 ${jars.length - linked}個)`);
    return { total: jars.length, linked, bundled: jars.length - linked, file: dest };
  }

  // ======================= 3. 今あるサーバーの取り込み =======================

  /** フォルダを調べて、種類・バージョンを推測する */
  async analyzeFolder(dir) {
    const st = await fsp.stat(dir).catch(() => null);
    if (!st || !st.isDirectory()) throw new Error('フォルダが見つかりません');
    const names = await fsp.readdir(dir);
    const has = (n) => names.includes(n);
    const lower = names.map((n) => n.toLowerCase());
    const info = { dir, type: null, mcVersion: null, loaderVersion: null, jar: null, port: null, name: path.basename(dir), worlds: [], mods: 0, plugins: 0 };
    const props = Object.fromEntries(await sd.readProperties(dir).catch(() => []));
    if (props['server-port']) info.port = Number(props['server-port']);
    const level = props['level-name'] || 'world';
    for (const w of [level, `${level}_nether`, `${level}_the_end`]) if (has(w)) info.worlds.push(w);
    try { info.mods = (await fsp.readdir(path.join(dir, 'mods'))).filter((f) => f.endsWith('.jar')).length; } catch { /* */ }
    try { info.plugins = (await fsp.readdir(path.join(dir, 'plugins'))).filter((f) => f.endsWith('.jar')).length; } catch { /* */ }

    const libDir = async (...p) => { try { return await fsp.readdir(path.join(dir, 'libraries', ...p)); } catch { return []; } };
    let v;
    if ((v = await libDir('net', 'neoforged', 'neoforge')).length) {
      info.type = 'neoforge';
      info.loaderVersion = v.sort().pop();
      const { neoToMc } = require('./modpack');
      info.mcVersion = neoToMc(info.loaderVersion);
    } else if ((v = await libDir('net', 'minecraftforge', 'forge')).length) {
      info.type = 'forge';
      const last = v.sort().pop();
      info.mcVersion = last.split('-')[0];
      info.loaderVersion = last.split('-').slice(1).join('-');
    } else if (lower.some((n) => /^fabric-server-(launch|mc\.)/.test(n)) || has('.fabric')) {
      info.type = 'fabric';
      info.jar = names.find((n) => /^fabric-server-(launch|mc\.).*\.jar$/i.test(n)) || null;
      const m = /mc\.([\d.]+)-loader\.([\d.]+)/.exec(info.jar || '');
      if (m) { info.mcVersion = m[1]; info.loaderVersion = m[2]; }
    } else if (has('config') && fs.existsSync(path.join(dir, 'config', 'paper-global.yml')) || has('paper.yml') || lower.some((n) => /^paper.*\.jar$/.test(n))) {
      info.type = 'paper';
      info.jar = names.find((n) => /^paper.*\.jar$/i.test(n)) || (has('server.jar') ? 'server.jar' : null);
    } else if (has('spigot.yml') || lower.some((n) => /^spigot.*\.jar$/.test(n))) {
      info.type = 'spigot';
      info.jar = names.find((n) => /^spigot.*\.jar$/i.test(n)) || (has('server.jar') ? 'server.jar' : null);
    } else if (has('server.jar') || lower.some((n) => /^minecraft_server.*\.jar$/.test(n))) {
      info.type = 'vanilla';
      info.jar = has('server.jar') ? 'server.jar' : names.find((n) => /^minecraft_server.*\.jar$/i.test(n));
    }
    // jarの中の version.json / versions.list からバージョンを読む
    if (!info.mcVersion) {
      for (const j of [info.jar, 'server.jar', ...names.filter((n) => /\.jar$/i.test(n))].filter(Boolean)) {
        try {
          const z = new Zip(path.join(dir, j));
          const vj = z.readJson('version.json');
          const vl = z.readText('META-INF/versions.list');
          z.close();
          if (vj && (vj.id || vj.name)) { info.mcVersion = String(vj.id || vj.name).split(' ')[0]; break; }
          if (vl) { const m = /\t([\d.]+)\t/.exec(vl) || /([\d]+\.[\d.]+)/.exec(vl); if (m) { info.mcVersion = m[1]; break; } }
        } catch { /* */ }
      }
    }
    if (!info.mcVersion) {
      const m = /([1-9]\.\d+(?:\.\d+)?)/.exec(info.jar || '');
      if (m) info.mcVersion = m[1];
    }
    return info;
  }

  /** フォルダをコピーして、このアプリのサーバーとして登録する */
  async importFolder({ dir, name, displayName, type, mcVersion, memory, standalone = true }) {
    name = String(name || '').trim().toLowerCase();
    if (!/^[a-z0-9_-]{1,32}$/.test(name)) throw new Error('サーバー名は半角の英小文字・数字・「-」「_」で32文字までにしてください');
    if (name === PROXY_ID || this.m.entry(name)) throw new Error(`「${name}」はすでに使われています`);
    if (!['paper', 'spigot', 'vanilla', 'fabric', 'forge', 'neoforge'].includes(type)) throw new Error('サーバーの種類を選んでください');
    if (!mcVersion) throw new Error('Minecraftのバージョンを入れてください');
    if (!standalone && !this.cfg.proxy) throw new Error('ハブネットワークがまだありません');
    const info = await this.analyzeFolder(dir);
    const dest = this.m.dirOf(name);
    if (path.resolve(dir).toLowerCase() === path.resolve(dest).toLowerCase()) throw new Error('同じフォルダです');
    this.m._task('フォルダをコピーしています...(大きいと時間がかかります)');
    let n = 0;
    await fsp.cp(dir, dest, {
      recursive: true,
      filter: (from) => {
        const rel = path.relative(dir, from).split(path.sep).join('/');
        if (/(^|\/)session\.lock$/.test(rel) || /^(logs|crash-reports)(\/|$)/.test(rel)) return false;
        if (++n % 500 === 0) this.m._task(`コピー中: ${n} ファイル`);
        return true;
      },
    });
    const entry = {
      id: name, name, type, mcVersion: String(mcVersion), memory: Math.round(Number(memory) || this.m.settings().defaultMemory || 4096),
      minMemory: this.m.settings().defaultMinMemory || 1024, standalone: !!standalone || ['vanilla', 'spigot'].includes(type),
      java: requiredJava(String(mcVersion)), created: Date.now(),
    };
    if (displayName && String(displayName).trim()) entry.displayName = String(displayName).trim().slice(0, 40);
    if (info.loaderVersion) entry.loaderVersion = info.loaderVersion;
    if (['forge', 'neoforge'].includes(type)) {
      try { entry.launchArgs = await this.m._readLaunchArgs(dest); } catch { /* run.bat がない古いForge */ }
      if (!entry.launchArgs) {
        const jar = (await fsp.readdir(dest)).find((f) => /^(forge|neoforge).*\.jar$/i.test(f) && !/installer/i.test(f));
        if (jar) entry.jar = jar;
        else throw new Error('Forge/NeoForgeの起動方法が分かりませんでした (run.bat か forge-*.jar がありません)');
      }
    } else if (info.jar && info.jar !== 'server.jar') entry.jar = info.jar;
    const wanted = info.port && !this.m.portUsers(info.port).length ? info.port : null;
    entry.port = entry.standalone ? wanted || this.m._nextPort(true) : this.m._nextPort(false);
    if (entry.port > entry.memory * 0 && entry.minMemory > entry.memory) entry.minMemory = entry.memory;
    this.cfg.servers.push(entry);
    await sd.writeProperties(dest, entry.standalone
      ? { 'server-port': entry.port }
      : { 'server-port': entry.port, 'server-ip': '127.0.0.1', 'online-mode': 'false', 'enforce-secure-profile': 'false' });
    await fsp.writeFile(path.join(dest, 'eula.txt'), 'eula=true\n');
    this.m._markProxyDirty();
    this.m._save();
    await this.m.writeVelocityConfig();
    this.m._task(`✅ 「${entry.displayName || name}」を取り込みました (ポート ${entry.port})`);
    return name;
  }

  // ======================= 4. ハブのメニュー自動作成 =======================

  _menuMaterial(e) {
    return { paper: 'MAP', spigot: 'WATER_BUCKET', vanilla: 'GRASS_BLOCK', fabric: 'LOOM', forge: 'ANVIL', neoforge: 'ANVIL' }[e.type] || 'COMPASS';
  }

  _buildMenu(opts) {
    const targets = this.cfg.servers.filter((s) => !s.standalone && !s.isHub);
    const status = (s) => this.m.statusOf(s.id);
    const T_ = global.mcsmTr || String;
    const statusLine = (s) => T_({ running: '&a● オンライン', starting: '&e● 起動中', stopping: '&e● 停止中' }[status(s)] || '&c● オフライン');
    const rows = Math.max(1, Math.min(6, Math.ceil((targets.length + 2) / 9) + 1));
    const items = [];
    const slots = [];
    // 真ん中から並べる
    const perRow = 7;
    targets.forEach((s, i) => {
      const r = 1 + Math.floor(i / perRow);
      const c = 1 + (i % perRow);
      slots.push(Math.min(rows * 9 - 1, r * 9 + c));
    });
    targets.forEach((s, i) => {
      const typeLabel = { paper: 'Paper', spigot: 'Spigot', vanilla: 'Vanilla', fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge' }[s.type] || s.type;
      items.push({
        slot: slots[i],
        material: (opts.materials && opts.materials[s.id]) || this._menuMaterial(s),
        name: `&b&l${this.label(s)}`,
        lore: [statusLine(s), `&7${typeLabel} ${s.mcVersion}`, MOD_TYPES.includes(s.type) ? T_('&6MODが必要です') : '', T_('&eクリックで移動')].filter(Boolean),
        glow: status(s) === 'running',
        commands: [`server ${s.id}`],
        mode: 'player',
      });
    });
    return { id: MENU_ID, title: opts.title || (global.mcsmTr || String)('&8サーバーを選ぶ'), command: opts.command || 'servers', rows, items, auto: true };
  }

  async hubMenuInfo() {
    const hub = this.cfg.servers.find((s) => s.isHub);
    if (!hub) return { hub: null };
    const a = await this.m.getActions(hub.id).catch(() => null);
    const menu = a && (a.data.menus || []).find((x) => x.id === MENU_ID);
    return { hub: hub.id, installed: !!(a && a.installed), menu: menu ? { command: menu.command, title: menu.title, count: (menu.items || []).length } : null, giveItem: !!(a && (a.data.items || []).find((x) => x.id === MENU_ID + '-item')) };
  }

  /** ハブに「サーバーを選ぶ」メニュー(とコンパス)を作る */
  async createHubMenu({ command = 'servers', title, withItem = true } = {}) {
    const hub = this.cfg.servers.find((s) => s.isHub);
    if (!hub) throw new Error('ハブがありません');
    const a = await this.m.getActions(hub.id);
    if (!a.installed) await this.m.installActionsPlugin(hub.id, await fsp.readFile(this.m.bundledActionsJar));
    const data = a.data;
    data.menus = (data.menus || []).filter((x) => x.id !== MENU_ID);
    const prev = (a.data.menus || []).find((x) => x.id === MENU_ID);
    data.menus.push(this._buildMenu({ command, title: title || (prev && prev.title) }));
    data.items = (data.items || []).filter((x) => x.id !== MENU_ID + '-item');
    if (withItem) {
      data.items.push({ id: MENU_ID + '-item', material: 'COMPASS', name: (global.mcsmTr || String)('&b&lサーバーを選ぶ &7(右クリック)'), lore: [(global.mcsmTr || String)('&7右クリックでサーバー一覧を開きます')], glow: true, commands: [command], mode: 'player', give: true });
    }
    this.cfg.hubMenu = { command, title: title || (prev && prev.title) || '&8サーバーを選ぶ', withItem };
    this.m._save();
    const r = await this.m.saveActions(hub.id, data);
    this.m._task(`✅ ハブに「/${command}」のメニューを作りました${r.reloaded ? '(すぐ反映済み)' : '(ハブを起動すると使えます)'}`);
    return r;
  }

  /** サーバーの状態が変わったら、メニューの「オンライン/オフライン」を書き換える */
  async refreshHubMenu() {
    if (!this.cfg.hubMenu) return;
    const hub = this.cfg.servers.find((s) => s.isHub);
    if (!hub || this.m.statusOf(hub.id) !== 'running') return;
    const a = await this.m.getActions(hub.id).catch(() => null);
    if (!a || !a.installed) return;
    const data = a.data;
    const i = (data.menus || []).findIndex((x) => x.id === MENU_ID);
    if (i < 0) return;
    const old = data.menus[i];
    const materials = Object.fromEntries((old.items || []).map((it) => [String((it.commands || [])[0] || '').replace(/^server /, ''), it.material]));
    data.menus[i] = this._buildMenu({ command: old.command, title: old.title, materials });
    if (JSON.stringify(old) === JSON.stringify(data.menus[i])) return;
    await this.m.saveActions(hub.id, data);
  }

  // ======================= 5. Geyser (統合版) =======================

  _geyserPlatform(e) {
    if (e.id === PROXY_ID) return 'velocity';
    return { paper: 'spigot', spigot: 'spigot', fabric: 'fabric', neoforge: 'neoforge' }[e.type] || null;
  }

  _geyserFolder(e) {
    return path.join(this.m.dirOf(e.id), e.id === PROXY_ID || ['paper', 'spigot'].includes(e.type) ? 'plugins' : 'mods');
  }

  _findJar(folder, re) {
    try { return fs.readdirSync(folder).find((f) => re.test(f) && /\.jar$/i.test(f)); } catch { return undefined; }
  }

  geyserStatus(id) {
    const e = this._need(id);
    const platform = this._geyserPlatform(e);
    if (!platform) return { supported: false };
    const folder = this._geyserFolder(e);
    const geyser = this._findJar(folder, /^geyser/i);
    const floodgate = this._findJar(folder, /^floodgate/i);
    let written = null;
    try { written = bedrock.readGeyserPort(fs.readFileSync(bedrock.geyserConfigFile(this.m.dirOf(id), e), 'utf8')); } catch { /* まだない */ }
    // ファイルを直接直した人のために、書いてあるポートに合わせる
    if (geyser && written && written !== e.bedrockPort) { e.bedrockPort = written; this.m._save(); }
    return { supported: true, platform, installed: !!geyser, geyser, floodgate, bedrockPort: e.bedrockPort || this.m.nextBedrockPort() };
  }

  /** MOD版のGeyser / Floodgateは、Minecraftのバージョンごとに分かれている。合うものをModrinthから探す */
  async _modGeyser(slug, e) {
    const list = await fetchJson(`${MODRINTH}/project/${slug}/version?${new URLSearchParams({ loaders: JSON.stringify([e.type]) })}`);
    const newest = (l) => l.slice().sort((a, b) => Date.parse(b.date_published) - Date.parse(a.date_published))[0];
    const v = newest(list.filter((x) => x.game_versions.includes(e.mcVersion)));
    return { v, top: newest(list), file: v && (v.files.find((f) => f.primary) || v.files[0]) };
  }

  async installGeyser(id) {
    const e = this._need(id);
    const platform = this._geyserPlatform(e);
    if (!platform) throw new Error('この種類のサーバーにはGeyserを入れられません (Paper / Spigot / Fabric / NeoForge / プロキシ)');
    const isProxy = id === PROXY_ID;
    const isPlugin = isProxy || ['paper', 'spigot'].includes(e.type);
    const folder = this._geyserFolder(e);
    // 先に全部調べてから入れる(途中まで入って起動しなくなるのを防ぐ)
    const jobs = [];
    if (isPlugin) {
      if (!isProxy && cmpVer(e.mcVersion, '1.20') < 0) throw new Error('今のGeyserは、Minecraft 1.20 より古いサーバーでは動きません');
      const site = (project, name) => ({ name, file: `${name}-${platform}.jar`, re: new RegExp(`^${project}`, 'i'), url: `https://download.geysermc.org/v2/projects/${project}/versions/latest/builds/latest/downloads/${platform}` });
      jobs.push(site('geyser', 'Geyser'), site('floodgate', 'Floodgate'));
      // Geyserは最新のJava版として入るので、古いサーバーには ViaVersion が必要
      if (!isProxy && !this._findJar(folder, /^viaversion/i)) {
        const newest = (await providers.paperVersions().catch(() => []))[0];
        if (newest !== e.mcVersion) {
          const via = await providers.modrinthLatest('viaversion', { loaders: ['paper'] });
          if (!via) throw new Error('ViaVersion が見つかりませんでした');
          jobs.push({ name: 'ViaVersion', file: via.filename, url: via.url });
        }
      }
    } else {
      const g = await this._modGeyser('geyser', e);
      const f = await this._modGeyser('floodgate', e);
      // 統合版は自動で最新になるので、更新が止まった版のGeyserを入れても入れない
      const old = g.v && Date.parse(g.top.date_published) - Date.parse(g.v.date_published) > GEYSER_OLD_DAYS * 86400000;
      if (!g.v || !f.v || old) throw new Error(`${e.mcVersion} の ${e.type === 'fabric' ? 'Fabric' : 'NeoForge'} 用のGeyserは更新が止まっていて、今の統合版からは入れません。新しいバージョンのサーバーか、Paper を使ってください`);
      jobs.push({ name: 'Geyser', file: g.file.filename, re: /^geyser/i, url: g.file.url }, { name: 'Floodgate', file: f.file.filename, re: /^floodgate/i, url: f.file.url });
    }
    if (this.m.procs.has(id)) { this.m._task('サーバーを止めています...'); await this.m.stop(id); }
    await fsp.mkdir(folder, { recursive: true });
    for (const j of jobs) {
      this.m._task(`${j.name} をダウンロード中...`);
      await download(j.url, path.join(folder, j.file), this.m._progress(j.name));
      // 前の版が残っていると二重に読み込まれる
      if (j.re) for (const f of await fsp.readdir(folder)) if (f !== j.file && j.re.test(f) && /\.jar$/i.test(f)) await fsp.rm(path.join(folder, f), { force: true });
    }
    const now = this.geyserStatus(id);
    const taken = this.m.portUsers(now.bedrockPort, id).length > 0;
    // 今のGeyserは Java 21 以上で動く。古いサーバーは、使うJavaを上げる
    if (!isProxy && isPlugin && e.java < GEYSER_JAVA) {
      e.java = GEYSER_JAVA;
      this.m._task(`Geyserのために、このサーバーのJavaを ${GEYSER_JAVA} にしました`);
    }
    e.bedrockPort = taken ? this.m.nextBedrockPort() : now.bedrockPort;
    await bedrock.writeGeyserConfig(this.m.dirOf(id), e, e.bedrockPort);
    // これがオンだと、統合版の人のチャットが送れない
    if (!isProxy) await sd.writeProperties(this.m.dirOf(id), { 'enforce-secure-profile': 'false' });
    this.m._save();
    this.m._task(`✅ Geyser と Floodgate を入れました。サーバーを起動すると、統合版(スマホ・Switch・Xboxなど)から ポート ${e.bedrockPort} で入れます`);
  }

  /** 統合版用のポートを変える */
  async setBedrockPort(id, value) {
    const e = this._need(id);
    const port = this.m._validPort(value);
    const users = this.m.portUsers(port, id);
    if (port === e.port || users.length) throw new Error(`ポート ${port} は「${this.label(users[0] || e)}」が使っています。別の番号にしてください`);
    await bedrock.writeGeyserConfig(this.m.dirOf(id), e, port);
    e.bedrockPort = port;
    this.m._save();
  }

  // ======================= 7. 軽くする =======================

  aikarFlags() { return AIKAR; }

  /** Aikar's flags を入れる / 外す。外すときは最小メモリも入れる前の値に戻す */
  setAikar(id, on) {
    const e = this.m.entry(id);
    if (!e) throw new Error('サーバーが見つかりません');
    const flags = new Set(AIKAR.split(/\s+/));
    const rest = String(e.javaArgs || '').split(/\s+/).filter((a) => a && !flags.has(a)).join(' ');
    const isProxy = id === PROXY_ID;
    if (on) {
      if (!isProxy && e.aikarPrevMin === undefined) e.aikarPrevMin = Math.min(e.minMemory || this.m.settings().defaultMinMemory || 1024, e.memory);
      e.javaArgs = (rest + ' ' + AIKAR).trim();
      if (!isProxy) e.minMemory = e.memory;
    } else {
      e.javaArgs = rest || undefined;
      if (!isProxy) {
        const prev = e.aikarPrevMin !== undefined ? e.aikarPrevMin : (this.m.settings().defaultMinMemory || 1024);
        e.minMemory = Math.max(256, Math.min(prev, e.memory));
      }
      delete e.aikarPrevMin;
    }
    this.m._save();
    return { on: !!on, minMemory: e.minMemory };
  }

  async installChunky(id) {
    const e = this._need(id);
    const isPlugin = ['paper', 'spigot'].includes(e.type);
    if (!isPlugin && !MOD_TYPES.includes(e.type)) throw new Error('Paper / Spigot / Fabric / Forge / NeoForge で使えます');
    const folder = path.join(this.m.dirOf(id), isPlugin ? 'plugins' : 'mods');
    let files = [];
    try { files = await fsp.readdir(folder); } catch { /* */ }
    if (files.some((f) => /^chunky.*\.jar$/i.test(f))) return { already: true };
    const loaders = isPlugin ? ['paper', 'spigot', 'bukkit'] : [e.type];
    const m = await providers.modrinthLatest('chunky', { loaders, gameVersions: [e.mcVersion] });
    if (!m) throw new Error(`Chunky の ${e.mcVersion} 版が見つかりませんでした`);
    await fsp.mkdir(folder, { recursive: true });
    this.m._task('Chunky をダウンロード中...');
    await download(m.url, path.join(folder, m.filename), this.m._progress('Chunky'));
    return { already: false };
  }

  // ======================= ラグ診断 (spark) =======================

  /** spark が使えるか。Paper 1.21 以降は最初から入っている */
  async sparkStatus(id) {
    const e = this._need(id);
    const isPlugin = ['paper', 'spigot', 'purpur'].includes(e.type);
    const ok = isPlugin || MOD_TYPES.includes(e.type);
    const folder = path.join(this.m.dirOf(id), isPlugin ? 'plugins' : 'mods');
    let files = [];
    try { files = await fsp.readdir(folder); } catch { /* */ }
    const installed = files.some((f) => /^spark.*\.jar$/i.test(f));
    const v = /^(\d+)\.(\d+)/.exec(e.mcVersion || '') || [];
    const builtin = e.type === 'paper' && (Number(v[1]) > 1 || (Number(v[1]) === 1 && Number(v[2]) >= 21));
    return { supported: ok, installed: installed || builtin, builtin, type: e.type };
  }

  async installSpark(id) {
    const e = this._need(id);
    const st = await this.sparkStatus(id);
    if (!st.supported) throw new Error('Paper / Spigot / Fabric / Forge / NeoForge で使えます');
    if (st.installed) return { already: true };
    const isPlugin = ['paper', 'spigot', 'purpur'].includes(e.type);
    const folder = path.join(this.m.dirOf(id), isPlugin ? 'plugins' : 'mods');
    const loaders = isPlugin ? ['paper', 'spigot', 'bukkit'] : [e.type];
    const m = await providers.modrinthLatest('spark', { loaders, gameVersions: [e.mcVersion] });
    if (!m) throw new Error(`spark の ${e.mcVersion} 版が見つかりませんでした`);
    await fsp.mkdir(folder, { recursive: true });
    this.m._task('spark をダウンロード中...');
    await download(m.url, path.join(folder, m.filename), this.m._progress('spark'));
    return { already: false };
  }

  // ======================= 10. フォルダ =======================

  setFolder(ids, folder) {
    folder = String(folder || '').trim().slice(0, 30);
    for (const id of [].concat(ids)) {
      const e = this._need(id);
      if (id === PROXY_ID) continue;
      if (folder) e.folder = folder;
      else delete e.folder;
    }
    if (folder) {
      this.cfg.folders = this.cfg.folders || [];
      if (!this.cfg.folders.some((f) => f.name === folder)) this.cfg.folders.push({ name: folder });
    }
    this._cleanFolders();
    this.m._save();
  }

  renameFolder(oldName, newName) {
    newName = String(newName || '').trim().slice(0, 30);
    if (!newName) throw new Error('フォルダ名を入れてください');
    for (const s of this.cfg.servers) if (s.folder === oldName) s.folder = newName;
    const f = (this.cfg.folders || []).find((x) => x.name === oldName);
    if (f) f.name = newName;
    this._cleanFolders();
    this.m._save();
  }

  toggleFolder(name, collapsed) {
    this.cfg.folders = this.cfg.folders || [];
    let f = this.cfg.folders.find((x) => x.name === name);
    if (!f) this.cfg.folders.push((f = { name }));
    f.collapsed = !!collapsed;
    this.m._save();
  }

  /** 空になったフォルダは消す・同じ名前はまとめる */
  _cleanFolders() {
    const used = new Set(this.cfg.servers.map((s) => s.folder).filter(Boolean));
    const seen = new Set();
    this.cfg.folders = (this.cfg.folders || []).filter((f) => used.has(f.name) && !seen.has(f.name) && seen.add(f.name));
  }
}

module.exports = { More, MENU_ID };
