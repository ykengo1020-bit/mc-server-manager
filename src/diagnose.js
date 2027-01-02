// サーバーが起動しなかった・落ちたときのログから、原因と直し方を日本語で出す

// アプリで入れられるJavaのうち、足りる一番小さいもの
const JAVA_HAVE = [8, 11, 16, 17, 21, 25];
const atLeast = (n) => JAVA_HAVE.find((v) => v >= n) || null;
const atMost = (n) => [...JAVA_HAVE].reverse().find((v) => v <= n) || null;
const uniq = (list) => [...new Set(list.filter(Boolean))];

/**
 * lines: 最後の数百行
 * 返り値: [{ id, title, detail, fix, action?, more? }]
 * action: { type: 'fix', kind, label, confirm?, ... } … ボタン1つで直して起動する (src/fixer.js)
 * more:   { type: 'searchMod', query } | { type: 'memory' } | { type: 'stop', users } … そのほかのボタン
 * ctx: { freePort, portUsers: [{ id, name, running }], totalMemMB, freeMemMB, hasBackup, hasArgs }
 */
function diagnose(lines, entry, ctx = {}) {
  const text = lines.join('\n');
  const out = [];
  const add = (p) => { if (!out.some((x) => x.id === p.id)) out.push(p); };
  const fix = (kind, label, rest = {}) => ({ type: 'fix', kind, label, ...rest });
  const back = (why) => (ctx.hasBackup ? fix('restore', 'バックアップから戻して起動', { confirm: `一番新しいバックアップの状態に戻します。${why}今のワールドは、先にバックアップしておきます。` }) : null);
  let m;

  // Javaのバージョン違い (古すぎる)
  if ((m = /class file version (\d+)(?:\.\d+)?.*?up to (\d+)/.exec(text)) || (m = /UnsupportedClassVersionError.*class file version (\d+)/.exec(text))) {
    const need = Number(m[1]) - 44;
    const to = atLeast(need);
    add({ id: 'java', title: `Java ${need} が必要です`, detail: `このサーバー(またはMOD・プラグイン)は Java ${need} 以上で作られています。今は Java ${entry.java} で起動しています。`, fix: to ? `Java を ${to} にすると起動できます。` : 'このアプリで使えるJavaより新しい物が必要です。アプリを更新してください。', action: to ? fix('java', `Java ${to} にして起動`, { version: to }) : null });
  } else if ((m = /requires? (?:running the server with |at least )?Java (\d+)(?: or (?:above|newer|later|higher))?/i.exec(text)) && Number(m[1]) > (entry.java || 0)) {
    const to = atLeast(Number(m[1]));
    add({ id: 'java', title: `Java ${m[1]} が必要です`, detail: `今は Java ${entry.java} で起動しています。`, fix: to ? `Java を ${to} にすると起動できます。` : 'アプリを更新してください。', action: to ? fix('java', `Java ${to} にして起動`, { version: to }) : null });
  } else if ((m = /Unsupported Java detected \([\d.]+\)\. Only up to Java (\d+) is supported/i.exec(text))) {
    // 古いサーバーは、新しすぎるJavaでも動かない
    const to = atMost(Number(m[1]));
    add({ id: 'java', title: 'Javaが新しすぎます', detail: `このサーバーは Java ${m[1]} までしか対応していません。今は Java ${entry.java} です。`, fix: `Java を ${to} に下げると起動できます。`, action: to ? fix('java', `Java ${to} にして起動`, { version: to }) : null });
  }

  // Javaの追加設定のまちがい
  if ((m = /(Unrecognized VM option '[^']+'|Unrecognized option: \S+|Conflicting collector combinations in option list|Improperly specified VM option '[^']+'|Invalid (?:maximum|initial) heap size: \S+)/.exec(text)) && ctx.hasArgs) {
    add({ id: 'jvm', title: 'Javaの追加設定がまちがっています', detail: m[1], fix: '追加設定(Java引数)を消すと起動できます。', action: fix('clearArgs', '追加設定を消して起動') });
  }

  // メモリ
  if (/java\.lang\.OutOfMemoryError/.test(text)) {
    const cap = ctx.totalMemMB ? Math.floor(ctx.totalMemMB * 0.7 / 512) * 512 : 0;
    const to = cap ? Math.min(cap, entry.memory + 2048) : 0;
    const up = to > entry.memory;
    add({ id: 'oom', title: 'メモリが足りません', detail: `最大メモリ(${gb(entry.memory)})を使い切って落ちました。`, fix: up ? `最大メモリを ${gb(to)} に増やすと直る可能性が高いです。` : 'パソコンのメモリいっぱいまで使っています。見える広さを下げて軽くします。', action: up ? fix('memory', `${gb(to)} に増やして起動`, { memory: to }) : fix('light', '軽い設定にして起動') });
  }
  if (/Could not reserve enough space for .*object heap|Initial heap size set to a larger value|insufficient memory for the Java Runtime/.test(text) || (/Invalid maximum heap size/.test(text) && !ctx.hasArgs)) {
    const fit = ctx.freeMemMB ? Math.min(8192, Math.max(1024, Math.floor(ctx.freeMemMB * 0.7 / 512) * 512)) : 0;
    const down = fit && fit < entry.memory;
    add({ id: 'heap', title: 'メモリの設定が大きすぎます', detail: `パソコンの空きメモリより大きい値を割り当てようとして、Javaが起動できませんでした${ctx.freeMemMB ? `(今の空き: 約 ${gb(ctx.freeMemMB)})` : ''}。`, fix: down ? `最大メモリを ${gb(fit)} に下げると起動できます。` : '「設定」タブで最大メモリ・最小メモリを減らしてください。', action: down ? fix('memory', `${gb(fit)} に下げて起動`, { memory: fit, minMemory: Math.min(entry.minMemory || 1024, fit) }) : null, more: down ? null : { type: 'memory' } });
  }

  // server-ip のまちがい (「BindException」も出るので、ポートより先に見る)
  if (/Cannot assign requested address|UnresolvedAddressException|UnknownHostException: .*(?:bind|server-ip)/i.test(text)) {
    add({ id: 'ip', title: 'サーバーのIPアドレスの設定がまちがっています', detail: '「server-ip」に、このPCの物ではないアドレスが入っています。', fix: 'ふつうは空のままで大丈夫です。', action: fix('clearIp', '空にして起動') });
  } else if (/FAILED TO BIND TO PORT|Address already in use|BindException/i.test(text)) {
    add(portProblem(entry, ctx));
  }

  // EULA
  if (/You need to agree to the EULA/.test(text)) {
    add({ id: 'eula', title: 'EULA(マイクラの利用規約)に同意していません', detail: 'eula.txt が false になっています。規約は https://aka.ms/MinecraftEULA で読めます。', fix: '規約を読んで、同意するなら押してください。', action: fix('start', '同意して起動') });
  }

  // 前提MODが足りない (Fabric)
  const fabricMissing = [...text.matchAll(/Mod '([^']+)' \(([^)]+)\) [^\n]*? requires (?:any version|version [^\n]*?) of (?:mod )?'?([^',\n]+?)'? ?(?:\(([^)]+)\))?,? which is missing/g)];
  const needMod = (id, title, detail, query) => add({ id: 'dep:' + id, title, detail, fix: '足りない物を探して入れます。', action: fix('deps', '足りない物を入れて起動', { mods: [id], names: [query] }), more: { type: 'searchMod', query } });
  // 文はパソコンの言葉(日本語など)で出るので、言葉に関係なく出る「Immediate reason: [HARD_DEP…]」も読む
  const solver = [...text.matchAll(/\b((?:NEG_)?HARD_DEP[A-Z_]*) (\S+) \S+ \{(\w+) (\S+) @ \[([^\]]*)\]/g)].map((x) => ({ kind: x[1], mod: x[2], how: x[3], dep: x[4], range: x[5] }));
  for (const x of solver) {
    if (x.how !== 'depends' || !x.kind.includes('NO_CANDIDATE')) continue;
    if (/^(java|minecraft|fabricloader)$/.test(x.dep) || fabricMissing.some((y) => (y[4] || y[3]).trim() === x.dep)) continue;
    needMod(x.dep, `前提MOD「${x.dep}」が足りません`, `「${x.mod}」を動かすのに必要です。`, x.dep);
  }
  for (const x of fabricMissing) {
    if (/^(java|minecraft|fabricloader)$/.test((x[4] || '').trim())) continue;
    needMod((x[4] || x[3]).trim(), `前提MOD「${x[3].trim()}」が足りません`, `「${x[1]}」を動かすのに必要です。`, x[3].trim());
  }
  // 前提MODが足りない・版が合わない (Forge / NeoForge)
  const forgeMissing = [...text.matchAll(/Mod ID: '([^']+)', Requested by: '([^']+)', Expected range: '([^']*)', Actual version: '([^']*)'/g)];
  for (const x of forgeMissing) {
    if (x[1] === 'minecraft' || x[1] === 'forge' || x[1] === 'neoforge') {
      add({ id: 'ver:' + x[2], title: `「${x[2]}」はこのバージョンに対応していません`, detail: `${x[1]} ${x[3]} が必要ですが、今は ${x[4]} です。`, fix: '合う版に入れかえます。なければオフにします。', action: fix('swapMods', '合う版にして起動', { mods: [x[2]] }) });
    } else if (x[4] && x[4] !== '[MISSING]') {
      add({ id: 'dep:' + x[1], title: `前提MOD「${x[1]}」のバージョンが合いません`, detail: `「${x[2]}」が ${x[1]} ${x[3]} を必要としています(今は ${x[4]})。`, fix: '合う版に入れかえます。なければ、必要としているMODをオフにします。', action: fix('swapMods', '合う版にして起動', { mods: [x[1]], orOff: [x[2]] }), more: { type: 'searchMod', query: x[1] } });
    } else needMod(x[1], `前提MOD「${x[1]}」が足りません`, `「${x[2]}」が ${x[1]} ${x[3]} を必要としています。`, x[1]);
  }
  // Fabric: 版が合わない・一緒に使えない
  if (/Incompatible mods? found!|Incompatible mod set!|Some of your mods are incompatible/.test(text)) {
    const wrong = [...text.matchAll(/Mod '([^']+)' \(([^)]+)\) [^\n]*? (?:requires|is incompatible with|breaks)[^\n]*?(?:, but only the wrong version is present|\(?minecraft\)?[^\n]*|which is present|, but a matching version is present)[^\n]*/g)].filter((x) => !/which is missing/.test(x[0]));
    const lacking = new Set(solver.filter((x) => x.kind.includes('NO_CANDIDATE') && !/^(java|minecraft|fabricloader)$/.test(x.dep)).map((x) => x.dep));
    const bad = solver.filter((x) => !lacking.has(x.dep)).map((x) => x.mod);
    const ids = uniq([...wrong.map((x) => x[2].trim()), ...bad]).filter((i) => !/^(java|minecraft|fabricloader)$/.test(i));
    if (ids.length) add({ id: 'incompat', title: 'バージョンが合わない、または一緒に使えないMODがあります', detail: (wrong.length ? uniq(wrong.map((x) => x[1])) : ids).slice(0, 5).join(' / '), fix: '合う版に入れかえます。なければオフにします。', action: fix('swapMods', '合う版にして起動', { mods: ids }) });
    else if (!fabricMissing.length && !lacking.size) {
      const l2 = (/(?:Incompatible mods? found!|Incompatible mod set!|Some of your mods are incompatible)([\s\S]{0,800})/.exec(text) || [])[1] || '';
      add({ id: 'incompat', title: '一緒に使えないMODの組み合わせがあります', detail: l2.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 4).join(' / '), fix: 'ログに書かれたMODを更新するか外してください。' });
    }
  }
  // 重複MOD
  if ((m = /Found (?:\d+ )?duplicate mods?[^\n]*\n([\s\S]{0,600})/i.exec(text)) || /Duplicate mod|DuplicateModsFoundException|Ambiguous plugin name/i.test(text)) {
    add({ id: 'dup', title: '同じMOD・プラグインが2つ入っています', detail: m ? m[1].split('\n').slice(0, 4).join(' / ') : '', fix: '新しいほうを残して、古いほうをオフにします。', action: fix('dedupe', '古いほうをオフにして起動') });
  }
  // クライアント専用MOD
  if (/Attempted to load class net\/minecraft\/client\/[^\s]+ for invalid dist DEDICATED_SERVER|NoClassDefFoundError: net\/minecraft\/client\/|Environment type CLIENT is not supported|is not supported in environment SERVER|RuntimeException: Attempted to load class .*client|(?:Cannot|Could not) load class net\.minecraft\.client/i.test(text)) {
    const at = Math.max(0, text.search(/net[\/.]minecraft[\/.]client|CLIENT is not supported|environment SERVER/i) - 4000);
    const file = (/Mod File: [^\n]*?[\\/]mods[\\/]([^\\/\n]+\.jar)/.exec(text) || /mods[\\/]([^\\/\s'"]+\.jar)/.exec(text.slice(at)) || [])[1];
    const modId = (/provided by '([a-z0-9_\-]+)'/i.exec(text) || /Mod ?ID: '?([a-z0-9_\-]+)'?/i.exec(text) || [])[1];
    add({ id: 'client', title: 'サーバーでは動かないMOD(クライアント専用)が入っています', detail: file ? `原因のMOD: ${file}` : modId ? `原因のMOD: ${modId}` : '画面表示用のMODがサーバーに入っているようです。', fix: 'オフにすれば起動できる可能性が高いです(入る人のMinecraft側には入れたままでOK)。', action: fix('offClient', 'オフにして起動', { files: file ? [file] : [], mods: modId ? [modId] : [] }) });
  }
  // Mixinの失敗 (MOD同士の相性)
  for (const x of text.matchAll(/Mixin apply (?:for mod|failed) ([a-z0-9_\-]+)|from mod ([a-z0-9_\-]+) failed injection check/gi)) {
    const id = x[1] || x[2];
    add({ id: 'mixin:' + id, title: `MOD「${id}」が読み込めませんでした`, detail: 'ほかのMODやMinecraftのバージョンと合っていない可能性があります。', fix: '新しい版に入れかえます。なければオフにします。', action: fix('swapMods', '入れかえて起動', { mods: [id] }) });
  }
  // MODの設定ファイルがこわれた
  for (const x of text.matchAll(/(?:Failed loading config file|Failed to load config(?:uration)?(?: file)?) ['"]?([\w .\-\/\\]+?\.(?:toml|json5?|ya?ml|cfg|properties))['"]?/gi)) {
    add({ id: 'config:' + x[1], title: `設定ファイル「${x[1]}」がこわれています`, detail: 'パソコンが急に切れた時などに、中身が消えることがあります。', fix: 'こわれたファイルをよけると、新しく作り直されます(設定は最初の値にもどります)。', action: fix('resetConfig', '作り直して起動', { file: x[1] }) });
  }
  // 壊れたjar
  if (/invalid block type|Invalid or corrupt jarfile|zip END header not found|ZipException(?!: Not in GZIP)|invalid (?:stored|distance|code lengths)/i.test(text)) {
    add({ id: 'corrupt', title: 'ファイルが壊れています', detail: 'サーバー本体か、MOD・プラグインのファイルが壊れています(ダウンロードの失敗など)。', fix: '壊れた物を見つけて、入れ直します。', action: fix('repair', '直して起動') });
  }
  // 本体のjarがない
  if (/Unable to access jarfile|Could not find or load main class/.test(text) && !out.some((x) => x.id === 'corrupt')) {
    add({ id: 'nojar', title: 'サーバー本体のファイルが見つかりません', detail: 'サーバーのフォルダから本体が消えています。', fix: '同じバージョンを入れ直します。', action: fix('repair', '入れ直して起動') });
  }
  // データパック
  if (/Failed to load datapacks, can't proceed with server load/i.test(text)) {
    add({ id: 'datapack', title: 'データパックが原因で起動できません', detail: 'ワールドに入れたデータパックに、まちがいがあります。', fix: 'データパックをよけて起動します(消さずに「datapacks-off」へ移します)。', action: fix('offDatapacks', 'よけて起動') });
  }
  // ワールドが新しいバージョンで作られている
  if (/newer version of Minecraft|saved with a newer version|last played in a newer version|Server attempted to load (?:chunk|world) saved with newer version|worlds? in newer versions? (?:is|are) not supported/i.test(text)) {
    const can = entry.type === 'paper' || entry.type === 'vanilla';
    add({ id: 'world', title: 'ワールドが新しいバージョンで作られています', detail: 'このサーバーより新しいMinecraftで保存されたワールドは開けません。', fix: can ? 'サーバーをワールドと同じバージョンに上げます。' : 'バックアップから戻してください。', action: can ? fix('matchWorld', 'バージョンを上げて起動', { confirm: 'サーバーを、ワールドと同じバージョンに上げます。入る人のMinecraftも、同じバージョンにする必要があります。先にバックアップを作ります。' }) : back('') });
  } else if (/Exception (?:reading|loading) .*level\.dat|Failed to (?:load|read) (?:world|level) ?(?:data|summary)?|Failed to access level storage|Overworld settings missing/i.test(text)) {
    add({ id: 'level', title: 'ワールドのデータが読めません', detail: 'ワールドの大事なファイル(level.dat)がこわれている可能性があります。', fix: ctx.hasBackup ? 'バックアップから戻せます。' : 'バックアップがありません。ワールドのフォルダにある level.dat_old を、level.dat に名前を変えると直ることがあります。', action: back('') });
  }
  // 固まって止まった (Watchdog)
  if (/A single server tick took [\d.]+ seconds|The server has stopped responding|Considering it to be crashed, server will forcibly shutdown/.test(text)) {
    add({ id: 'watchdog', title: 'サーバーが固まって止まりました', detail: '1回の処理に時間がかかりすぎて、安全のために止められました。', fix: '見える広さと動く広さを下げて、軽くします。くり返す時は、重いMOD・プラグインを調べてください。', action: fix('light', '軽い設定にして起動') });
  }
  // こわれた生き物・ブロック
  if (/Description: (?:Ticking (?:block )?entity|Exception ticking world|Ticking player)/i.test(text)) {
    add({ id: 'ticking', title: 'ワールドの中の、こわれた物が原因で落ちました', detail: '生き物やブロックの1つが、エラーを出しています。', fix: ctx.hasBackup ? 'こわれる前のバックアップに戻せます。' : 'バックアップがありません。最近入れたMOD・プラグインを外してみてください。', action: back('そのあとに遊んだ分は消えます。') });
  }
  // ワールドが使用中
  // 「別のプロセスがロック」の文は、パソコンの言葉で出る
  if (/session\.lock|already locked|Failed to check session lock|DirectoryLock|別のプロセスがファイルの一部をロック|another process has locked a portion of the file/i.test(text)) {
    add({ id: 'lock', title: 'ワールドが使用中です', detail: '前に起動したサーバーが、見えない所に残っていることが多いです。', fix: '残っている物を見つけて止めます。', action: fix('unlock', '残りを止めて起動', { confirm: 'このワールドを使っている、前のサーバーの残りを止めます。同じワールドをシングルで遊んでいる時は、先にそちらを閉じてください。' }) });
  }
  // パソコンの空きがない
  if (/No space left on device|not enough space on the disk|ディスクに十分な空き領域がありません/i.test(text)) {
    add({ id: 'disk', title: 'パソコンの空き容量がありません', detail: '保存する場所がいっぱいで、書き込めません。', fix: 'いらないファイルを消して、空きを作ってください。古いバックアップを消すのも効きます。' });
  }
  // 書き込めない
  if (/AccessDeniedException|Permission denied|アクセスが拒否されました/i.test(text) && !out.some((x) => x.id === 'lock')) {
    add({ id: 'access', title: 'ファイルに書き込めませんでした', detail: 'ウイルス対策ソフトやOneDriveが、ファイルをつかんでいることがあります。', fix: '少し待ってから、もう一度起動してください。', action: fix('start', 'もう一度起動') });
  }
  // プラグインの読み込み失敗
  for (const p of pluginProblems(text)) add({ ...p, action: { ...p.action, label: '入れかえて起動' } });
  return out;
}

/** ポートがぶつかった */
function portProblem(entry, ctx) {
  const users = (ctx.portUsers || []).filter((u) => u.running);
  return { id: 'port', title: `ポート ${entry.port} がほかで使われています`, detail: users.length ? `「${users.map((u) => u.name).join('」「')}」が同じポートで動いています。` : '同じポートで動いている別のアプリ(または前に起動したサーバーの残り)があります。', fix: ctx.freePort ? `ポートを ${ctx.freePort} に変えると起動できます。友達に教える番号も変わります。` : 'そちらを止めてください。', action: ctx.freePort ? { type: 'fix', kind: 'port', label: `${ctx.freePort} に変えて起動`, port: ctx.freePort } : null, more: users.length ? { type: 'stop', users } : null };
}

function pluginProblems(text) {
  return uniq([...text.matchAll(/Could not load '?(?:plugins[\\/])?([^'\s\\/]+\.jar)'?/g)].map((x) => x[1]))
    .map((f) => ({ id: 'plugin:' + f, title: `プラグイン「${f}」が読み込めませんでした`, detail: 'このサーバーのバージョンに対応していないか、前提のプラグインが足りない可能性があります。', fix: '前提を入れて、合う版に入れかえます。なければオフにします。', action: { type: 'fix', kind: 'swapPlugin', label: '入れかえて再起動', files: [f] } }));
}

/**
 * 動いている間の困りごとを、ログの1行から見つける。見つからなければ null
 * st: { lag: [時刻...] } … サーバーごとの覚え書き
 */
function watch(line, entry, st, now = Date.now()) {
  const fix = (kind, label, rest = {}) => ({ type: 'fix', kind, label, live: true, ...rest });
  let m;
  // チャットの文は見ない (だれかがエラーのまねを書いても、だまされないように)
  if (/\]: (?:\[Not Secure\] )?</.test(line)) return null;
  const who = (/(?:Disconnecting |name=)([A-Za-z0-9_.]{2,17})\b/.exec(line) || /\]: ([A-Za-z0-9_.]{2,17}) \(\/?[\[\d]/.exec(line) || [])[1];
  if (/not white-?listed on this server|multiplayer\.disconnect\.not_whitelisted/i.test(line)) {
    if (!who) return null;
    return { id: 'wl:' + who, title: `「${who}」が、ホワイトリストにいないので入れませんでした`, detail: '', fix: '知っている人なら、許可すると入れます。知らない名前なら、許可しないでください。', action: fix('allow', `${who} を許可する`, { player: who }) };
  }
  if ((m = /Outdated (client|server)!|multiplayer\.disconnect\.outdated_(client|server)|Incompatible client!|multiplayer\.disconnect\.incompatible/i.exec(line))) {
    const plug = ['paper', 'spigot'].includes(entry.type);
    return { id: 'outdated', title: '友達のMinecraftと、バージョンが合っていません', detail: `このサーバーは ${entry.mcVersion} です。`, fix: plug ? '友達に同じバージョンにしてもらうのが確実です。「ViaVersion」を入れると、ちがうバージョンでも入れることが多いです。' : `友達に ${entry.mcVersion} で入ってもらってください。`, action: plug ? fix('via', 'ViaVersionを入れて再起動') : null };
  }
  if (/Failed to verify username|tried to join with an invalid session|multiplayer\.disconnect\.unverified_username/i.test(line)) {
    return { id: 'verify', title: '友達のログインが確認できませんでした', detail: '友達のランチャーのログインが古くなっていることが多いです。', fix: '友達に、Minecraftとランチャーを一度閉じて、開き直してもらってください。' };
  }
  if (/Can't keep up! Is the server overloaded\?/.test(line)) {
    st.lag = (st.lag || []).filter((t) => now - t < 5 * 60 * 1000);
    st.lag.push(now);
    if (st.lag.length < 4) return null;
    return { id: 'lag', title: 'サーバーが重くなっています', detail: '5分の間に、何度も処理が追いついていません。', fix: '見える広さと動く広さを下げて、軽くします。原因は「状況」タブの「調べる」でわかります。', action: fix('light', '軽い設定にして再起動') };
  }
  if (/Ambiguous plugin name/i.test(line)) {
    return { id: 'dup', title: '同じプラグインが2つ入っています', detail: '', fix: '新しいほうを残して、古いほうをオフにします。', action: fix('dedupe', '古いほうをオフにして再起動') };
  }
  const p = pluginProblems(line)[0];
  return p ? { ...p, action: { ...p.action, live: true } } : null;
}

function gb(mb) { return mb >= 1024 ? `${Math.round(mb / 1024 * 10) / 10} GB` : `${mb} MB`; }

module.exports = { diagnose, watch, portProblem };
