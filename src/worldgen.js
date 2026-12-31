// ワールドの種類(フラット・アンプリファイド・シングルバイオームなど)を、次に作られるワールドに設定する
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { cmpVer } = require('./versions');
const sd = require('./serverdata');
const WP = require('../renderer/worldparse.js');

const PACK = 'shardhub_world';
const mc = (n) => 'minecraft:' + n;

/** 画面から来た値を確かめて、きれいな形にする */
function clean(world, type, version) {
  const t = WP.worldTypes(type, version).find((x) => x.id === (world.type || 'normal'));
  if (!t) throw new Error('ワールドの種類が正しくありません');
  if (t.why) throw new Error(`${t.ja}: ${t.why}`);
  const out = { type: t.id, seed: String(world.seed == null ? '' : world.seed).replace(/[\r\n]+/g, ' ').trim().slice(0, 100), structures: world.structures !== false };
  if (t.id === 'flat' || t.id === 'single_biome') {
    const b = WP.biomesFor(type, version).find((x) => x.id === (world.biome || 'plains'));
    if (!b) throw new Error('このバージョンでは使えないバイオームです');
    out.biome = b;
  }
  if (t.id === 'flat' && WP.canLayers(type, version)) {
    out.layers = (world.layers || []).map((l) => ({ block: String(l.block), height: Number(l.height) }));
    const bad = WP.checkLayers(out.layers, { type, version });
    if (bad) throw new Error(bad);
  }
  return out;
}

// ---------- Java版 ----------

function flatSettings(w, version) {
  const out = {
    biome: mc(w.biome.id),
    layers: w.layers.map((l) => ({ block: mc(l.block), height: l.height })),
    features: w.biome.id === 'the_void',
    lakes: false,
  };
  // 構造物(村)の書き方はバージョンで変わる
  if (cmpVer(version, '1.18.2') >= 0) out.structure_overrides = w.structures ? mc('villages') : [];
  else if (cmpVer(version, '1.16') >= 0) out.structures = { structures: w.structures ? { [mc('village')]: { spacing: 32, separation: 8, salt: 10387312 } } : {} };
  else out.structures = w.structures ? { village: {} } : {};
  return JSON.stringify(out);
}

function javaProps(w, version) {
  const modern = cmpVer(version, '1.19') >= 0;
  const names = modern
    ? { normal: mc('normal'), flat: mc('flat'), amplified: mc('amplified'), large_biomes: mc('large_biomes'), single_biome: mc('single_biome_surface') }
    : { normal: 'default', flat: 'flat', amplified: 'amplified', large_biomes: 'largeBiomes' };
  return {
    'level-type': names[w.type],
    'level-seed': w.seed,
    'generate-structures': w.structures ? 'true' : 'false',
    'generator-settings': w.layers ? flatSettings(w, version) : cmpVer(version, '1.16') >= 0 ? '{}' : '',
  };
}

/** シングルバイオームは設定だけでは選べない(平原になる)ので、バイオームを決めるデータパックを入れる */
async function writeBiomePack(worldDir, biome) {
  const dir = path.join(worldDir, 'datapacks', PACK);
  const preset = path.join(dir, 'data', 'minecraft', 'worldgen', 'world_preset');
  await fsp.mkdir(preset, { recursive: true });
  await fsp.writeFile(path.join(dir, 'pack.mcmeta'), JSON.stringify({
    pack: { description: 'Shardhub: single biome', pack_format: 15, supported_formats: [10, 9999], min_format: 10, max_format: 9999 },
  }, null, 2));
  const noise = (source, settings) => ({ type: mc('noise'), biome_source: source, settings: mc(settings) });
  await fsp.writeFile(path.join(preset, 'single_biome_surface.json'), JSON.stringify({
    dimensions: {
      [mc('overworld')]: { type: mc('overworld'), generator: noise({ type: mc('fixed'), biome: mc(biome) }, 'overworld') },
      [mc('the_end')]: { type: mc('the_end'), generator: noise({ type: mc('the_end') }, 'end') },
      [mc('the_nether')]: { type: mc('the_nether'), generator: noise({ type: mc('multi_noise'), preset: mc('nether') }, 'nether') },
    },
  }, null, 2));
}

// ---------- 統合版: level.dat (NBT・リトルエンディアン) ----------

const nbt = {
  name: (n) => { const b = Buffer.from(n, 'utf8'); const l = Buffer.alloc(2); l.writeUInt16LE(b.length); return Buffer.concat([l, b]); },
  int: (n, v) => { const b = Buffer.alloc(4); b.writeInt32LE(v); return Buffer.concat([Buffer.from([3]), nbt.name(n), b]); },
  long: (n, v) => { const b = Buffer.alloc(8); b.writeBigInt64LE(v); return Buffer.concat([Buffer.from([4]), nbt.name(n), b]); },
  str: (n, v) => Buffer.concat([Buffer.from([8]), nbt.name(n), nbt.name(v)]),
};

/** シード値: 数字はそのまま、文字はJava版と同じ計算で数字にする */
function seedNumber(seed) {
  if (!seed) return crypto.randomBytes(8).readBigInt64LE();
  if (/^-?\d{1,19}$/.test(seed)) return BigInt.asIntN(64, BigInt(seed));
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (Math.imul(31, h) + seed.charCodeAt(i)) | 0;
  return BigInt(h);
}

function bedrockLevel(w, levelName) {
  const parts = [
    nbt.str('LevelName', levelName),
    nbt.int('StorageVersion', 10),
    nbt.int('Generator', w.type === 'flat' ? 2 : 1),
    nbt.long('RandomSeed', seedNumber(w.seed)),
    nbt.int('SpawnX', 0), nbt.int('SpawnY', 32767), nbt.int('SpawnZ', 0),
  ];
  if (w.type === 'flat') {
    const names = new Map(WP.BLOCKS.map((b) => [b.id, b.bedrock]));
    parts.push(nbt.str('FlatWorldLayers', JSON.stringify({
      biome_id: w.biome.num,
      block_layers: w.layers.map((l) => ({ block_name: mc(names.get(l.block) || l.block), count: l.height })),
      encoding_version: 6, preset_id: null, structure_options: null, world_version: 'version.post_1_18',
    })));
  }
  if (w.type === 'single_biome') parts.push(nbt.str('BiomeOverride', w.biome.bedrock));
  const body = Buffer.concat([Buffer.from([10, 0, 0]), ...parts, Buffer.from([0])]);
  const head = Buffer.alloc(8);
  head.writeInt32LE(10, 0);
  head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

// ---------- まとめ ----------

/** まだワールドがないサーバーに、次に作られるワールドの形を書いておく */
async function apply({ dir, type, version, world }) {
  const w = clean(world, type, version);
  const bed = type === 'bedrock';
  const props = Object.fromEntries(await sd.readProperties(dir, bed).catch(() => []));
  const level = props['level-name'] || (bed ? 'Bedrock level' : 'world');
  if (bed) {
    await sd.writeProperties(dir, { 'level-seed': w.seed }, true);
    if (w.type !== 'normal') {
      const wdir = path.join(dir, 'worlds', level);
      await fsp.mkdir(wdir, { recursive: true });
      await fsp.writeFile(path.join(wdir, 'level.dat'), bedrockLevel(w, level));
      await fsp.writeFile(path.join(wdir, 'levelname.txt'), level);
    }
    return w;
  }
  await sd.writeProperties(dir, javaProps(w, version));
  if (w.type === 'single_biome') await writeBiomePack(path.join(dir, level), w.biome.id);
  return w;
}

/** 今のワールドを消して、次の起動で新しく作られるようにする(バックアップは呼ぶ側で先に取る) */
async function reset({ dir, type, version, world }) {
  const bed = type === 'bedrock';
  clean(world, type, version); // 消す前に確かめる
  const props = Object.fromEntries(await sd.readProperties(dir, bed).catch(() => []));
  const level = props['level-name'] || (bed ? 'Bedrock level' : 'world');
  if (!level.trim() || /[\\/]|^\.+$/.test(level)) throw new Error('ワールドのフォルダ名が正しくないので、作り直せません');
  if (bed) {
    await fsp.rm(path.join(dir, 'worlds', level), { recursive: true, force: true });
    return apply({ dir, type, version, world });
  }
  // 入れてあるデータパックは残す
  const packs = path.join(dir, level, 'datapacks');
  const keep = path.join(dir, '.shardhub-datapacks');
  await fsp.rm(keep, { recursive: true, force: true });
  if (fs.existsSync(packs)) await fsp.rename(packs, keep);
  for (const t of [level, `${level}_nether`, `${level}_the_end`]) await fsp.rm(path.join(dir, t), { recursive: true, force: true });
  if (fs.existsSync(keep)) {
    await fsp.rm(path.join(keep, PACK), { recursive: true, force: true });
    await fsp.mkdir(path.join(dir, level), { recursive: true });
    await fsp.rename(keep, packs);
  }
  return apply({ dir, type, version, world });
}

module.exports = { clean, apply, reset, javaProps, bedrockLevel, seedNumber };
