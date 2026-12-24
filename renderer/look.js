/* global h, ic, api, ui, toast, cleanError, switchEl, updateThemeButton */
// 外観: GDLauncher のようなプリセットと、細かく決めるモード、軽量化モード
const LOOK_FONTS = [['', 'プリセットのまま'], ['system', '標準 (Inter / Segoe UI)'], ['yugothic', '游ゴシック'], ['meiryo', 'メイリオ'], ['bizud', 'BIZ UDPゴシック (読みやすい)'], ['rounded', '丸ゴシック'], ['mono', '等幅 (コード風)']];
const LOOK_WALLPAPERS = [['none', 'なし'], ['aurora', 'オーロラ'], ['sunset', '夕焼け'], ['grid', '方眼'], ['dots', 'ドット']];

function lookState() {
  const a = (ui.data.settings && ui.data.settings.appearance) || {};
  return { preset: a.preset || 'default', customOn: !!a.customOn, active: a.active || null, userPresets: a.userPresets || [], custom: { font: '', fontSize: 14, accent: null, bg: null, panel: null, text: null, radius: 14, speed: 'on', glass: 0, blur: 16, wallpaper: 'none', ...(a.custom || {}) } };
}

let lookSaveTimer = null;
function saveLook(st, now) {
  ui.data.settings.appearance = st;
  try { window.mcsmLook && mcsmLook.setAppearance(st); } catch { /* */ }
  try { updateThemeButton(); } catch { /* */ }
  ui.quietUntil = Date.now() + 3000;
  clearTimeout(lookSaveTimer);
  lookSaveTimer = setTimeout(() => { ui.quietUntil = Date.now() + 2000; api.setSettings({ appearance: st }).catch((err) => toast(cleanError(err), true)); }, now ? 0 : 350);
}

// プリセットの小さな見本 (GDLauncher のテーマ選択のような)
function presetThumb(key, p) {
  const v = p.vars || {};
  const dark = !p.scheme || p.scheme === 'dark';
  const bg = v.bg || (dark ? '#16181c' : '#f3f5f9');
  const side = v.deep || (dark ? '#111316' : '#eaeef4');
  const card = v.raised || (dark ? '#1e2127' : '#ffffff');
  const ac = v.accent || '#4c9dff';
  const r = p.radius === 0 ? 0 : 3;
  const glass = p.glass ? `<rect x="0" y="0" width="120" height="72" fill="url(#w${key})"/>` : '';
  return `<svg viewBox="0 0 120 72" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="w${key}" cx="0.15" cy="0.1" r="0.9"><stop offset="0" stop-color="${ac}" stop-opacity=".45"/><stop offset="1" stop-color="${bg}" stop-opacity="0"/></radialGradient></defs>
<rect width="120" height="72" fill="${bg}"/>${glass}<rect width="30" height="72" fill="${side}" opacity="${p.glass ? 0.7 : 1}"/>
<rect x="5" y="7" width="20" height="5" rx="${r}" fill="${ac}"/><rect x="5" y="16" width="16" height="3" rx="1.5" fill="${card}"/><rect x="5" y="22" width="18" height="3" rx="1.5" fill="${card}"/><rect x="5" y="28" width="14" height="3" rx="1.5" fill="${card}"/>
<rect x="36" y="8" width="38" height="5" rx="2" fill="${v.text || (dark ? '#eceef1' : '#182030')}" opacity=".75"/>
${[0, 1, 2].map((i) => `<rect x="${36 + i * 27}" y="20" width="23" height="20" rx="${r}" fill="${card}" opacity="${p.glass ? 0.75 : 1}"/>`).join('')}
${[0, 1, 2].map((i) => `<rect x="${36 + i * 27}" y="44" width="23" height="20" rx="${r}" fill="${card}" opacity="${p.glass ? 0.75 : 1}"/>`).join('')}
<rect x="88" y="8" width="26" height="6" rx="${r}" fill="${ac}"/></svg>`;
}

function renderPresetCard() {
  const st = lookState();
  const presets = (window.mcsmLook && mcsmLook.PRESETS) || { default: { name: 'デフォルト' } };
  const grid = h('div', { class: 'lk-presets' });
  const mine = (st.userPresets || []).map((u) => [`user:${u.id}`, { name: u.name, scheme: null, vars: { bg: u.custom.bg, deep: u.custom.bg, raised: u.custom.panel, text: u.custom.text, accent: u.custom.accent }, radius: u.custom.radius, glass: u.custom.glass, user: u }]);
  const draw = () => grid.replaceChildren(...[...Object.entries(presets), ...mine].map(([k, p]) => {
    const isOn = p.user ? st.active === k : !st.active && st.preset === k;
    const b = h('button', { class: `lk-preset ${isOn ? 'on' : ''}`, onclick: () => {
      if (p.user) { st.preset = p.user.base; st.custom = JSON.parse(JSON.stringify(p.user.custom)); st.customOn = true; st.active = k; }
      else { st.preset = k; st.active = null; }
      saveLook(st, true); draw();
    } },
      h('div', { class: 'lk-thumb' }), h('div', { class: 'lk-name' }, p.name, isOn ? ic('check', 13) : null),
      h('div', { class: 'lk-sub' }, p.user ? '自分のプリセット' : p.scheme === 'light' ? 'ライト' : p.scheme === 'dark' ? 'ダーク' : 'ライト / ダーク'));
    b.querySelector('.lk-thumb').innerHTML = presetThumb(k.replace(':', '_'), p);
    return b;
  }));
  draw();
  return h('div', { class: 'card' },
    h('h3', {}, ic('palette', 16), '見た目のプリセット'),
    h('p', { class: 'desc' }, '色の組み合わせを選ぶだけで、アプリ全体の見た目が変わります。「デフォルト」以外は、ライト/ダークがプリセットの色に固定されます。'),
    grid);
}

function renderCustomLookCard() {
  const st = lookState();
  const c = st.custom;
  const body = h('div', { class: 'lk-custom' });
  const row = (label, desc, control) => h('div', { class: 'prop' }, h('div', { class: 'prop-text' }, h('div', { class: 'prop-label' }, label), desc ? h('div', { class: 'prop-desc' }, desc) : null), h('div', { class: 'prop-control' }, control));
  const save = () => saveLook(st);
  const color = (key, fallbackVar) => {
    const cur = c[key] || getComputedStyle(document.documentElement).getPropertyValue(fallbackVar).trim() || '#4c9dff';
    const input = h('input', { type: 'color', class: 'lk-color', value: /^#[0-9a-f]{6}$/i.test(cur) ? cur : '#4c9dff', oninput: () => { c[key] = input.value; save(); } });
    const reset = h('button', { class: 'btn small ghost', title: 'プリセットの色に戻す', onclick: () => { c[key] = null; save(); setTimeout(() => { const v = getComputedStyle(document.documentElement).getPropertyValue(fallbackVar).trim(); if (/^#[0-9a-f]{6}$/i.test(v)) input.value = v; }, 30); } }, ic('refresh', 13));
    return h('div', { class: 'lk-colorrow' }, input, reset);
  };
  const range = (key, min, max, step, unit) => {
    const out = h('span', { class: 'lk-val' }, `${c[key]}${unit}`);
    const input = h('input', { type: 'range', min, max, step, value: c[key], oninput: () => { c[key] = Number(input.value); out.textContent = `${c[key]}${unit}`; save(); } });
    return h('div', { class: 'lk-range' }, input, out);
  };
  const select = (key, opts) => {
    const sel = h('select', { onchange: () => { c[key] = sel.value; save(); } }, ...opts.map(([v, l]) => h('option', { value: v, selected: c[key] === v ? true : null }, l)));
    return sel;
  };
  const seg = (key, opts) => {
    const el = h('div', { class: 'seg' });
    const draw = () => el.replaceChildren(...opts.map(([v, l]) => h('button', { type: 'button', class: `seg-btn ${c[key] === v ? 'on' : ''}`, onclick: () => { c[key] = v; save(); draw(); } }, l)));
    draw();
    return el;
  };
  body.append(
    h('div', { class: 'lk-group' }, '文字'),
    row('フォント', null, select('font', LOOK_FONTS)),
    row('文字の大きさ', null, range('fontSize', 12, 17, 1, 'px')),
    h('div', { class: 'lk-group' }, '色'),
    row('アクセントの色', 'ボタンや選んでいるところの色', color('accent', '--accent')),
    row('背景の色', null, color('bg', '--bg')),
    row('パネルの色', 'カードやダイアログの色', color('panel', '--raised')),
    row('文字の色', null, color('text', '--text')),
    h('div', { class: 'lk-group' }, '形と動き'),
    row('角の丸み', '0 にすると四角くなります', range('radius', 0, 24, 1, 'px')),
    row('アニメーション', null, seg('speed', [['on', 'ふつう'], ['fast', '速め'], ['off', 'なし']])),
    h('div', { class: 'lk-group' }, 'ガラス調'),
    row('ガラスの透け具合', 'パネルが透けて、後ろの背景が見えます (0 でオフ)', range('glass', 0, 90, 5, '%')),
    row('背景のぼかし', 'ガラス調のときの、後ろのぼかしの強さ', range('blur', 0, 40, 1, 'px')),
    row('背景の模様', null, select('wallpaper', LOOK_WALLPAPERS)),
    h('div', { class: 'lk-foot' }, h('button', { class: 'btn small ghost', onclick: () => { st.custom = { font: '', fontSize: 14, accent: null, bg: null, panel: null, text: null, radius: 14, speed: 'on', glass: 0, blur: 16, wallpaper: 'none' }; saveLook(st, true); ui.view = 'settings'; renderMain(); } }, ic('refresh', 13), '細かい設定を全部リセット')));
  body.style.display = st.customOn ? '' : 'none';
  return h('div', { class: 'card' },
    h('h3', {}, ic('sliders', 16), '見た目を細かく決める'),
    h('p', { class: 'desc' }, 'プリセットをもとに、フォント・色・角の丸み・アニメーション・ガラス調・背景のぼかしを自分で決められます。変えるとすぐに反映されます。'),
    h('div', { class: 'lk-open' }, h('button', { class: 'btn primary', onclick: () => openLookEditor() }, ic('palette', 14), '見た目エディターを開く'), h('span', { class: 'hint' }, 'プレビューを見ながら、色を直感的に選べます。自分のプリセットの保存・書き出しもここから')),
    row('細かく設定するモード', null, switchEl(st.customOn, (on) => { st.customOn = on; body.style.display = on ? '' : 'none'; saveLook(st, true); })),
    body);
}

function renderLiteCard() {
  const on = !!(ui.data.settings && ui.data.settings.lite);
  return h('div', { class: 'card' },
    h('h3', {}, ic('zap', 16), '軽量化モード'),
    h('p', { class: 'desc' }, 'アニメーション・ぼかし・影を止めて、画面の更新も少なくします。パソコンが重いときや、サーバーにパワーを回したいときに。'),
    h('div', { class: 'prop' },
      h('div', { class: 'prop-text' }, h('div', { class: 'prop-label' }, '軽量化モードを使う'), h('div', { class: 'prop-desc' }, '動作状況のグラフは10秒ごと、一覧の時間表示は1分ごとの更新になります。')),
      h('div', { class: 'prop-control' }, switchEl(on, async (v) => {
        try { window.mcsmLook && mcsmLook.setLite(v); ui.data.settings.lite = v; ui.quietUntil = Date.now() + 2000; await api.setSettings({ lite: v }); toast(v ? '軽量化モードをオンにしました' : '軽量化モードをオフにしました'); } catch (err) { toast(cleanError(err), true); }
      }))));
}

// ===================== 見た目エディター (専用ウィンドウ) =====================
const SWATCHES = {
  accent: ['#4c9dff', '#3ac6ff', '#2fd38a', '#1bd96a', '#a3e635', '#facc15', '#f5a524', '#ff6b4a', '#ef4444', '#f43f5e', '#ec4899', '#e8508a', '#a78bfa', '#8b5cf6', '#6c8cff', '#94a3b8'],
  bg: ['#0b0d12', '#111316', '#16181c', '#0d1220', '#0f1613', '#170f0f', '#130f1d', '#1c1c1c', '#1a1d24', '#262626', '#f4f7fb', '#f3f5f9', '#fbf3f6', '#f5f3ea', '#eef6f1', '#ffffff'],
  panel: ['#16191f', '#1e2127', '#262a31', '#141b2d', '#15201b', '#201414', '#1b1529', '#2a2a2a', '#303642', '#ffffff', '#f8fafc', '#fff7fb', '#fffdf5', '#f2f8f4', '#eef2f7', '#e5e7eb'],
  text: ['#ffffff', '#eceef1', '#e8ecf6', '#f5eceb', '#e9f3ee', '#d4d4d8', '#a1a1aa', '#182030', '#111827', '#3a2430', '#1f2937', '#0f172a', '#374151', '#4b5563', '#7c2d12', '#14532d'],
};
const LOOK_TARGETS = [['accent', 'アクセント', '--accent'], ['bg', '背景', '--bg'], ['panel', 'パネル', '--raised'], ['text', '文字', '--text']];

// 色の変換
function hexToHsv(hex) {
  const n = parseInt(hex.slice(1), 16); const r = ((n >> 16) & 255) / 255; const g = ((n >> 8) & 255) / 255; const b = (n & 255) / 255;
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn;
  let hh = 0;
  if (d) hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (hh * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
}
function hsvToHex({ h: hh, s, v }) {
  const c = v * s; const x = c * (1 - Math.abs(((hh / 60) % 2) - 1)); const m = v - c;
  const [r, g, b] = hh < 60 ? [c, x, 0] : hh < 120 ? [x, c, 0] : hh < 180 ? [0, c, x] : hh < 240 ? [0, x, c] : hh < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map((t) => Math.round((t + m) * 255).toString(16).padStart(2, '0')).join('');
}
const curVar = (v) => { const x = getComputedStyle(document.documentElement).getPropertyValue(v).trim(); return /^#[0-9a-f]{6}$/i.test(x) ? x.toLowerCase() : null; };

/** 四角(彩度・明るさ)と色相のバー、HEX入力、色見本のカラーピッカー */
function colorPicker(initial, onChange) {
  let hsv = hexToHsv(initial || '#4c9dff');
  const sv = h('div', { class: 'cp-sv' }, h('div', { class: 'cp-dot' }));
  const hue = h('div', { class: 'cp-hue' }, h('div', { class: 'cp-knob' }));
  const hexIn = h('input', { type: 'text', class: 'cp-hex no-tr', maxlength: 7, spellcheck: 'false' });
  const sw = h('div', { class: 'cp-now' });
  const paint = (emit) => {
    const hex = hsvToHex(hsv);
    sv.style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))`;
    sv.firstChild.style.left = hsv.s * 100 + '%'; sv.firstChild.style.top = (1 - hsv.v) * 100 + '%';
    sv.firstChild.style.background = hex;
    hue.firstChild.style.left = (hsv.h / 360) * 100 + '%';
    if (document.activeElement !== hexIn) hexIn.value = hex;
    sw.style.background = hex;
    if (emit) onChange(hex);
  };
  const drag = (el, fn) => el.addEventListener('pointerdown', (ev) => {
    ev.preventDefault(); el.setPointerCapture(ev.pointerId);
    const go = (e2) => { const r = el.getBoundingClientRect(); fn(Math.min(1, Math.max(0, (e2.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e2.clientY - r.top) / r.height))); paint(true); };
    go(ev);
    const up = () => { el.removeEventListener('pointermove', go); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', go); el.addEventListener('pointerup', up);
  });
  drag(sv, (x, y) => { hsv.s = x; hsv.v = 1 - y; });
  drag(hue, (x) => { hsv.h = x * 359.9; });
  hexIn.addEventListener('input', () => { const v = hexIn.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) { hsv = hexToHsv(v.startsWith('#') ? v : '#' + v); paint(true); } });
  const el = h('div', { class: 'cp' }, sv, h('div', { class: 'cp-row' }, sw, hue), h('div', { class: 'cp-row' }, h('span', { class: 'hint' }, 'HEX'), hexIn));
  paint(false);
  return { el, set(hex) { if (hex) { hsv = hexToHsv(hex); paint(false); } } };
}

/** エディターの右に出す、小さなアプリの見本 (今の色がそのまま使われる) */
function lookPreview() {
  // 見本の名前は辞書に入れない(同じ名前のサーバーを作った人の画面で、その名前まで英語に変わってしまうため)
  const NAMES = (window.MCSM_I18N || {}).lang === 'en' ? ['Lobby', 'Survival', 'Creative', 'Modded'] : ['ロビー', 'サバイバル', '建築', 'MODサーバー'];
  return h('div', { class: 'lp-app' },
    h('div', { class: 'lp-side' },
      h('div', { class: 'lp-brand' }, h('img', { src: 'assets/logo.png', alt: '' }), h('b', {}, 'Shardhub')),
      h('div', { class: 'lp-nav on' }, ic('home', 14), 'ホーム'), h('div', { class: 'lp-nav' }, ic('grid', 14), '機能一覧'),
      h('div', { class: 'lp-label' }, 'サーバー'),
      ...[[NAMES[0], '#e0559b'], [NAMES[1], '#3b82f6'], [NAMES[2], '#a07850']].map(([n, c], i) => h('div', { class: 'lp-srv' }, h('i', { style: `background:${c}` }), n, i === 0 ? h('span', { class: 'lp-dot' }) : null))),
    h('div', { class: 'lp-main' },
      h('div', { class: 'lp-title' }, 'ハブネットワーク'), h('div', { class: 'lp-sub' }, 'プロキシ(入口)からハブに入り、/server 名前 で移動します'),
      h('div', { class: 'lp-btns' }, h('span', { class: 'lp-btn primary' }, ic('play', 12), 'すべて起動'), h('span', { class: 'lp-btn' }, ic('copy', 12), 'ランチャーからコピー')),
      h('div', { class: 'lp-cards' }, ...NAMES.map((n, i) => h('div', { class: 'card lp-card' },
        h('div', { class: 'lp-card-h' }, h('i', { style: `background:${['#e0559b', '#3b82f6', '#a07850', '#f97316'][i]}` }), h('b', {}, n)),
        h('div', { class: 'lp-line' }), h('div', { class: 'lp-line short' }),
        h('div', { class: 'lp-card-f' }, h('span', { class: `lp-pill ${i === 0 ? 'run' : ''}` }, i === 0 ? '稼働中' : '停止中'), h('span', { class: `lp-btn small ${i === 0 ? '' : 'green'}` }, i === 0 ? '停止' : '起動')))))));
}

function newPresetId() { return Math.random().toString(36).slice(2, 10); }
function themeCode(t) { return 'SHT1:' + btoa(unescape(encodeURIComponent(JSON.stringify(t)))); }
function parseThemeCode(code) {
  const m = /^SHT1:([A-Za-z0-9+/=]+)$/.exec(String(code || '').trim());
  if (!m) throw new Error('コードの形がちがいます (SHT1: で始まる文字です)');
  const j = JSON.parse(decodeURIComponent(escape(atob(m[1]))));
  if (!j || typeof j !== 'object' || !j.custom) throw new Error('コードを読み込めませんでした');
  return j;
}

function openLookEditor() {
  const st = lookState();
  st.customOn = true;
  st.userPresets = ((ui.data.settings.appearance || {}).userPresets) || [];
  const c = st.custom;
  const save = () => { st.active = null; saveLook(st); markPresets(); };
  let target = 'accent';
  const picker = colorPicker(c.accent || curVar('--accent') || '#4c9dff', (hex) => { c[target] = hex; save(); swatchRow(); });
  const tabs = h('div', { class: 'seg le-tabs' });
  const swatches = h('div', { class: 'le-swatches' });
  const swatchRow = () => {
    swatches.replaceChildren(...SWATCHES[target].map((hex) => h('button', { class: `le-sw ${(c[target] || '').toLowerCase() === hex ? 'on' : ''}`, style: `background:${hex}`, title: hex, onclick: () => { c[target] = hex; picker.set(hex); save(); swatchRow(); } })),
      h('button', { class: 'le-sw reset', title: 'プリセットの色に戻す', onclick: () => { c[target] = null; save(); setTimeout(() => { picker.set(curVar(LOOK_TARGETS.find((x) => x[0] === target)[2])); swatchRow(); }, 40); } }, ic('refresh', 13)));
  };
  const drawTabs = () => tabs.replaceChildren(...LOOK_TARGETS.map(([k, label, v]) => h('button', { type: 'button', class: `seg-btn ${target === k ? 'on' : ''}`, onclick: () => { target = k; picker.set(c[k] || curVar(v)); drawTabs(); swatchRow(); } },
    h('i', { class: 'le-tabdot', style: `background:${c[k] || curVar(v) || '#888'}` }), label)));
  const origSave = save;
  // タブの色の点も更新する
  const saveAndTabs = () => { origSave(); drawTabs(); };
  picker.el.addEventListener('pointerup', () => drawTabs());

  // プリセット一覧 (組み込み + 自分のもの)
  const presetsBox = h('div', { class: 'le-presets' });
  const markPresets = () => {
    const presets = (window.mcsmLook && mcsmLook.PRESETS) || {};
    const builtin = Object.entries(presets).map(([k, p]) => h('button', { class: `le-preset ${!st.active && st.preset === k ? 'on' : ''}`, title: p.name, onclick: () => {
      st.preset = k; st.active = null; st.custom = { ...st.custom, accent: null, bg: null, panel: null, text: null };
      Object.assign(c, st.custom); saveLook(st, true); markPresets(); picker.set(curVar('--accent')); target = 'accent'; drawTabs(); swatchRow();
    } }, h('span', { class: 'le-chip', style: `background:${(p.vars && p.vars.bg) || '#16181c'};color:${(p.vars && p.vars.accent) || '#4c9dff'}` }, '●'), p.name));
    const mine = st.userPresets.map((u) => h('div', { class: `le-preset mine ${st.active === 'user:' + u.id ? 'on' : ''}` },
      h('button', { class: 'le-mine-main', onclick: () => { st.preset = u.base; st.custom = JSON.parse(JSON.stringify(u.custom)); Object.assign(c, st.custom); for (const k of Object.keys(c)) if (!(k in st.custom)) delete c[k]; st.active = 'user:' + u.id; saveLook(st, true); markPresets(); setTimeout(() => { picker.set(c[target] || curVar(LOOK_TARGETS.find((x) => x[0] === target)[2])); drawTabs(); swatchRow(); syncControls(); }, 40); } },
        h('span', { class: 'le-chip', style: `background:${u.custom.bg || '#16181c'};color:${u.custom.accent || '#4c9dff'}` }, '●'), u.name),
      h('button', { class: 'le-mini', title: '書き出す', onclick: () => exportPreset(u) }, ic('upload', 12)),
      h('button', { class: 'le-mini', title: '消す', onclick: () => { st.userPresets = st.userPresets.filter((x) => x.id !== u.id); if (st.active === 'user:' + u.id) st.active = null; saveLook(st, true); markPresets(); } }, ic('trash', 12))));
    presetsBox.replaceChildren(h('div', { class: 'le-sub' }, '組み込み'), h('div', { class: 'le-presetrow' }, ...builtin),
      h('div', { class: 'le-sub' }, '自分のプリセット'), mine.length ? h('div', { class: 'le-presetrow' }, ...mine) : h('div', { class: 'hint' }, 'まだありません。下の「プリセットとして保存」で作れます。'));
  };

  // そのほかの設定
  const controls = h('div', { class: 'le-controls' });
  const syncControls = () => {
    const range = (key, min, max, step, unit) => {
      const out = h('span', { class: 'lk-val' }, `${c[key]}${unit}`);
      const input = h('input', { type: 'range', min, max, step, value: c[key], oninput: () => { c[key] = Number(input.value); out.textContent = `${c[key]}${unit}`; save(); } });
      return h('div', { class: 'lk-range' }, input, out);
    };
    const pick = (key, opts) => h('div', { class: 'le-pills' }, ...opts.map(([v, l]) => h('button', { type: 'button', class: `le-pill ${c[key] === v ? 'on' : ''}`, onclick: (ev) => { c[key] = v; save(); for (const b of ev.currentTarget.parentElement.children) b.classList.toggle('on', b === ev.currentTarget); } }, l)));
    const row = (label, ctl) => h('div', { class: 'le-row' }, h('div', { class: 'le-row-l' }, label), ctl);
    controls.replaceChildren(
      h('div', { class: 'le-sub' }, '文字'),
      row('フォント', pick('font', LOOK_FONTS.map(([v, l]) => [v, l.replace(/ \(.+\)$/, '')]))),
      row('大きさ', range('fontSize', 12, 17, 1, 'px')),
      h('div', { class: 'le-sub' }, '形と動き'),
      row('角の丸み', range('radius', 0, 24, 1, 'px')),
      row('アニメーション', pick('speed', [['on', 'ふつう'], ['fast', '速め'], ['off', 'なし']])),
      h('div', { class: 'le-sub' }, 'ガラス調'),
      row('透け具合', range('glass', 0, 90, 5, '%')),
      row('ぼかし', range('blur', 0, 40, 1, 'px')),
      row('背景の模様', pick('wallpaper', LOOK_WALLPAPERS)));
  };

  // 保存・書き出し・読み込み
  const nameIn = h('input', { type: 'text', placeholder: 'プリセットの名前 (例: 夜の海)', maxlength: 40 });
  const exportPreset = async (u) => {
    const t = { name: u.name, base: u.base, custom: u.custom };
    try { const f = await api.exportTheme(t); if (f) toast('書き出しました。ファイルを渡すと、相手は「読み込む」から使えます'); } catch (err) { toast(cleanError(err), true); }
  };
  const addPreset = (t) => {
    const u = { id: newPresetId(), name: String(t.name || 'マイプリセット').slice(0, 40), base: t.base || 'default', custom: JSON.parse(JSON.stringify(t.custom || {})) };
    st.userPresets = [...st.userPresets, u].slice(-30);
    st.preset = u.base; st.custom = JSON.parse(JSON.stringify(u.custom)); Object.assign(c, st.custom); st.active = 'user:' + u.id;
    saveLook(st, true); markPresets(); syncControls(); drawTabs(); swatchRow(); picker.set(c[target] || curVar('--accent'));
    return u;
  };
  const codeIn = h('input', { type: 'text', placeholder: 'SHT1: で始まるコードを貼る' });
  const footer = h('div', { class: 'le-foot' },
    h('div', { class: 'le-save' }, nameIn, h('button', { class: 'btn primary', onclick: () => {
      const n = nameIn.value.trim() || `マイプリセット ${st.userPresets.length + 1}`;
      addPreset({ name: n, base: st.preset, custom: c }); nameIn.value = ''; toast(`「${n}」を保存しました`);
    } }, ic('plus', 14), 'プリセットとして保存')),
    h('div', { class: 'le-share' },
      h('button', { class: 'btn small ghost', onclick: async () => {
        const t = { name: nameIn.value.trim() || 'Shardhub の見た目', base: st.preset, custom: c };
        try { await navigator.clipboard.writeText(themeCode(t)); toast('今の見た目をコードでコピーしました。チャットなどで送れます'); } catch { toast('コピーできませんでした', true); }
      } }, ic('copy', 13), 'コードをコピー'),
      h('button', { class: 'btn small ghost', onclick: () => exportPreset({ name: nameIn.value.trim() || 'Shardhub の見た目', base: st.preset, custom: c }) }, ic('upload', 13), 'ファイルに書き出す'),
      h('button', { class: 'btn small ghost', onclick: async () => {
        try { const t = await api.importTheme(); if (t) { addPreset(t); toast(`「${t.name || 'プリセット'}」を読み込みました`); } } catch (err) { toast(cleanError(err), true); }
      } }, ic('download', 13), 'ファイルを読み込む')),
    h('div', { class: 'le-code' }, codeIn, h('button', { class: 'btn small', onclick: () => {
      try { const t = parseThemeCode(codeIn.value); addPreset(t); codeIn.value = ''; toast(`「${t.name || 'プリセット'}」を読み込みました`); } catch (err) { toast(cleanError(err), true); }
    } }, 'コードを読み込む')));

  let close;
  const done = () => { close(); if (ui.view === 'settings') renderMain(); };
  close = openModal(h('div', { class: 'modal le-modal' },
    h('div', { class: 'le-head' }, h('h2', {}, ic('palette', 18), '見た目エディター'), h('div', { class: 'grow' }), h('button', { class: 'btn ghost', 'data-cancel': '', onclick: done }, ic('check', 14), '完了')),
    h('div', { class: 'le-body' },
      h('div', { class: 'le-left' },
        presetsBox,
        h('div', { class: 'le-sub' }, '色'), tabs, h('div', { class: 'le-colorbox' }, picker.el, swatches),
        controls),
      h('div', { class: 'le-right' }, h('div', { class: 'le-prev-label hint' }, 'プレビュー (アプリにもすぐ反映されます)'), lookPreview())),
    footer));
  markPresets(); drawTabs(); swatchRow(); syncControls();
  saveLook(st, true);
  void saveAndTabs;
}
