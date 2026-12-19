/* NPC・アクション タブ (自作プラグイン MCSMActions の設定をGUIで作る)
   renderer.js の h / ic / toast / openModal / cleanError / switchEl などを使う */

// ===================== 選択肢 =====================

const NPC_ENTITIES = [
  ['VILLAGER', '村人'], ['WANDERING_TRADER', '行商人'], ['ARMOR_STAND', '防具立て'], ['IRON_GOLEM', 'アイアンゴーレム'], ['SNOW_GOLEM', 'スノーゴーレム'],
  ['ZOMBIE', 'ゾンビ'], ['SKELETON', 'スケルトン'], ['CREEPER', 'クリーパー'], ['ENDERMAN', 'エンダーマン'], ['PIGLIN', 'ピグリン'], ['WITCH', 'ウィッチ'],
  ['ALLAY', 'アレイ'], ['FOX', 'キツネ'], ['CAT', 'ネコ'], ['WOLF', 'オオカミ'], ['PIG', 'ブタ'], ['COW', 'ウシ'], ['SHEEP', 'ヒツジ'], ['CHICKEN', 'ニワトリ'],
  ['AXOLOTL', 'ウーパールーパー'], ['PANDA', 'パンダ'], ['BEE', 'ミツバチ'], ['FROG', 'カエル'], ['HORSE', 'ウマ'], ['PARROT', 'オウム'], ['RABBIT', 'ウサギ'],
  ['SLIME', 'スライム'], ['BLAZE', 'ブレイズ'], ['WARDEN', 'ウォーデン'],
];

const MATERIALS = [
  ['DIAMOND', 'ダイヤモンド'], ['EMERALD', 'エメラルド'], ['GOLD_INGOT', '金インゴット'], ['IRON_INGOT', '鉄インゴット'], ['NETHERITE_INGOT', 'ネザライトインゴット'],
  ['NETHER_STAR', 'ネザースター'], ['ENDER_PEARL', 'エンダーパール'], ['ENDER_EYE', 'エンダーアイ'], ['BLAZE_ROD', 'ブレイズロッド'], ['STICK', '棒'],
  ['COMPASS', 'コンパス'], ['CLOCK', '時計'], ['RECOVERY_COMPASS', 'リカバリーコンパス'], ['MAP', '地図'], ['BOOK', '本'], ['WRITABLE_BOOK', '本と羽ペン'], ['ENCHANTED_BOOK', 'エンチャントの本'],
  ['PAPER', '紙'], ['NAME_TAG', '名札'], ['BELL', '鐘'], ['FIREWORK_ROCKET', 'ロケット花火'], ['FEATHER', '羽'], ['BONE', '骨'],
  ['DIAMOND_SWORD', 'ダイヤの剣'], ['NETHERITE_SWORD', 'ネザライトの剣'], ['IRON_SWORD', '鉄の剣'], ['BOW', '弓'], ['CROSSBOW', 'クロスボウ'], ['TRIDENT', 'トライデント'],
  ['DIAMOND_PICKAXE', 'ダイヤのツルハシ'], ['DIAMOND_AXE', 'ダイヤの斧'], ['FISHING_ROD', '釣り竿'], ['SHIELD', '盾'], ['ELYTRA', 'エリトラ'], ['TOTEM_OF_UNDYING', '不死のトーテム'],
  ['DIAMOND_HELMET', 'ダイヤのヘルメット'], ['DIAMOND_CHESTPLATE', 'ダイヤのチェストプレート'], ['GOLDEN_APPLE', '金のリンゴ'], ['ENCHANTED_GOLDEN_APPLE', 'エンチャントされた金のリンゴ'],
  ['APPLE', 'リンゴ'], ['BREAD', 'パン'], ['COOKED_BEEF', 'ステーキ'], ['CAKE', 'ケーキ'], ['COOKIE', 'クッキー'], ['POTION', 'ポーション'], ['EXPERIENCE_BOTTLE', 'エンチャントの瓶'],
  ['GRASS_BLOCK', '草ブロック'], ['STONE', '石'], ['COBBLESTONE', '丸石'], ['OAK_LOG', 'オークの原木'], ['OAK_PLANKS', 'オークの板材'], ['GLASS', 'ガラス'],
  ['DIAMOND_BLOCK', 'ダイヤモンドブロック'], ['EMERALD_BLOCK', 'エメラルドブロック'], ['GOLD_BLOCK', '金ブロック'], ['BEACON', 'ビーコン'], ['TNT', 'TNT'],
  ['CHEST', 'チェスト'], ['ENDER_CHEST', 'エンダーチェスト'], ['BARREL', '樽'], ['CRAFTING_TABLE', '作業台'], ['FURNACE', 'かまど'], ['ANVIL', '金床'], ['ENCHANTING_TABLE', 'エンチャントテーブル'],
  ['BED', 'ベッド'], ['RED_BED', '赤いベッド'], ['OAK_DOOR', 'オークのドア'], ['OAK_SIGN', 'オークの看板'], ['LANTERN', 'ランタン'], ['TORCH', '松明'], ['CAMPFIRE', '焚き火'],
  ['GRASS_BLOCK', '草ブロック'], ['SAND', '砂'], ['SNOW_BLOCK', '雪ブロック'], ['ICE', '氷'], ['OBSIDIAN', '黒曜石'], ['NETHERRACK', 'ネザーラック'], ['END_STONE', 'エンドストーン'],
  ['PLAYER_HEAD', 'プレイヤーの頭'], ['ZOMBIE_HEAD', 'ゾンビの頭'], ['CREEPER_HEAD', 'クリーパーの頭'], ['DRAGON_HEAD', 'ドラゴンの頭'], ['DRAGON_EGG', 'ドラゴンの卵'],
  ['RED_WOOL', '赤の羊毛'], ['LIME_WOOL', '黄緑の羊毛'], ['LIGHT_BLUE_WOOL', '空色の羊毛'], ['YELLOW_WOOL', '黄色の羊毛'], ['WHITE_WOOL', '白の羊毛'], ['BLACK_WOOL', '黒の羊毛'],
  ['RED_STAINED_GLASS_PANE', '赤の色付きガラス板'], ['LIME_STAINED_GLASS_PANE', '黄緑の色付きガラス板'], ['GRAY_STAINED_GLASS_PANE', '灰色の色付きガラス板'], ['BLACK_STAINED_GLASS_PANE', '黒の色付きガラス板'],
  ['BARRIER', 'バリア'], ['STRUCTURE_VOID', 'ストラクチャーヴォイド'], ['COMMAND_BLOCK', 'コマンドブロック'], ['SPAWNER', 'スポナー'], ['SLIME_BALL', 'スライムボール'], ['HEART_OF_THE_SEA', '海洋の心'],
  ['ARROW', '矢'], ['SPECTRAL_ARROW', '光の矢'], ['WATER_BUCKET', '水入りバケツ'], ['LAVA_BUCKET', '溶岩入りバケツ'], ['MUSIC_DISC_CAT', 'レコード'],
];
const MAT_LABEL = Object.fromEntries(MATERIALS.map(([k, v]) => [k, v]));
const ENT_LABEL = Object.fromEntries(NPC_ENTITIES);

const RUN_MODES = [
  ['execute', 'クリックした人として実行 (おすすめ)', '@s や ~ ~ ~ がクリックした人になります。OP権限がなくても動きます'],
  ['console', 'コンソールとして実行', '@s / %player% はクリックした人の名前に置き換わります'],
  ['player', 'プレイヤー本人が打つ', 'その人に権限があるコマンドしか動きません'],
];

// ===================== 部品 =====================

/** & のカラーコードを色付きで表示する */
const MC_COLORS = { 0: '#000', 1: '#00a', 2: '#0a0', 3: '#0aa', 4: '#a00', 5: '#a0a', 6: '#fa0', 7: '#aaa', 8: '#555', 9: '#55f', a: '#5f5', b: '#5ff', c: '#f55', d: '#f5f', e: '#ff5', f: '#fff' };
function mcText(text, fallback = '') {
  const out = h('span', { class: 'mc-text' });
  const src = String(text || fallback);
  let color = '#fff';
  let bold = false;
  let italic = false;
  let buf = '';
  const flush = () => { if (buf) out.append(h('span', { style: `color:${color};${bold ? 'font-weight:800;' : ''}${italic ? 'font-style:italic;' : ''}` }, buf)); buf = ''; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if ((c === '&' || c === '§') && i + 1 < src.length) {
      const k = src[i + 1].toLowerCase();
      if (MC_COLORS[k]) { flush(); color = MC_COLORS[k]; bold = false; italic = false; i++; continue; }
      if (k === 'l') { flush(); bold = true; i++; continue; }
      if (k === 'o') { flush(); italic = true; i++; continue; }
      if (k === 'r') { flush(); color = '#fff'; bold = false; italic = false; i++; continue; }
      if ('kmn'.includes(k)) { i++; continue; }
    }
    buf += c;
  }
  flush();
  return out;
}

/** 名前入力 + 色付きプレビュー */
function colorInput(value, placeholder) {
  const input = h('input', { type: 'text', value: value || '', placeholder });
  const preview = h('div', { class: 'mc-preview' });
  const paint = () => preview.replaceChildren(input.value ? mcText(input.value) : h('span', { class: 'faint' }, 'プレビュー'));
  input.addEventListener('input', paint);
  paint();
  return { el: h('div', { class: 'color-input' }, input, preview), get value() { return input.value; } };
}

function ensureDatalists() {
  if (document.getElementById('mc-materials')) return;
  document.body.append(h('datalist', { id: 'mc-materials' }, MATERIALS.map(([k, v]) => h('option', { value: k }, v))));
}

// バニラのアイテムの絵 (読めたものだけ。読めなければ今までどおり色と名前)
const itemTexCache = new Map();
const itemTexture = (m) => itemTexCache.get(String(m || '').toUpperCase()) || null;
const itemTexPending = new Map();
function loadItemTextures(list, after) {
  const keys = [...new Set(list.map((m) => String(m || '').toUpperCase()).filter(Boolean))];
  const need = keys.filter((m) => !itemTexCache.has(m));
  const waits = keys.map((m) => itemTexPending.get(m)).filter(Boolean);
  if (need.length && api.itemTextures) {
    need.forEach((m) => itemTexCache.set(m, null));
    const p = api.itemTextures(need).then((r) => { if (r && r.items) for (const [k, v] of Object.entries(r.items)) itemTexCache.set(k, v); }).catch(() => {}).finally(() => need.forEach((m) => itemTexPending.delete(m)));
    need.forEach((m) => itemTexPending.set(m, p));
    waits.push(p);
  }
  if (waits.length && after) Promise.all(waits).then(after);
}

function materialInput(value) {
  ensureDatalists();
  const input = h('input', { type: 'text', value: value || 'DIAMOND', list: 'mc-materials', placeholder: '例: DIAMOND' });
  const label = h('div', { class: 'hint mat-label' });
  const paint = () => {
    const v = input.value.trim().toUpperCase();
    const tex = itemTexture(v);
    label.replaceChildren(...(tex ? [h('img', { class: 'mat-tex', src: tex, alt: '' })] : []), MAT_LABEL[v] ? `→ ${MAT_LABEL[v]}` : v ? 'Minecraftのアイテム名(英語)をそのまま使います' : '');
    if (v && (!itemTexCache.has(v) || itemTexPending.has(v))) loadItemTextures([v], paint);
  };
  input.addEventListener('input', paint);
  paint();
  return { el: h('div', {}, input, label), get value() { return input.value.trim().toUpperCase().replace(/^MINECRAFT:/, '') || 'STONE'; } };
}

function linesInput(lines, placeholder, rows = 3) {
  const ta = h('textarea', { rows, placeholder });
  ta.value = (lines || []).join('\n');
  return { el: ta, get value() { return ta.value.split('\n').map((l) => l.trimEnd()).filter((l) => l.length); } };
}

/** コマンドの一覧と実行のしかた */
function commandsEditor(def) {
  const list = h('div', { class: 'cmd-list' });
  const addRow = (v = '') => {
    const input = h('input', { type: 'text', value: v, placeholder: '例: give @s diamond 1' });
    const row = h('div', { class: 'cmd-row' }, h('span', { class: 'slash' }, '/'), input,
      h('button', { class: 'btn ghost small icon-only', title: '削除', type: 'button', onclick: () => row.remove() }, ic('x', 14)));
    list.append(row);
    return input;
  };
  for (const c of def.commands && def.commands.length ? def.commands : ['']) addRow(c);
  const mode = h('select', { class: 'select' }, RUN_MODES.map(([v, label]) => h('option', { value: v, selected: (def.mode || 'execute') === v ? true : null }, label)));
  const modeHint = h('div', { class: 'hint' });
  const paintMode = () => { modeHint.textContent = (RUN_MODES.find((m) => m[0] === mode.value) || [])[2] || ''; };
  mode.addEventListener('change', paintMode);
  paintMode();
  const cooldown = h('input', { type: 'number', min: 0, step: 0.5, value: def.cooldown || 0 });
  const permission = h('input', { type: 'text', value: def.permission || '', placeholder: '空欄なら誰でも使える' });
  const message = colorInput(def.message, '例: &aショップへようこそ！');
  const el = h('div', { class: 'cmd-editor' },
    h('div', { class: 'field' }, h('label', {}, '実行するコマンド', h('small', {}, '上から順番に実行。@s はクリックした人')), list,
      h('div', { class: 'hint' }, ic('info', 12), ' 特別なコマンド: ', h('code', {}, 'server 名前'), ' で別のサーバーへ移動、GUIメニューの「開くコマンド」(例: ', h('code', {}, 'menu'), ')でそのメニューを開きます'),
      h('button', { class: 'btn small', type: 'button', onclick: () => addRow().focus() }, ic('plus', 14), 'コマンドを追加')),
    h('div', { class: 'grid2' },
      h('div', { class: 'field' }, h('label', {}, '実行のしかた'), mode, modeHint),
      h('div', { class: 'field' }, h('label', {}, 'クールダウン (秒)', h('small', {}, '連打防止')), cooldown)),
    h('div', { class: 'grid2' },
      h('div', { class: 'field' }, h('label', {}, 'クリックしたときのメッセージ', h('small', {}, '任意')), message.el),
      h('div', { class: 'field' }, h('label', {}, '必要な権限', h('small', {}, '任意')), permission)));
  return {
    el,
    get value() {
      return {
        commands: [...list.querySelectorAll('input')].map((i) => i.value.trim().replace(/^\//, '')).filter(Boolean),
        mode: mode.value,
        cooldown: Number(cooldown.value) || 0,
        permission: permission.value.trim(),
        message: message.value,
      };
    },
  };
}

function idInput(value, prefix, existing) {
  const input = h('input', { type: 'text', value: value || '', placeholder: `例: ${prefix}1`, maxlength: 32 });
  input.addEventListener('input', () => { const v = input.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''); if (v !== input.value) input.value = v; });
  return {
    el: input,
    check() {
      const v = input.value.trim();
      if (!/^[a-z0-9_-]{1,32}$/.test(v)) return 'IDは半角の英小文字・数字・「-」「_」で入力してください';
      if (v !== value && existing.includes(v)) return `「${v}」はもう使われています`;
      return null;
    },
    get value() { return input.value.trim(); },
  };
}

function nextId(prefix, list) {
  let n = 1;
  while (list.some((x) => x.id === `${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

// ===================== タブ本体 =====================

const actionsUi = { kind: 'npcs' };

function renderActions(e) {
  const box = h('div', { class: 'actions-tab' }, loadingBox());
  const reload = async () => {
    let info;
    try { info = await api.getActions(e.id); } catch (err) { box.replaceChildren(h('div', { class: 'empty' }, cleanError(err))); return; }
    if (!info.installed) { box.replaceChildren(renderActionsInstall(e, reload)); return; }
    box.replaceChildren(renderActionsList(e, info, reload));
  };
  reload();
  return box;
}

function renderActionsInstall(e, reload) {
  const feat = (icon, title, desc) => h('div', { class: 'feat' }, h('div', { class: 'feat-ico' }, ic(icon, 20)), h('div', {}, h('div', { class: 'feat-title' }, title), h('div', { class: 'hint' }, desc)));
  return h('div', { class: 'card install-card' },
    h('div', { class: 'install-head' }, h('div', { class: 'big-ico' }, ic('sparkles', 28)), h('div', {},
      h('h3', {}, 'NPC・アクション (MCSMActions)'),
      h('p', { class: 'desc' }, 'クリックするとコマンドが動くNPC・アイテム・GUIメニューを、ここから画面で作れます。使うには、このサーバーにShardhub専用のプラグインを入れます。'))),
    h('div', { class: 'feats' },
      feat('bot', 'NPC', '村人などをクリックすると、その人(@s)にコマンドを実行'),
      feat('gem', 'クリックアイテム', '特定のアイテムを右/左クリックするとコマンドを実行'),
      feat('panel', 'GUIメニュー', '/shop などで開くチェスト画面のアイテムでコマンドを実行')),
    h('div', { class: 'row-end' }, h('button', { class: 'btn primary', onclick: async () => {
      try {
        await api.installActions(e.id);
        toast(e.status === 'stopped' ? '導入しました。サーバーを起動すると使えます' : '導入しました。サーバーを再起動すると使えます');
        reload();
      } catch (err) { toast(cleanError(err), true); }
    } }, ic('download', 14), 'プラグインを導入する')));
}

function renderActionsList(e, info, reload) {
  const data = info.data;
  const running = info.running;
  const kinds = [['npcs', 'NPC', 'bot'], ['items', 'クリックアイテム', 'gem'], ['menus', 'GUIメニュー', 'panel']];
  const save = async (msg) => {
    try {
      const r = await api.saveActions(e.id, data);
      toast(msg + (r.reloaded ? '(サーバーに反映しました)' : running ? '' : '(次の起動で反映されます)'));
    } catch (err) { toast(cleanError(err), true); }
    reload();
  };

  const seg = h('div', { class: 'seg' }, kinds.map(([k, label, icon]) =>
    h('button', { class: `seg-btn ${actionsUi.kind === k ? 'on' : ''}`, onclick: () => { actionsUi.kind = k; reload(); } }, ic(icon, 14), label, h('span', { class: 'count' }, String((data[k] || []).length)))));

  const openEditor = (def) => {
    if (actionsUi.kind === 'npcs') editNpc(e, data, def, save);
    else if (actionsUi.kind === 'items') editItem(e, data, def, save);
    else editMenu(e, data, def, save);
  };

  const list = data[actionsUi.kind] || [];
  const runCmd = async (cmd, done) => {
    try { await api.command(e.id, cmd); toast(done); } catch (err) { toast(cleanError(err), true); }
  };

  const card = (def) => {
    let icon;
    let sub;
    const buttons = [];
    if (actionsUi.kind === 'npcs') {
      icon = h('div', { class: 'act-ico npc' }, ic('bot', 22));
      sub = `${ENT_LABEL[def.entity] || def.entity} · コマンド ${(def.commands || []).length}件`;
      buttons.push(
        h('button', { class: 'btn small primary', disabled: !running, title: running ? '' : 'サーバー起動中に使えます', onclick: () => askPlayer('NPCを出す', 'この人の立っている位置にNPCが出ます', (p) => runCmd(`mcsm npc spawn ${def.id} ${p}`, `${p} の位置にNPCを出しました`)) }, ic('plus', 14), '出す'),
        h('button', { class: 'btn small', disabled: !running, onclick: async () => { if (await confirmBox({ title: `ワールドにいる「${def.id}」のNPCを全部消しますか？`, icon: 'x', danger: true, okLabel: '消す' })) runCmd(`mcsm npc remove ${def.id}`, 'NPCを消しました'); } }, ic('x', 14), '消す'));
    } else if (actionsUi.kind === 'items') {
      icon = h('div', { class: 'act-ico item' }, ic('gem', 22));
      sub = `${MAT_LABEL[def.material] || def.material} · ${{ right: '右クリック', left: '左クリック', both: '右/左クリック' }[def.trigger || 'right']} · コマンド ${(def.commands || []).length}件`;
      buttons.push(h('button', { class: 'btn small primary', disabled: !running, title: running ? '' : 'サーバー起動中に使えます', onclick: () => askPlayer('アイテムを渡す', 'この人のインベントリに入ります', (p) => runCmd(`mcsm item give ${def.id} ${p}`, `${p} に渡しました`)) }, ic('send', 14), '渡す'));
    } else {
      icon = h('div', { class: 'act-ico menu' }, ic('panel', 22));
      sub = `${def.rows || 3}段 · アイテム ${(def.items || []).length}個${def.command ? ` · /${def.command} で開く` : ''}`;
      buttons.push(h('button', { class: 'btn small primary', disabled: !running, title: running ? '' : 'サーバー起動中に使えます', onclick: () => askPlayer('メニューを開く', 'この人の画面にメニューを開きます', (p) => runCmd(`mcsm menu open ${def.id} ${p}`, `${p} にメニューを開きました`)) }, ic('panel', 14), '開く'));
    }
    return h('div', { class: 'card act-card' },
      h('div', { class: 'act-top' }, icon, h('div', { class: 'act-text' },
        h('div', { class: 'act-name' }, mcText(def.name || def.title, def.id)),
        h('div', { class: 'act-sub' }, h('code', {}, def.id), sub))),
      h('div', { class: 'act-btns' }, ...buttons, h('div', { class: 'grow' }),
        h('button', { class: 'btn small', onclick: () => openEditor(def) }, ic('pencil', 14), '編集'),
        h('button', { class: 'btn ghost small icon-only', title: '削除', onclick: async () => {
          if (!(await confirmBox({ title: `「${def.id}」を削除しますか？`, icon: 'trash', danger: true, okLabel: '削除する' }))) return;
          data[actionsUi.kind] = list.filter((x) => x !== def);
          save('削除しました');
        } }, ic('trash', 15))));
  };

  const emptyText = { npcs: 'まだNPCがありません', items: 'まだクリックアイテムがありません', menus: 'まだGUIメニューがありません' }[actionsUi.kind];
  const updateBanner = info.outdated
    ? h('div', { class: 'banner', style: 'margin-bottom:12px' }, ic('update', 16), 'このサーバーのMCSMActionsは古いバージョンです。更新すると「server 名前」での移動などが使えるようになります。',
        h('button', { class: 'btn small primary', onclick: async () => {
          try {
            await api.installActions(e.id);
            toast(running ? '更新しました。サーバーを再起動すると反映されます' : '更新しました');
            reload();
          } catch (err) { toast(cleanError(err) + '(サーバーを止めてから更新してください)', true); }
        } }, ic('download', 14), 'プラグインを更新'))
    : null;
  return h('div', {},
    updateBanner,
    h('div', { class: 'toolbar' }, seg, h('div', { class: 'grow' }),
      h('button', { class: 'btn primary', onclick: () => openEditor(null) }, ic('plus', 14), '新しく作る')),
    h('p', { class: 'hint pad' }, ic('info', 13), running
      ? ' 保存するとすぐサーバーに反映されます。「出す」「渡す」「開く」はゲーム内にいる人の名前を入れて使います。'
      : ' サーバーが停止中です。作った内容は次の起動で読み込まれます。「出す」「渡す」「開く」は起動中に使えます。'),
    list.length ? h('div', { class: 'act-grid' }, list.map(card))
      : h('div', { class: 'empty big' }, ic(kinds.find((k) => k[0] === actionsUi.kind)[2], 36), h('div', {}, emptyText),
          h('button', { class: 'btn primary', onclick: () => openEditor(null) }, ic('plus', 14), '新しく作る')));
}

/** ゲーム内のプレイヤー名を聞く */
function askPlayer(title, desc, onOk) {
  const input = h('input', { type: 'text', value: localStorage.getItem('lastPlayer') || '', placeholder: 'プレイヤー名' });
  const ok = h('button', { class: 'btn primary' }, ic('check', 14), '実行');
  const close = openModal(h('div', { class: 'modal' },
    h('h2', {}, ic('user', 18), title), h('p', { class: 'hint' }, desc), input,
    h('div', { class: 'footer' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'キャンセル'), ok)));
  const go = () => {
    const v = input.value.trim();
    if (!/^[A-Za-z0-9_]{1,16}$/.test(v)) { input.focus(); return; }
    localStorage.setItem('lastPlayer', v);
    close();
    onOk(v);
  };
  ok.addEventListener('click', go);
  input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') go(); });
  input.focus();
  input.select();
}

function editorModal(title, icon, body, onSave) {
  const err = h('div', { class: 'error-text' });
  const ok = h('button', { class: 'btn primary' }, ic('check', 14), '保存');
  const close = openModal(h('div', { class: 'modal wide scroll' }, h('h2', {}, ic(icon, 18), title), ...body, err,
    h('div', { class: 'footer' }, h('button', { class: 'btn ghost', onclick: () => close() }, 'キャンセル'), ok)));
  ok.addEventListener('click', () => {
    const msg = onSave();
    if (msg) { err.textContent = msg; return; }
    close();
  });
  return close;
}

// ===================== NPC =====================

function editNpc(e, data, def, save) {
  const isNew = !def;
  def = def || { id: nextId('npc', data.npcs), name: '&a&lクリックしてね', entity: 'VILLAGER', glowing: false, leftClick: true, commands: ['say @s がNPCをクリックしました'], mode: 'execute' };
  const id = idInput(def.id, 'npc', data.npcs.map((x) => x.id));
  const name = colorInput(def.name, '例: &a&lショップ (空欄で名前なし)');
  const entity = h('select', { class: 'select' }, NPC_ENTITIES.map(([v, label]) => h('option', { value: v, selected: def.entity === v ? true : null }, `${label} (${v})`)));
  let glowing = !!def.glowing;
  let leftClick = def.leftClick !== false;
  const cmds = commandsEditor(def);
  editorModal(isNew ? 'NPCを作る' : 'NPCを編集', 'bot', [
    h('div', { class: 'grid2' },
      h('div', { class: 'field' }, h('label', {}, 'ID', h('small', {}, 'コマンドで使う名前')), id.el),
      h('div', { class: 'field' }, h('label', {}, '見た目 (エンティティ)'), entity)),
    h('div', { class: 'field' }, h('label', {}, '頭の上の名前', h('small', {}, '&a などで色付け、&l で太字')), name.el),
    h('div', { class: 'toggles' },
      h('label', { class: 'toggle' }, switchEl(glowing, (v) => { glowing = v; }), '光らせる (壁越しに見える)'),
      h('label', { class: 'toggle' }, switchEl(leftClick, (v) => { leftClick = v; }), '左クリック(叩く)でも反応する')),
    cmds.el,
    h('p', { class: 'hint' }, ic('info', 13), ' 保存したら一覧の「出す」で、ゲーム内のプレイヤーの位置にNPCを置けます。NPCは動かず、倒されません。エンティティを変えたときは一度「消す」→「出す」してください。'),
  ], () => {
    const bad = id.check();
    if (bad) return bad;
    const c = cmds.value;
    if (!c.commands.length) return 'コマンドを1つ以上入れてください';
    const nd = { id: id.value, name: name.value, entity: entity.value, glowing, leftClick, ...c };
    if (isNew) data.npcs.push(nd); else data.npcs[data.npcs.indexOf(def)] = nd;
    save(isNew ? 'NPCを作りました' : '保存しました');
    return null;
  });
}

// ===================== クリックアイテム =====================

function editItem(e, data, def, save) {
  const isNew = !def;
  def = def || { id: nextId('item', data.items), material: 'COMPASS', name: '&bテレポートコンパス', lore: ['&7右クリックでスポーンへ'], glow: true, trigger: 'right', consume: false, commands: ['tp @s 0 100 0'], mode: 'execute' };
  const id = idInput(def.id, 'item', data.items.map((x) => x.id));
  const material = materialInput(def.material);
  const name = colorInput(def.name, '例: &bテレポートコンパス');
  const lore = linesInput(def.lore, '説明文 (1行ずつ)。例: &7右クリックでスポーンへ');
  const trigger = h('select', { class: 'select' }, [['right', '右クリック'], ['left', '左クリック'], ['both', '右クリック・左クリック両方']].map(([v, l]) => h('option', { value: v, selected: (def.trigger || 'right') === v ? true : null }, l)));
  let glow = !!def.glow;
  let consume = !!def.consume;
  const cmds = commandsEditor(def);
  editorModal(isNew ? 'クリックアイテムを作る' : 'クリックアイテムを編集', 'gem', [
    h('div', { class: 'grid2' },
      h('div', { class: 'field' }, h('label', {}, 'ID'), id.el),
      h('div', { class: 'field' }, h('label', {}, 'アイテムの種類', h('small', {}, '候補から選ぶか英語名を入力')), material.el)),
    h('div', { class: 'field' }, h('label', {}, 'アイテム名'), name.el),
    h('div', { class: 'field' }, h('label', {}, '説明文', h('small', {}, '任意')), lore.el),
    h('div', { class: 'grid2' },
      h('div', { class: 'field' }, h('label', {}, '反応するクリック'), trigger),
      h('div', { class: 'toggles col' },
        h('label', { class: 'toggle' }, switchEl(glow, (v) => { glow = v; }), 'キラキラ光らせる'),
        h('label', { class: 'toggle' }, switchEl(consume, (v) => { consume = v; }), '使うと1個減る'))),
    cmds.el,
    h('p', { class: 'hint' }, ic('info', 13), ' このアプリで作ったアイテムだけが反応します(同じ種類の普通のアイテムには反応しません)。一覧の「渡す」でプレイヤーに渡せます。'),
  ], () => {
    const bad = id.check();
    if (bad) return bad;
    const c = cmds.value;
    if (!c.commands.length) return 'コマンドを1つ以上入れてください';
    const nd = { id: id.value, material: material.value, name: name.value, lore: lore.value, glow, trigger: trigger.value, consume, ...c };
    if (isNew) data.items.push(nd); else data.items[data.items.indexOf(def)] = nd;
    save(isNew ? 'アイテムを作りました' : '保存しました');
    return null;
  });
}

// ===================== GUIメニュー =====================

function matColor(m) {
  let hash = 0;
  for (const ch of String(m)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${hash % 360} 45% 45%)`;
}

function editMenu(e, data, def, save) {
  const isNew = !def;
  const draft = JSON.parse(JSON.stringify(def || {
    id: nextId('menu', data.menus), title: '&8&lメニュー', rows: 3, command: 'menu', permission: '',
    items: [{ slot: 13, material: 'DIAMOND', name: '&bダイヤをもらう', lore: ['&7クリックでダイヤ1個'], glow: true, close: true, commands: ['give @s diamond 1'], mode: 'execute' }],
  }));
  const id = idInput(draft.id, 'menu', data.menus.map((x) => x.id));
  const title = colorInput(draft.title, '例: &8&lショップ');
  const command = h('input', { type: 'text', value: draft.command || '', placeholder: '例: shop → /shop で開く' });
  command.addEventListener('input', () => { const v = command.value.toLowerCase().replace(/^\//, '').replace(/[^a-z0-9_-]/g, ''); if (v !== command.value) command.value = v; });
  const permission = h('input', { type: 'text', value: draft.permission || '', placeholder: '空欄なら誰でも開ける' });
  const rows = h('select', { class: 'select' }, [1, 2, 3, 4, 5, 6].map((n) => h('option', { value: n, selected: Number(draft.rows || 3) === n ? true : null }, `${n}段 (${n * 9}マス)`)));
  let selected = draft.items.length ? draft.items[0].slot : 0;

  const gridBox = h('div', { class: 'menu-grid-wrap' });
  const slotBox = h('div', { class: 'slot-editor' });

  const itemAt = (slot) => draft.items.find((it) => it.slot === slot);
  let commitSlot = () => {};

  const renderGrid = () => {
    const n = Number(rows.value) * 9;
    if (draft.items.some((it) => !itemTexCache.has(String(it.material || '').toUpperCase()))) loadItemTextures(draft.items.map((it) => it.material), renderGrid);
    const cells = [];
    for (let i = 0; i < n; i++) {
      const it = itemAt(i);
      cells.push(h('div', {
        class: `mslot ${it ? 'filled' : ''} ${i === selected ? 'sel' : ''}`,
        style: it ? `--m:${matColor(it.material)}` : '',
        title: it ? `${MAT_LABEL[it.material] || it.material}` : `スロット ${i}`,
        onclick: () => { commitSlot(); selected = i; renderGrid(); renderSlot(); },
      }, it ? (itemTexture(it.material) ? h('img', { class: 'mtex', src: itemTexture(it.material), alt: '', draggable: 'false' }) : h('span', { class: 'mname' }, (MAT_LABEL[it.material] || it.material).slice(0, 6))) : null, it && it.glow ? h('span', { class: 'mglow' }) : null));
    }
    gridBox.replaceChildren(
      h('div', { class: 'menu-title' }, mcText(title.value, 'メニュー')),
      h('div', { class: 'menu-grid' }, cells),
      h('div', { class: 'hint' }, 'マスをクリックして、右側でアイテムとコマンドを設定します'));
  };

  const renderSlot = () => {
    const it = itemAt(selected);
    if (!it) {
      commitSlot = () => {};
      slotBox.replaceChildren(h('div', { class: 'empty' }, h('div', {}, `スロット ${selected} は空です`),
        h('button', { class: 'btn primary small', onclick: () => {
          draft.items.push({ slot: selected, material: 'PAPER', name: '&fボタン', lore: [], glow: false, close: true, commands: ['say @s がボタンを押しました'], mode: 'execute' });
          renderGrid(); renderSlot();
        } }, ic('plus', 14), 'ここにアイテムを置く')));
      return;
    }
    const material = materialInput(it.material);
    const name = colorInput(it.name, '例: &bダイヤをもらう');
    const lore = linesInput(it.lore, '説明文 (1行ずつ)', 2);
    let glow = !!it.glow;
    let close = it.close !== false;
    const cmds = commandsEditor(it);
    commitSlot = () => {
      const c = cmds.value;
      Object.assign(it, { material: material.value, name: name.value, lore: lore.value, glow, close, ...c });
    };
    slotBox.replaceChildren(
      h('div', { class: 'slot-head' }, h('h3', {}, `スロット ${selected}`), h('div', { class: 'grow' }),
        h('button', { class: 'btn ghost small', onclick: () => { draft.items = draft.items.filter((x) => x !== it); commitSlot = () => {}; renderGrid(); renderSlot(); } }, ic('trash', 14), '空にする')),
      h('div', { class: 'field' }, h('label', {}, 'アイテムの種類'), material.el),
      h('div', { class: 'field' }, h('label', {}, '名前'), name.el),
      h('div', { class: 'field' }, h('label', {}, '説明文'), lore.el),
      h('div', { class: 'toggles' },
        h('label', { class: 'toggle' }, switchEl(glow, (v) => { glow = v; commitSlot(); renderGrid(); }), '光らせる'),
        h('label', { class: 'toggle' }, switchEl(close, (v) => { close = v; }), 'クリックしたらメニューを閉じる')),
      cmds.el);
    // 種類を変えたらグリッドの見た目も変える
    material.el.querySelector('input').addEventListener('change', () => { commitSlot(); renderGrid(); });
  };

  rows.addEventListener('change', () => {
    commitSlot();
    const n = Number(rows.value) * 9;
    draft.items = draft.items.filter((it) => it.slot < n);
    if (selected >= n) selected = 0;
    renderGrid(); renderSlot();
  });
  title.el.querySelector('input').addEventListener('input', renderGrid);
  renderGrid();
  renderSlot();

  editorModal(isNew ? 'GUIメニューを作る' : 'GUIメニューを編集', 'panel', [
    h('div', { class: 'grid3' },
      h('div', { class: 'field' }, h('label', {}, 'ID'), id.el),
      h('div', { class: 'field' }, h('label', {}, '開くコマンド', h('small', {}, '/は不要')), command),
      h('div', { class: 'field' }, h('label', {}, '大きさ'), rows)),
    h('div', { class: 'grid2' },
      h('div', { class: 'field' }, h('label', {}, 'メニューのタイトル'), title.el),
      h('div', { class: 'field' }, h('label', {}, '開くのに必要な権限', h('small', {}, '任意')), permission)),
    h('div', { class: 'menu-editor' }, gridBox, slotBox),
  ], () => {
    commitSlot();
    const bad = id.check();
    if (bad) return bad;
    const reserved = ['mcsm', 'help', 'op', 'deop', 'stop', 'ban', 'kick', 'tp', 'give', 'gamemode', 'server', 'whitelist', 'reload', 'plugins', 'pl'];
    if (command.value && reserved.includes(command.value)) return `「/${command.value}」は元からあるコマンドなので使えません`;
    if (command.value && data.menus.some((m) => m !== def && m.command === command.value)) return `「/${command.value}」は他のメニューで使っています`;
    const nd = { ...draft, id: id.value, title: title.value, rows: Number(rows.value), command: command.value, permission: permission.value.trim() };
    if (isNew) data.menus.push(nd); else data.menus[data.menus.indexOf(def)] = nd;
    save(isNew ? 'メニューを作りました' : '保存しました');
    return null;
  });
}
