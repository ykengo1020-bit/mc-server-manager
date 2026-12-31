/* global h, ic, ui, api, toast, openModal, confirmBox, runTask, refresh, nameOf, findEntry, cleanError, appSettings, WorldParse */
// ワールドの種類・シード値・平らな世界の地層を選ぶ部品(サーバーの作成と「ワールドを作り直す」で使う)

const WORLD_ICONS = { normal: 'globe', flat: 'layers', amplified: 'mountain', large_biomes: 'expand', single_biome: 'tree' };

function worldFields({ type, version, initial } = {}) {
  let sType = type;
  let sVer = version;
  const v = { type: 'normal', seed: '', structures: true, biome: 'plains', layers: WorldParse.parseLayers(WorldParse.PRESETS[0].text).layers, ...(initial || {}) };
  let mode = 'gui';
  let textError = null;

  const typesEl = h('div', { class: 'wt-types' });
  const biomeSel = h('select', { class: 'select', onchange: () => { v.biome = biomeSel.value; } });
  const biomeBox = h('div', { class: 'field' }, h('label', {}, 'バイオーム'), biomeSel);
  const seedInput = h('input', { type: 'text', maxlength: 100, placeholder: '空欄ならランダム', value: v.seed, oninput: () => { v.seed = seedInput.value; } });
  const structInput = h('input', { type: 'checkbox', checked: v.structures, onchange: () => { v.structures = structInput.checked; } });
  const structBox = h('div', { class: 'field' }, h('label', {}, '構造物', h('small', {}, '村など')), h('div', { class: 'wt-sw' }, h('label', { class: 'switch' }, structInput, h('span', {})), '作る'));
  const rowsEl = h('div', { class: 'ly-rows' });
  const sumEl = h('div', { class: 'ly-sum' });
  const presetsEl = h('div', { class: 'ly-presets' });
  const text = h('textarea', { class: 'ly-text', rows: 4, spellcheck: 'false', placeholder: '岩盤1、土3、草1' });
  const tabs = h('div', { class: 'seg' });
  const guiPane = h('div', {}, rowsEl);
  const textPane = h('div', { class: 'ly-textpane' }, text,
    h('p', { class: 'hint' }, ic('info', 13), ' 下の層から順に「名前と高さ」を書きます。例: 岩盤1、石59、土3、草1'),
    h('p', { class: 'hint' }, '一覧にないブロックは「minecraft:sculk 2」のようにIDで書けます。'));
  const layerBox = h('div', { class: 'ly-box' },
    h('div', { class: 'ly-head' }, h('div', { class: 'ly-title' }, '地層'), tabs), presetsEl, guiPane, textPane, sumEl);
  const oldNote = h('p', { class: 'hint' }, ic('info', 13), ' 地層を決められるのは Minecraft 1.13 からです。このバージョンでは、ふつうの平らな世界になります。');

  const ctx = () => ({ type: sType, version: sVer });
  const allBlocks = () => WorldParse.blocksFor(sType, sVer);

  const syncText = () => { text.value = WorldParse.formatLayers(v.layers, api.lang); textError = null; };
  const renderSum = () => {
    const err = textError || WorldParse.checkLayers(v.layers, ctx());
    sumEl.classList.toggle('bad', !!err);
    if (err) { sumEl.replaceChildren(ic('alert', 13), h('span', {}, err)); return; }
    const total = WorldParse.totalHeight(v.layers);
    const bottom = WorldParse.bottomY(sType, sVer);
    sumEl.replaceChildren(h('span', {}, `合計 ${total} ブロック`), h('span', {}, `地面の高さ Y=${bottom + total - 1}`));
  };
  const change = () => { syncText(); renderRows(); renderSum(); };

  function layerRow(l, i) {
    const opts = allBlocks();
    const known = opts.some((b) => b.id === l.block);
    const sw = h('span', { class: `ly-sw ${l.block === 'air' ? 'air' : ''}`, style: `background:${WorldParse.blockColor(l.block)}` });
    const sel = h('select', { class: 'select', 'aria-label': 'ブロック', onchange: () => { l.block = sel.value; sw.style.background = WorldParse.blockColor(l.block); sw.classList.toggle('air', l.block === 'air'); syncText(); renderSum(); } },
      known ? null : h('option', { value: l.block }, WorldParse.blockName(l.block)),
      opts.map((b) => h('option', { value: b.id }, b.ja)));
    sel.value = l.block;
    const max = WorldParse.maxHeight(sType, sVer);
    const num = h('input', { type: 'number', min: 1, max, value: l.height, 'aria-label': '高さ' });
    const setH = (n, write) => { l.height = Math.max(1, Math.min(max, Math.round(n) || 1)); if (write) num.value = l.height; syncText(); renderSum(); };
    num.addEventListener('input', () => { if (num.value !== '') setH(Number(num.value), false); });
    num.addEventListener('blur', () => setH(Number(num.value), true));
    const move = (d) => { const j = i + d; [v.layers[i], v.layers[j]] = [v.layers[j], v.layers[i]]; change(); };
    const btn = (icon, label, fn, off, cls = '') => h('button', { type: 'button', class: `ly-btn ${cls}`, title: label, 'aria-label': label, disabled: off ? true : null, onclick: fn }, ic(icon, 14));
    return h('div', { class: 'ly-row' }, sw, sel,
      h('div', { class: 'ly-num' }, btn('minus', '低くする', () => setH(l.height - 1, true)), num, btn('plus', '高くする', () => setH(l.height + 1, true))),
      btn('chevron', '上へ', () => move(1), i === v.layers.length - 1, 'up'),
      btn('chevron', '下へ', () => move(-1), i === 0),
      btn('trash', 'この層を消す', () => { v.layers.splice(i, 1); change(); }, v.layers.length === 1));
  }
  function renderRows() {
    // 画面では、本物と同じように上の層を上に出す
    const rows = v.layers.map(layerRow).reverse();
    rowsEl.replaceChildren(
      h('button', { type: 'button', class: 'btn ghost ly-add', disabled: v.layers.length >= 64 ? true : null, onclick: () => { v.layers.push({ block: 'stone', height: 1 }); change(); } }, ic('plus', 14), '上に層を足す'),
      h('div', { class: 'ly-edge' }, '▲ 上 (空)'), ...rows, h('div', { class: 'ly-edge' }, '▼ 下 (奈落)'));
  }
  text.addEventListener('input', () => {
    const r = WorldParse.parseLayers(text.value, ctx());
    textError = r.error;
    if (!r.error) { v.layers = r.layers; if (r.biome) { v.biome = r.biome; biomeSel.value = r.biome; } renderRows(); }
    renderSum();
  });

  const setMode = (m) => {
    // まちがった文のままボタンの画面に戻ったら、最後に正しかった形に戻す
    if (m === 'gui' && textError) { syncText(); renderRows(); renderSum(); }
    mode = m;
    tabs.replaceChildren(...[['gui', 'layers', 'ボタンで'], ['text', 'pencil', '文で']].map(([id, icon, label]) =>
      h('button', { type: 'button', class: `seg-btn ${mode === id ? 'on' : ''}`, onclick: () => setMode(id) }, ic(icon, 14), label)));
    guiPane.style.display = m === 'gui' ? '' : 'none';
    textPane.style.display = m === 'text' ? '' : 'none';
  };

  const render = () => {
    const types = WorldParse.worldTypes(sType, sVer);
    const cur = types.find((t) => t.id === v.type);
    if (!cur || cur.why) v.type = 'normal';
    typesEl.replaceChildren(...types.map((t) => h('button', {
      type: 'button', class: `wt-card ${v.type === t.id ? 'on' : ''}`, disabled: t.why ? true : null, title: t.why || null,
      onclick: () => { v.type = t.id; render(); },
    }, ic(WORLD_ICONS[t.id], 18), h('span', { class: 'wt-name' }, t.ja), h('span', { class: 'wt-desc' }, t.why || t.desc))));
    const biomes = WorldParse.biomesFor(sType, sVer);
    if (!biomes.some((b) => b.id === v.biome)) v.biome = 'plains';
    biomeSel.replaceChildren(...biomes.map((b) => h('option', { value: b.id }, b.ja)));
    biomeSel.value = v.biome;
    const layers = WorldParse.canLayers(sType, sVer);
    biomeBox.style.display = v.type === 'single_biome' || (v.type === 'flat' && layers) ? '' : 'none';
    // 統合版サーバーには、構造物だけを消す設定がない
    structBox.style.display = sType === 'bedrock' ? 'none' : '';
    layerBox.style.display = v.type === 'flat' && layers ? '' : 'none';
    oldNote.style.display = v.type === 'flat' && !layers ? '' : 'none';
    if (v.type === 'flat') {
      const okPreset = (p) => !WorldParse.parseLayers(p.text, ctx()).error;
      presetsEl.replaceChildren(...WorldParse.PRESETS.filter(okPreset).map((p) => h('button', { type: 'button', class: 'chip', onclick: () => {
        v.layers = WorldParse.parseLayers(p.text).layers;
        v.biome = biomes.some((b) => b.id === p.biome) ? p.biome : 'plains';
        biomeSel.value = v.biome;
        change();
      } }, p.ja)));
      renderRows();
      renderSum();
    }
  };
  syncText();
  setMode('gui');
  render();

  return {
    el: h('div', { class: 'wt' }, typesEl, h('div', { class: 'wt-row' }, biomeBox, h('div', { class: 'field' }, h('label', {}, 'シード値'), seedInput), structBox), oldNote, layerBox),
    /** 種類やバージョンが変わったとき */
    update(t, ver) { sType = t; sVer = ver; if (ver) render(); },
    /** 正しければ値、まちがいがあれば null */
    validate() {
      if (v.type === 'flat' && WorldParse.canLayers(sType, sVer)) {
        const err = (mode === 'text' && textError) || WorldParse.checkLayers(v.layers, ctx());
        if (err) { toast(err, true); renderSum(); layerBox.scrollIntoView({ block: 'nearest' }); return null; }
      }
      return JSON.parse(JSON.stringify(v));
    },
  };
}

/** 今のワールドをバックアップして、選んだ種類で作り直す */
async function openWorldRemake(e) {
  let initial = null;
  try { initial = await api.worldOptions(e.id); } catch (err) { toast(cleanError(err), true); return; }
  const f = worldFields({ type: e.type, version: e.mcVersion, initial });
  let close;
  const go = h('button', { class: 'btn danger' }, ic('globe', 14), 'ワールドを作り直す');
  go.addEventListener('click', async () => {
    const world = f.validate();
    if (!world) return;
    const ok = await confirmBox({
      title: '今のワールドを消して作り直しますか？', icon: 'globe', danger: true, okLabel: '作り直す',
      body: [h('p', { class: 'hint' }, '建てた物や持ち物は、新しいワールドには残りません。先に自動でバックアップするので、「バックアップ」タブから戻せます。')],
    });
    if (!ok) return;
    close();
    runTask(`「${nameOf(e)}」のワールドを作り直し中`, async () => {
      const status = () => ((findEntry(e.id) || {}).status || 'stopped');
      if (status() !== 'stopped') {
        await api.stop(e.id);
        for (let i = 0; i < 240 && status() !== 'stopped'; i++) { await new Promise((r) => setTimeout(r, 500)); await refresh(false); }
      }
      await api.remakeWorld(e.id, world);
    });
  });
  close = openModal(h('div', { class: 'modal wide scroll' },
    h('h2', {}, ic('globe', 18), 'ワールドを作り直す'),
    f.el,
    h('div', { class: 'footer' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'キャンセル'), go)));
}
