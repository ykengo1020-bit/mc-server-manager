/* 見た目(ライト/ダーク・プリセット・細かい設定・軽量化)を、画面が出る前に決める */
(function () {
  var root = document.documentElement;
  var mqLight = window.matchMedia('(prefers-color-scheme: light)');
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var look = (window.api && window.api.look) || { theme: 'auto', animations: true };
  var pref = look.theme || 'auto';
  var motion = look.animations !== false;
  var appearance = look.appearance || null;
  var lite = !!look.lite;

  // プリセット。scheme があるものは、ライト/ダークをその色に固定する
  var PRESETS = {
    default: { name: 'デフォルト', scheme: null, vars: null },
    midnight: { name: 'ミッドナイト', scheme: 'dark', vars: { bg: '#0d1220', deep: '#090d18', raised: '#141b2d', r2: '#1b2338', r3: '#232d45', line: '#263049', ls: '#1c2539', text: '#e8ecf6', muted: '#a4aec4', accent: '#6c8cff', accent2: '#8a6cff' } },
    forest: { name: 'フォレスト', scheme: 'dark', vars: { bg: '#0f1613', deep: '#0b110e', raised: '#15201b', r2: '#1b2922', r3: '#22332a', line: '#24352c', ls: '#1b2922', text: '#e9f3ee', muted: '#a3b6ac', accent: '#2fd38a', accent2: '#17c07f' } },
    inferno: { name: 'インフェルノ', scheme: 'dark', vars: { bg: '#170f0f', deep: '#110b0b', raised: '#201414', r2: '#2a1a1a', r3: '#352121', line: '#3a2424', ls: '#2a1a1a', text: '#f5eceb', muted: '#c4a9a5', accent: '#ff6b4a', accent2: '#ffb648' } },
    aether: { name: 'エーテル', scheme: 'dark', vars: { bg: '#130f1d', deep: '#0e0b16', raised: '#1b1529', r2: '#241c36', r3: '#2d2443', line: '#322848', ls: '#241c36', text: '#efeaf8', muted: '#b3a9c9', accent: '#a78bfa', accent2: '#f472b6' } },
    sakura: { name: 'サクラ', scheme: 'light', vars: { bg: '#fbf3f6', deep: '#f6e9ef', raised: '#ffffff', r2: '#f8ecf2', r3: '#f0dce6', line: '#ecd3df', ls: '#f3e2ea', text: '#3a2430', muted: '#7a5a69', accent: '#e8508a', accent2: '#f08fb4' } },
    snow: { name: 'スノー', scheme: 'light', vars: { bg: '#f4f7fb', deep: '#eaf0f7', raised: '#ffffff', r2: '#eef3f9', r3: '#dfe7f1', line: '#d5dfeb', ls: '#e3eaf3', text: '#16202e', muted: '#4c5a6e', accent: '#2a7de1', accent2: '#16b5d8' } },
    pixel: { name: 'ピクセル', scheme: 'dark', vars: { bg: '#1c1c1c', deep: '#141414', raised: '#262626', r2: '#303030', r3: '#3a3a3a', line: '#4a4a4a', ls: '#333333', text: '#f0f0f0', muted: '#b4b4b4', accent: '#5fbf3a', accent2: '#8bd450' }, radius: 0, font: 'mono' },
    glass: { name: 'ガラス', scheme: 'dark', vars: { bg: '#0b1020', deep: '#080c18', raised: '#1a2236', r2: '#222b42', r3: '#2b354f', line: '#34405c', ls: '#242d45', text: '#eef2fb', muted: '#aab5cc', accent: '#4cc9f0', accent2: '#a78bfa' }, glass: 55, blur: 18, wallpaper: 'aurora' },
  };
  var FONTS = {
    system: '"Inter", "Segoe UI Variable", "Segoe UI", "Yu Gothic UI", "Meiryo", system-ui, sans-serif',
    yugothic: '"Yu Gothic UI", "Yu Gothic", "Segoe UI", sans-serif',
    meiryo: '"Meiryo UI", "Meiryo", "Segoe UI", sans-serif',
    bizud: '"BIZ UDPGothic", "BIZ UDゴシック", "Yu Gothic UI", sans-serif',
    mono: '"Cascadia Mono", "Consolas", "MS Gothic", "Yu Gothic UI", monospace',
    rounded: '"M PLUS Rounded 1c", "Kosugi Maru", "Yu Gothic UI", "Segoe UI", sans-serif',
  };
  var WALLPAPERS = {
    aurora: 'radial-gradient(900px 600px at 12% 8%, color-mix(in srgb, var(--accent) 34%, transparent), transparent 60%), radial-gradient(800px 600px at 88% 92%, color-mix(in srgb, var(--accent-2) 30%, transparent), transparent 60%), var(--bg)',
    sunset: 'radial-gradient(1000px 700px at 80% 0%, rgba(255,120,80,.35), transparent 60%), radial-gradient(900px 700px at 0% 100%, rgba(255,60,140,.28), transparent 60%), var(--bg)',
    grid: 'linear-gradient(color-mix(in srgb, var(--text) 6%, transparent) 1px, transparent 1px) 0 0/28px 28px, linear-gradient(90deg, color-mix(in srgb, var(--text) 6%, transparent) 1px, transparent 1px) 0 0/28px 28px, var(--bg)',
    dots: 'radial-gradient(color-mix(in srgb, var(--text) 12%, transparent) 1.2px, transparent 1.4px) 0 0/20px 20px, var(--bg)',
  };

  var styleEl = null;
  function css() {
    if (!styleEl) { styleEl = document.createElement('style'); styleEl.id = 'mcsm-look'; (document.head || root).appendChild(styleEl); }
    return styleEl;
  }
  function presetOf(a) { return PRESETS[(a && a.preset) || 'default'] || PRESETS.default; }
  function forcedScheme() { var p = presetOf(appearance); return p.scheme; }
  function resolve(p) {
    var f = forcedScheme();
    if (f && (!appearance || !appearance.customOn || !appearance.custom || !appearance.custom.bg)) return f;
    if (appearance && appearance.customOn && appearance.custom && appearance.custom.bg) return isLight(appearance.custom.bg) ? 'light' : 'dark';
    return p === 'light' || p === 'dark' ? p : (mqLight.matches ? 'light' : 'dark');
  }
  function isLight(hex) {
    var n = parseInt(String(hex).slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (r * 299 + g * 587 + b * 114) / 1000 > 150;
  }
  function mix(a, b, pct) { return 'color-mix(in srgb, ' + a + ' ' + (100 - pct) + '%, ' + b + ')'; }

  // 選んだ見た目を CSS の変数にして入れる
  function applyAppearance() {
    var p = presetOf(appearance);
    var custom = appearance && appearance.customOn ? (appearance.custom || {}) : {};
    var v = p.vars ? Object.assign({}, p.vars) : {};
    if (custom.accent) v.accent = custom.accent;
    if (custom.bg) { v.bg = custom.bg; v.deep = mix(custom.bg, '#000', 22); }
    if (custom.panel) {
      var t = custom.text || v.text || (isLight(custom.panel) ? '#182030' : '#eceef1');
      v.raised = custom.panel; v.r2 = mix(custom.panel, t, 6); v.r3 = mix(custom.panel, t, 11); v.line = mix(custom.panel, t, 15); v.ls = mix(custom.panel, t, 9);
    }
    if (custom.text) { v.text = custom.text; v.muted = mix(custom.text, v.bg || 'var(--bg)', 32); }
    var out = [];
    var decl = [];
    var map = { bg: '--bg', deep: '--bg-deep', raised: '--raised', r2: '--raised-2', r3: '--raised-3', line: '--line', ls: '--line-soft', text: '--text', muted: '--muted', accent: '--accent', accent2: '--accent-2' };
    for (var k in map) if (v[k]) decl.push(map[k] + ':' + v[k] + ' !important');
    if (v.accent) decl.push('--accent-soft:color-mix(in srgb, ' + v.accent + ' 15%, transparent) !important', '--link:' + mix(v.accent, '#fff', 25) + ' !important');
    if (v.muted) decl.push('--faint:' + mix(v.muted, v.bg || '#000', 25) + ' !important');
    var font = custom.font || p.font;
    if (font && FONTS[font]) decl.push('font-family:' + FONTS[font] + ' !important');
    var radius = custom.radius != null && appearance && appearance.customOn ? custom.radius : p.radius;
    if (radius != null) decl.push('--radius:' + radius + 'px !important');
    if (decl.length) out.push(':root{' + decl.join(';') + '}');
    if (v.raised) out.push('#sidebar{background:var(--bg-deep) !important}');
    if (custom.fontSize && custom.fontSize !== 14) out.push('html,body{font-size:' + custom.fontSize + 'px !important}');
    if (radius != null) {
      var r = Number(radius);
      out.push('.card,.modal,.stat,.srv-card,.server-card,.banner,.wc-box,#ctx-menu,.toast{border-radius:' + r + 'px !important}');
      out.push('.btn,input,select,textarea,.chip,.item,.seg,.seg-btn,.ps-btn,.page-switch,.tag,.badge,.mslot{border-radius:' + Math.round(r * 0.6) + 'px !important}');
    }
    // ガラス調と背景
    var glass = custom.glass != null && appearance && appearance.customOn ? custom.glass : (p.glass || 0);
    var blur = custom.blur != null && appearance && appearance.customOn ? custom.blur : (p.blur || 16);
    var wp = (appearance && appearance.customOn && custom.wallpaper) ? custom.wallpaper : (p.wallpaper || 'none');
    if (wp !== 'none' && WALLPAPERS[wp]) out.push('html,body{background:' + WALLPAPERS[wp] + ' !important;background-attachment:fixed !important}#main{background:transparent !important}');
    if (glass > 0 && !lite) {
      var a = Math.max(12, 100 - glass);
      out.push('#sidebar{background:color-mix(in srgb, var(--bg-deep) ' + a + '%, transparent) !important;backdrop-filter:blur(' + blur + 'px) saturate(1.4)}');
      out.push('.card,.stat,.modal,.banner,#ctx-menu,.wc-box,.toast,.srv-card,.server-card{background:color-mix(in srgb, var(--raised) ' + a + '%, transparent) !important;backdrop-filter:blur(' + blur + 'px) saturate(1.4)}');
      out.push('.overlay{backdrop-filter:blur(' + Math.round(blur / 2) + 'px)}');
      if (wp === 'none') out.push('html,body{background:' + WALLPAPERS.aurora + ' !important;background-attachment:fixed !important}#main{background:transparent !important}');
    }
    if (appearance && appearance.customOn && custom.speed === 'fast') out.push('*:not(.spinner):not(.spinner *),*::before,*::after{transition-duration:.08s !important;animation-duration:.18s !important}');
    // 軽量化モード: 動き・ぼかし・影を止める
    if (lite) out.push('*,*::before,*::after{backdrop-filter:none !important;-webkit-backdrop-filter:none !important;box-shadow:none !important;text-shadow:none !important;filter:none !important}');
    css().textContent = out.join('\n');
    root.dataset.preset = (appearance && appearance.preset) || 'default';
    root.dataset.lite = lite ? 'on' : 'off';
  }

  function applyTheme(p, animate) {
    pref = p || 'auto';
    var next = resolve(pref);
    if (animate && root.dataset.theme !== next && root.dataset.motion !== 'off') {
      root.classList.add('theme-anim');
      clearTimeout(applyTheme.t);
      applyTheme.t = setTimeout(function () { root.classList.remove('theme-anim'); }, 450);
    }
    root.dataset.theme = next;
    root.dataset.themePref = pref;
  }
  function speedOff() { return appearance && appearance.customOn && appearance.custom && appearance.custom.speed === 'off'; }
  function applyMotion(on) { motion = on !== false; root.dataset.motion = motion && !lite && !speedOff() && !mqReduce.matches ? 'on' : 'off'; }
  applyTheme(pref);
  applyMotion(motion);
  applyAppearance();
  mqLight.addEventListener('change', function () { if (pref === 'auto') applyTheme('auto', true); });
  mqReduce.addEventListener('change', function () { applyMotion(motion); });
  window.mcsmLook = {
    PRESETS: PRESETS,
    setTheme: function (p) { applyTheme(p, true); },
    setMotion: applyMotion,
    setAppearance: function (a) { appearance = a; applyAppearance(); applyTheme(pref, true); applyMotion(motion); },
    setLite: function (on) { lite = !!on; applyAppearance(); applyMotion(motion); },
    get appearance() { return appearance; },
    get lite() { return lite; },
    get forced() { return forcedScheme(); },
    get theme() { return pref; },
    get resolved() { return resolve(pref); },
    get motion() { return root.dataset.motion === 'on'; },
  };
})();
