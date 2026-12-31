// 追加ライブラリなしでzip(.zip / .mrpack / .jar)を読むための小さな道具
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

class Zip {
  constructor(file) {
    this.file = file;
    this.fd = fs.openSync(file, 'r');
    this.size = fs.fstatSync(this.fd).size;
    this.entries = this._readDirectory();
    this.byName = new Map(this.entries.map((e) => [e.name, e]));
  }

  static fromBuffer(buf) {
    const z = Object.create(Zip.prototype);
    z.buf = buf;
    z.size = buf.length;
    z.entries = z._readDirectory();
    z.byName = new Map(z.entries.map((e) => [e.name, e]));
    return z;
  }

  _read(pos, len) {
    if (this.buf) return this.buf.subarray(pos, pos + len);
    const b = Buffer.alloc(len);
    // 1回で全部読めないことがあるので、足りなければ続きを読む
    for (let got = 0; got < len;) {
      const n = fs.readSync(this.fd, b, got, len - got, pos + got);
      if (!n) break;
      got += n;
    }
    return b;
  }

  _readDirectory() {
    const tailLen = Math.min(this.size, 65557);
    const tail = this._read(this.size - tailLen, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('zipファイルとして読めませんでした(壊れているか、zipではありません)');
    let count = tail.readUInt16LE(eocd + 10);
    let cdSize = tail.readUInt32LE(eocd + 12);
    let cdOffset = tail.readUInt32LE(eocd + 16);
    if (cdOffset === 0xffffffff || count === 0xffff) {
      // ZIP64
      const loc = eocd - 20;
      if (loc >= 0 && tail.readUInt32LE(loc) === 0x07064b50) {
        const z64pos = Number(tail.readBigUInt64LE(loc + 8));
        const z = this._read(z64pos, 56);
        count = Number(z.readBigUInt64LE(32));
        cdSize = Number(z.readBigUInt64LE(40));
        cdOffset = Number(z.readBigUInt64LE(48));
      }
    }
    const cd = this._read(cdOffset, cdSize);
    const out = [];
    let p = 0;
    for (let i = 0; i < count && p + 46 <= cd.length; i++) {
      if (cd.readUInt32LE(p) !== 0x02014b50) break;
      const flags = cd.readUInt16LE(p + 8);
      const method = cd.readUInt16LE(p + 10);
      let csize = cd.readUInt32LE(p + 20);
      let size = cd.readUInt32LE(p + 24);
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      let offset = cd.readUInt32LE(p + 42);
      const rawName = cd.subarray(p + 46, p + 46 + nameLen);
      const name = (flags & 0x800 ? rawName.toString('utf8') : rawName.toString('utf8')).replace(/\\/g, '/');
      // ZIP64の拡張情報
      let e = p + 46 + nameLen;
      const eEnd = e + extraLen;
      while (e + 4 <= eEnd) {
        const id = cd.readUInt16LE(e);
        const len = cd.readUInt16LE(e + 2);
        if (id === 1) {
          let q = e + 4;
          if (size === 0xffffffff) { size = Number(cd.readBigUInt64LE(q)); q += 8; }
          if (csize === 0xffffffff) { csize = Number(cd.readBigUInt64LE(q)); q += 8; }
          if (offset === 0xffffffff) { offset = Number(cd.readBigUInt64LE(q)); }
        }
        e += 4 + len;
      }
      out.push({ name, method, csize, size, offset, dir: name.endsWith('/') });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }

  /** エントリの中身をBufferで返す */
  read(entry) {
    if (typeof entry === 'string') entry = this.byName.get(entry);
    if (!entry) return null;
    const h = this._read(entry.offset, 30);
    const start = entry.offset + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
    const data = this._read(start, entry.csize);
    if (entry.method === 0) return Buffer.from(data);
    if (entry.method === 8) return zlib.inflateRawSync(data);
    throw new Error(`未対応の圧縮形式です (${entry.method}): ${entry.name}`);
  }

  readText(name) {
    const b = this.read(name);
    return b ? b.toString('utf8').replace(/^﻿/, '') : null;
  }

  readJson(name) {
    const t = this.readText(name);
    if (t == null) return null;
    try { return JSON.parse(t); } catch { return null; }
  }

  /** 中身を展開する。pick(name) が書き込み先の相対パスを返したものだけ展開 */
  async extract(destDir, pick, onProgress) {
    const root = path.resolve(destDir);
    const files = this.entries.filter((e) => !e.dir);
    let done = 0;
    for (const e of files) {
      const rel = pick(e.name);
      done++;
      if (!rel) continue;
      const dest = path.resolve(root, rel);
      if (dest !== root && !dest.startsWith(root + path.sep)) continue; // フォルダの外には書かない
      await fs.promises.mkdir(path.dirname(dest), { recursive: true });
      await fs.promises.writeFile(dest, this.read(e));
      if (onProgress) onProgress(done, files.length);
    }
  }

  close() {
    if (this.fd != null) { try { fs.closeSync(this.fd); } catch { /* */ } this.fd = null; }
  }
}

module.exports = { Zip };
