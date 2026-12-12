// サーバーソフトやプラグイン/MODを公式の配布元から探す
const { fetchJson } = require('./net');
const { cmpVer, isRelease } = require('./versions');

const FILL = 'https://fill.papermc.io/v3/projects';
const PAPER_V2 = 'https://api.papermc.io/v2/projects';

// ---------- PaperMC (Paper / Velocity) ----------

async function fillVersionsRaw(project) {
  try {
    const j = await fetchJson(`${FILL}/${project}`);
    const list = [];
    const groups = j.versions || {};
    for (const g of Array.isArray(groups) ? [groups] : Object.values(groups)) list.push(...g);
    if (list.length) return { api: 'v3', list: [...new Set(list)] };
  } catch (_) { /* v2にフォールバック */ }
  const j = await fetchJson(`${PAPER_V2}/${project}`);
  return { api: 'v2', list: j.versions || [] };
}

async function fillBuild(project, version, api) {
  if (api === 'v3') {
    const j = await fetchJson(`${FILL}/${project}/versions/${encodeURIComponent(version)}/builds`);
    const builds = (Array.isArray(j) ? j : j.builds || []).slice().sort((a, b) => (b.id || 0) - (a.id || 0));
    const b = builds.find((x) => x.channel === 'STABLE') || builds[0];
    if (!b) throw new Error(`${project} ${version} のビルドが見つかりません`);
    const dl = (b.downloads && (b.downloads['server:default'] || Object.values(b.downloads)[0])) || null;
    if (!dl || !dl.url) throw new Error(`${project} ${version} のダウンロードURLが見つかりません`);
    return { build: b.id, url: dl.url, sha256: (dl.checksums && dl.checksums.sha256) || undefined };
  }
  const j = await fetchJson(`${PAPER_V2}/${project}/versions/${encodeURIComponent(version)}/builds`);
  const builds = j.builds || [];
  const stable = builds.filter((b) => b.channel === 'default');
  const b = (stable.length ? stable : builds)[(stable.length ? stable : builds).length - 1];
  if (!b) throw new Error(`${project} ${version} のビルドが見つかりません`);
  const name = b.downloads.application.name;
  return {
    build: b.build,
    url: `${PAPER_V2}/${project}/versions/${version}/builds/${b.build}/downloads/${name}`,
    sha256: b.downloads.application.sha256 || undefined,
  };
}

/** Paperの選べるバージョン(1.13以上の正式版、新しい順) */
async function paperVersions() {
  const { list } = await fillVersionsRaw('paper');
  return list.filter((v) => isRelease(v) && cmpVer(v, '1.13') >= 0).sort((a, b) => cmpVer(b, a));
}

async function paperBuild(version) {
  const { api } = await fillVersionsRaw('paper');
  return fillBuild('paper', version, api);
}

async function velocityLatest() {
  const { api, list } = await fillVersionsRaw('velocity');
  const sorted = list.slice().sort((a, b) => cmpVer(b, a));
  // 正式版を優先、なければ最新のSNAPSHOT
  const version = sorted.find(isRelease) || sorted[0];
  if (!version) throw new Error('Velocityのバージョンが見つかりません');
  const b = await fillBuild('velocity', version, api);
  return { version, ...b };
}

// ---------- Fabric ----------

async function fabricVersions() {
  const j = await fetchJson('https://meta.fabricmc.net/v2/versions/game');
  return j.filter((v) => v.stable).map((v) => v.version);
}

async function fabricServer(gameVersion, wanted) {
  const loaders = await fetchJson(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(gameVersion)}`);
  if (!loaders.length) throw new Error(`Fabric は ${gameVersion} に対応していません`);
  const loader = wanted && loaders.some((l) => l.loader.version === wanted) ? wanted : (loaders.find((l) => l.loader.stable) || loaders[0]).loader.version;
  const installers = await fetchJson('https://meta.fabricmc.net/v2/versions/installer');
  const installer = (installers.find((i) => i.stable) || installers[0]).version;
  return {
    loader,
    url: `https://meta.fabricmc.net/v2/versions/loader/${gameVersion}/${loader}/${installer}/server/jar`,
  };
}

// ---------- Forge ----------

async function forgePromos() {
  const j = await fetchJson('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json');
  return j.promos || {};
}

async function forgeVersions() {
  const promos = await forgePromos();
  const mcs = new Set();
  for (const k of Object.keys(promos)) {
    const mc = k.replace(/-(latest|recommended)$/, '');
    if (isRelease(mc) && cmpVer(mc, '1.17') >= 0) mcs.add(mc);
  }
  return [...mcs].sort((a, b) => cmpVer(b, a));
}

async function forgeInstaller(mc, wanted) {
  if (wanted) {
    const v = wanted.replace(new RegExp('^' + mc.replace(/\./g, '\\.') + '-'), '');
    return { loader: v, url: `https://maven.minecraftforge.net/net/minecraftforge/forge/${mc}-${v}/forge-${mc}-${v}-installer.jar` };
  }
  const promos = await forgePromos();
  const v = promos[`${mc}-recommended`] || promos[`${mc}-latest`];
  if (!v) throw new Error(`Forge は ${mc} に対応していません`);
  return {
    loader: v,
    url: `https://maven.minecraftforge.net/net/minecraftforge/forge/${mc}-${v}/forge-${mc}-${v}-installer.jar`,
  };
}

// ---------- NeoForge ----------

/** NeoForgeのバージョン → Minecraftのバージョン (21.1.77 → 1.21.1 / 26.1.2.71 → 26.1.2) */
function neoToMc(v) {
  const p = v.split(/[-+]/)[0].split('.');
  if (p.length >= 4) return p[2] === '0' ? `${p[0]}.${p[1]}` : `${p[0]}.${p[1]}.${p[2]}`;
  return p[1] === '0' ? `1.${p[0]}` : `1.${p[0]}.${p[1]}`;
}

async function neoforgeList() {
  const j = await fetchJson('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge');
  return (j.versions || []).filter((v) => !/alpha|snapshot|\+/i.test(v));
}

async function neoforgeVersions() {
  const mcs = [...new Set((await neoforgeList()).map(neoToMc))].filter(isRelease);
  return mcs.sort((a, b) => cmpVer(b, a));
}

async function neoforgeInstaller(mc, wanted) {
  if (wanted && /^1\.20\.1-/.test(wanted)) {
    // 1.20.1用の旧NeoForge (net.neoforged:forge)
    return { loader: wanted, url: `https://maven.neoforged.net/releases/net/neoforged/forge/${wanted}/forge-${wanted}-installer.jar` };
  }
  if (wanted) return { loader: wanted, url: `https://maven.neoforged.net/releases/net/neoforged/neoforge/${wanted}/neoforge-${wanted}-installer.jar` };
  const list = (await neoforgeList()).filter((v) => neoToMc(v) === mc).sort((a, b) => cmpVer(b, a));
  const v = list.find((x) => !/beta/i.test(x)) || list[0];
  if (!v) throw new Error(`NeoForge は ${mc} に対応していません`);
  return { loader: v, url: `https://maven.neoforged.net/releases/net/neoforged/neoforge/${v}/neoforge-${v}-installer.jar` };
}

// ---------- Mojang (バニラのサーバー本体) ----------

let manifestCache = null;
async function mojangManifest() {
  if (manifestCache && Date.now() - manifestCache.t < 10 * 60 * 1000) return manifestCache.j;
  const j = await fetchJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
  manifestCache = { t: Date.now(), j };
  return j;
}

/** 公式の正式版の一覧(新しい順) */
async function vanillaVersions() {
  const j = await mojangManifest();
  return j.versions.filter((v) => v.type === 'release' && cmpVer(v.id, '1.7') >= 0).map((v) => v.id);
}

/** SpigotはBuildToolsが対応する1.12以降 */
async function spigotVersions() {
  return (await vanillaVersions()).filter((v) => cmpVer(v, '1.12') >= 0);
}

async function mojangServer(version) {
  const manifest = await mojangManifest();
  const v = manifest.versions.find((x) => x.id === version);
  if (!v) throw new Error(`Mojangの一覧に ${version} が見つかりません`);
  const detail = await fetchJson(v.url);
  const server = detail.downloads && detail.downloads.server;
  if (!server) throw new Error(`${version} のサーバー本体が見つかりません`);
  return { url: server.url, sha1: server.sha1 };
}

// ---------- Modrinth (プラグイン / MOD) ----------

async function modrinthLatest(slug, { loaders, gameVersions } = {}) {
  const p = new URLSearchParams();
  if (loaders) p.set('loaders', JSON.stringify(loaders));
  if (gameVersions) p.set('game_versions', JSON.stringify(gameVersions));
  const list = await fetchJson(`https://api.modrinth.com/v2/project/${slug}/version?${p}`);
  if (!list.length) return null;
  const v = list.find((x) => x.version_type === 'release') || list[0];
  const f = v.files.find((x) => x.primary) || v.files[0];
  return { url: f.url, filename: f.filename, version: v.version_number };
}

module.exports = {
  paperVersions, paperBuild, velocityLatest, fabricVersions, fabricServer,
  forgeVersions, forgeInstaller, neoforgeVersions, neoforgeInstaller, neoToMc,
  mojangServer, modrinthLatest, vanillaVersions, spigotVersions,
};
