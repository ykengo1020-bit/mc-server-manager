// シングルプレイのワールドを探して、サーバーのワールドと入れ替える
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const launchers = require('./launchers');

// ---------- level.dat (NBT) を読む: 必要なところだけ ----------
function readNbt(buf) {
  let p = 0;
  const u8 = () => buf[p++];
  const i16 = () => { const v = buf.readInt16BE(p); p += 2; return v; };
  const i32 = () => { const v = buf.readInt32BE(p); p += 4; return v; };
  const i64 = () => { const v = buf.readBigInt64BE(p); p += 8; return Number(v); };
  const str = () => { const n = buf.readUInt16BE(p); p += 2; const s = buf.toString('utf8', p, p + n); p += n; return s; };
  const payload = (t, depth) => {
    if (depth > 64) throw new Error('nbt too deep');
    switch (t) {
      case 1: return buf.readInt8(p++);
      case 2: return i16();
      case 3: return i32();
      case 4: return i64();
      case 5: { const v = buf.readFloatBE(p); p += 4; return v; }
      case 6: { const v = buf.readDoubleBE(p); p += 8; return v; }
      case 7: { const n = i32(); p += n; return null; }
      case 8: return str();
      case 9: { const et = u8(); const n = i32(); const a = []; for (let i = 0; i < n; i++) a.push(payload(et, depth + 1)); return a; }
      case 10: { const o = {}; for (;;) { const tt = u8(); if (tt === 0) return o; const name = str(); o[name] = payload(tt, depth + 1); } }
      case 11: { const n = i32(); p += n * 4; return null; }
      case 12: { const n = i32(); p += n * 8; return null; }
      default: throw new Error('nbt tag ' + t);
    }
  };
  const t = u8();
  if (t !== 10) throw new Error('not nbt');
  str();
  return payload(10, 0);
}

async function readLevel(dir) {
  try {
    const raw = await fsp.readFile(path.join(dir, 'level.dat'));
    const data = readNbt(raw[0] === 0x1f ? zlib.gunzipSync(raw) : raw).Data || {};
    return {
      levelName: data.LevelName || null,
      lastPlayed: data.LastPlayed || 0,
      version: (data.Version && data.Version.Name) || null,
      dataVersion: data.DataVersion || (data.Version && data.Version.Id) || null,
      hardcore: !!data.hardcore,
      gameType: data.GameType,
    };
  } catch { return null; }
}

/** パソコンの中のシングルプレイのワールドを探す */
async function scanWorlds() {
  const dirs = await launchers.scanGameDirs();
  const out = [];
  for (const g of dirs) {
    let names = [];
    try { names = await fsp.readdir(path.join(g.gameDir, 'saves'), { withFileTypes: true }); } catch { continue; }
    for (const d of names) {
      if (!d.isDirectory()) continue;
      const dir = path.join(g.gameDir, 'saves', d.name);
      if (!fs.existsSync(path.join(dir, 'level.dat'))) continue;
      const lv = (await readLevel(dir)) || {};
      let icon = null;
      try {
        const png = await fsp.readFile(path.join(dir, 'icon.png'));
        if (png.length < 200 * 1024) icon = 'data:image/png;base64,' + png.toString('base64');
      } catch { /* アイコンなし */ }
      out.push({
        dir, folder: d.name, name: lv.levelName || d.name, version: lv.version, dataVersion: lv.dataVersion,
        lastPlayed: lv.lastPlayed || (await fsp.stat(dir)).mtimeMs, hardcore: lv.hardcore, gameType: lv.gameType,
        launcher: g.launcher, launcherName: g.launcherName, instance: g.name, icon,
      });
    }
  }
  return out.sort((a, b) => b.lastPlayed - a.lastPlayed);
}

/** 1つのフォルダ(自分で選んだもの)をワールドとして調べる */
async function inspectWorld(dir) {
  if (!fs.existsSync(path.join(dir, 'level.dat'))) throw new Error('このフォルダはワールドではないようです(level.dat がありません)');
  const lv = (await readLevel(dir)) || {};
  return { dir, folder: path.basename(dir), name: lv.levelName || path.basename(dir), version: lv.version, dataVersion: lv.dataVersion, lastPlayed: lv.lastPlayed, launcherName: 'フォルダ', instance: '' };
}

const BUKKIT = ['paper', 'spigot'];

/**
 * サーバーのワールドを入れ替える。
 * Paper / Spigot はネザーとエンドを別のフォルダに置くので、シングルの形(DIM-1 / DIM1)から直す。
 */
async function importWorld({ dir, level, type, src, task }) {
  const targets = [level, `${level}_nether`, `${level}_the_end`];
  task('今のワールドを片付けています...');
  for (const t of targets) await fsp.rm(path.join(dir, t), { recursive: true, force: true });
  task('ワールドをコピーしています...');
  await fsp.cp(src, path.join(dir, level), {
    recursive: true,
    filter: (s) => !/[\\/]session\.lock$/.test(s),
  });
  if (BUKKIT.includes(type)) {
    for (const [dim, suffix] of [['DIM-1', '_nether'], ['DIM1', '_the_end']]) {
      const from = path.join(dir, level, dim);
      if (!fs.existsSync(from)) continue;
      const to = path.join(dir, `${level}${suffix}`);
      await fsp.mkdir(to, { recursive: true });
      await fsp.rename(from, path.join(to, dim));
      // Paper はそれぞれのフォルダにも level.dat を置く
      await fsp.copyFile(path.join(dir, level, 'level.dat'), path.join(to, 'level.dat')).catch(() => {});
    }
  }
}

module.exports = { scanWorlds, inspectWorld, importWorld, readLevel };
