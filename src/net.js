const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const UA = 'MCServerManager/0.1 (desktop app)';

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return res.json();
}

/** URLからファイルをダウンロードする。onProgress(受信バイト, 全体バイト) */
/**
 * ファイルをダウンロードする。途中で切れたり、sha1 / sha256 が合わないときは最大3回やり直す
 * (壊れたjarのままサーバーを起動しないため)
 */
async function download(url, dest, onProgress, { sha1, sha256 } = {}) {
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
      if (!res.ok || !res.body) throw new Error(`ダウンロード失敗 HTTP ${res.status}: ${url}`);
      const total = Number(res.headers.get('content-length')) || 0;
      let got = 0;
      const tmp = dest + '.part';
      const h1 = sha1 ? crypto.createHash('sha1') : null;
      const h256 = sha256 ? crypto.createHash('sha256') : null;
      // 配布元が中身の印(Content-MD5)を付けてくれていれば、それでも確かめる
      const md5 = /^[A-Za-z0-9+/]{22}==$/.test(res.headers.get('content-md5') || '') && !res.headers.get('content-encoding') ? res.headers.get('content-md5') : null;
      const hMd5 = md5 ? crypto.createHash('md5') : null;
      const src = Readable.fromWeb(res.body);
      src.on('data', (chunk) => {
        got += chunk.length;
        if (h1) h1.update(chunk);
        if (h256) h256.update(chunk);
        if (hMd5) hMd5.update(chunk);
        if (onProgress) onProgress(got, total);
      });
      await pipeline(src, fs.createWriteStream(tmp));
      if (total && got !== total) throw new Error(`ダウンロードが途中で切れました (${got}/${total} バイト)`);
      if (h1 && h1.digest('hex') !== String(sha1).toLowerCase()) throw new Error('ダウンロードしたファイルが壊れています (sha1が一致しません)');
      if (h256 && h256.digest('hex') !== String(sha256).toLowerCase()) throw new Error('ダウンロードしたファイルが壊れています (sha256が一致しません)');
      if (hMd5 && hMd5.digest('base64') !== md5) throw new Error('ダウンロードしたファイルが壊れています (md5が一致しません)');
      await fs.promises.rename(tmp, dest);
      return;
    } catch (e) {
      lastErr = e;
      await fs.promises.rm(dest + '.part', { force: true }).catch(() => {});
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  throw lastErr;
}

/** ファイルのハッシュ */
function hashFile(file, algo = 'sha1') {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash(algo);
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

module.exports = { fetchJson, download, hashFile };
