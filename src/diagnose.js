// サーバーが起動しなかった・落ちたときのログから、原因と直し方を日本語で出す

const JAVA_BY_CLASS = { 52: 8, 55: 11, 60: 16, 61: 17, 65: 21, 66: 22, 67: 23, 68: 24, 69: 25 };

/**
 * lines: 最後の数百行
 * 返り値: [{ id, title, detail, fix, action? }]
 * action: { type: 'disableMod', file } | { type: 'searchMod', query } | { type: 'memory' } | { type: 'memSet', memory, minMemory } | { type: 'port', freePort, users } | { type: 'java', version }
 * ctx: { freePort, portUsers: [{ id, name, running }], totalMemMB, freeMemMB }
 */
function diagnose(lines, entry, ctx = {}) {
  const text = lines.join('\n');
  const out = [];
  const add = (p) => { if (!out.some((x) => x.id === p.id)) out.push(p); };
  let m;

  // Javaのバージョン違い
  if ((m = /class file version (\d+)(?:\.\d+)?.*?up to (\d+)/.exec(text)) || (m = /UnsupportedClassVersionError.*class file version (\d+)/.exec(text))) {
    const need = JAVA_BY_CLASS[Number(m[1])] || '新しい';
    add({ id: 'java', title: `Java ${need} が必要です`, detail: `このサーバー(またはMOD・プラグイン)は Java ${need} 以上で作られています。今は Java ${entry.java} で起動しています。`, fix: `「設定」タブで Java を ${need} にしてください。`, action: typeof need === 'number' ? { type: 'java', version: need } : null });
  }

  // メモリ
  if (/java\.lang\.OutOfMemoryError/.test(text)) {
    const cap = ctx.totalMemMB ? Math.floor(ctx.totalMemMB * 0.7 / 512) * 512 : 0;
    const to = cap ? Math.min(cap, entry.memory + 2048) : 0;
    add({ id: 'oom', title: 'メモリが足りません', detail: `最大メモリ(${gb(entry.memory)})を使い切って落ちました。`, fix: to > entry.memory ? `最大メモリを ${gb(to)} に増やすと直る可能性が高いです。` : '「設定」タブで最大メモリを増やすか、MOD・プラグインを減らしてください。', action: to > entry.memory ? { type: 'memSet', memory: to } : { type: 'memory' } });
  }
  if (/Could not reserve enough space for .*object heap|Invalid maximum heap size|Initial heap size set to a larger value|insufficient memory for the Java Runtime/.test(text)) {
    const fit = ctx.freeMemMB ? Math.max(1024, Math.floor(ctx.freeMemMB * 0.7 / 512) * 512) : 0;
    add({ id: 'heap', title: 'メモリの設定が大きすぎます', detail: `パソコンの空きメモリより大きい値を割り当てようとして、Javaが起動できませんでした${ctx.freeMemMB ? `(今の空き: 約 ${gb(ctx.freeMemMB)})` : ''}。`, fix: fit && fit < entry.memory ? `最大メモリを ${gb(fit)} に下げると起動できます。` : '「設定」タブで最大メモリ・最小メモリを減らしてください。', action: fit && fit < entry.memory ? { type: 'memSet', memory: fit, minMemory: Math.min(entry.minMemory || 1024, fit) } : { type: 'memory' } });
  }

  // ポート
  if (/FAILED TO BIND TO PORT|Address already in use|BindException/i.test(text)) {
    const users = (ctx.portUsers || []).filter((u) => u.running);
    add({ id: 'port', title: `ポート ${entry.port} がほかで使われています`, detail: users.length ? `「${users.map((u) => u.name).join('」「')}」が同じポートで動いています。` : '同じポートで動いている別のアプリ(または前に起動したサーバーの残り)があります。', fix: ctx.freePort ? `ポートを ${ctx.freePort} に変えるか、${users.length ? 'そちらを止めてください' : 'そのアプリを止めてください'}。` : 'そちらを止めるか、「設定」タブでポートを変えてください。', action: { type: 'port', freePort: ctx.freePort || null, users } });
  }

  // EULA
  if (/You need to agree to the EULA/.test(text)) {
    add({ id: 'eula', title: 'EULAに同意していません', detail: 'eula.txt が false になっています。', fix: 'もう一度「起動」を押すと、アプリが自動で同意して起動します。', action: { type: 'eula' } });
  }

  // 前提MODが足りない (Fabric)
  const fabricMissing = [...text.matchAll(/Mod '([^']+)' \(([^)]+)\) [^\n]*? requires (?:any version|version [^\n]*?) of (?:mod )?'?([^',\n]+?)'? ?(?:\(([^)]+)\))?,? which is missing/g)];
  for (const x of fabricMissing) {
    const dep = (x[4] || x[3]).trim();
    add({ id: 'dep:' + dep, title: `前提MOD「${x[3].trim()}」が足りません`, detail: `「${x[1]}」を動かすのに必要です。`, fix: 'MODタブで検索して入れてください。', action: { type: 'searchMod', query: x[3].trim() } });
  }
  // 前提MODが足りない (Forge / NeoForge)
  const forgeMissing = [...text.matchAll(/Mod ID: '([^']+)', Requested by: '([^']+)', Expected range: '([^']*)', Actual version: '([^']*)'/g)];
  for (const x of forgeMissing) {
    if (x[1] === 'minecraft' || x[1] === 'forge' || x[1] === 'neoforge') {
      add({ id: 'ver:' + x[2], title: `「${x[2]}」はこのバージョンに対応していません`, detail: `${x[1]} ${x[3]} が必要ですが、今は ${x[4]} です。`, fix: 'そのMODの対応版に入れ替えるか、外してください。' });
    } else {
      add({ id: 'dep:' + x[1], title: x[4] === '[MISSING]' || x[4] === '' ? `前提MOD「${x[1]}」が足りません` : `前提MOD「${x[1]}」のバージョンが合いません`, detail: `「${x[2]}」が ${x[1]} ${x[3]} を必要としています${x[4] && x[4] !== '[MISSING]' ? `(今は ${x[4]})` : ''}。`, fix: 'MODタブで検索して入れてください。', action: { type: 'searchMod', query: x[1] } });
    }
  }
  // 重複MOD
  if ((m = /Found (?:\d+ )?duplicate mods?[^\n]*\n([\s\S]{0,600})/i.exec(text)) || /Duplicate mod/i.test(text)) {
    add({ id: 'dup', title: '同じMODが2つ入っています', detail: m ? m[1].split('\n').slice(0, 4).join(' / ') : '', fix: 'MODタブで古いほうを外してください。' });
  }
  // クライアント専用MOD
  const clientHits = [];
  for (const re of [/Attempted to load class net\/minecraft\/client\/[^\s]+ for invalid dist DEDICATED_SERVER/, /NoClassDefFoundError: net\/minecraft\/client\//, /Environment type CLIENT is not supported|is not supported in environment SERVER/i, /java\.lang\.RuntimeException: Attempted to load class .*client/]) {
    if (re.test(text)) clientHits.push(re);
  }
  if (clientHits.length) {
    const file = (/Mod File: [^\n]*?[\\/]mods[\\/]([^\\/\n]+\.jar)/.exec(text) || /mods[\\/]([^\\/\s'"]+\.jar)/.exec(text.slice(Math.max(0, text.search(/client/i) - 4000))) || [])[1];
    const modId = (/Mod ?ID: '?([a-z0-9_\-]+)'?/i.exec(text) || [])[1];
    add({ id: 'client', title: 'サーバーでは動かないMOD(クライアント専用)が入っています', detail: file ? `原因のMOD: ${file}` : modId ? `原因のMOD: ${modId}` : '画面表示用のMODがサーバーに入っているようです。', fix: file ? 'このMODをオフにすれば起動できる可能性が高いです(入る人のMinecraft側には入れたままでOK)。' : 'MODタブで、ミニマップ・シェーダー・見た目系のMODをオフにしてみてください。', action: file ? { type: 'disableMod', file } : null });
  }
  // Mixinの失敗 (MOD同士の相性)
  for (const x of text.matchAll(/Mixin apply (?:for mod|failed) ([a-z0-9_\-]+)/gi)) {
    add({ id: 'mixin:' + x[1], title: `MOD「${x[1]}」が読み込めませんでした`, detail: 'ほかのMODやMinecraftのバージョンと合っていない可能性があります。', fix: 'そのMODを更新するか、外して起動してみてください。' });
  }
  // Fabricの非互換
  if (/Incompatible mods? found!|Incompatible mod set!/.test(text) && !fabricMissing.length) {
    const lines2 = (/Incompatible mods? (?:found|set)!([\s\S]{0,800})/.exec(text) || [])[1] || '';
    add({ id: 'incompat', title: '一緒に使えないMODの組み合わせがあります', detail: lines2.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 4).join(' / '), fix: 'ログに書かれたMODを更新するか外してください。' });
  }
  // 壊れたjar
  if (/invalid block type|Invalid or corrupt jarfile|zip END header not found|ZipException/i.test(text)) {
    add({ id: 'corrupt', title: 'ファイルが壊れています', detail: 'サーバー本体かMODのjarファイルが壊れています(ダウンロードの失敗など)。', fix: 'もう一度起動すると、本体はアプリが自動でダウンロードし直します。MODの場合は入れ直してください。' });
  }
  // プラグインの読み込み失敗 (落ちないが知らせる)
  for (const x of text.matchAll(/Could not load '?plugins[\\/]([^'\s]+\.jar)'?/g)) {
    add({ id: 'plugin:' + x[1], title: `プラグイン「${x[1]}」が読み込めませんでした`, detail: 'このサーバーのバージョンに対応していない可能性があります。', fix: 'アドオンタブで更新するか、外してください。' });
  }
  // ワールドが新しいバージョンで作られている
  if (/newer version of Minecraft|was saved with a newer version|The world was last played in a newer version/i.test(text)) {
    add({ id: 'world', title: 'ワールドが新しいバージョンで作られています', detail: 'このサーバーより新しいMinecraftで保存されたワールドは開けません。', fix: 'サーバーのバージョンを上げるか、バックアップから戻してください。' });
  }
  // 固まって止まった (Watchdog)
  if (/A single server tick took [\d.]+ seconds|The server has stopped responding|Considering it to be crashed, server will forcibly shutdown/.test(text)) {
    add({ id: 'watchdog', title: 'サーバーが固まって止まりました', detail: '1回の処理に時間がかかりすぎて、安全のために止められました。', fix: '重いMOD・プラグインや、メモリ不足が原因のことが多いです。最大メモリを増やすか、「軽くする・Java」を試してください。', action: { type: 'memory' } });
  }
  // ワールドが使用中
  if (/session\.lock|already locked|Failed to check session lock/i.test(text)) {
    add({ id: 'lock', title: 'ワールドが使用中です', detail: '前に起動したサーバーがまだ残っているか、同じワールドを別のサーバーが開いています。', fix: '少し待ってからもう一度起動してください。直らないときはパソコンを再起動してください。' });
  }
  // 本体のjarがない
  if (/Unable to access jarfile|Error: Invalid or corrupt jarfile/.test(text) && !out.some((x) => x.id === 'corrupt')) {
    add({ id: 'nojar', title: 'サーバー本体のファイルが見つかりません', detail: 'サーバーのフォルダから本体(jar)が消えているか、壊れています。', fix: '「設定」タブの「アップデート」で、同じバージョンを入れ直してください。', action: { type: 'memory' } });
  }
  return out;
}

function gb(mb) { return mb >= 1024 ? `${Math.round(mb / 1024 * 10) / 10} GB` : `${mb} MB`; }

module.exports = { diagnose };
