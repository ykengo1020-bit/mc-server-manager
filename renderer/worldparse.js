/* ワールドの種類・地層・バイオームの一覧と、「岩盤1、土3、草1」のような文の読み取り。画面とアプリ本体の両方で使う */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WorldParse = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // [ID, 日本語名, 色, { a: ほかの呼び方, b: 統合版でのID, s: 使える最初のバージョン }]
  const BLOCKS = [
    ['bedrock', '岩盤', '#555555', { a: ['基岩'] }],
    ['dirt', '土', '#866043', { a: ['つち', '土ブロック'] }],
    ['grass_block', '草ブロック', '#6a9b3f', { a: ['草', '芝', '芝生', 'くさ', 'grass'] }],
    ['stone', '石', '#7d7d7d', { a: ['いし'] }],
    ['deepslate', '深層岩', '#4f4f54', { s: '1.17' }],
    ['cobblestone', '丸石', '#7f7f7f'],
    ['mossy_cobblestone', '苔むした丸石', '#6d7a5a'],
    ['stone_bricks', '石レンガ', '#7a7a7a'],
    ['granite', '花崗岩', '#956755'],
    ['diorite', '閃緑岩', '#bcbcbd'],
    ['andesite', '安山岩', '#888889'],
    ['tuff', '凝灰岩', '#6c6d66', { s: '1.17' }],
    ['calcite', '方解石', '#dfe0dc', { s: '1.17' }],
    ['coarse_dirt', '粗い土', '#77553b'],
    ['podzol', 'ポドゾル', '#5b3f18'],
    ['mycelium', '菌糸', '#6f6265', { a: ['菌糸ブロック'] }],
    ['mud', '泥', '#3c393d', { s: '1.19' }],
    ['moss_block', '苔ブロック', '#596d2d', { a: ['苔'], s: '1.17' }],
    ['gravel', '砂利', '#837f7e'],
    ['clay', '粘土', '#a0a6b3'],
    ['sand', '砂', '#dbcfa3', { a: ['すな'] }],
    ['red_sand', '赤い砂', '#be6621', { a: ['赤砂'] }],
    ['sandstone', '砂岩', '#d8cb9b'],
    ['red_sandstone', '赤い砂岩', '#b5621f'],
    ['terracotta', 'テラコッタ', '#985e43', { b: 'hardened_clay' }],
    ['snow_block', '雪ブロック', '#f9fefe', { a: ['雪'], b: 'snow' }],
    ['ice', '氷', '#91b7fd'],
    ['packed_ice', '氷塊', '#8db4fa'],
    ['blue_ice', '青氷', '#74a7fd'],
    ['water', '水', '#3f76e4', { a: ['みず'] }],
    ['lava', '溶岩', '#d45a12', { a: ['マグマ'] }],
    ['air', '空気', 'transparent', { a: ['空', '何もなし'] }],
    ['oak_planks', 'オークの板材', '#a2824e', { a: ['板材', '木の板', '木材'] }],
    ['oak_log', 'オークの原木', '#6d5532', { a: ['原木', '木'] }],
    ['glass', 'ガラス', '#c8e6ee'],
    ['bricks', 'レンガ', '#966153', { b: 'brick_block' }],
    ['white_wool', '白の羊毛', '#e9ecec', { a: ['羊毛', '白い羊毛'] }],
    ['white_concrete', '白色のコンクリート', '#cfd5d6', { a: ['コンクリート', '白いコンクリート', '白コンクリート'] }],
    ['black_concrete', '黒色のコンクリート', '#080a0f', { a: ['黒いコンクリート', '黒コンクリート'] }],
    ['obsidian', '黒曜石', '#1b1029'],
    ['netherrack', 'ネザーラック', '#622626'],
    ['soul_sand', 'ソウルサンド', '#513e32'],
    ['blackstone', 'ブラックストーン', '#2a2329', { s: '1.16' }],
    ['end_stone', 'エンドストーン', '#dbde9e'],
    ['glowstone', 'グロウストーン', '#ab8354'],
    ['sea_lantern', 'シーランタン', '#acc8be'],
    ['coal_ore', '石炭鉱石', '#696969'],
    ['iron_ore', '鉄鉱石', '#88807a'],
    ['gold_ore', '金鉱石', '#91866b'],
    ['redstone_ore', 'レッドストーン鉱石', '#8c6d6d'],
    ['lapis_ore', 'ラピスラズリ鉱石', '#6b7689', { a: ['ラピス鉱石'] }],
    ['diamond_ore', 'ダイヤモンド鉱石', '#798d8d', { a: ['ダイヤ鉱石'] }],
    ['emerald_ore', 'エメラルド鉱石', '#6c8874'],
    ['iron_block', '鉄ブロック', '#dcdcdc'],
    ['gold_block', '金ブロック', '#f6d03e'],
    ['diamond_block', 'ダイヤモンドブロック', '#62ede4', { a: ['ダイヤブロック'] }],
    ['emerald_block', 'エメラルドブロック', '#2acb58'],
    ['slime_block', 'スライムブロック', '#70c05c', { a: ['スライム'], b: 'slime' }],
    ['tnt', 'TNT', '#db4a2f'],
  ].map(([id, ja, color, o = {}]) => ({ id, ja, color, alias: o.a || [], bedrock: o.b || id, since: o.s || null }));

  // [ID, 日本語名, 統合版のID, 統合版の番号, 使える最初のバージョン]
  const BIOMES = [
    ['plains', '平原', 'plains', 1],
    ['sunflower_plains', 'ヒマワリ平原', 'sunflower_plains', 129],
    ['desert', '砂漠', 'desert', 2],
    ['forest', '森林', 'forest', 4],
    ['flower_forest', '花の森', 'flower_forest', 132],
    ['birch_forest', 'シラカバの森', 'birch_forest', 27],
    ['dark_forest', '暗い森', 'roofed_forest', 29],
    ['cherry_grove', 'サクラの林', 'cherry_grove', 192, '1.20'],
    ['pale_garden', 'ペールガーデン', null, null, '1.21.4'],
    ['taiga', 'タイガ', 'taiga', 5],
    ['snowy_plains', '雪原', 'ice_plains', 12, '1.18'],
    ['ice_spikes', '樹氷', 'ice_plains_spikes', 140],
    ['jungle', 'ジャングル', 'jungle', 21],
    ['bamboo_jungle', '竹林', 'bamboo_jungle', 48],
    ['savanna', 'サバンナ', 'savanna', 35],
    ['badlands', '荒野 (メサ)', 'mesa', 37],
    ['swamp', '湿地帯', 'swampland', 6],
    ['mangrove_swamp', 'マングローブの沼地', null, null, '1.19'],
    ['mushroom_fields', 'キノコ島', 'mushroom_island', 14],
    ['meadow', '牧草地', null, null, '1.18'],
    ['jagged_peaks', '尖った山頂', null, null, '1.18'],
    ['ocean', '海', 'ocean', 0],
    ['warm_ocean', '暖かい海', null, null],
    ['beach', '砂浜', null, null],
    ['the_void', '奈落', null, null],
  ].map(([id, ja, bedrock, num, since]) => ({ id, ja, bedrock, num, since: since || null }));

  // 平らな世界の見本(下から順)
  const PRESETS = [
    { id: 'classic', ja: 'ふつう', text: '岩盤1、土2、草ブロック1', biome: 'plains' },
    { id: 'deep', ja: '地下が深い', text: '岩盤1、石59、土3、草ブロック1', biome: 'plains' },
    { id: 'desert', ja: '砂漠', text: '岩盤1、石3、砂岩52、砂8', biome: 'desert' },
    { id: 'snow', ja: '雪', text: '岩盤1、石59、土3、雪ブロック1', biome: 'snowy_plains' },
    { id: 'water', ja: '海', text: '岩盤1、石64、砂5、土5、水60', biome: 'ocean' },
    { id: 'redstone', ja: 'レッドストーン用', text: '岩盤1、石3、砂岩116', biome: 'desert' },
    { id: 'white', ja: '建築用 (白)', text: '岩盤1、石3、白色のコンクリート1', biome: 'plains' },
  ];

  const MAX_LAYERS = 64;
  const norm = (t) => String(t).normalize('NFKC').toLowerCase().replace(/^minecraft:/, '').replace(/[\s_]+/g, '');
  const byName = new Map();
  for (const b of BLOCKS) for (const n of [b.id, b.ja, b.bedrock, ...b.alias]) if (!byName.has(norm(n))) byName.set(norm(n), b);
  const byId = new Map(BLOCKS.map((b) => [b.id, b]));

  const numVer = (v) => String(v || '').split('.').map((n) => parseInt(n, 10) || 0);
  const atLeast = (v, want) => { const a = numVer(v); const b = numVer(want); for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); return true; };

  /** このサーバーで選べるもの */
  const blocksFor = (type, ver) => BLOCKS.filter((b) => type === 'bedrock' || !b.since || atLeast(ver, b.since));
  const biomesFor = (type, ver) => BIOMES.filter((b) => (type === 'bedrock' ? !!b.bedrock : !b.since || atLeast(ver, b.since)));
  const maxHeight = (type, ver) => (type === 'bedrock' || atLeast(ver, '1.18') ? 384 : 256);
  const bottomY = (type, ver) => (type === 'bedrock' || atLeast(ver, '1.18') ? -64 : 0);

  /** 選べるワールドの種類。選べないものには why(理由)を付ける */
  function worldTypes(type, ver) {
    const bed = type === 'bedrock';
    const noBed = bed ? '統合版にはありません' : null;
    return [
      { id: 'normal', ja: '標準', desc: 'ふつうの世界' },
      { id: 'flat', ja: 'フラット', desc: '平らな世界。地層を決められます' },
      { id: 'amplified', ja: 'アンプリファイド', desc: 'とても高い山だらけ(重め)', why: noBed },
      { id: 'large_biomes', ja: '大きなバイオーム', desc: 'バイオームがとても広い', why: noBed },
      { id: 'single_biome', ja: 'シングルバイオーム', desc: '選んだバイオームだけ', why: !bed && !atLeast(ver, '1.19') ? 'Minecraft 1.19 から使えます' : null },
    ];
  }
  /** 地層を自由に決められるか */
  const canLayers = (type, ver) => type === 'bedrock' || atLeast(ver, '1.13');

  function findBlock(name) {
    const n = norm(name);
    if (byName.has(n)) return byName.get(n).id;
    const raw = String(name).normalize('NFKC').trim().toLowerCase();
    // 一覧にないブロックは「minecraft:名前」と書けば使える
    if (/^minecraft:[a-z0-9_]{1,64}$/.test(raw)) return raw.slice(10);
    return null;
  }

  function parseOne(part) {
    const t = part.normalize('NFKC').trim().replace(/[。.]$/, '');
    if (findBlock(t)) return { block: findBlock(t), height: 1 };
    const tail = '(?:段|層|ブロック|マス|個|blocks?|layers?)?';
    let m = new RegExp(`^(.+?)\\s*(?:[*x×:=をがは]\\s*)?(\\d+)\\s*${tail}$`, 'i').exec(t);
    if (m && findBlock(m[1])) return { block: findBlock(m[1]), height: Number(m[2]) };
    m = new RegExp(`^(\\d+)\\s*${tail}\\s*(?:[*x×の]\\s*)?(.+)$`, 'i').exec(t);
    if (m && findBlock(m[2])) return { block: findBlock(m[2]), height: Number(m[1]) };
    return null;
  }

  /** 文 → { layers:[{block,height}](下から順), biome, error } */
  function parseLayers(text, { type, version } = {}) {
    let src = String(text || '').trim();
    let biome = null;
    // Java版の「minecraft:bedrock,2*minecraft:dirt;minecraft:plains」の形
    const semi = /;\s*(?:minecraft:)?([a-z_]+)\s*$/.exec(src);
    if (semi && BIOMES.some((b) => b.id === semi[1])) { biome = semi[1]; src = src.slice(0, semi.index); }
    const parts = src.split(/[、,，;；\n]+/).map((s) => s.trim()).filter(Boolean);
    const layers = [];
    for (const p of parts) {
      const one = parseOne(p);
      if (one) { layers.push(one); continue; }
      // 「岩盤1 土3 草1」のように空白で区切った形
      const sub = p.split(/[\s\u3000]+/).map(parseOne);
      if (sub.length > 1 && sub.every(Boolean)) { layers.push(...sub); continue; }
      return { layers: [], biome, error: `「${p}」が分かりませんでした` };
    }
    const error = checkLayers(layers, { type, version });
    return { layers, biome, error };
  }

  function checkLayers(layers, { type, version } = {}) {
    if (!Array.isArray(layers) || !layers.length) return '層を1つ以上入れてください';
    if (layers.length > MAX_LAYERS) return `層は${MAX_LAYERS}個までです`;
    for (const l of layers) {
      if (!/^[a-z0-9_]{1,64}$/.test(l.block || '')) return 'ブロックの名前が正しくありません';
      if (!Number.isInteger(l.height) || l.height < 1) return '高さは1以上の数字にしてください';
      const b = byId.get(l.block);
      if (b && b.since && type && type !== 'bedrock' && !atLeast(version, b.since)) return `「${b.ja}」は Minecraft ${b.since} から使えます`;
    }
    const total = totalHeight(layers);
    const max = type ? maxHeight(type, version) : 384;
    if (total > max) return `高さの合計は${max}までです(今は${total})`;
    return null;
  }

  const totalHeight = (layers) => layers.reduce((a, l) => a + l.height, 0);
  const blockName = (id) => (byId.has(id) ? byId.get(id).ja : `minecraft:${id}`);
  const blockColor = (id) => (byId.has(id) ? byId.get(id).color : '#8a8f98');
  /** 層 → 文。英語の画面では「bedrock 1, dirt 3」の形 */
  const formatLayers = (layers, lang) => lang === 'en' ? layers.map((l) => `${byId.has(l.block) ? l.block.replace(/_/g, ' ') : `minecraft:${l.block}`} ${l.height}`).join(', ') : layers.map((l) => `${blockName(l.block)}${byId.has(l.block) ? '' : '×'}${l.height}`).join('、');

  /** server.properties の値から、今の設定を読む */
  function fromProps(p, type) {
    const lt = String(p['level-type'] || '').replace(/^minecraft:/, '').toLowerCase();
    const map = { flat: 'flat', amplified: 'amplified', large_biomes: 'large_biomes', largebiomes: 'large_biomes', single_biome_surface: 'single_biome' };
    const out = { type: type === 'bedrock' ? 'normal' : map[lt] || 'normal', seed: p['level-seed'] || '', structures: p['generate-structures'] !== 'false', biome: 'plains', layers: parseLayers(PRESETS[0].text).layers };
    try {
      const g = JSON.parse(p['generator-settings'] || '{}');
      const layers = (g.layers || []).map((l) => ({ block: String(l.block).replace(/^minecraft:/, ''), height: Number(l.height) }));
      if (!checkLayers(layers)) out.layers = layers;
      const b = String(g.biome || '').replace(/^minecraft:/, '');
      if (BIOMES.some((x) => x.id === b)) out.biome = b;
    } catch { /* 標準のまま */ }
    return out;
  }

  return { BLOCKS, BIOMES, PRESETS, blocksFor, biomesFor, maxHeight, bottomY, worldTypes, canLayers, parseLayers, checkLayers, totalHeight, formatLayers, blockName, blockColor, findBlock, fromProps, atLeast };
});
