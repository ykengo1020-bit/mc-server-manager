// プラグイン(アドオン)とMODの管理: Modrinth / CurseForge から検索・導入・更新
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { download } = require('./net');

const UA = 'MCServerManager/0.4 (desktop app)';
const MODRINTH = 'https://api.modrinth.com/v2';
const CURSEFORGE = 'https://api.curseforge.com/v1';
const META_FILE = '.mcsm-addons.json';

/** サーバーの種類ごとの設定 */
function kindOf(type) {
  switch (type) {
    case 'paper': return { folder: 'plugins', projectType: 'plugin', loaders: ['paper', 'spigot', 'bukkit', 'purpur'], cfClass: 5, cfLoader: null };
    case 'spigot': return { folder: 'plugins', projectType: 'plugin', loaders: ['spigot', 'bukkit'], cfClass: 5, cfLoader: null };
    case 'velocity': return { folder: 'plugins', projectType: 'plugin', loaders: ['velocity'], cfClass: 5, cfLoader: null, noVersion: true };
    case 'fabric': return { folder: 'mods', projectType: 'mod', loaders: ['fabric'], cfClass: 6, cfLoader: 4 };
    case 'forge': return { folder: 'mods', projectType: 'mod', loaders: ['forge'], cfClass: 6, cfLoader: 1 };
    case 'neoforge': return { folder: 'mods', projectType: 'mod', loaders: ['neoforge'], cfClass: 6, cfLoader: 6 };
    default: return null;
  }
}

async function http(url, opts = {}) {
  const res = await fetch(url, { ...opts, headers: { 'User-Agent': UA, Accept: 'application/json', ...(opts.headers || {}) } });
  if (res.status === 403 && url.startsWith(CURSEFORGE)) throw new Error('CurseForgeのAPIキーが正しくありません(設定で確認してください)');
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url.split('?')[0]}`);
  return res.json();
}

function cf(url, key) {
  if (!key) throw new Error('CurseForgeを使うには、アプリの「設定」でCurseForgeのAPIキーを入れてください');
  return http(CURSEFORGE + url, { headers: { 'x-api-key': key } });
}

const sha1 = async (file) => crypto.createHash('sha1').update(await fsp.readFile(file)).digest('hex');

class AddonManager {
  constructor(entry, dir, getKey) {
    this.entry = entry;
    this.dir = dir;
    this.kind = kindOf(entry.type);
    if (!this.kind) throw new Error('このサーバーではアドオン/MODを使えません');
    this.folder = path.join(dir, this.kind.folder);
    this.getKey = getKey;
  }

  get gameVersion() {
    return this.kind.noVersion ? null : this.entry.mcVersion;
  }

  async _meta() {
    try { return JSON.parse(await fsp.readFile(path.join(this.folder, META_FILE), 'utf8')); } catch { return {}; }
  }

  async _saveMeta(meta) {
    await fsp.mkdir(this.folder, { recursive: true });
    await fsp.writeFile(path.join(this.folder, META_FILE), JSON.stringify(meta, null, 2));
  }

  // ---------- 一覧 ----------

  /** 入っているアドオン/MOD。分からないものはModrinthでファイルの中身から調べる */
  async list() {
    await fsp.mkdir(this.folder, { recursive: true });
    const meta = await this._meta();
    const files = (await fsp.readdir(this.folder)).filter((f) => /\.jar(\.disabled)?$/i.test(f));
    const items = [];
    const unknown = [];
    for (const f of files) {
      const base = f.replace(/\.disabled$/i, '');
      const st = await fsp.stat(path.join(this.folder, f));
      const m = meta[base] || null;
      const item = { file: base, enabled: !/\.disabled$/i.test(f), size: st.size, ...(m || {}) };
      if (!item.title) item.title = base.replace(/\.jar$/i, '');
      items.push(item);
      if (!m) unknown.push(item);
    }
    // 自分で入れたファイルは、中身のハッシュでModrinthから正体を調べる
    if (unknown.length) {
      try {
        const hashes = {};
        for (const it of unknown) hashes[await sha1(this._path(it))] = it;
        const found = await http(`${MODRINTH}/version_files`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hashes: Object.keys(hashes), algorithm: 'sha1' }),
        });
        const ids = [...new Set(Object.values(found).map((v) => v.project_id))];
        const projects = ids.length ? await http(`${MODRINTH}/projects?ids=${encodeURIComponent(JSON.stringify(ids))}`) : [];
        const byId = Object.fromEntries(projects.map((p) => [p.id, p]));
        for (const [hash, v] of Object.entries(found)) {
          const it = hashes[hash];
          const p = byId[v.project_id];
          Object.assign(it, { source: 'modrinth', projectId: v.project_id, versionId: v.id, version: v.version_number, title: p ? p.title : it.title, icon: p ? p.icon_url : null, slug: p && p.slug });
          meta[it.file] = { source: 'modrinth', projectId: v.project_id, versionId: v.id, version: v.version_number, title: it.title, icon: it.icon, slug: it.slug };
        }
        await this._saveMeta(meta);
      } catch { /* オフラインなど */ }
    }
    return items.sort((a, b) => a.title.localeCompare(b.title));
  }

  _path(item) {
    return path.join(this.folder, item.file + (item.enabled === false ? '.disabled' : ''));
  }

  // ---------- 検索 ----------

  async search({ source = 'modrinth', query = '', offset = 0, sort = 'relevance' }) {
    if (source === 'curseforge') {
      const key = this.getKey();
      const p = new URLSearchParams({ gameId: '432', classId: String(this.kind.cfClass), searchFilter: query, sortField: query ? '1' : '2', sortOrder: 'desc', pageSize: '20', index: String(offset) });
      if (this.gameVersion) p.set('gameVersion', this.gameVersion);
      if (this.kind.cfLoader) p.set('modLoaderType', String(this.kind.cfLoader));
      const j = await cf(`/mods/search?${p}`, key);
      return {
        total: j.pagination ? j.pagination.totalCount : j.data.length,
        hits: j.data.map((m) => ({
          source: 'curseforge',
          id: String(m.id),
          title: m.name,
          description: m.summary,
          icon: m.logo && (m.logo.thumbnailUrl || m.logo.url),
          downloads: m.downloadCount,
          author: m.authors && m.authors[0] && m.authors[0].name,
          url: m.links && m.links.websiteUrl,
        })),
      };
    }
    const facets = [[`project_type:${this.kind.projectType}`], this.kind.loaders.map((l) => `categories:${l}`)];
    if (this.gameVersion) facets.push([`versions:${this.gameVersion}`]);
    if (this.kind.projectType === 'mod') facets.push(['server_side:required', 'server_side:optional']);
    const p = new URLSearchParams({ query, facets: JSON.stringify(facets), limit: '20', offset: String(offset), index: query ? sort : sort === 'relevance' ? 'downloads' : sort });
    const j = await http(`${MODRINTH}/search?${p}`);
    return {
      total: j.total_hits,
      hits: j.hits.map((h) => ({
        source: 'modrinth',
        id: h.project_id,
        slug: h.slug,
        title: h.title,
        description: h.description,
        icon: h.icon_url,
        downloads: h.downloads,
        author: h.author,
        url: `https://modrinth.com/${h.project_type}/${h.slug}`,
      })),
    };
  }

  // ---------- 導入 ----------

  async _modrinthVersion(projectId) {
    const p = new URLSearchParams({ loaders: JSON.stringify(this.kind.loaders) });
    if (this.gameVersion) p.set('game_versions', JSON.stringify([this.gameVersion]));
    const list = await http(`${MODRINTH}/project/${encodeURIComponent(projectId)}/version?${p}`);
    if (!list.length) throw new Error(`このサーバー(${this.entry.mcVersion || ''} ${this.kind.loaders[0]})に対応した版がありません`);
    return list.find((v) => v.version_type === 'release') || list[0];
  }

  async _cfFile(modId) {
    const p = new URLSearchParams({ pageSize: '20' });
    if (this.gameVersion) p.set('gameVersion', this.gameVersion);
    if (this.kind.cfLoader) p.set('modLoaderType', String(this.kind.cfLoader));
    const j = await cf(`/mods/${modId}/files?${p}`, this.getKey());
    const files = (j.data || []).filter((f) => f.isAvailable !== false).sort((a, b) => new Date(b.fileDate) - new Date(a.fileDate));
    const f = files.find((x) => x.releaseType === 1) || files[0];
    if (!f) throw new Error('このサーバーに対応したファイルがありません');
    return f;
  }

  /** 導入する。必須の前提MODも一緒に入れる */
  async install({ source, id }, log = () => {}, depth = 0, done = new Set()) {
    const key = `${source}:${id}`;
    if (done.has(key) || depth > 4) return;
    done.add(key);
    const meta = await this._meta();
    const already = Object.entries(meta).find(([, m]) => m.source === source && String(m.projectId) === String(id));
    if (already && depth > 0) return; // 前提MODがもう入っている
    await fsp.mkdir(this.folder, { recursive: true });

    if (source === 'curseforge') {
      const [mod, file] = await Promise.all([cf(`/mods/${id}`, this.getKey()).then((j) => j.data), this._cfFile(id)]);
      if (!file.downloadUrl) throw new Error(`「${mod.name}」は作者の設定により、アプリからダウンロードできません。CurseForgeのサイトから手動で入れてください`);
      log(`${mod.name} をダウンロード中...`);
      if (already) await this._removeFile(already[0]);
      await download(file.downloadUrl, path.join(this.folder, file.fileName));
      const m2 = await this._meta();
      m2[file.fileName] = { source: 'curseforge', projectId: String(id), versionId: String(file.id), version: file.displayName, title: mod.name, icon: mod.logo && mod.logo.thumbnailUrl };
      await this._saveMeta(m2);
      for (const d of file.dependencies || []) {
        if (d.relationType === 3) await this.install({ source: 'curseforge', id: String(d.modId) }, log, depth + 1, done).catch((e) => log('⚠ 前提MOD: ' + e.message));
      }
      return;
    }

    const [project, version] = await Promise.all([http(`${MODRINTH}/project/${encodeURIComponent(id)}`), this._modrinthVersion(id)]);
    const f = version.files.find((x) => x.primary) || version.files[0];
    log(`${project.title} ${version.version_number} をダウンロード中...`);
    if (already) await this._removeFile(already[0]);
    await download(f.url, path.join(this.folder, f.filename));
    const m2 = await this._meta();
    m2[f.filename] = { source: 'modrinth', projectId: project.id, versionId: version.id, version: version.version_number, title: project.title, icon: project.icon_url, slug: project.slug };
    await this._saveMeta(m2);
    for (const d of version.dependencies || []) {
      if (d.dependency_type === 'required' && d.project_id) {
        await this.install({ source: 'modrinth', id: d.project_id }, log, depth + 1, done).catch((e) => log('⚠ 前提MOD: ' + e.message));
      }
    }
  }

  // ---------- オン/オフ・削除・更新 ----------

  async setEnabled(file, enabled) {
    const on = path.join(this.folder, file);
    const off = on + '.disabled';
    if (enabled && fs.existsSync(off)) await fsp.rename(off, on);
    if (!enabled && fs.existsSync(on)) await fsp.rename(on, off);
  }

  async _removeFile(file) {
    await fsp.rm(path.join(this.folder, file), { force: true });
    await fsp.rm(path.join(this.folder, file + '.disabled'), { force: true });
    const meta = await this._meta();
    delete meta[file];
    await this._saveMeta(meta);
  }

  async remove(file) {
    await this._removeFile(file);
  }

  /** 新しい版があるものを調べる。{ file: { version, title } } */
  async checkUpdates() {
    const items = await this.list();
    const out = {};
    for (const it of items) {
      try {
        if (it.source === 'modrinth') {
          const v = await this._modrinthVersion(it.projectId);
          if (v.id !== it.versionId) out[it.file] = { version: v.version_number };
        } else if (it.source === 'curseforge' && this.getKey()) {
          const f = await this._cfFile(it.projectId);
          if (String(f.id) !== String(it.versionId)) out[it.file] = { version: f.displayName };
        }
      } catch { /* 対応版なしなど */ }
    }
    return out;
  }

  async update(file, log = () => {}) {
    const meta = await this._meta();
    const m = meta[file];
    if (!m) throw new Error('どこから入れたか分からないため、自動で更新できません');
    const wasEnabled = !fs.existsSync(path.join(this.folder, file + '.disabled'));
    await this.install({ source: m.source, id: m.projectId }, log);
    if (!wasEnabled) {
      const after = await this._meta();
      const newFile = Object.keys(after).find((k) => after[k].source === m.source && String(after[k].projectId) === String(m.projectId));
      if (newFile) await this.setEnabled(newFile, false);
    }
  }

  /** 更新があるものを全部更新して、足りない前提MODも入れる */
  async updateAll(log = () => {}) {
    const ups = await this.checkUpdates();
    const files = Object.keys(ups);
    let n = 0;
    for (const f of files) {
      try { await this.update(f, log); n++; } catch (e) { log(`⚠ ${f}: ${e.message}`); }
    }
    const deps = await this.fixDependencies(log);
    return { updated: n, total: files.length, deps };
  }

  /** 入っているMOD/プラグインが必要としている前提で、足りないものを入れる (Modrinthのもののみ) */
  async fixDependencies(log = () => {}) {
    const items = await this.list();
    const installed = new Set(items.filter((i) => i.source === 'modrinth').map((i) => i.projectId));
    const vids = items.filter((i) => i.source === 'modrinth' && i.versionId && i.enabled !== false).map((i) => i.versionId);
    if (!vids.length) return [];
    const missing = new Set();
    for (let i = 0; i < vids.length; i += 100) {
      const versions = await http(`${MODRINTH}/versions?ids=${encodeURIComponent(JSON.stringify(vids.slice(i, i + 100)))}`);
      for (const v of versions) {
        for (const d of v.dependencies || []) {
          if (d.dependency_type === 'required' && d.project_id && !installed.has(d.project_id)) missing.add(d.project_id);
        }
      }
    }
    const added = [];
    for (const id of missing) {
      try {
        await this.install({ source: 'modrinth', id }, log, 0, new Set());
        added.push(id);
      } catch (e) { log(`⚠ 前提MOD ${id}: ${e.message}`); }
    }
    return added;
  }

  /** ファイルを選んで手動で追加 */
  async addFiles(paths) {
    await fsp.mkdir(this.folder, { recursive: true });
    for (const p of paths) {
      if (!/\.jar$/i.test(p)) continue;
      await fsp.copyFile(p, path.join(this.folder, path.basename(p)));
    }
  }
}

module.exports = { AddonManager, kindOf };
