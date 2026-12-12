// フォルダをzipにまとめる(バックアップ用・追加ライブラリなし)
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const { promisify } = require('util');

const deflateRaw = promisify(zlib.deflateRaw);

let CRC_TABLE = null;
function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

/** baseDirの中のファイルを集める。skip(relPath, isDir) が true のものは入れない */
async function collect(baseDir, rels, skip) {
  const out = [];
  const walk = async (rel) => {
    const abs = path.join(baseDir, rel);
    let st;
    try { st = await fsp.stat(abs); } catch { return; }
    const relSlash = rel.split(path.sep).join('/');
    if (skip && skip(relSlash, st.isDirectory())) return;
    if (st.isDirectory()) {
      for (const name of await fsp.readdir(abs)) await walk(path.join(rel, name));
    } else if (st.isFile()) {
      out.push({ rel: relSlash, abs, size: st.size, mtime: st.mtime });
    }
  };
  for (const r of rels) await walk(r);
  return out;
}

/**
 * zipを作る。files: collect() の結果
 * onProgress(done, total)
 */
async function writeZip(dest, files, onProgress) {
  if (files.length > 65000) throw new Error('ファイルが多すぎてバックアップできません');
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const tmp = dest + '.part';
  const fh = await fsp.open(tmp, 'w');
  const central = [];
  let offset = 0;
  let done = 0;
  try {
    for (const f of files) {
      let data;
      if (f.data != null) data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data), 'utf8');
      else {
        try { data = await fsp.readFile(f.abs); } catch { continue; } // 使用中で読めないファイル(session.lockなど)は飛ばす
      }
      const crc = crc32(data);
      const compressed = data.length > 64 ? await deflateRaw(data, { level: 6 }) : null;
      const useDeflate = compressed && compressed.length < data.length;
      const body = useDeflate ? compressed : data;
      if (offset + body.length > 0xfffffff0) throw new Error('バックアップが4GBを超えるため作れません');
      const name = Buffer.from(f.rel, 'utf8');
      const { time, date } = dosTime(f.mtime || new Date());
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(0x0800, 6); // UTF-8の名前
      local.writeUInt16LE(useDeflate ? 8 : 0, 8);
      local.writeUInt16LE(time, 10);
      local.writeUInt16LE(date, 12);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(body.length, 18);
      local.writeUInt32LE(data.length, 22);
      local.writeUInt16LE(name.length, 26);
      local.writeUInt16LE(0, 28);
      await fh.write(local);
      await fh.write(name);
      await fh.write(body);
      central.push({ name, crc, csize: body.length, size: data.length, method: useDeflate ? 8 : 0, time, date, offset });
      offset += 30 + name.length + body.length;
      done++;
      if (onProgress) onProgress(done, files.length);
    }
    const cdStart = offset;
    for (const c of central) {
      const b = Buffer.alloc(46);
      b.writeUInt32LE(0x02014b50, 0);
      b.writeUInt16LE(20, 4);
      b.writeUInt16LE(20, 6);
      b.writeUInt16LE(0x0800, 8);
      b.writeUInt16LE(c.method, 10);
      b.writeUInt16LE(c.time, 12);
      b.writeUInt16LE(c.date, 14);
      b.writeUInt32LE(c.crc, 16);
      b.writeUInt32LE(c.csize, 20);
      b.writeUInt32LE(c.size, 24);
      b.writeUInt16LE(c.name.length, 28);
      b.writeUInt32LE(c.offset, 42);
      await fh.write(b);
      await fh.write(c.name);
      offset += 46 + c.name.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(central.length, 8);
    end.writeUInt16LE(central.length, 10);
    end.writeUInt32LE(offset - cdStart, 12);
    end.writeUInt32LE(cdStart, 16);
    await fh.write(end);
  } finally {
    await fh.close();
  }
  await fsp.rename(tmp, dest);
  return { files: central.length, bytes: offset + 22 };
}

module.exports = { collect, writeZip, crc32 };
