/* global h, ic, api, toast, openModal, cleanError, nameOf, refresh */
// アイコンを作る: 絵柄と背景の色を選ぶだけで、サーバーのアイコン(Minecraftのサーバー一覧にも出る)を作る

// 絵柄 (24×24 の線画)
const ICON_GLYPHS = {
  sword: '<path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="m13 19 6-6M16 16l4 4M19 21l2-2"/>',
  pickaxe: '<path d="M14.5 3.5C11 2 6.5 2.5 3 5c4-.5 8 .5 11 3.5"/><path d="M20.5 9.5C22 13 21.5 17.5 19 21c.5-4-.5-8-3.5-11"/><path d="m14 10-10 10"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  heart: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/>',
  star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
  gem: '<path d="M6 3h12l4 6-10 13L2 9z"/><path d="M2 9h20M12 22 8 9l4-6 4 6z"/>',
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3.3.3 1.5 1.3 2.8 2.5 2.8z"/>',
  tree: '<path d="m12 2-6 8h3l-4 6h4l-3 4h12l-3-4h4l-4-6h3z"/><path d="M12 20v2"/>',
  house: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  castle: '<path d="M3 21V9h3V6h3v3h2V6h2v3h2V6h3v3h3v12"/><path d="M3 21h18M10 21v-4a2 2 0 0 1 4 0v4"/>',
  mountain: '<path d="m8 3 4 8 5-5 5 15H2z"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  crown: '<path d="m2 7 5 5 5-8 5 8 5-5-2 12H4z"/><path d="M4 22h16"/>',
  rocket: '<path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2M9 15l-3-3c1-4 4-8 11-9-1 7-5 10-9 11z"/><circle cx="15" cy="9" r="1.6"/>',
  leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10z"/><path d="M2 21c0-3 1.9-5.4 5.1-6"/>',
  fish: '<path d="M6.5 12c.94-3.46 4.94-6 8.5-6 3.56 0 6.06 2.54 7 6-.94 3.47-3.44 6-7 6s-7.56-2.53-8.5-6z"/><path d="M6.5 12 2 7.5v9z"/><circle cx="17.5" cy="11" r=".8"/>',
  potion: '<path d="M9 2h6M10 2v6L4.5 18A3 3 0 0 0 7 22h10a3 3 0 0 0 2.5-4L14 8V2"/><path d="M6.5 15h11"/>',
  cube: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  gamepad: '<path d="M6 11h4M8 9v4M15 12h.01M18 10h.01"/><rect x="2" y="6" width="20" height="12" rx="6"/>',
  globe: '<circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5c3 3 3 16 0 19M12 2.5c-3 3-3 16 0 19"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.8-9.8M17 6l3 3M14.5 8.5l2 2"/>',
  snow: '<path d="M12 2v20M4.9 7l14.2 10M4.9 17 19.1 7"/><path d="m9 4 3 2 3-2M9 20l3-2 3 2"/>',
  paw: '<circle cx="11" cy="4.5" r="2"/><circle cx="18" cy="8.5" r="2"/><circle cx="4.5" cy="9.5" r="2"/><path d="M8.5 14c.8-2.4 2-3.5 3.5-3.5s2.7 1.1 3.5 3.5c.7 2.1 2.5 2.5 2.5 4.5a3 3 0 0 1-3 3c-1.2 0-1.8-.6-3-.6s-1.8.6-3 .6a3 3 0 0 1-3-3c0-2 1.8-2.4 2.5-4.5z"/>',
  skull: '<path d="M12 2a8 8 0 0 0-8 8c0 3 1.5 5 3 6v3h10v-3c1.5-1 3-3 3-6a8 8 0 0 0-8-8z"/><circle cx="9" cy="11" r="1.6"/><circle cx="15" cy="11" r="1.6"/><path d="M10 19v3M14 19v3"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3z"/><path d="M14.7 6.3 17 4l3 3-2.3 2.3"/>',
  flag: '<path d="M5 21V4M5 4h12l-2.5 4.5L17 13H5"/>',
};

// 背景 (単色とグラデーション)
const ICON_BGS = [
  ['#2fa350'], ['#16a34a', '#065f46'], ['#3b82f6'], ['#2563eb', '#7c3aed'], ['#06b6d4', '#3b82f6'], ['#0ea5e9'],
  ['#8b5cf6'], ['#a855f7', '#ec4899'], ['#ef4444'], ['#f97316', '#ef4444'], ['#f59e0b'], ['#facc15', '#f97316'],
  ['#ec4899'], ['#f43f5e', '#fb923c'], ['#14b8a6', '#22c55e'], ['#64748b'], ['#1f2937', '#111827'], ['#78350f', '#a16207'],
  ['#0f172a', '#1e3a8a'], ['#fde68a', '#f9a8d4'],
];

// 文字アイコンのフォント (Windowsに入っているもの。日本語も使えるものを中心に)
const ICON_FONTS = [
  ['gothic', 'ゴシック', '"Yu Gothic UI", "Yu Gothic", "Segoe UI", Meiryo, sans-serif', 900],
  ['round', '丸ゴシック', '"M PLUS Rounded 1c", "Kosugi Maru", "HG丸ｺﾞｼｯｸM-PRO", "Yu Gothic UI", sans-serif', 800],
  ['mincho', '明朝', '"Yu Mincho", "YuMincho", "HGS明朝E", "MS Mincho", serif', 800],
  ['kyokasho', '教科書体', '"UD Digi Kyokasho N-B", "UD デジタル 教科書体 N-B", "Yu Mincho", serif', 700],
  ['pop', 'ポップ', '"HGS創英角ﾎﾟｯﾌﾟ体", "HG創英角ﾎﾟｯﾌﾟ体", "Segoe Print", "Yu Gothic UI", sans-serif', 700],
  ['pixel', 'ドット', '"MS Gothic", "Consolas", monospace', 700],
  ['impact', '太字(英)', 'Impact, "Arial Black", "Yu Gothic UI", sans-serif', 400],
];
// 全角は1文字、半角は0.6文字くらいの幅として、はみ出さない大きさを決める
function textEm(t) { let w = 0; for (const ch of t) w += /[\u0000-\u024f]/.test(ch) ? 0.62 : 1; return Math.max(w, 0.62); }

function iconSvg(st, size = 256) {
  const bg = ICON_BGS[st.bg] || ICON_BGS[0];
  const fill = bg.length > 1 ? 'url(#g)' : bg[0];
  const fg = st.fg === 'dark' ? '#111827' : '#ffffff';
  const shadow = st.shadow ? '<filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1.2" stdDeviation="1.1" flood-color="#000" flood-opacity=".35"/></filter>' : '';
  let mark;
  if (st.mode === 'text') {
    const t = [...String(st.text || '?')].slice(0, 4).join('');
    const f = ICON_FONTS.find((x) => x[0] === st.font) || ICON_FONTS[0];
    const fs = Math.min(15, 19 / textEm(t));
    const esc = t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    mark = `<text x="12" y="12.7" text-anchor="middle" dominant-baseline="central" font-family='${f[2]}' font-weight="${st.bold ? 900 : f[3]}" font-size="${fs.toFixed(2)}" fill="${fg}"${st.shadow ? ' filter="url(#s)"' : ''}>${esc}</text>`;
  } else {
    const k = 0.62;
    const off = (24 - 24 * k) / 2;
    mark = `<g transform="translate(${off} ${off}) scale(${k})" fill="none" stroke="${fg}" stroke-width="${st.bold ? 2.6 : 2}" stroke-linecap="round" stroke-linejoin="round"${st.shadow ? ' filter="url(#s)"' : ''}>${ICON_GLYPHS[st.glyph] || ICON_GLYPHS.cube}</g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg[0]}"/><stop offset="1" stop-color="${bg[1] || bg[0]}"/></linearGradient>${shadow}</defs><rect width="24" height="24" fill="${fill}"/><rect width="24" height="12" fill="#fff" opacity=".07"/>${mark}</svg>`;
}

function croppedPng(st, size = 256) {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  const k = st.crop;
  g.drawImage(st.imgEl, k.x, k.y, k.s, k.s, 0, 0, size, size);
  return c.toDataURL('image/png');
}

function iconPng(st) {
  if (st.mode === 'image' && st.imgEl) return Promise.resolve(croppedPng(st));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      c.getContext('2d').drawImage(img, 0, 0, 256, 256);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = reject;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(iconSvg(st));
  });
}

function openIconMaker(e) {
  const keys = Object.keys(ICON_GLYPHS);
  const st = { mode: 'glyph', glyph: keys[Math.floor(Math.random() * keys.length)], bg: Math.floor(Math.random() * ICON_BGS.length), fg: 'light', shadow: true, bold: false, text: (nameOf(e) || 'S').slice(0, 1).toUpperCase() };
  const preview = h('div', { class: 'im-preview' });
  const mini = h('div', { class: 'im-mini' });
  const glyphs = h('div', { class: 'im-glyphs' });
  const bgs = h('div', { class: 'im-bgs' });
  const text = h('input', { type: 'text', value: st.text, class: 'im-text', placeholder: '例: 鯖', oninput: (ev) => { if (ev.isComposing) { st.text = text.value; draw(); return; } const v = [...text.value].slice(0, 4).join(''); if (v !== text.value) text.value = v; st.text = v; st.mode = 'text'; draw(); } });
  text.addEventListener('compositionend', () => { const v = [...text.value].slice(0, 4).join(''); text.value = v; st.text = v; draw(); });
  st.font = st.font || 'gothic';
  const fonts = h('div', { class: 'im-fonts' }, ...ICON_FONTS.map(([k, label, fam, w]) => h('button', { type: 'button', 'data-f': k, style: `font-family:${fam};font-weight:${w}`, onclick: () => { st.font = k; st.mode = 'text'; draw(); } }, h('b', {}, (st.text && st.text.trim()) || 'あA'), h('small', {}, label))));
  const tabBtn = (mode, label) => h('button', { class: 'im-tab', 'data-mode': mode, onclick: () => { st.mode = mode; draw(); if (mode === 'image' && !st.imgEl) pickImg(); } }, label);
  const tabs = h('div', { class: 'im-tabs' }, tabBtn('glyph', '絵柄'), tabBtn('text', '文字'), tabBtn('image', '画像'));
  // 画像: 正方形の枠を動かして切り取る
  const cropView = h('div', { class: 'im-crop' });
  const cropHint = h('div', { class: 'hint' });
  const zoom = h('input', { type: 'range', min: 10, max: 100, value: 100, class: 'im-zoom', oninput: () => { setCropSize(Number(zoom.value) / 100); } });
  const imgPane = h('div', { class: 'im-imgpane' }, cropView,
    h('div', { class: 'im-croptools' }, h('span', { class: 'hint' }, '大きさ'), zoom),
    cropHint,
    h('button', { class: 'btn small ghost', onclick: () => pickImg() }, ic('folder', 13), '別の画像を選ぶ'));
  const VIEW = 300;
  let scale = 1;
  const setCropSize = (f) => {
    const k = st.crop; const m = Math.min(st.imgW, st.imgH);
    const cx = k.x + k.s / 2; const cy = k.y + k.s / 2;
    k.s = Math.max(16, Math.round(m * f));
    k.x = Math.round(Math.min(Math.max(cx - k.s / 2, 0), st.imgW - k.s));
    k.y = Math.round(Math.min(Math.max(cy - k.s / 2, 0), st.imgH - k.s));
    draw();
  };
  const drawCrop = () => {
    if (!st.imgEl) { cropView.replaceChildren(h('div', { class: 'im-crop-empty' }, ic('image', 26), h('div', {}, '画像を選んでください'))); return; }
    scale = Math.min(VIEW / st.imgW, VIEW / st.imgH);
    const w = st.imgW * scale; const hh = st.imgH * scale;
    cropView.style.width = w + 'px'; cropView.style.height = hh + 'px';
    let img = cropView.querySelector('img');
    let box = cropView.querySelector('.im-cropbox');
    if (!img) {
      img = h('img', { src: st.imgEl.src, alt: '', draggable: 'false' });
      box = h('div', { class: 'im-cropbox' });
      cropView.replaceChildren(img, box);
      box.addEventListener('pointerdown', (ev) => {
        ev.preventDefault(); box.setPointerCapture(ev.pointerId);
        const sx = ev.clientX; const sy = ev.clientY; const ox = st.crop.x; const oy = st.crop.y;
        const move = (mv) => {
          st.crop.x = Math.round(Math.min(Math.max(ox + (mv.clientX - sx) / scale, 0), st.imgW - st.crop.s));
          st.crop.y = Math.round(Math.min(Math.max(oy + (mv.clientY - sy) / scale, 0), st.imgH - st.crop.s));
          draw();
        };
        const up = () => { box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); };
        box.addEventListener('pointermove', move); box.addEventListener('pointerup', up);
      });
      cropView.addEventListener('wheel', (ev) => { ev.preventDefault(); zoom.value = String(Math.min(100, Math.max(10, Number(zoom.value) - Math.sign(ev.deltaY) * 5))); setCropSize(Number(zoom.value) / 100); }, { passive: false });
    }
    const k = st.crop;
    box.style.left = k.x * scale + 'px'; box.style.top = k.y * scale + 'px'; box.style.width = box.style.height = k.s * scale + 'px';
    cropHint.textContent = st.imgW === st.imgH && k.s === st.imgW ? '正方形の画像なので、そのまま使えます' : '枠をドラッグして、使う場所を選んでください';
  };
  const pickImg = async () => {
    let r = null;
    try { r = await (window.__testPickImage || api.pickImage)(); } catch (err) { toast(cleanError(err), true); return; }
    if (!r) return;
    const im = new Image();
    im.onload = () => {
      st.imgEl = im; st.imgW = r.width; st.imgH = r.height;
      const m = Math.min(r.width, r.height);
      st.crop = { s: m, x: Math.round((r.width - m) / 2), y: Math.round((r.height - m) / 2) };
      zoom.value = '100';
      cropView.replaceChildren();
      st.mode = 'image'; draw();
    };
    im.src = r.dataUrl;
  };
  const opt = (label, key, on) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: on, onchange: (ev) => { st[key] = ev.target.checked; draw(); } }), ' ' + label);
  const fgBtn = h('button', { class: 'btn small ghost', onclick: () => { st.fg = st.fg === 'dark' ? 'light' : 'dark'; draw(); } });
  const draw = () => {
    const imgMode = st.mode === 'image';
    if (imgMode && st.imgEl) {
      const url = croppedPng(st, 160);
      preview.innerHTML = `<img src="${url}" width="160" height="160" alt="">`;
      mini.innerHTML = `<div class="im-mc"><span class="im-mc-ic"><img src="${url}" width="40" height="40" alt=""></span><span><b>${nameOf(e).replace(/</g, '&lt;')}</b><i>A Minecraft Server</i></span></div>`;
    } else if (!imgMode) {
      preview.innerHTML = iconSvg(st, 160);
      mini.innerHTML = `<div class="im-mc"><span class="im-mc-ic">${iconSvg(st, 40)}</span><span><b>${nameOf(e).replace(/</g, '&lt;')}</b><i>A Minecraft Server</i></span></div>`;
    }
    imgPane.style.display = imgMode ? '' : 'none';
    if (imgMode) drawCrop();
    save.disabled = imgMode && !st.imgEl;
    bgs.style.display = imgMode ? 'none' : ''; bgLabel.style.display = imgMode ? 'none' : ''; optsRow.style.display = imgMode ? 'none' : '';
    tabs.querySelectorAll('.im-tab').forEach((b) => b.classList.toggle('on', b.dataset.mode === st.mode));
    glyphs.style.display = st.mode === 'glyph' ? '' : 'none';
    text.parentElement && (text.parentElement.style.display = st.mode === 'text' ? '' : 'none');
    fonts.style.display = st.mode === 'text' ? '' : 'none';
    fonts.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.f === st.font); b.querySelector('b').textContent = (st.text && st.text.trim()) || 'あA'; });
    glyphs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === st.glyph));
    bgs.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === st.bg));
    fgBtn.textContent = st.fg === 'dark' ? '絵柄の色: 黒' : '絵柄の色: 白';
  };
  glyphs.append(...keys.map((k) => h('button', { 'data-k': k, title: k, onclick: () => { st.glyph = k; st.mode = 'glyph'; draw(); } },
    (() => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.innerHTML = ICON_GLYPHS[k]; return s; })())));
  bgs.append(...ICON_BGS.map((b, i) => h('button', { style: `background:${b.length > 1 ? `linear-gradient(135deg, ${b[0]}, ${b[1]})` : b[0]}`, 'aria-label': `色 ${i + 1}`, onclick: () => { st.bg = i; draw(); } })));
  const bgLabel = h('div', { class: 'im-label' }, '背景の色');
  const optsRow = h('div', { class: 'im-opts' }, fgBtn, opt('影をつける', 'shadow', st.shadow), opt('太くする', 'bold', st.bold));
  let close;
  const save = h('button', { class: 'btn primary', onclick: async () => {
    save.disabled = true;
    try {
      await api.setIconData(e.id, await iconPng(st));
      close();
      toast('アイコンを変えました。Minecraftのサーバー一覧にも、次に起動したときから出ます');
      refresh(true);
    } catch (err) { save.disabled = false; toast(cleanError(err), true); }
  } }, ic('check', 14), 'このアイコンにする');
  close = openModal(h('div', { class: 'modal wide im-modal' },
    h('h2', {}, ic('palette', 18), 'アイコンを作る'),
    h('div', { class: 'im-body' },
      h('div', { class: 'im-left' }, preview, h('div', { class: 'hint', style: 'text-align:center' }, 'Minecraft のサーバー一覧では'), mini,
        h('button', { class: 'btn small ghost', onclick: () => { st.glyph = keys[Math.floor(Math.random() * keys.length)]; st.bg = Math.floor(Math.random() * ICON_BGS.length); st.mode = 'glyph'; draw(); } }, ic('refresh', 13), 'おまかせ')),
      h('div', { class: 'im-right' },
        tabs, glyphs, h('div', { class: 'im-textrow' }, h('span', { class: 'hint' }, '1〜4文字 (日本語OK)'), text), fonts, imgPane,
        bgLabel, bgs,
        optsRow)),
    h('div', { class: 'footer' },
      h('button', { class: 'btn ghost', style: 'margin-right:auto', onclick: () => { if (st.imgEl) { st.mode = 'image'; draw(); } else pickImg(); } }, ic('folder', 14), '画像ファイルを使う'),
      h('button', { class: 'btn ghost', onclick: () => close() }, 'キャンセル'), save)));
  draw();
}
