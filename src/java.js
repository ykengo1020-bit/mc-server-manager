// サーバーのバージョンに合うJavaを自動で用意する(Adoptium / Eclipse Temurin)
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { download } = require('./net');

/** Minecraftのバージョンから必要なJavaを決める */
function requiredJava(mc) {
  if (!mc) return 21;
  const [a, b = 0, c = 0] = String(mc).split('.').map((n) => parseInt(n, 10) || 0);
  if (a >= 26) return 25;
  if (b > 20 || (b === 20 && c >= 5)) return 21;
  if (b >= 17) return 17;
  if (b >= 12) return 11;
  return 8;
}

function osName() {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'mac';
  return 'linux';
}

function archName() {
  return process.arch === 'arm64' ? 'aarch64' : 'x64';
}

function findJava(dir) {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java';
  const stack = [[dir, 0]];
  while (stack.length) {
    const [d, depth] = stack.pop();
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const p = path.join(d, e.name);
      if (e.name === 'bin' && fs.existsSync(path.join(p, exe))) return path.join(p, exe);
      if (depth < 4) stack.push([p, depth + 1]);
    }
  }
  return null;
}

function tarCommand() {
  // Windowsは標準のtar.exe(zipも展開できる)を使う。Git付属のtarはzip非対応のため避ける
  if (process.platform === 'win32') {
    const sys = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    if (fs.existsSync(sys)) return sys;
  }
  return 'tar';
}

function extract(archive, dest) {
  return new Promise((resolve, reject) => {
    execFile(tarCommand(), ['-xf', archive, '-C', dest], { windowsHide: true }, (err, _o, stderr) => {
      if (err) reject(new Error('Javaの展開に失敗しました: ' + (stderr || err.message)));
      else resolve();
    });
  });
}

const pending = new Map();
const verified = new Set();

/** java -version が正常に動くか確かめる(ファイルが壊れていないか) */
function works(java) {
  return new Promise((resolve) => {
    execFile(java, ['-version'], { windowsHide: true, timeout: 30000 }, (err) => resolve(!err));
  });
}

/** 指定バージョンのJavaのパスを返す(なければダウンロード) */
async function ensureJava(feature, runtimesDir, log = () => {}) {
  const dir = path.join(runtimesDir, `java-${feature}`);
  const found = findJava(dir);
  if (found && verified.has(found)) return found;
  if (found) {
    if (await works(found)) { verified.add(found); return found; }
    log(`Java ${feature} が壊れていたので、ダウンロードし直します`);
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
  if (pending.has(feature)) return pending.get(feature);

  const job = (async () => {
    const ext = process.platform === 'win32' ? 'zip' : 'tar.gz';
    const url = (kind) => `https://api.adoptium.net/v3/binary/latest/${feature}/ga/${osName()}/${archName()}/${kind}/hotspot/normal/eclipse`;
    const archive = path.join(runtimesDir, `java-${feature}.${ext}`);
    log(`Java ${feature} をダウンロード中...`);
    let last = 0;
    const progress = (got, total) => {
      const now = Date.now();
      if (now - last < 700) return;
      last = now;
      log(`Java ${feature}: ${(got / 1048576).toFixed(1)} MB${total ? ` / ${(total / 1048576).toFixed(1)} MB` : ''}`);
    };
    // Java 16 のように、小さい版(JRE)が配られていない物もある。その時は開発用の版(JDK)を使う
    try { await download(url('jre'), archive, progress); } catch (err) {
      if (!/HTTP 404/.test(err.message)) throw err;
      await download(url('jdk'), archive, progress);
    }
    log(`Java ${feature} を展開中...`);
    await fs.promises.mkdir(dir, { recursive: true });
    await extract(archive, dir);
    await fs.promises.rm(archive, { force: true });
    const java = findJava(dir);
    if (!java) throw new Error(`Java ${feature} の実行ファイルが見つかりません`);
    if (!(await works(java))) throw new Error(`Java ${feature} を起動できませんでした(セキュリティソフトに止められている可能性があります)`);
    verified.add(java);
    log(`Java ${feature} の準備ができました`);
    return java;
  })();

  pending.set(feature, job);
  try { return await job; } finally { pending.delete(feature); }
}

module.exports = { ensureJava, requiredJava };
