/* global h, ic, api, ui, toast, cleanError, runTask, act, findEntry, logTaps, propsOf */
// ラグの原因を調べる: spark で TPS・1tickの時間・CPU を見て、30秒のプロファイラーで重い処理を探す
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** コマンドを送って、そのあと数秒のログを集める */
function collectLogs(id, ms, cmd, until) {
  return new Promise((resolve) => {
    const got = [];
    const tap = (sid, lines) => { if (sid !== id) return; got.push(...lines); if (until && got.some(until)) finish(); };
    let done = false;
    const finish = () => { if (done) return; done = true; logTaps.delete(tap); resolve(got); };
    logTaps.add(tap);
    if (cmd) api.command(id, cmd).catch(() => finish());
    setTimeout(finish, ms);
  });
}
const nums = (s) => (String(s).match(/\d+(?:\.\d+)?/g) || []).map(Number);
function afterLabel(lines, re) {
  const i = lines.findIndex((l) => re.test(l));
  if (i < 0) return null;
  const same = lines[i].split(':').slice(-1)[0];
  return nums(same).length ? nums(same) : nums(lines[i + 1] || '');
}

function lagVerdict(r) {
  const out = [];
  const tps = r.tps ? Math.min(...r.tps.slice(0, 3)) : null;
  if (tps != null) {
    if (tps >= 19.5) out.push({ lv: 'ok', t: `TPS は ${tps.toFixed(1)} で、サーバーは元気です`, d: 'カクつくときは、遊ぶ人のパソコンや回線が原因かもしれません。' });
    else if (tps >= 17) out.push({ lv: 'warn', t: `TPS が ${tps.toFixed(1)} に下がっています (20 が理想)`, d: '少し重くなっています。下の「重い処理のレポート」で原因を確かめましょう。' });
    else out.push({ lv: 'bad', t: `TPS が ${tps.toFixed(1)} しかありません (20 が理想)`, d: 'かなり重い状態です。ブロックの動きや時間の進みが遅くなります。' });
  }
  if (r.mspt != null) {
    if (r.mspt > 50) out.push({ lv: 'bad', t: `1tickに ${r.mspt.toFixed(1)}ms かかっています (50ms を超えるとラグ)`, d: '処理が追いついていません。' });
    else if (r.mspt > 35) out.push({ lv: 'warn', t: `1tickに ${r.mspt.toFixed(1)}ms かかっています`, d: 'もう少しで追いつかなくなります。' });
  }
  if (r.behind) out.push({ lv: r.behind > 5 ? 'bad' : 'warn', t: `「Can't keep up!」が最近のログに ${r.behind} 回出ています`, d: 'サーバーの処理が遅れたときに出るメッセージです。' });
  if (r.memPct != null && r.memPct > 90) out.push({ lv: 'bad', t: `メモリをほぼ使い切っています (${r.memPct}%)`, d: '「設定」タブでメモリを増やすと良くなることがあります。' });
  if (r.view > 12) out.push({ lv: 'warn', t: `描画距離 (view-distance) が ${r.view} と大きめです`, d: '10 前後にすると軽くなります(「プロパティ」タブ)。' });
  if (r.sim > 10) out.push({ lv: 'warn', t: `シミュレーション距離が ${r.sim} と大きめです`, d: '6〜8 にすると、動物や作物の処理が減って軽くなります。' });
  if (r.cpu != null && r.cpu > 90) out.push({ lv: 'bad', t: `パソコンのCPUが ${r.cpu}% 使われています`, d: 'ほかのアプリやサーバーを止めると軽くなります。' });
  return out;
}

function renderLagCard(e) {
  const body = h('div', { class: 'lag-body' });
  const card = h('div', { class: 'card lag-card' },
    h('div', { class: 'lag-head' }, h('h3', {}, ic('activity', 16), 'ラグの原因を調べる'), h('span', { class: 'tag' }, 'spark')),
    h('p', { class: 'desc' }, 'TPS(1秒に何回処理できているか)や、どの処理が重いかを調べます。調べるのに約30秒かかります。'),
    body);
  const draw = async () => {
    const live = findEntry(e.id) || e;
    let st = null;
    try { st = await api.sparkStatus(e.id); } catch { /* */ }
    if (!st || !st.supported) { body.replaceChildren(h('p', { class: 'hint' }, 'このサーバーの種類では使えません (Paper / Spigot / Fabric / Forge / NeoForge で使えます)。')); return; }
    if (!st.installed) {
      body.replaceChildren(h('div', { class: 'row-btns' },
        h('button', { class: 'btn primary', onclick: () => runTask('spark を入れています', async () => { await api.installSpark(e.id); toast(live.status !== 'stopped' ? 'spark を入れました。サーバーを再起動すると使えます' : 'spark を入れました'); draw(); }) }, ic('download', 14), 'spark を入れる'),
        h('span', { class: 'hint' }, '無料の定番ツールです。入れたあと、サーバーの再起動が必要です。')));
      return;
    }
    if (live.status !== 'running') { body.replaceChildren(h('p', { class: 'hint' }, ic('info', 13), ' サーバーを起動して、ラグが出ているときに調べると原因が見つかりやすいです。')); return; }
    body.replaceChildren(h('button', { class: 'btn primary', onclick: run }, ic('search', 14), '調べる (約30秒)'), st.builtin ? h('span', { class: 'hint', style: 'margin-left:10px' }, 'Paper に入っている spark を使います') : null);
  };
  const run = async () => {
    const bar = h('div', { class: 'lag-progress' }, h('i'));
    const msg = h('div', { class: 'hint' }, 'TPS を測っています…');
    body.replaceChildren(h('div', { class: 'lag-running' }, h('div', { class: 'spinner' }), msg), bar);
    const r = {};
    try {
      // 1) TPS・1tickの時間・CPU
      const a = await collectLogs(e.id, 4000, 'spark tps');
      r.tps = afterLabel(a, /TPS from last/i);
      const td = afterLabel(a, /Tick durations|tick times/i);
      if (td && td.length >= 2) r.mspt = td[1];
      const cpu = afterLabel(a, /CPU usage/i);
      if (cpu && cpu.length) r.cpu = Math.round(cpu[0]);
      if (!r.tps) { const b = await collectLogs(e.id, 2500, 'tps'); r.tps = afterLabel(b, /TPS from last/i); }
      // 2) 最近のログの「Can't keep up!」
      try { const logs = await api.logs(e.id); r.behind = logs.slice(-600).filter((l) => /Can't keep up!/i.test(l)).length; } catch { /* */ }
      // 3) 設定
      try { const p = await api.getProperties(e.id); const vals = Object.fromEntries((p && p.entries) || []); const g = (k) => Number(vals[k]); r.view = g('view-distance'); r.sim = g('simulation-distance'); } catch { /* */ }
      // 4) メモリ
      try { const s = await api.getStats(); const arr = s.stats[e.id] || []; const last = arr[arr.length - 1]; if (last && last.mem && live.memory) r.memPct = Math.round((last.mem / live.memory) * 100); } catch { /* */ }
      // 5) 30秒のプロファイラー
      msg.textContent = '重い処理を30秒間調べています… (この間もふつうに遊べます)';
      bar.firstChild.style.animation = 'lagFill 32s linear forwards';
      const p = await collectLogs(e.id, 45000, 'spark profiler start --timeout 30', (l) => /https:\/\/spark\.lucko\.me\/\w+/.test(l));
      const url = (p.join('\n').match(/https:\/\/spark\.lucko\.me\/\w+/) || [])[0];
      r.report = url || null;
    } catch (err) { toast(cleanError(err), true); }
    const v = lagVerdict(r);
    body.replaceChildren(
      h('div', { class: 'lag-stats' },
        h('div', { class: 'lag-stat' }, h('b', { class: r.tps && Math.min(...r.tps.slice(0, 3)) < 18 ? 'bad' : '' }, r.tps ? r.tps[0].toFixed(1) : '—'), h('span', {}, 'TPS (理想 20)')),
        h('div', { class: 'lag-stat' }, h('b', { class: r.mspt > 50 ? 'bad' : '' }, r.mspt != null ? `${r.mspt.toFixed(1)}ms` : '—'), h('span', {}, '1tickの時間 (50ms以下)')),
        h('div', { class: 'lag-stat' }, h('b', {}, r.cpu != null ? `${r.cpu}%` : '—'), h('span', {}, 'CPU')),
        h('div', { class: 'lag-stat' }, h('b', { class: r.memPct > 90 ? 'bad' : '' }, r.memPct != null ? `${r.memPct}%` : '—'), h('span', {}, 'メモリ'))),
      h('div', { class: 'lag-list' }, ...(v.length ? v : [{ lv: 'ok', t: 'とくに問題は見つかりませんでした', d: '' }]).map((x) => h('div', { class: `lag-item ${x.lv}` }, ic(x.lv === 'ok' ? 'check' : 'alert', 15), h('div', {}, h('b', {}, x.t), x.d ? h('div', { class: 'hint' }, x.d) : null)))),
      r.report
        ? h('div', { class: 'lag-report' }, h('div', {}, h('b', {}, '重い処理のレポートができました'), h('div', { class: 'hint' }, 'ブラウザで開くと、どのMOD・プラグイン・処理が重いかが、重い順に並んでいます。上のほうにあるものが原因です。')),
          h('button', { class: 'btn primary', onclick: () => api.openUrl(r.report) }, ic('external', 14), 'レポートを開く'))
        : h('p', { class: 'hint' }, 'プロファイラーのレポートは作れませんでした(spark が古い・コマンドが使えない、など)。'),
      h('div', { class: 'row-btns', style: 'margin-top:8px' }, h('button', { class: 'btn small ghost', onclick: run }, ic('refresh', 13), 'もう一度調べる')));
  };
  draw();
  return card;
}
