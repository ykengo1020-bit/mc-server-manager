const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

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
      // 受け取った中身は、書き終わる前に次のデータで上書きされることがある。
      // なので、受け取ったらすぐ写しを取り、書いたあとのファイルも読み直して確かめる
      const hSent = crypto.createHash('sha256');
      const reader = res.body.getReader();
      const out = await fs.promises.open(tmp, 'w');
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = Buffer.from(value);
          got += chunk.length;
          hSent.update(chunk);
          if (h1) h1.update(chunk);
          if (h256) h256.update(chunk);
          if (hMd5) hMd5.update(chunk);
          for (let w = 0; w < chunk.length;) w += (await out.write(chunk, w, chunk.length - w)).bytesWritten;
          if (onProgress) onProgress(got, total);
        }
      } finally {
        await out.close();
        reader.cancel().catch(() => {});
      }
      if (total && got !== total) throw new Error(`ダウンロードが途中で切れました (${got}/${total} バイト)`);
      if (h1 && h1.digest('hex') !== String(sha1).toLowerCase()) throw new Error('ダウンロードしたファイルが壊れています (sha1が一致しません)');
      if (h256 && h256.digest('hex') !== String(sha256).toLowerCase()) throw new Error('ダウンロードしたファイルが壊れています (sha256が一致しません)');
      if (hMd5 && hMd5.digest('base64') !== md5) throw new Error('ダウンロードしたファイルが壊れています (md5が一致しません)');
      if (await hashFile(tmp, 'sha256') !== hSent.digest('hex')) throw new Error('ダウンロードしたファイルが壊れています (書きこみに失敗しました)');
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
