// GUIメニューなどで、バニラのアイテムを本物の絵で見せる。
// テクスチャはアプリに入れず、このパソコンに入っている Minecraft (クライアント) の jar から読む。
const fs = require('fs');
const path = require('path');
const os = require('os');
const { Zip } = require('./zip');

const APPDATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const HOME = os.homedir();

const ls = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
const stat = (f) => { try { return fs.statSync(f); } catch { return null; } };
const isRelease = (v) => /^\d+\.\d+(\.\d+)?$/.test(v);

// パソコンの中のクライアント jar を探す (正式版を優先して、いちばん新しいもの)
function findClientJars() {
  const out = [];
  const addVersionsDir = (dir) => {
    for (const d of ls(dir)) {
      if (!d.isDirectory()) continue;
      const jar = path.join(dir, d.name, `${d.name}.jar`);
      const st = stat(jar);
      if (st && st.size > 5e6) out.push({ jar, ver: d.name, mtime: st.mtimeMs });
    }
  };
  addVersionsDir(path.join(APPDATA, '.minecraft', 'versions'));
  addVersionsDir(path.join(APPDATA, 'ModrinthApp', 'meta', 'versions'));
  addVersionsDir(path.join(HOME, 'curseforge', 'minecraft', 'Install', 'versions'));
  for (const base of [path.join(APPDATA, 'PrismLauncher'), path.join(APPDATA, 'MultiMC')]) {
    const lib = path.join(base, 'libraries', 'com', 'mojang', 'minecraft');
    for (const d of ls(lib)) {
      const jar = path.join(lib, d.name, `minecraft-${d.name}-client.jar`);
      const st = stat(jar);
      if (st) out.push({ jar, ver: d.name, mtime: st.mtimeMs });
    }
  }
  // GDLauncher (carbon) の meta
  for (const root of [path.join(APPDATA, 'gdlauncher_carbon', 'data'), path.join(APPDATA, 'gdlauncher_next')]) {
    const lib = path.join(root, 'libraries', 'net', 'minecraft', 'client');
    for (const d of ls(lib)) {
      for (const f of ls(path.join(lib, d.name))) {
        if (!f.name.endsWith('.jar')) continue;
        const jar = path.join(lib, d.name, f.name);
        const st = stat(jar);
        if (st && st.size > 5e6) out.push({ jar, ver: d.name, mtime: st.mtimeMs });
      }
    }
  }
  return out.sort((a, b) => (isRelease(b.ver) - isRelease(a.ver)) || (b.mtime - a.mtime));
}

let zip = null;
let zipTried = false;
const cache = new Map();

function openZip() {
  if (zip || zipTried) return zip;
  zipTried = true;
  for (const c of findClientJars()) {
    try {
      const z = new Zip(c.jar);
      if (z.byName.has('assets/minecraft/textures/item/diamond.png')) { zip = z; zip.source = c; break; }
      z.close();
    } catch { /* 次へ */ }
  }
  return zip;
}

// 名前の違うもの
const ALIAS = {
  grass_block: ['block/grass_block_side'], crafting_table: ['block/crafting_table_front'], furnace: ['block/furnace_front'],
  tnt: ['block/tnt_side'], bookshelf: ['block/bookshelf'], oak_log: ['block/oak_log'], pumpkin: ['block/pumpkin_side'],
  jack_o_lantern: ['block/jack_o_lantern'], enchanting_table: ['block/enchanting_table_top'], command_block: ['block/command_block_front'],
  spawner: ['block/spawner'], ender_chest: ['block/obsidian'], chest: ['block/oak_planks'], player_head: ['item/player_head'],
  snow_block: ['block/snow'], barrier: ['item/barrier'], structure_void: ['item/structure_void'],
};

function texture(material) {
  const id = String(material || '').toLowerCase().replace(/^minecraft:/, '');
  if (!/^[a-z0-9_]+$/.test(id)) return null; // MODのアイテムは対象外
  if (cache.has(id)) return cache.get(id);
  const z = openZip();
  if (!z) return null;
  const tries = [...(ALIAS[id] || []), `item/${id}`, `block/${id}`, `block/${id}_side`, `block/${id}_front`, `block/${id}_top`];
  let url = null;
  for (const t of tries) {
    const buf = z.read(`assets/minecraft/textures/${t}.png`);
    if (buf) { url = 'data:image/png;base64,' + buf.toString('base64'); break; }
  }
  cache.set(id, url);
  return url;
}

function textures(list) {
  const out = {};
  for (const m of [].concat(list || []).slice(0, 400)) out[m] = texture(m);
  return { found: !!openZip(), items: out };
}

module.exports = { textures, findClientJars };
