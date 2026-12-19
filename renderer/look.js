/* global h, ic, api, ui, toast, cleanError, switchEl, updateThemeButton */
// 外観: GDLauncher のようなプリセットと、細かく決めるモード、軽量化モード
const LOOK_FONTS = [['', 'プリセットのまま'], ['system', '標準 (Inter / Segoe UI)'], ['yugothic', '游ゴシック'], ['meiryo', 'メイリオ'], ['bizud', 'BIZ UDPゴシック (読みやすい)'], ['rounded', '丸ゴシック'], ['mono', '等幅 (コード風)']];
const LOOK_WALLPAPERS = [['none', 'なし'], ['aurora', 'オーロラ'], ['sunset', '夕焼け'], ['grid', '方眼'], ['dots', 'ドット']];

function lookState() {
  const a = (ui.data.settings && ui.data.settings.appearance) || {};
  return { preset: a.preset || 'default', customOn: !!a.customOn, custom: { font: '', fontSize: 14, accent: null, bg: null, panel: null, text: null, radius: 14, speed: 'on', glass: 0, blur: 16, wallpaper: 'none', ...(a.custom || {}) } };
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
  const draw = () => grid.replaceChildren(...Object.entries(presets).map(([k, p]) => {
    const b = h('button', { class: `lk-preset ${st.preset === k ? 'on' : ''}`, onclick: () => { st.preset = k; saveLook(st, true); draw(); } },
      h('div', { class: 'lk-thumb' }), h('div', { class: 'lk-name' }, p.name, st.preset === k ? ic('check', 13) : null),
      h('div', { class: 'lk-sub' }, p.scheme === 'light' ? 'ライト' : p.scheme === 'dark' ? 'ダーク' : 'ライト / ダーク'));
    b.querySelector('.lk-thumb').innerHTML = presetThumb(k, p);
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
