/* global api, svgIcon, TYPE_INFO, PROP_GROUPS, PROP_META, BEDROCK_META */
const PROXY_ID = 'proxy';
const STATUS_LABEL = { stopped: '停止中', starting: '起動中…', running: '稼働中', stopping: '停止処理中…' };
const MOD_TYPES = ['fabric', 'forge', 'neoforge'];
/** ハブの転送に対応していない種類(単体だけ) */
const SOLO_TYPES = ['vanilla', 'spigot', 'bedrock'];
const PLUGIN_TYPES = ['paper', 'spigot', 'velocity'];

const ui = {
  data: null,
  info: { totalMemMB: 16384, addresses: [], version: '' },
  view: 'grid', // grid | server | settings
  page: null, // hub | standalone (左上で切り替えるページ)
  selected: null,
  tab: 'console',
  logs: new Map(),
  task: null,
  firewall: null,
  addonView: 'installed',
  addonSource: 'modrinth',
};

// ===================== 小さな道具 =====================

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const $ = (sel) => document.querySelector(sel);
const ic = (name, size, cls) => svgIcon(name, size, cls);
const cleanError = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const gb = (mb) => (mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1) + ' GB';
const fmtNum = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n || 0));
const typeInfo = (t) => TYPE_INFO[t] || { label: t, icon: 'server', color: '#94a3b8' };
const nameOf = (e) => (e.id === PROXY_ID ? 'プロキシ' : e.displayName || e.name);

/** 種類の公式アイコン(なければ線のアイコン) */
function typeLogo(type, size) {
  const t = typeInfo(type);
  if (!t.logo) return ic(t.icon, size);
  return h('img', { class: `type-logo ${/\.png$/.test(t.logo) ? 'pixel' : ''}`, src: t.logo, alt: '', style: `width:${size}px;height:${size}px`, draggable: 'false' });
}

function typeBadge(type) {
  const t = typeInfo(type);
  return h('span', { class: 'badge type', style: `--c:${t.color}` }, typeLogo(type, 12), t.label);
}

/** サーバーのアイコン (画像があれば画像、なければ種類のアイコン) */
function serverAvatar(e, size = 40) {
  const t = typeInfo(e.type);
  const box = h('div', { class: 'avatar', style: `--c:${t.color};width:${size}px;height:${size}px` });
  if (e.icon) box.append(h('img', { src: e.icon, alt: '' }));
  else box.append(typeLogo(e.type, Math.round(size * 0.6)));
  return box;
}

function allEntries() {
  if (!ui.data) return [];
  return [ui.data.proxy, ...ui.data.servers].filter(Boolean);
}
const findEntry = (id) => allEntries().find((e) => e.id === id);
const sortedServers = () => [...ui.data.servers].sort((a, b) => (b.isHub ? 1 : 0) - (a.isHub ? 1 : 0) || (a.standalone ? 1 : 0) - (b.standalone ? 1 : 0) || a.name.localeCompare(b.name));
const hasNetwork = () => !!(ui.data.proxy && ui.data.servers.some((s) => s.isHub));
// 最初の起動で、まだどちらのモードで使うか決めていない
const needsModeChoice = () => !ui.page && !(ui.data.settings && ui.data.settings.defaultMode) && !ui.data.proxy && ui.data.servers.length === 0;
const networkReady = () => !needsModeChoice();
const proxyStatus = () => (ui.data.proxy ? ui.data.proxy.status : null);
/** 今のページ ('hub' / 'standalone') */
function curPage() {
  if (!ui.page) ui.page = (ui.data.settings && ui.data.settings.defaultMode) || (hasNetwork() || !ui.data.servers.length ? 'hub' : 'standalone');
  return ui.page;
}
const pageOf = (e) => (e.id === PROXY_ID || !e.standalone ? 'hub' : 'standalone');
const pageServers = (page = curPage()) => sortedServers().filter((s) => pageOf(s) === page);
function switchPage(page) {
  ui.page = page;
  if (ui.view === 'server') { const e = findEntry(ui.selected); if (!e || pageOf(e) !== page) ui.view = 'grid'; }
  if (ui.view === 'welcome') ui.view = 'grid';
  renderSidebar();
  renderMain();
}

function requiredJava(mc) {
  const [a, b = 0, c = 0] = String(mc).split('.').map((n) => parseInt(n, 10) || 0);
  if (a >= 26) return 25;
  if (b > 20 || (b === 20 && c >= 5)) return 21;
  if (b >= 17) return 17;
  if (b >= 12) return 11;
  return 8;
}

function versionGroup(v) {
  const [a, b] = v.split('.');
  return a === '1' ? `1.${b}` : `${a}.x`;
}

function addressesFor(port) {
  return [`localhost:${port}`, ...ui.info.addresses.map((a) => `${a}:${port}`)];
}

/** 統合版は、アドレスとポートを別の欄に入れる */
function bedrockAddrs() {
  return addressesFor(0).map((a) => [h('code', {}, a.replace(/:0$/, '')), ' ']);
}

function switchEl(on, onchange, disabled) {
  const input = h('input', { type: 'checkbox', checked: on, disabled });
  input.addEventListener('change', () => onchange(input.checked));
  return h('label', { class: 'switch' }, input, h('span', {}));
}

// ===================== 部品: メモリスライダー =====================

function memorySlider({ value, min = 512, max, step = 256 }) {
  max = Math.max(min + step, Math.floor((max || ui.info.totalMemMB) / step) * step);
  const total = ui.info.totalMemMB;
  const range = h('input', { type: 'range', min, max, step });
  const num = h('input', { type: 'number', min, max });
  const note = h('div', { class: 'mem-note' });
  let current = Math.min(Math.max(Number(value) || min, min), max);

  const paint = () => {
    const pct = ((current - min) / (max - min)) * 100;
    const ratio = current / total;
    const fill = ratio > 0.75 ? 'var(--danger)' : ratio > 0.5 ? 'var(--warn)' : 'var(--accent)';
    range.style.setProperty('--p', pct + '%');
    range.style.setProperty('--fill', fill);
    range.value = current;
    if (document.activeElement !== num) num.value = current;
    note.className = 'mem-note' + (ratio > 0.75 ? ' danger' : ratio > 0.5 ? ' warn' : '');
    note.textContent =
      ratio > 0.75
        ? `PCのメモリ(${gb(total)})の75%を超えています。PCが重くなる可能性があります`
        : ratio > 0.5
        ? `PCのメモリ(${gb(total)})の半分以上です。他のサーバーやゲームと同時に使うときは注意`
        : `約 ${gb(current)} を割り当てます`;
  };
  range.addEventListener('input', () => { current = Number(range.value); paint(); });
  num.addEventListener('input', () => { const v = Number(num.value); if (v >= min && v <= max) { current = v; paint(); } });
  num.addEventListener('blur', () => { current = Math.min(Math.max(Number(num.value) || min, min), max); num.value = current; paint(); });
  paint();

  const el = h('div', { class: 'mem' },
    h('div', { class: 'mem-row' }, range, h('div', { class: 'mem-box' }, num, h('span', {}, 'MB'))),
    h('div', { class: 'mem-scale' }, h('span', {}, `${min} MB`), h('span', {}, gb(max))),
    note);
  return { el, get value() { return current; } };
}

// ===================== 部品: バージョン選択 =====================

let openPicker = null;
document.addEventListener('mousedown', (ev) => {
  if (openPicker && !openPicker.contains(ev.target)) { openPicker.classList.remove('open'); openPicker = null; }
});

function versionPicker({ type, onChange } = {}) {
  let versions = [];
  let selected = null;
  let filterGroup = 'all';
  let curType = type;
  let kb = -1;
  const vMain = h('div', { class: 'v-main' }, '読み込み中…');
  const vSub = h('div', { class: 'v-sub' });
  const trigger = h('button', { class: 'vp-trigger', type: 'button', disabled: true }, h('div', {}, vMain, vSub), h('span', { class: 'chev' }, ic('chevron', 16)));
  const search = h('input', { type: 'text', placeholder: 'バージョンを検索 (例: 1.21)' });
  const chips = h('div', { class: 'vp-chips' });
  const list = h('div', { class: 'vp-list' });
  const pop = h('div', { class: 'vp-pop' }, h('div', { class: 'vp-search' }, ic('search', 15), search), chips, list);
  const root = h('div', { class: 'vp' }, trigger, pop);

  const filtered = () => {
    const q = search.value.trim();
    return versions.filter((v) => (filterGroup === 'all' || versionGroup(v) === filterGroup) && (!q || v.includes(q)));
  };
  const setSelected = (v) => {
    selected = v;
    vMain.textContent = v;
    vSub.replaceChildren(...[v === versions[0] ? h('span', { class: 'badge green' }, '最新') : null, curType === 'bedrock' ? null : h('span', {}, `Java ${requiredJava(v)}`)].filter(Boolean));
    if (onChange) onChange(v);
  };
  const renderChips = () => {
    const groups = [...new Set(versions.map(versionGroup))].slice(0, 9);
    chips.replaceChildren(...['all', ...groups].map((g) =>
      h('span', { class: `chip ${filterGroup === g ? 'on' : ''}`, onclick: () => { filterGroup = g; kb = -1; renderChips(); renderList(); } }, g === 'all' ? 'すべて' : g)));
  };
  const renderList = () => {
    const items = filtered();
    if (!items.length) return list.replaceChildren(h('div', { class: 'vp-empty' }, '見つかりませんでした'));
    const out = [];
    let lastGroup = null;
    items.forEach((v, i) => {
      const g = versionGroup(v);
      if (g !== lastGroup) { out.push(h('div', { class: 'vp-group' }, g)); lastGroup = g; }
      out.push(h('div', { class: `vp-item ${v === selected ? 'sel' : ''} ${i === kb ? 'kb' : ''}`, onclick: () => { setSelected(v); close(); } },
        h('span', { class: 'check' }, v === selected ? ic('check', 14) : null),
        h('span', { class: 'num' }, v),
        v === versions[0] ? h('span', { class: 'badge green' }, '最新') : null,
        curType === 'bedrock' ? null : h('span', { class: 'java' }, `Java ${requiredJava(v)}`)));
    });
    list.replaceChildren(...out);
    const k = list.querySelector('.kb');
    if (k) k.scrollIntoView({ block: 'nearest' });
  };
  const open = () => {
    if (openPicker && openPicker !== root) openPicker.classList.remove('open');
    root.classList.add('open');
    openPicker = root;
    search.value = '';
    kb = -1;
    renderChips();
    renderList();
    const s = list.querySelector('.sel');
    if (s) s.scrollIntoView({ block: 'center' });
    setTimeout(() => search.focus(), 0);
  };
  const close = () => { root.classList.remove('open'); if (openPicker === root) openPicker = null; };
  trigger.addEventListener('click', () => (root.classList.contains('open') ? close() : open()));
  search.addEventListener('input', () => { kb = 0; renderList(); });
  search.addEventListener('keydown', (ev) => {
    const items = filtered();
    if (ev.key === 'ArrowDown') { kb = Math.min(kb + 1, items.length - 1); renderList(); ev.preventDefault(); }
    else if (ev.key === 'ArrowUp') { kb = Math.max(kb - 1, 0); renderList(); ev.preventDefault(); }
    else if (ev.key === 'Enter') { const v = items[Math.max(kb, 0)]; if (v) { setSelected(v); close(); } ev.preventDefault(); }
    else if (ev.key === 'Escape') { close(); ev.stopPropagation(); }
  });
  const load = async (t) => {
    curType = t;
    trigger.disabled = true;
    vMain.textContent = '読み込み中…';
    vSub.replaceChildren(h('span', { class: 'spinner sm' }), 'バージョン一覧を取得しています');
    selected = null;
    if (onChange) onChange(null);
    try {
      versions = await api.versions(t);
      if (!versions.length) throw new Error('一覧が空でした');
      filterGroup = 'all';
      trigger.disabled = false;
      setSelected(versions[0]);
    } catch (e) {
      vMain.textContent = '取得に失敗しました';
      vSub.replaceChildren(cleanError(e));
    }
  };
  if (type) load(type);
  return { el: root, load, get value() { return selected; } };
}

// ===================== 部品: 種類カード =====================

const TYPE_DEFS = [
  { id: 'paper', desc: 'プラグイン用の定番。軽くて安定', group: 'plugin' },
  { id: 'spigot', desc: 'プラグイン用。BuildToolsで自動ビルド(5〜15分)。単体のみ', group: 'plugin' },
  { id: 'vanilla', desc: 'MODもプラグインもない公式サーバー。単体のみ', group: 'plain' },
  { id: 'bedrock', desc: 'スマホ・Switch・Xboxなどの統合版だけで遊ぶ公式サーバー。単体のみ', group: 'plain' },
  { id: 'fabric', desc: '軽量なMODサーバー', group: 'mod' },
  { id: 'forge', desc: '定番のMODサーバー。1.20.1などの大型MODパック向け', group: 'mod' },
  { id: 'neoforge', desc: '新しいMODサーバー。1.21以降のMODの主流', group: 'mod' },
];

function typeCards(initial, onChange) {
  let value = initial;
  const el = h('div', { class: 'types' });
  const render = () => el.replaceChildren(...TYPE_DEFS.map((d) => {
    const t = typeInfo(d.id);
    return h('div', { class: `type-card ${value === d.id ? 'on' : ''}`, style: `--c:${t.color}`, onclick: () => { if (value !== d.id) { value = d.id; render(); onChange(d.id); } } },
      h('div', { class: 't-ico' }, typeLogo(d.id, 24)),
      h('div', {}, h('div', { class: 't-name' }, t.label), h('div', { class: 't-desc' }, d.desc)));
  }));
  render();
  return { el, get value() { return value; } };
}

// ===================== データ更新 =====================

async function refresh(full = false) {
  ui.data = await api.state();
  if (ui.data.proxy && !(ui.firewall && ui.firewall.supported)) await checkFirewall();
  if (ui.view === 'server' && !findEntry(ui.selected)) { ui.view = 'grid'; full = true; }
  renderSidebar();
  if (full) renderMain();
  else softRender();
}

async function loadLogs(id) {
  if (ui.logs.has(id)) return;
  ui.logs.set(id, await api.logs(id));
}

// ===================== サイドバー =====================

function navItem({ icon, label, active, onclick, kbd }) {
  return h('div', { class: `item nav ${active ? 'active' : ''}`, onclick }, h('div', { class: 'ico' }, ic(icon, 18)), h('div', { class: 'name' }, label),
    kbd ? h('span', { class: 'kbd no-tr' }, kbd) : null);
}

function sidebarItem(e) {
  const meta = e.id === PROXY_ID ? `入口 · ポート ${e.port}` : `${typeInfo(e.type).label} ${e.mcVersion}`;
  return h('div', { class: `item ${ui.view === 'server' && ui.selected === e.id ? 'active' : ''}`, onclick: () => select(e.id), oncontextmenu: (ev) => serverMenu(ev, e) },
    h('div', { class: 'ico-wrap' }, serverAvatar(e, 34), h('span', { class: `dot ${e.status} ${failedOf(e) ? 'failed' : ''}` })),
    h('div', { class: 'name' }, nameOf(e), h('div', { class: 'sub' }, meta)),
    e.isHub ? h('span', { class: 'badge hub' }, 'HUB') : e.standalone ? h('span', { class: 'badge direct' }, '直接') : null);
}

function renderSidebar() {
  const d = ui.data;
  const choosing = needsModeChoice();
  const page = choosing ? null : curPage();
  // ページ切り替え (ハブ / 単体)
  const count = (pg) => d.servers.filter((s) => pageOf(s) === pg).length + (pg === 'hub' && d.proxy ? 1 : 0);
  $('#page-switch').replaceChildren(...(choosing ? [] : [h('div', { class: 'page-switch' },
    [['hub', 'network', 'ハブ'], ['standalone', 'plug', '単体']].map(([pg, icon, label]) =>
      h('button', { class: `ps-btn ${page === pg ? 'on' : ''}`, title: pg === 'hub' ? 'ハブネットワークのページ' : '単体サーバーのページ', onclick: () => switchPage(pg) },
        ic(icon, 14), label, h('span', { class: 'ps-count' }, String(count(pg))))))]));
  $('#nav').replaceChildren(
    navItem({ icon: 'home', label: 'ホーム (サーバー一覧)', active: ui.view === 'grid', onclick: goHome }),
    navItem({ icon: 'grid', label: '機能一覧', kbd: 'Ctrl+K', onclick: () => { if (typeof openFeatures === 'function') openFeatures(); } })
  );
  const hubPage = page === 'hub';
  $('#lbl-net').style.display = hubPage ? '' : 'none';
  $('#proxy-item').style.display = hubPage ? '' : 'none';
  $('#lbl-servers').textContent = hubPage || choosing ? 'サーバー' : '単体サーバー';
  $('#proxy-item').replaceChildren(d.proxy ? sidebarItem(d.proxy) : h('div', { class: 'item placeholder' }, '未作成'));
  const servers = choosing ? [] : pageServers(page);
  {
    const { loose, groups } = groupByFolder(servers);
    const item = (e) => makeDraggable(sidebarItem(e), e);
    $('#server-list').replaceChildren(...(servers.length
      ? [...groups.map((g) => dropZone(h('div', { class: 'side-folder' }, folderHeader(g, { small: true }), isCollapsed(g.name) ? null : h('div', { class: 'side-folder-items' }, g.items.map(item))), g.name)),
        dropZone(h('div', { class: 'side-loose' }, loose.map(item)), '')]
      : [h('div', { class: 'item placeholder' }, 'まだありません')]));
  }
  const ready = servers.length > 0 || (hubPage && hasNetwork());
  $('#btn-add').disabled = d.busy;
  $('#btn-start-all').disabled = !ready;
  $('#btn-stop-all').disabled = !ready;
  $('#btn-settings').classList.toggle('active', ui.view === 'settings');
}

async function select(id, tab) {
  ui.view = 'server';
  if (ui.selected !== id) ui.tab = 'console';
  if (tab) ui.tab = tab;
  ui.selected = id;
  const se = findEntry(id);
  if (se) ui.page = pageOf(se);
  ui.addonView = 'installed';
  await loadLogs(id);
  renderSidebar();
  renderMain();
}

// ===================== メイン =====================

/** 画面(ページ・サーバー・タブ)が変わったときだけ、入ってくる動きを付ける。定期更新では動かさない */
let lastViewKey = '';
function markEnter() {
  const main = $('#main');
  const key = [ui.view, ui.view === 'server' ? ui.selected : '', ui.view === 'server' ? ui.tab : '', curPage ? curPage() : ''].join('|');
  if (key === lastViewKey) return;
  const sameServer = lastViewKey.split('|')[1] === key.split('|')[1] && ui.view === 'server';
  lastViewKey = key;
  main.classList.remove('entering', 'entering-tab');
  void main.offsetWidth;
  main.classList.add(sameServer ? 'entering-tab' : 'entering');
  clearTimeout(markEnter.t);
  markEnter.t = setTimeout(() => main.classList.remove('entering', 'entering-tab'), 900);
}

/** タブが横にはみ出すときは、端をうすくして、今のタブが見えるようにする */
function fitTabs() {
  const t = $('.tabs');
  if (!t) return;
  const more = () => {
    t.classList.toggle('more-r', t.scrollLeft + t.clientWidth < t.scrollWidth - 2);
    t.classList.toggle('more-l', t.scrollLeft > 2);
  };
  const a = t.querySelector('.tab.active');
  if (a && (a.offsetLeft + a.offsetWidth > t.scrollLeft + t.clientWidth || a.offsetLeft < t.scrollLeft)) t.scrollLeft = a.offsetLeft - 40;
  more();
  t.addEventListener('scroll', more, { passive: true });
  t.addEventListener('wheel', (ev) => { if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX) && t.scrollWidth > t.clientWidth) { t.scrollLeft += ev.deltaY; ev.preventDefault(); } }, { passive: false });
}

function renderMain() {
  const main = $('#main');
  try { markEnter(); } catch { /* */ }
  if (needsModeChoice()) {
    if (!main.querySelector('.mode-choice')) main.replaceChildren(renderModeChoice());
    return;
  }
  if (ui.view === 'welcome') ui.view = 'grid';
  if (ui.view === 'settings') return main.replaceChildren(renderAppSettings());
  if (ui.view === 'grid') {
    // ハブのページで、まだネットワークがないときは作成画面
    if (curPage() === 'hub' && !hasNetwork()) {
      if (!main.querySelector('.welcome')) main.replaceChildren(renderWelcome());
      return;
    }
    return main.replaceChildren(renderGrid());
  }
  const e = findEntry(ui.selected);
  if (!e) { ui.view = 'grid'; return renderMain(); }
  const tabs = tabsFor(e);
  if (!tabs.some(([t]) => t === ui.tab)) ui.tab = 'console';
  main.replaceChildren(
    h('div', { id: 'srv-head' }, renderHeader(e)),
    h('div', { id: 'srv-banners' }, renderBanners(e)),
    h('div', { class: 'tabs-row' },
      h('div', { class: 'tabs' }, tabs.map(([t, label, icon]) =>
        h('div', { class: `tab ${ui.tab === t ? 'active' : ''}`, onclick: () => { ui.tab = t; renderMain(); } }, ic(icon, 15), label))),
      noticeButton(e)),
    h('div', { id: 'srv-body', class: 'tab-body' }, renderTab(e))
  );
  if (ui.tab === 'console') { const c = $('.console'); if (c) c.scrollTop = c.scrollHeight; }
  fitTabs();
}

/** 入力中の内容を消さないように、ヘッダーや一覧だけ更新する */
function softRender() {
  // 保存していない入力があるときは、画面全体は作り直さない(入力が消えないように)
  const renderMain = () => (unsaved.count() ? null : window.renderMain());
  // 外観の設定をいじっている最中は作り直さない(スライダーやスクロールが戻らないように)
  if (ui.view === 'settings' && ui.quietUntil && Date.now() < ui.quietUntil) return;
  if (needsModeChoice() || ui.view === 'settings') return renderMain();
  if (ui.view === 'grid' && curPage() === 'hub' && !hasNetwork()) return renderMain();
  if (ui.view === 'grid' && !$('#grid')) return renderMain();
  if (ui.view === 'grid') { const g = $('#grid'); if (g) g.replaceWith(renderGridCards()); const s = $('#grid-summary'); if (s) s.replaceWith(gridSummary()); return; }
  const e = findEntry(ui.selected);
  if (!e || !$('#srv-head')) return renderMain();
  $('#srv-head').replaceChildren(renderHeader(e));
  $('#srv-banners').replaceChildren(...renderBanners(e));
  { const b = $('#notice-btn'); if (b) b.replaceWith(noticeButton(e)); }
  const input = $('.console-input input');
  if (input) {
    input.disabled = e.status === 'stopped';
    input.placeholder = consolePlaceholder(e);
    $('.console-input button').disabled = e.status === 'stopped';
  }
}

function tabsFor(e) {
  if (e.id === PROXY_ID) return [['console', 'コンソール', 'terminal'], ['stats', '状況', 'activity'], ['addons', 'プラグイン', 'package'], ['files', 'ファイル', 'folder'], ['settings', '設定', 'settings']];
  if (e.type === 'bedrock') return [['console', 'コンソール', 'terminal'], ['stats', '状況', 'activity'], ['props', 'プロパティ', 'sliders'], ['players', 'プレイヤー', 'users'], ['files', 'ファイル', 'folder'], ['backups', 'バックアップ', 'archive'], ['schedule', 'スケジュール', 'clock'], ['settings', '設定', 'settings']];
  const tabs = [['console', 'コンソール', 'terminal'], ['stats', '状況', 'activity'], ['props', 'プロパティ', 'sliders'], ['players', 'プレイヤー', 'users']];
  if (PLUGIN_TYPES.includes(e.type)) tabs.push(['addons', 'アドオン', 'package']);
  if (['paper', 'spigot'].includes(e.type)) tabs.push(['actions', 'NPC', 'sparkles']);
  if (MOD_TYPES.includes(e.type)) tabs.push(['addons', 'MOD', 'package']);
  tabs.push(['files', 'ファイル', 'folder'], ['backups', 'バックアップ', 'archive'], ['schedule', 'スケジュール', 'clock'], ['settings', '設定', 'settings']);
  return tabs;
}

function renderTab(e) {
  switch (ui.tab) {
    case 'props': return renderProps(e);
    case 'players': return renderPlayers(e);
    case 'addons': return renderAddons(e);
    case 'actions': return e.isHub ? h('div', { class: 'stack' }, hubMenuCard(e), renderActions(e)) : renderActions(e);
    case 'settings': return renderServerSettings(e);
    case 'stats': return h('div', { class: 'stats-wrap' }, typeof renderLagCard === 'function' ? renderLagCard(e) : null, renderStats(e));
    case 'files': return renderFiles(e);
    case 'backups': return renderBackups(e);
    case 'schedule': return renderSchedules(e);
    default: return renderConsole(e);
  }
}

function startStopButtons(e, small) {
  const running = e.status === 'running' || e.status === 'starting';
  const transitioning = e.status === 'starting' || e.status === 'stopping';
  const cls = small ? ' small' : '';
  return [
    running
      ? h('button', { class: 'btn danger-ghost' + cls, disabled: e.status === 'stopping', onclick: (ev) => { ev.stopPropagation(); act(() => api.stop(e.id)); } }, ic('stop', 14), '停止')
      : h('button', { class: 'btn green' + cls, disabled: transitioning || (ui.data.busy && ui.data.busyTarget === e.id) ? true : null, title: ui.data.busy && ui.data.busyTarget === e.id ? '作成・変更の作業中です' : null, onclick: (ev) => { ev.stopPropagation(); act(() => api.start(e.id)); } }, ic('play', 14), '起動'),
  ];
}

function renderHeader(e) {
  const isProxy = e.id === PROXY_ID;
  const running = e.status === 'running' || e.status === 'starting';
  const transitioning = e.status === 'starting' || e.status === 'stopping';
  const meta = isProxy
    ? [h('span', {}, ic('network', 14), `Velocity ${e.version || ''}`), h('span', {}, ic('plug', 14), `ポート ${e.port}`), h('span', {}, ic('memory', 14), gb(e.memory))]
    : [
        h('span', {}, typeLogo(e.type, 14), `${typeInfo(e.type).label} ${e.mcVersion}${e.loaderVersion ? ` · ${e.loaderVersion}` : ''}`),
        h('span', {}, ic('plug', 14), `${e.standalone ? '公開' : '内部'}ポート ${e.port}`),
        ...(e.type === 'bedrock' ? [] : [h('span', {}, ic('memory', 14), gb(e.memory)), h('span', {}, ic('coffee', 14), `Java ${e.java}`)]),
      ];
  return h('div', { class: 'header' },
    h('div', { class: 'head-avatar', title: 'クリックでアイコンを変える', onclick: () => openIconMaker(e) }, serverAvatar(e, 60), h('span', { class: 'edit' }, ic('image', 14))),
    h('div', { class: 'head-text' },
      h('h1', {}, nameOf(e), typeBadge(e.type), e.isHub ? h('span', { class: 'badge hub' }, ic('crown', 12), 'HUB') : null, e.standalone ? h('span', { class: 'badge direct' }, '直接接続') : null),
      h('div', { class: 'meta' }, meta)),
    h('div', { class: 'actions' },
      h('span', { class: `status-pill ${e.status}` }, h('span', { class: `dot ${e.status}` }), STATUS_LABEL[e.status]),
      ...startStopButtons(e),
      h('button', { class: 'btn', disabled: !running || transitioning, onclick: () => act(() => api.restart(e.id)) }, ic('restart', 14), '再起動'),
      h('button', { class: 'btn ghost back-btn', title: 'サーバー一覧に戻る (Esc)', onclick: goHome }, ic('arrowLeft', 15), '一覧に戻る')));
}

/** ポート番号の設定 */
function renderPortCard(e) {
  const isProxy = e.id === PROXY_ID;
  const input = h('input', { type: 'number', min: 1024, max: 65535, value: e.port, style: 'max-width:160px' });
  const warn = h('div', { class: 'hint' });
  const checkShared = () => {
    const p = Number(input.value);
    const others = [ui.data.proxy, ...ui.data.servers].filter((s) => s && s.id !== e.id && s.port === p);
    warn.replaceChildren(...(others.length ? [ic('alert', 13), ` ポート ${p} は「${others.map(nameOf).join('」「')}」も使っています。同時には起動できません(片方ずつなら使えます)。`] : []));
  };
  input.addEventListener('input', checkShared);
  checkShared();
  const desc = isProxy
    ? 'みんなが入るときのポートです。Minecraftの標準は 25565 で、この番号なら「アドレス」だけで入れます。'
    : e.type === 'bedrock'
      ? '統合版から入るときのポートです。標準は 19132 です。'
      : e.standalone
      ? 'このサーバーに直接入るときのポートです。25565 にすると、ポート番号を書かずにアドレスだけで入れます。'
      : 'ハブ(プロキシ)からつなぐための、このPCの中だけのポートです。ふつうは変える必要はありません。';
  return h('div', { class: 'card' },
    h('h3', {}, ic('plug', 16), 'ポート'),
    h('p', { class: 'desc' }, desc),
    h('div', { class: 'row-btns' }, input,
      ...(isProxy || e.standalone ? [h('button', { class: 'btn small', onclick: () => { input.value = e.type === 'bedrock' ? 19132 : 25565; checkShared(); } }, e.type === 'bedrock' ? '19132 にする' : '25565 にする')] : []),
      h('button', { class: 'btn primary', onclick: async () => {
        try {
          const r = await api.setPort(e.id, Number(input.value));
          toast(`ポートを ${input.value} にしました。${e.status !== 'stopped' ? '再起動すると反映されます。' : ''}${r && r.shared && r.shared.length ? '(同じポートのサーバーと同時には起動できません)' : ''}`);
          if (isProxy || e.standalone) await checkFirewall();
          await refresh(true);
        } catch (err) { toast(cleanError(err), true); }
      } }, ic('check', 14), '保存')),
    warn);
}

/** ホーム(サーバー一覧)に戻る */
function goHome() {
  ui.view = 'grid';
  renderSidebar();
  renderMain();
}
// Esc / マウスの「戻る」ボタンでも一覧に戻る(入力中・ダイアログ表示中は除く)
window.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape' || ui.view !== 'server' || $('.overlay') || $('#ctx-menu')) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName)) return;
  goHome();
});
window.addEventListener('mouseup', (ev) => { if (ev.button === 3 && ui.view === 'server' && !$('.overlay')) { ev.preventDefault(); goHome(); } });

// × で消せるお知らせ。消したものは覚えておく (key が "s:" で始まるものはアプリを開き直すまで)
const dismissedBanners = (() => { try { return new Set(JSON.parse(localStorage.getItem('mcsm-dismissed') || '[]')); } catch { return new Set(); } })();
const dismissedSession = new Set();
function isDismissed(key) { return key && (dismissedBanners.has(key) || dismissedSession.has(key)); }
function dismissBanner(key) {
  if (key.startsWith('s:')) dismissedSession.add(key);
  else { dismissedBanners.add(key); try { localStorage.setItem('mcsm-dismissed', JSON.stringify([...dismissedBanners].slice(-200))); } catch { /* */ } }
  refreshNotices();
  const b = $('#notice-btn'); if (b) { b.classList.remove('pulse'); void b.offsetWidth; b.classList.add('pulse'); }
}
let bannerShowAll = false;
function banner(key, cls, ...kids) {
  const gone = isDismissed(key);
  if (gone && !bannerShowAll) return null;
  const el = h('div', { class: `banner slim ${cls || ''} ${gone ? 'dismissed' : ''}` }, ...kids,
    key && !bannerShowAll ? h('button', { class: 'banner-x', title: '閉じる', onclick: () => dismissBanner(key) }, ic('x', 13)) : null,
    key && bannerShowAll && gone ? h('button', { class: 'btn small ghost nb-restore', onclick: () => { dismissedBanners.delete(key); dismissedSession.delete(key); try { localStorage.setItem('mcsm-dismissed', JSON.stringify([...dismissedBanners])); } catch { /* */ } refreshNotices(); } }, ic('eye', 12), '上にも出す') : null);
  el.dataset.key = key || '';
  return el;
}
/** タブの右はしの「お知らせ」: 消したものも含めて全部見られる */
function allBanners(e) { bannerShowAll = true; try { return renderBanners(e); } finally { bannerShowAll = false; } }
function noticeButton(e) {
  const list = allBanners(e);
  const warn = list.filter((b) => !b.classList.contains('info')).length;
  const btn = h('button', { id: 'notice-btn', class: `notice-btn ${warn ? 'warn' : ''}`, title: 'お知らせ', onclick: (ev) => { ev.stopPropagation(); toggleNotices(e); } },
    ic(warn ? 'alert' : 'bell', 15), 'お知らせ', list.length ? h('span', { class: 'nb-count' }, String(list.length)) : null);
  return btn;
}
function toggleNotices(e) {
  const old = $('#notice-pop'); if (old) { old.remove(); return; }
  const list = allBanners(e);
  const pop = h('div', { id: 'notice-pop', onclick: (ev) => ev.stopPropagation() },
    h('div', { class: 'np-head' }, ic('bell', 15), h('b', {}, 'お知らせ'), h('span', { class: 'hint' }, `${list.length}件`)),
    list.length ? h('div', { class: 'np-list' }, ...list) : h('div', { class: 'hint np-empty' }, 'いまお知らせはありません'));
  document.body.append(pop);
  const r = $('#notice-btn').getBoundingClientRect();
  pop.style.top = (r.bottom + 6) + 'px';
  pop.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
}
function refreshNotices() {
  const e = ui.selected && findEntry(ui.selected);
  if (!e) return;
  if ($('#srv-banners')) $('#srv-banners').replaceChildren(...renderBanners(e));
  const b = $('#notice-btn'); if (b) b.replaceWith(noticeButton(e));
  if ($('#notice-pop')) { $('#notice-pop').remove(); toggleNotices(e); }
}
window.addEventListener('click', () => { const p = $('#notice-pop'); if (p) p.remove(); });

function renderBanners(e) {
  const out = [];
  const pb = problemsBanner(e);
  if (pb) out.push(pb);
  const isProxy = e.id === PROXY_ID;
  const fw = ui.firewall;
  if (fw && fw.supported && !fw.open) {
    out.push(banner(`fw:${fw.port}`, '', ic('shield', 15), h('span', { class: 'bn-text' }, `ポート ${fw.port} がファイアウォールで閉じているので、LANの友達が入れません`),
      h('button', { class: 'btn small primary', onclick: () => openFirewall() }, ic('shield', 13), 'LAN接続を許可する')));
  }
  if (ui.data.proxyDirty && proxyStatus() === 'running') {
    out.push(banner('s:proxyDirty', '', ic('info', 15), h('span', { class: 'bn-text' }, 'サーバー一覧が変わりました。プロキシを再起動すると反映されます'),
      h('button', { class: 'btn small', onclick: () => act(() => api.restart(PROXY_ID)) }, ic('restart', 13), 'プロキシを再起動')));
  }
  if (!isProxy && !e.standalone && proxyStatus() === 'stopped') {
    out.push(banner('s:proxyStopped', '', ic('alert', 15), h('span', { class: 'bn-text' }, 'プロキシ(入口)が止まっています。Minecraftから入るには起動してください'),
      h('button', { class: 'btn small green', onclick: () => act(() => api.start(PROXY_ID)) }, ic('play', 13), 'プロキシを起動')));
  }
  if (isProxy) {
    out.push(banner('tip:proxyAddr', 'info', ic('globe', 15), '接続アドレス ', addressesFor(e.port).map((a) => [h('code', {}, a), ' ']), '　ゲーム内で ', h('code', {}, '/server 名前'), ' で移動'));
  } else if (e.type === 'bedrock') {
    out.push(banner(`tip:bedrock:${e.id}`, 'info', ic('phone', 15), '統合版の「サーバー」→「サーバーを追加」で入ります。アドレス ', ...bedrockAddrs(), ' ポート ', h('code', {}, String(e.port))));
  } else if (e.standalone) {
    out.push(banner(`tip:direct:${e.id}`, 'info', ic('plug', 15), '直接つなぐ単体サーバー。接続アドレス ', addressesFor(e.port).map((a) => [h('code', {}, a), ' ']),
      e.publicAddress ? [h('span', {}, ' 外から '), h('code', {}, e.publicAddress)] : null));
    if (e.modpack) out.push(banner(`tip:pack:${e.id}`, 'info', ic('package', 15), `modpack「${e.modpack.name}${e.modpack.version ? ' ' + e.modpack.version : ''}」のサーバーです。入る人も同じmodpackを入れたMinecraftで接続してください。`));
  } else {
    out.push(banner(`tip:server:${e.id}`, 'info', ic('info', 15), 'ゲーム内で ', h('code', {}, `/server ${e.id}`), ' と打つと、このサーバーに移動できます'));
    if (['forge', 'neoforge'].includes(e.type) && ui.data.proxy && ui.data.proxy.entry !== e.id) {
      out.push(banner(`modentry:${e.id}`, '', ic('info', 15), h('span', { class: 'bn-text' }, 'MODを入れたMinecraftはPaperのハブに入れないことがあります。このサーバーに直接入るようにできます'),
        h('button', { class: 'btn small primary', onclick: () => act(() => api.updateServer(PROXY_ID, { entry: e.id }), `最初に入るサーバーを「${nameOf(e)}」にしました。プロキシを再起動すると反映されます`) }, ic('crown', 14), '最初に入るサーバーにする')));
    }
  }
  return out.filter(Boolean);
}

// ===================== サーバー一覧 (グリッド) =====================

function gridSummary() {
  const all = [...(curPage() === 'hub' && ui.data.proxy ? [ui.data.proxy] : []), ...pageServers()];
  const running = all.filter((e) => e.status === 'running').length;
  return h('div', { id: 'grid-summary', class: 'summary' },
    h('div', { class: 'stat' }, h('div', { class: 'n' }, String(all.length)), h('div', { class: 'l' }, 'サーバー')),
    h('div', { class: 'stat' }, h('div', { class: 'n green' }, String(running)), h('div', { class: 'l' }, '稼働中')),
    h('div', { class: 'stat' }, h('div', { class: 'n' }, gb(all.filter((e) => e.status !== 'stopped').reduce((s, e) => s + (e.memory || 0), 0))), h('div', { class: 'l' }, '使用メモリ(割当)')));
}

function serverCard(e) {
  const t = typeInfo(e.type);
  const addr = e.id === PROXY_ID || e.standalone ? `localhost:${e.port}` : `/server ${e.id}`;
  const failed = failedOf(e);
  return h('div', { class: `card server-card ${e.status} ${failed ? 'failed' : ''}`, style: `--c:${t.color}`, onclick: () => select(e.id), oncontextmenu: (ev) => serverMenu(ev, e) },
    h('div', { class: 'sc-top' },
      serverAvatar(e, 52),
      h('div', { class: 'sc-title' },
        h('div', { class: 'sc-name' }, nameOf(e)),
        h('div', { class: 'sc-badges' }, typeBadge(e.type), e.isHub ? h('span', { class: 'badge hub' }, ic('crown', 12), 'HUB') : null, e.standalone ? h('span', { class: 'badge direct' }, '直接') : null))),
    h('div', { class: 'sc-info' },
      h('div', {}, ic('hash', 13), e.id === PROXY_ID ? `Velocity ${e.version || ''}` : `Minecraft ${e.mcVersion}`),
      h('div', {}, ic('plug', 13), addr),
      e.type === 'bedrock' ? null : h('div', {}, ic('memory', 13), gb(e.memory))),
    e.status === 'running' ? liveChips(e) : null,
    h('div', { class: 'sc-foot' },
      failed
        ? h('span', { class: 'status-pill failed', title: '押すと原因と直し方を表示します' }, ic('alert', 13), failed)
        : h('span', { class: `status-pill ${e.status}` }, h('span', { class: `dot ${e.status}` }), STATUS_LABEL[e.status]),
      h('div', { class: 'sc-actions' }, ...startStopButtons(e, true))));
}

/** 起動できなかった・落ちたときの短い印 (なければ null) */
function failedOf(e) {
  if (!e || e.status !== 'stopped' || !e.lastProblems) return null;
  return e.lastProblems.crashed ? '落ちました' : '起動できませんでした';
}

// ---- 動いているサーバーの「稼働時間」と「人数」 ----
ui.livePlayers = {};
function fmtAgo(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  if (m < 1) return 'たった今';
  if (m < 60) return `${m}分`;
  const hr = Math.floor(m / 60);
  return hr < 24 ? `${hr}時間${m % 60 ? `${m % 60}分` : ''}` : `${Math.floor(hr / 24)}日${hr % 24 ? `${hr % 24}時間` : ''}`;
}
function liveChips(e) {
  const n = (ui.livePlayers[e.id] || []).length;
  const up = h('span', { class: 'up', 'data-up': e.id, title: '起動してからの時間' }, ic('clock', 12), e._startedAt ? fmtAgo(Date.now() - e._startedAt) : '-');
  const names = (ui.livePlayers[e.id] || []).join(', ');
  const ppl = h('span', { class: `ppl ${n ? '' : 'zero'}`, 'data-ppl': e.id, title: names || 'まだ誰もいません' }, ic('users', 12), `${n}人`);
  return h('div', { class: 'sc-live' }, up, ppl);
}
/** 画面を作り直さずに、数字だけ書き換える */
function tickLive() {
  if (!ui.data) return;
  for (const el of document.querySelectorAll('[data-up]')) {
    const e = findEntry(el.dataset.up);
    if (e && e._startedAt) el.lastChild.textContent = fmtAgo(Date.now() - e._startedAt);
  }
  for (const el of document.querySelectorAll('[data-ppl]')) {
    const list = ui.livePlayers[el.dataset.ppl] || [];
    el.lastChild.textContent = `${list.length}人`;
    el.classList.toggle('zero', !list.length);
    el.title = list.join(', ') || 'まだ誰もいません';
  }
}
async function loadLivePlayers() {
  try { const s = await api.getStats(); ui.livePlayers = s.players || {}; } catch { /* */ }
  tickLive();
}
let liveTick = 0;
setInterval(() => { liveTick++; if (ui.data && ui.data.settings && ui.data.settings.lite && liveTick % 2) return; tickLive(); }, 30 * 1000);
try { api.on('players', () => loadLivePlayers()); } catch { /* */ }

function renderGridCards() {
  const hub = curPage() === 'hub';
  const { loose, groups } = groupByFolder(pageServers());
  const card = (e) => makeDraggable(serverCard(e), e);
  const cards = [hub ? ui.data.proxy : null, ...loose].filter(Boolean).map(card);
  cards.push(h('div', { class: 'card server-card add', onclick: () => openAddServer() }, ic('plus', 28), h('div', {}, hub ? 'サーバーを追加' : '単体サーバーを追加')));
  cards.push(h('div', { class: 'card server-card add', onclick: () => openModpackImport() }, ic('package', 28), h('div', {}, 'modpackから作る'), h('div', { class: 'hint' }, 'zip / mrpack をここにドロップしてもOK')));
  cards.push(h('div', { class: 'card server-card add', onclick: () => openLauncherImport() }, ic('copy', 28), h('div', {}, 'ランチャーからコピー'), h('div', { class: 'hint' }, 'Modrinth・CurseForge・GDLauncher などのMOD構成')));
  const sections = groups.map((g) => dropZone(h('div', { class: 'folder-sec' }, folderHeader(g),
    isCollapsed(g.name) ? null : h('div', { class: 'grid' }, g.items.map(card))), g.name));
  return h('div', { id: 'grid', class: 'grid-wrap' }, ...sections, dropZone(h('div', { class: 'grid loose' }, cards), ''),
    groups.length ? null : h('p', { class: 'hint folder-tip' }, ic('folder', 13), ' 右クリック →「フォルダに入れる」で、サーバーをフォルダにまとめられます。'));
}

function renderGrid() {
  return h('div', { class: 'page' },
    h('div', { class: 'page-head' },
      h('div', {}, h('h1', {}, curPage() === 'hub' ? 'ハブネットワーク' : '単体サーバー'),
        h('p', { class: 'hint' }, curPage() === 'hub'
          ? 'プロキシ(入口)からハブに入り、/server 名前 で移動します。カードを右クリックすると単体に移動できます'
          : 'ハブを通さず、それぞれ直接入るサーバーです。カードを右クリックするとハブに移動できます')),
      h('div', { class: 'actions' },
        h('button', { class: 'btn green', onclick: () => act(() => api.startAll(curPage())) }, ic('play', 14), 'すべて起動'),
        h('button', { class: 'btn danger-ghost', onclick: () => act(() => api.stopAll(curPage())) }, ic('stop', 14), 'すべて停止'),
        h('button', { class: 'btn', onclick: () => openModpackImport() }, ic('package', 14), 'modpackを読み込む'),
        h('button', { class: 'btn', onclick: () => openLauncherImport() }, ic('copy', 14), 'ランチャーからコピー'),
        h('button', { class: 'btn', onclick: () => openImportFolder() }, ic('download', 14), '今あるサーバーを取り込む'),
        h('button', { class: 'btn primary', onclick: () => openAddServer() }, ic('plus', 14), 'サーバーを追加'))),
    gridSummary(),
    renderGridCards());
}

// ===================== コンソール =====================

function logLine(text) {
  let cls = '';
  if (text.startsWith('[manager]')) cls = 'l-mgr';
  else if (text.startsWith('> ')) cls = 'l-cmd';
  else if (/\b(ERROR|SEVERE|FATAL)\b|Exception/.test(text)) cls = 'l-error';
  else if (/\bWARN(ING)?\b/.test(text)) cls = 'l-warn';
  return h('div', { class: cls }, text);
}

function consolePlaceholder(e) {
  if (e.status === 'stopped') return 'サーバーを起動するとコマンドを送れます';
  return e.id === PROXY_ID ? 'コマンド (例: glist)' : 'コマンド (例: say こんにちは / op プレイヤー名)';
}

const cmdHistory = [];
function renderConsole(e) {
  const lines = ui.logs.get(e.id) || [];
  const log = h('div', { class: 'console' }, lines.length ? lines.map(logLine) : h('div', { class: 'l-mgr' }, 'まだログはありません。「起動」を押すとここに表示されます。'));
  const input = h('input', { type: 'text', placeholder: consolePlaceholder(e), disabled: e.status === 'stopped' });
  let hIdx = -1;
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowUp' && cmdHistory.length) { hIdx = Math.min(hIdx + 1, cmdHistory.length - 1); input.value = cmdHistory[hIdx]; ev.preventDefault(); }
    if (ev.key === 'ArrowDown') { hIdx = Math.max(hIdx - 1, -1); input.value = hIdx >= 0 ? cmdHistory[hIdx] : ''; ev.preventDefault(); }
  });
  const form = h('form', {
    class: 'console-input',
    onsubmit: async (ev) => {
      ev.preventDefault();
      const cmd = input.value.trim();
      if (!cmd) return;
      cmdHistory.unshift(cmd);
      hIdx = -1;
      input.value = '';
      try { await api.command(e.id, cmd); } catch (err) { toast(cleanError(err), true); }
      input.focus();
    },
  }, h('span', { class: 'prompt' }, ic('terminal', 15)), input, h('button', { class: 'btn small primary', type: 'submit', disabled: e.status === 'stopped' }, '送信'));
  return h('div', { class: 'console-wrap' }, log, form);
}

function appendLogs(id, lines) {
  const arr = ui.logs.get(id);
  if (!arr) return;
  arr.push(...lines);
  if (arr.length > 2000) arr.splice(0, arr.length - 2000);
  if (ui.view !== 'server' || id !== ui.selected || ui.tab !== 'console') return;
  const c = $('.console');
  if (!c) return;
  const atBottom = c.scrollHeight - c.scrollTop - c.clientHeight < 40;
  if (c.childElementCount === 1 && c.firstChild.textContent.startsWith('まだログ')) c.replaceChildren();
  c.append(...lines.map(logLine));
  while (c.childElementCount > 2000) c.firstChild.remove();
  if (atBottom) c.scrollTop = c.scrollHeight;
}

// ===================== プロパティ =====================

function loadingBox(text = '読み込み中…') {
  return h('div', { class: 'loading' }, h('span', { class: 'spinner' }), text);
}

function renderProps(e) {
  const box = h('div', { class: 'props' }, loadingBox());
  (async () => {
    let data;
    try { data = await api.getProperties(e.id); } catch (err) { box.replaceChildren(h('div', { class: 'empty' }, cleanError(err))); return; }
    // 書かれていない項目・「null」になっている項目は、Minecraftの既定値で表示する
    const written = new Map(data.entries.filter(([, v]) => v !== 'null' && v !== 'undefined'));
    const defaulted = new Set();
    if (e.type !== 'bedrock') for (const [k, v] of Object.entries(PROP_DEFAULTS)) if (!written.has(k)) { written.set(k, v); defaulted.add(k); }
    data.entries = [...written.entries()];
    const original = Object.fromEntries(data.entries.map(([k, v]) => [k, defaulted.has(k) ? null : v]));
    const changes = {};
    const saveBar = h('div', { class: 'save-bar hidden' });
    const updateBar = () => {
      const n = Object.keys(changes).length;
      saveBar.classList.toggle('hidden', n === 0);
      saveBar.replaceChildren(
        h('span', {}, ic('info', 15), `${n}件の変更があります。`, e.status !== 'stopped' ? '保存後、再起動すると反映されます。' : ''),
        h('button', { class: 'btn ghost small', onclick: () => renderMain() }, '元に戻す'),
        h('button', { class: 'btn primary small', onclick: async () => {
          try {
            await api.setProperties(e.id, { ...changes });
            toast('保存しました' + (e.status !== 'stopped' ? '(再起動で反映されます)' : ''));
            await refresh();
            renderMain();
          } catch (err) { toast(cleanError(err), true); }
        } }, ic('check', 14), '保存'));
    };
    const set = (k, v) => { if (String(v) === (original[k] ?? (defaulted.has(k) ? PROP_DEFAULTS[k] : null))) delete changes[k]; else changes[k] = String(v); updateBar(); };

    const field = (k, v) => {
      const m = (e.type === 'bedrock' && BEDROCK_META[k]) || PROP_META[k] || { g: 'other', label: k, type: /^(true|false)$/.test(v) ? 'bool' : /^-?\d+$/.test(v) ? 'number' : 'text' };
      const locked = data.locked.includes(k);
      let control;
      if (m.type === 'bool') control = switchEl(v === 'true', (on) => set(k, on ? 'true' : 'false'), locked);
      else if (m.type === 'select') {
        const opts = m.options.some((o) => o.value === v) ? m.options : [{ value: v, label: v }, ...m.options];
        control = h('select', { class: 'select', disabled: locked, onchange: (ev) => set(k, ev.target.value) }, opts.map((o) => h('option', { value: o.value, selected: o.value === v ? true : null }, o.label)));
      } else {
        control = h('input', { type: m.type === 'number' ? 'number' : m.type === 'password' ? 'password' : 'text', value: v, min: m.min, max: m.max, disabled: locked, oninput: (ev) => set(k, ev.target.value) });
      }
      return h('div', { class: `prop ${locked ? 'locked' : ''}`, 'data-key': k, 'data-text': `${k} ${m.label} ${m.desc || ''}`.toLowerCase() },
        h('div', { class: 'prop-text' },
          h('div', { class: 'prop-label' }, m.label, locked ? h('span', { class: 'badge' }, 'ハブ接続のため固定') : null, defaulted.has(k) ? h('span', { class: 'badge muted-badge', title: 'まだ server.properties に書かれていないので、Minecraftの既定値を表示しています' }, '既定値') : null),
          h('div', { class: 'prop-desc' }, m.desc ? m.desc + ' ' : '', h('code', {}, k))),
        h('div', { class: 'prop-control' }, control));
    };

    const groups = PROP_GROUPS.map((g) => {
      const items = data.entries.filter(([k]) => (((e.type === 'bedrock' && BEDROCK_META[k]) || PROP_META[k] || {}).g || 'other') === g.id);
      if (!items.length) return null;
      const order = Object.keys(e.type === 'bedrock' ? { ...BEDROCK_META, ...PROP_META } : PROP_META);
      items.sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
      return h('div', { class: 'card prop-group' }, h('h3', {}, g.label), items.map(([k, v]) => field(k, v)));
    });
    const search = h('input', { type: 'text', placeholder: '設定を検索 (例: 難易度, pvp)', oninput: () => {
      const q = search.value.trim().toLowerCase();
      for (const p of box.querySelectorAll('.prop')) p.style.display = !q || p.dataset.text.includes(q) ? '' : 'none';
      for (const g of box.querySelectorAll('.prop-group')) g.style.display = [...g.querySelectorAll('.prop')].some((p) => p.style.display !== 'none') ? '' : 'none';
    } });
    box.replaceChildren(h('div', { class: 'toolbar' }, h('div', { class: 'search-box' }, ic('search', 15), search)), ...groups, saveBar);
  })();
  return box;
}

// ===================== プレイヤー =====================

function playerRow({ name, sub, uuid, isIp, onRemove }) {
  const head = !isIp ? h('img', { class: 'head', src: `https://mc-heads.net/avatar/${encodeURIComponent(uuid || name)}/32`, alt: '', onerror: (ev) => ev.target.replaceWith(h('div', { class: 'head ph' }, ic('user', 16))) }) : h('div', { class: 'head ph' }, ic('globe', 16));
  return h('div', { class: 'p-row' }, head, h('div', { class: 'p-text' }, h('div', { class: 'p-name' }, name), sub ? h('div', { class: 'p-sub' }, sub) : null),
    h('button', { class: 'btn ghost small icon-only', title: '削除', onclick: onRemove }, ic('x', 15)));
}

function renderPlayers(e) {
  const box = h('div', { class: 'players' }, loadingBox());
  const reload = async () => {
    let p;
    try { p = await api.getPlayers(e.id); } catch (err) { box.replaceChildren(h('div', { class: 'empty' }, cleanError(err))); return; }
    const running = e.status === 'running';
    const section = ({ list, title, icon, desc, items, placeholder, reasonField, rowOf }) => {
      const input = h('input', { type: 'text', placeholder });
      const reason = reasonField ? h('input', { type: 'text', placeholder: '理由 (任意)', class: 'reason' }) : null;
      const add = async () => {
        const v = input.value.trim();
        if (!v) return input.focus();
        try {
          await api.editPlayer(e.id, list, 'add', v, reason && reason.value.trim());
          toast(`${v} を追加しました`);
          reload();
        } catch (err) { toast(cleanError(err), true); }
      };
      input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') add(); });
      return h('div', { class: 'card p-section' },
        h('div', { class: 'p-head' }, h('h3', {}, ic(icon, 16), title, h('span', { class: 'count' }, String(items.length))), h('p', { class: 'desc' }, desc)),
        h('div', { class: 'p-add' }, input, reason, h('button', { class: 'btn primary small', onclick: add }, ic('plus', 14), '追加')),
        h('div', { class: 'p-list' }, items.length ? items.map((it) => playerRow({ ...rowOf(it), onRemove: async () => {
          try { await api.editPlayer(e.id, list, 'remove', it.name || it.ip); toast('削除しました'); reload(); } catch (err) { toast(cleanError(err), true); }
        } })) : h('div', { class: 'p-empty' }, 'まだいません')));
    };
    box.replaceChildren(...[
      h('div', { class: 'card wl-card' },
        h('div', { class: 'wl-text' }, h('h3', {}, ic('listcheck', 16), 'ホワイトリスト'), h('p', { class: 'desc' }, '有効にすると、下のホワイトリストに入っている人だけが入れます')),
        switchEl(p.whitelistEnabled, async (on) => {
          try { await api.setWhitelist(e.id, on); toast(on ? 'ホワイトリストを有効にしました' : 'ホワイトリストを無効にしました'); reload(); } catch (err) { toast(cleanError(err), true); }
        })),
      p.bedrock ? h('p', { class: 'hint pad' }, ic('info', 13), ' 統合版の名前(ゲーマータグ)を入れてください。オペレーターにできるのは、一度このサーバーに入ったことがある人です。') :
      running ? null : h('p', { class: 'hint pad' }, ic('info', 13), ' サーバーが停止中なので、ファイルを直接書き換えます。名前はMojangのアカウントで確認します。'),
      h('div', { class: 'p-grid' }, ...[
        p.whitelistEnabled ? section({ list: 'whitelist', title: 'ホワイトリスト', icon: 'listcheck', desc: '入れる人の一覧', items: p.whitelist, placeholder: 'プレイヤー名', rowOf: (i) => ({ name: i.name, uuid: i.uuid }) }) : null,
        section({ list: 'ops', title: 'オペレーター (OP)', icon: 'star', desc: 'コマンドを使える管理者', items: p.ops, placeholder: 'プレイヤー名', rowOf: (i) => ({ name: i.name, uuid: i.uuid, sub: p.bedrock ? null : `権限レベル ${i.level || 4}` }) }),
        p.bedrock ? null : section({ list: 'bans', title: 'BANされたプレイヤー', icon: 'ban', desc: '入れなくした人', items: p.bans, placeholder: 'プレイヤー名', reasonField: true, rowOf: (i) => ({ name: i.name, uuid: i.uuid, sub: i.reason }) }),
        p.bedrock ? null : section({ list: 'ipbans', title: 'BANされたIP', icon: 'shield', desc: 'IPアドレスごと入れなくする', items: p.ipbans, placeholder: 'IPアドレス (またはプレイヤー名)', reasonField: true, rowOf: (i) => ({ name: i.ip, sub: i.reason, isIp: true }) })].filter(Boolean))].filter(Boolean));
  };
  reload();
  return box;
}

// ===================== アドオン / MOD =====================

function renderAddons(e) {
  const isMod = MOD_TYPES.includes(e.type);
  const word = isMod ? 'MOD' : e.id === PROXY_ID ? 'プラグイン' : 'アドオン';
  const body = h('div', { class: 'addon-body' });
  const switcher = h('div', { class: 'seg' },
    [['installed', '導入済み', 'package'], ['browse', `${word}を探す`, 'search']].map(([v, label, icon]) =>
      h('button', { class: `seg-btn ${ui.addonView === v ? 'on' : ''}`, onclick: () => { ui.addonView = v; renderMain(); } }, ic(icon, 14), label)));
  const box = h('div', { class: 'addons' }, h('div', { class: 'toolbar' }, switcher, h('div', { class: 'grow' }), addonBulkBar(e),
    h('button', { class: 'btn small', onclick: () => api.openFolder(e.id) }, ic('folder', 14), 'フォルダを開く')), body);
  if (ui.addonQuery) ui.addonView = 'browse';
  if (ui.addonView === 'browse') renderAddonBrowse(e, body, word);
  else renderAddonInstalled(e, body, word, isMod);
  return box;
}

function addonIcon(url) {
  return url ? h('img', { class: 'a-icon', src: url, alt: '', onerror: (ev) => ev.target.replaceWith(h('div', { class: 'a-icon ph' }, ic('package', 20))) }) : h('div', { class: 'a-icon ph' }, ic('package', 20));
}

function sourceBadge(src) {
  if (src === 'modrinth') return h('span', { class: 'badge src mr' }, 'Modrinth');
  if (src === 'curseforge') return h('span', { class: 'badge src cf' }, 'CurseForge');
  return h('span', { class: 'badge' }, '手動');
}

function renderAddonInstalled(e, body, word, isMod) {
  let updates = {};
  const listBox = h('div', { class: 'a-list' }, loadingBox());
  const updBtn = h('button', { class: 'btn small', onclick: async () => {
    updBtn.disabled = true;
    updBtn.replaceChildren(h('span', { class: 'spinner sm' }), '確認中…');
    try {
      updates = await api.addonCheckUpdates(e.id);
      const n = Object.keys(updates).length;
      toast(n ? `${n}件のアップデートがあります` : 'すべて最新です');
      load();
    } catch (err) { toast(cleanError(err), true); }
    updBtn.disabled = false;
    updBtn.replaceChildren(ic('refresh', 14), 'アップデートを確認');
  } }, ic('refresh', 14), 'アップデートを確認');
  const addBtn = h('button', { class: 'btn small', onclick: async () => { try { if (await api.addonAddFiles(e.id)) { toast('追加しました'); load(); } } catch (err) { toast(cleanError(err), true); } } }, ic('upload', 14), 'ファイルから追加');
  const updAll = h('button', { class: 'btn small primary hidden', onclick: () => runTask('アップデート中', async () => {
    for (const f of Object.keys(updates)) await api.addonUpdate(e.id, f);
    updates = {};
  }, { kind: 'addon' }).then(load) }, ic('update', 14), 'すべて更新');

  const load = async () => {
    let items;
    try { items = await api.addonList(e.id); } catch (err) { listBox.replaceChildren(h('div', { class: 'empty' }, cleanError(err))); return; }
    updAll.classList.toggle('hidden', !Object.keys(updates).length);
    if (!items.length) {
      listBox.replaceChildren(h('div', { class: 'empty big' }, ic('package', 36), h('div', {}, `まだ${word}が入っていません`),
        h('button', { class: 'btn primary', onclick: () => { ui.addonView = 'browse'; renderMain(); } }, ic('search', 14), `${word}を探す`)));
      return;
    }
    listBox.replaceChildren(...items.map((it) => {
      const upd = updates[it.file];
      return h('div', { class: `a-row ${it.enabled ? '' : 'off'}` },
        addonIcon(it.icon),
        h('div', { class: 'a-text' },
          h('div', { class: 'a-title' }, it.title, sourceBadge(it.source)),
          h('div', { class: 'a-sub' }, it.version ? `v${it.version} · ` : '', it.file, ` · ${(it.size / 1048576).toFixed(1)} MB`)),
        upd ? h('button', { class: 'btn small primary', onclick: () => runTask(`${it.title} を更新中`, () => api.addonUpdate(e.id, it.file), { kind: 'addon' }).then(() => { delete updates[it.file]; load(); }) }, ic('update', 14), `v${upd.version} に更新`) : null,
        switchEl(it.enabled, async (on) => { try { await api.addonSetEnabled(e.id, it.file, on); load(); } catch (err) { toast(cleanError(err), true); } }),
        h('button', { class: 'btn ghost small icon-only a-del', title: '削除', onclick: async (ev) => {
          const row = ev.currentTarget.closest('.a-row');
          const ok = await confirmBox({
            title: `この${word}を削除しますか？`,
            icon: 'trash', danger: true, okLabel: '削除する',
            item: [addonIcon(it.icon), h('div', { class: 'cf-item-text' }, h('div', { class: 'cf-item-title' }, it.title), h('div', { class: 'hint' }, `${it.file} ・ ${(it.size / 1048576).toFixed(1)} MB`))],
            body: h('p', { class: 'hint' }, `サーバーの${isMod ? ' mods' : ' plugins'} フォルダからファイルを消します。あとで同じ${word}を「${word}を探す」から入れ直せます。`),
          });
          if (!ok) return;
          row.classList.add('removing');
          try {
            await api.addonRemove(e.id, it.file);
            await new Promise((r) => setTimeout(r, 320));
            toast(`「${it.title}」を削除しました`);
            load();
          } catch (err) { row.classList.remove('removing'); toast(cleanError(err), true); }
        } }, ic('trash', 15)));
    }));
  };
  body.replaceChildren(
    h('div', { class: 'toolbar sub' }, h('p', { class: 'hint' }, e.status !== 'stopped' ? `${word}の変更はサーバーを再起動すると反映されます。` : isMod ? '入る人のPCにも同じMODが必要です。' : ''), h('div', { class: 'grow' }), updAll, updBtn, addBtn),
    listBox);
  load();
}

function renderAddonBrowse(e, body, word) {
  let offset = 0;
  let installedIds = new Set();
  const results = h('div', { class: 'a-results' });
  const more = h('button', { class: 'btn hidden', onclick: () => run(false) }, 'もっと見る');
  const input = h('input', { type: 'text', placeholder: `${word}を検索 (空欄で人気順)` });
  if (ui.addonQuery) { input.value = ui.addonQuery; ui.addonQuery = null; }
  const srcSeg = h('div', { class: 'seg' }, [['modrinth', 'Modrinth'], ['curseforge', 'CurseForge']].map(([v, label]) =>
    h('button', { class: `seg-btn ${ui.addonSource === v ? 'on' : ''}`, onclick: () => { ui.addonSource = v; renderMain(); } }, label)));
  let timer;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => run(true), 350); });

  const card = (hit) => {
    const done = installedIds.has(`${hit.source}:${hit.id}`);
    const btn = h('button', { class: `btn small ${done ? '' : 'primary'}`, disabled: done, onclick: async (ev) => {
      ev.stopPropagation();
      btn.disabled = true;
      btn.className = 'btn small';
      btn.replaceChildren(h('div', { class: 'spinner sm' }), '導入中…');
      const ok = await runTask(`${hit.title} を導入中`, () => api.addonInstall(e.id, { source: hit.source, id: hit.id }), { kind: 'addon' });
      if (!btn.isConnected) return;
      if (!ok) { btn.disabled = false; btn.className = 'btn small primary'; btn.replaceChildren(ic('download', 14), '導入'); return; }
      installedIds.add(`${hit.source}:${hit.id}`);
      btn.replaceChildren(ic('check', 14), '導入済み');
    } }, done ? [ic('check', 14), '導入済み'] : [ic('download', 14), '導入']);
    return h('div', { class: 'card a-card' },
      addonIcon(hit.icon),
      h('div', { class: 'a-text' },
        h('div', { class: 'a-title' }, hit.title, hit.author ? h('span', { class: 'a-author' }, `by ${hit.author}`) : null),
        h('div', { class: 'a-desc' }, hit.description || ''),
        h('div', { class: 'a-sub' }, ic('download', 12), fmtNum(hit.downloads),
          hit.url ? h('a', { href: '#', onclick: (ev) => { ev.preventDefault(); api.openUrl(hit.url); } }, ic('external', 12), 'ページを開く') : null)),
      btn);
  };

  const run = async (reset) => {
    if (reset) { offset = 0; results.replaceChildren(loadingBox('検索中…')); }
    more.disabled = true;
    try {
      const r = await api.addonSearch(e.id, { source: ui.addonSource, query: input.value.trim(), offset });
      if (reset) results.replaceChildren();
      if (!r.hits.length && offset === 0) results.append(h('div', { class: 'empty' }, '見つかりませんでした'));
      results.append(...r.hits.map(card));
      offset += r.hits.length;
      more.classList.toggle('hidden', offset >= r.total || !r.hits.length);
    } catch (err) {
      results.replaceChildren(h('div', { class: 'empty' }, cleanError(err),
        ui.addonSource === 'curseforge' ? h('div', {}, h('button', { class: 'btn small', onclick: () => { ui.view = 'settings'; renderSidebar(); renderMain(); } }, ic('settings', 14), 'アプリの設定を開く')) : null));
    }
    more.disabled = false;
  };

  body.replaceChildren(h('div', { class: 'toolbar sub' }, srcSeg, h('div', { class: 'search-box grow' }, ic('search', 15), input)), results, h('div', { class: 'center' }, more));
  api.addonList(e.id).then((items) => { installedIds = new Set(items.filter((i) => i.source).map((i) => `${i.source}:${i.projectId}`)); run(true); }).catch(() => run(true));
  setTimeout(() => input.focus(), 0);
}

// ===================== サーバーの設定 =====================

function renderServerSettings(e) {
  const isProxy = e.id === PROXY_ID;
  const isBedrock = e.type === 'bedrock';
  const mem = memorySlider({ value: e.memory, min: isProxy ? 256 : 512 });
  const minMem = memorySlider({ value: Math.min(e.minMemory || e.memory, e.memory), min: 256 });
  const javaArgs = h('input', { type: 'text', value: e.javaArgs || '', placeholder: '例: -XX:+UseG1GC -XX:MaxGCPauseMillis=200' });
  const nameInput = h('input', { type: 'text', value: e.displayName || '', placeholder: isProxy ? 'プロキシ' : e.name, maxlength: 40 });
  const idInput = h('input', { type: 'text', value: e.id, maxlength: 32, disabled: isProxy || e.isHub ? true : null, oninput: () => { const v = idInput.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''); if (v !== idInput.value) idInput.value = v; } });
  const cards = [
    h('div', { class: 'card' },
      h('h3', {}, ic('image', 16), '見た目'),
      h('p', { class: 'desc' }, 'アイコン画像はMinecraftのサーバーリストにも表示されます (server-icon.png)。'),
      h('div', { class: 'look' },
        h('div', { class: 'head-avatar big', onclick: () => openIconMaker(e) }, serverAvatar(e, 84), h('span', { class: 'edit' }, ic('image', 16))),
        h('div', { class: 'look-fields' },
          h('div', { class: 'field' }, h('label', {}, '表示名', h('small', {}, `アプリの中での名前。空欄なら「${isProxy ? 'プロキシ' : e.name}」`)), nameInput),
          h('div', { class: 'row-btns' },
            h('button', { class: 'btn small primary', onclick: () => openIconMaker(e) }, ic('palette', 14), 'アイコンを作る'),
            h('button', { class: 'btn small', onclick: () => act(() => api.setIcon(e.id)) }, ic('image', 14), '画像を選ぶ'),
            e.icon ? h('button', { class: 'btn small ghost', onclick: () => act(() => api.clearIcon(e.id)) }, ic('x', 14), '画像を外す') : null,
            h('button', { class: 'btn small primary', onclick: () => act(() => api.updateServer(e.id, { displayName: nameInput.value }), '保存しました') }, ic('check', 14), '表示名を保存'))))),
    !isProxy ? h('div', { class: 'card' },
      h('h3', {}, ic('hash', 16), 'サーバー名'),
      h('p', { class: 'desc' }, e.isHub
        ? 'ハブのサーバー名は変えられません。'
        : `フォルダ名と /server ○○ で使う名前です。表示名とは別です。変えるとフォルダの名前も変わります(動いていたら止めます)。${['paper', 'spigot'].includes(e.type) || !e.standalone ? 'NPC・メニューに「server 古い名前」と書いている場合は書き換えてください。' : ''}`),
      h('div', { class: 'row-btns' }, idInput,
        !e.isHub ? h('button', { class: 'btn primary', onclick: () => {
          const n = idInput.value.trim();
          if (n === e.id) return;
          runTask(`サーバー名を「${n}」に変更中`, async () => { await api.renameServer(e.id, n); ui.selected = n; });
        } }, ic('check', 14), '名前を変える') : null)) : null,
    renderPortCard(e),
    !isProxy ? renderPublicCard(e) : null,
    isBedrock ? null : renderGeyserCard(e),
    isBedrock ? null : renderPerfCard(e),
    MOD_TYPES.includes(e.type) ? h('div', { class: 'card' }, h('h3', {}, ic('share', 16), '友達にMODを渡す'),
      h('p', { class: 'desc' }, '友達がこのサーバーと同じMODをワンクリックで入れられるファイル(Modrinth App・Prism・GDLauncher・CurseForge用)を作って、リンクやDiscordで渡せます。'),
      h('div', { class: 'row-btns' }, h('button', { class: 'btn', onclick: () => openExportPack(e) }, ic('share', 14), '友達にMODを渡す'))) : null,
    !isProxy ? h('div', { class: 'card' }, h('h3', {}, ic('globe', 16), 'ワールド'),
      h('p', { class: 'desc' }, 'フラットやシングルバイオームなど、種類や地層を選んで作り直せます。今のワールドは自動でバックアップします。'),
      isBedrock ? null : h('p', { class: 'desc' }, 'シングルプレイで遊んでいたワールドを、このサーバーに持ってくることもできます。'),
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn', onclick: () => openWorldRemake(e) }, ic('layers', 14), 'ワールドを作り直す'),
        isBedrock ? null : h('button', { class: 'btn', onclick: () => openWorldImport(e) }, ic('globe', 14), 'シングルのワールドを持ってくる'))) : null,
    renderUpdateCard(e),
    !isProxy ? renderCloneCard(e) : null,
    isBedrock ? null : h('div', { class: 'card' },
      h('h3', {}, ic('memory', 16), 'メモリ・起動オプション'),
      h('p', { class: 'desc' }, 'このサーバーが使うメモリの量です。次の起動から反映されます。'),
      h('div', { class: 'field' }, h('label', {}, '最大メモリ', h('small', {}, '-Xmx')), mem.el),
      !isProxy ? h('div', { class: 'field' }, h('label', {}, '最小メモリ', h('small', {}, '-Xms: 起動したときに確保する量')), minMem.el) : null,
      h('div', { class: 'field' }, h('label', {}, '追加のJava引数', h('small', {}, 'わかる人向け。アプリの設定の共通の引数のあとに付きます')), javaArgs),
      h('div', { class: 'row-end' }, h('button', { class: 'btn primary', onclick: () => act(() => api.updateServer(e.id, { memory: mem.value, ...(isProxy ? {} : { minMemory: Math.min(minMem.value, mem.value) }), javaArgs: javaArgs.value }), '保存しました') }, ic('check', 14), '保存'))),
    h('div', { class: 'card' },
      h('h3', {}, ic('info', 16), '情報'),
      h('div', { class: 'kv' },
        h('div', { class: 'k' }, '種類'), h('div', {}, `${typeInfo(e.type).label} ${e.mcVersion || e.version || ''}${e.loaderVersion ? ` (${e.loaderVersion})` : ''}`),
        e.modpack ? [h('div', { class: 'k' }, 'modpack'), h('div', {}, `${e.modpack.name} ${e.modpack.version || ''}`)] : null,
        !isProxy ? [h('div', { class: 'k' }, '接続方法'), h('div', { class: 'row-inline' }, e.standalone ? '単体 (直接接続)' : 'ハブ経由',
          !e.isHub && (e.standalone ? hasNetwork() && !SOLO_TYPES.includes(e.type) : true)
            ? h('button', { class: 'btn small', onclick: () => confirmMove(e, !e.standalone) }, ic(e.standalone ? 'network' : 'plug', 13), e.standalone ? 'ハブに移動' : '単体に移動') : null)] : null,
        h('div', { class: 'k' }, 'サーバー名 (フォルダ)'), h('div', {}, h('code', {}, e.id)),
        h('div', { class: 'k' }, isProxy || e.standalone ? '公開ポート' : '内部ポート'), h('div', {}, String(e.port)),
        isBedrock ? null : [h('div', { class: 'k' }, 'Java'), h('div', {}, `Java ${e.java} (自動で用意)`)],
        !isProxy && !e.standalone ? [h('div', { class: 'k' }, '移動コマンド'), h('div', {}, h('code', {}, `/server ${e.id}`))] : null),
      h('div', { class: 'row-btns', style: 'margin-top:14px' }, h('button', { class: 'btn small', onclick: () => api.openFolder(e.id) }, ic('folder', 14), 'サーバーのフォルダを開く'))),
  ];
  if (isProxy) {
    const candidates = sortedServers().filter((s) => !s.standalone);
    const hub = candidates.find((s) => s.isHub);
    const sel = h('select', { class: 'select' }, candidates.map((s) =>
      h('option', { value: s.id, selected: (e.entry || (hub && hub.id)) === s.id ? true : null }, `${nameOf(s)} (${typeInfo(s.type).label} ${s.mcVersion})${s.isHub ? ' ・ハブ' : ''}`)));
    cards.splice(1, 0, h('div', { class: 'card' },
      h('h3', {}, ic('crown', 16), '最初に入るサーバー'),
      h('p', { class: 'desc' }, 'Minecraftからプロキシに接続したとき、最初に入るサーバーです。入れなかった人(MODが足りない人など)は自動でハブに送られます。NeoForge/ForgeのMODを入れたMinecraftはPaperのハブに入れないので、MODで遊ぶときはそのMODサーバーを選んでください。'),
      h('div', { class: 'row-btns' }, sel,
        h('button', { class: 'btn primary', onclick: () => act(() => api.updateServer(PROXY_ID, { entry: sel.value === (hub && hub.id) ? '' : sel.value }), '保存しました。プロキシを再起動すると反映されます') }, ic('check', 14), '保存'))));
  }
  if (!isProxy && !e.isHub) {
    cards.push(h('div', { class: 'card danger-zone' },
      h('h3', {}, ic('trash', 16), 'サーバーを削除'),
      h('p', { class: 'desc' }, 'ワールド・プラグイン・MOD・設定を含むフォルダがまるごと消えます。元に戻せません。'),
      h('button', { class: 'btn danger', onclick: () => confirmDelete(e) }, ic('trash', 14), '削除する')));
  }
  return h('div', { class: 'settings set-plain' }, cards);
}

// ===================== 設定の見やすいレイアウト =====================

/**
 * 設定カードを「左に目次・右に中身」で並べる。
 * groups: [[見出し, [カード…]], …]  見出しが null ならグループ名なし
 */
/**
 * アプリの設定: 左で種類を選ぶと、その種類の設定だけが右に出る。
 * groups の中のカードを、見出し(h3)の文字で APP_PAGES に振り分ける。
 */
const APP_PAGES = [
  { id: 'look', label: '外観', icon: 'sparkles', desc: '画面の色・プリセット・フォント・軽量化', titles: ['外観', '見た目のプリセット', '見た目を細かく決める', '軽量化モード', '言語 / Language', '最初に開くページ'] },
  { id: 'behavior', label: '動作', icon: 'settings', desc: 'アプリを閉じたとき・起動したときの動き', titles: ['動作'] },
  { id: 'newserver', label: '新しいサーバー', icon: 'memory', desc: 'サーバーを作るときに最初から入れておく値', titles: ['新しいサーバーの初期設定', '新しいサーバーの初期プロパティ'] },
  { id: 'backup', label: 'バックアップ', icon: 'archive', desc: '自動バックアップと保存のしかた', titles: ['バックアップ'] },
  { id: 'discord', label: 'Discord 通知', icon: 'bell', desc: 'Discordのチャンネルにお知らせを送る', titles: ['Discord 通知'] },
  { id: 'remote', label: 'リモート・連携', icon: 'phone', desc: 'スマホ・別のPCからの操作、CurseForge', titles: ['スマホ・別のPCから操作', 'CurseForge の API キー'] },
  { id: 'network', label: 'ネットワーク', icon: 'shield', desc: 'LAN・ファイアウォール', titles: ['LAN・ファイアウォール'] },
  { id: 'app', label: 'アプリ', icon: 'download', desc: '更新・使い方の案内・データの場所', titles: ['アプリの更新', '使い方の案内', 'データの場所', 'ショートカット'] },
];
ui.setPage = (() => { try { return localStorage.getItem('mcsm-set-page') || 'look'; } catch { return 'look'; } })();

function settingsLayout(groups) {
  const cards = [];
  for (const [, list] of groups) for (const c of list) if (c) cards.push(c);
  const titleOf = (c) => { const h3 = c.querySelector('h3'); return h3 ? h3.textContent.replace(/\s*\(\d+\)$/, '').trim() : ''; };
  const pages = APP_PAGES.map((p) => ({ ...p, cards: [] }));
  for (const c of cards) {
    const t = titleOf(c);
    const pg = pages.find((p) => p.titles.includes(t)) || pages[pages.length - 1];
    c.classList.add('set-card');
    pg.cards.push(c);
  }
  const shown = pages.filter((p) => p.cards.length);
  if (!shown.some((p) => p.id === ui.setPage)) ui.setPage = shown[0].id;

  const body = h('div', { class: 'sp-body settings' });
  const nav = h('nav', { class: 'sp-nav' });
  const input = h('input', { type: 'search', placeholder: '設定を検索' });

  const links = shown.map((p) => {
    const a = h('button', { class: 'sp-link', type: 'button', onclick: () => { input.value = ''; go(p.id); } }, ic(p.icon, 17), h('span', {}, p.label));
    a.dataset.id = p.id;
    return a;
  });
  nav.append(...links);

  function go(id, animate = true) {
    ui.setPage = id;
    try { localStorage.setItem('mcsm-set-page', id); } catch { /* */ }
    const p = shown.find((x) => x.id === id);
    for (const l of links) l.classList.toggle('on', l.dataset.id === id);
    for (const c of cards) { c.classList.remove('hidden'); c.classList.toggle('same-title', titleOf(c) === p.label || (p.cards.length === 1 && p.id !== 'look')); }
    body.replaceChildren(
      h('div', { class: 'sp-head' }, h('h2', {}, p.label), h('p', {}, p.desc)),
      ...p.cards);
    if (animate) { body.classList.remove('sp-in'); void body.offsetWidth; body.classList.add('sp-in'); }
    const sc = body.closest('.page'); if (sc) sc.scrollTop = 0;
  }

  // 検索: すべての種類から、文字が入っている設定だけを出す
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    if (!q) { go(ui.setPage, false); return; }
    for (const c of cards) c.classList.remove('same-title');
    for (const l of links) l.classList.remove('on');
    const hits = [];
    for (const p of shown) {
      const found = p.cards.filter((c) => c.textContent.toLowerCase().includes(q) || [...c.querySelectorAll('input,select,option')].some((x) => (x.placeholder || x.value || x.textContent || '').toLowerCase().includes(q)));
      if (found.length) hits.push(h('div', { class: 'sp-group' }, ic(p.icon, 14), p.label), ...found);
    }
    body.replaceChildren(h('div', { class: 'sp-head' }, h('h2', {}, `「${input.value.trim()}」の検索結果`)),
      ...(hits.length ? hits : [h('div', { class: 'set-empty' }, ic('search', 18), '見つかりませんでした')]));
  });

  go(ui.setPage, false);
  return h('div', { class: 'sp-layout' },
    h('aside', { class: 'sp-side' },
      h('div', { class: 'sp-title' }, h('h1', {}, 'アプリの設定'), h('p', { class: 'hint' }, `Shardhub v${ui.info.version}`)),
      h('label', { class: 'set-search' }, ic('search', 15), input), nav),
    body);
}

/** ライト/ダークの切り替えと保存 */
async function setTheme(v) {
  try { window.mcsmLook && mcsmLook.setTheme(v); } catch { /* */ }
  ui.data.settings.theme = v;
  updateThemeButton();
  try { await api.setSettings({ theme: v }); } catch (err) { toast(cleanError(err), true); }
}
function updateThemeButton() {
  const b = $('#btn-theme');
  if (!b) return;
  b.style.display = window.mcsmLook && mcsmLook.forced ? 'none' : '';
  const dark = window.mcsmLook ? mcsmLook.resolved === 'dark' : true;
  b.replaceChildren(ic(dark ? 'moon' : 'sun', 15));
  b.title = dark ? 'ライトモードにする' : 'ダークモードにする';
}

/** 外観 (テーマ・アニメーション) */
function renderLookCard() {
  const st = appSettings();
  const cur = st.theme || 'auto';
  const opts = [['auto', '自動', 'monitor'], ['light', 'ライト', 'sun'], ['dark', 'ダーク', 'moon']];
  const seg = h('div', { class: 'theme-pick' }, opts.map(([v, label, icon]) =>
    h('button', { class: `theme-opt ${v === cur ? 'on' : ''}`, onclick: async (ev) => {
      for (const b of seg.children) b.classList.toggle('on', b === ev.currentTarget);
      await setTheme(v);
    } },
      h('span', { class: `theme-swatch ${v}` }, h('i'), h('i'), h('i')),
      h('span', { class: 'theme-name' }, ic(icon, 14), label))));
  return h('div', { class: 'card' },
    h('h3', {}, ic('sparkles', 16), '外観'),
    h('p', { class: 'desc' }, '画面の色を選べます。「自動」はWindowsの設定(ライト/ダーク)に合わせます。左上の月・太陽のボタンでもすぐ切り替えられます。'),
    seg,
    h('div', { class: 'prop', style: 'margin-top:14px' },
      h('div', { class: 'prop-text' }, h('div', { class: 'prop-label' }, 'アニメーション'), h('div', { class: 'prop-desc' }, '画面を切り替えたときの動きなどを付けます。Windowsで「アニメーション効果」をオフにしているときは、ここに関係なく動きを止めます。')),
      h('div', { class: 'prop-control' }, switchEl(st.animations !== false, async (on) => {
        try { window.mcsmLook && mcsmLook.setMotion(on); await api.setSettings({ animations: on }); ui.data.settings.animations = on; toast(on ? 'アニメーションをオンにしました' : 'アニメーションをオフにしました'); } catch (err) { toast(cleanError(err), true); }
      }))));
}

// ===================== 初めての人向けの案内 =====================

const TOUR_STEPS = [
  { center: true, title: 'Shardhub へようこそ！', text: 'マイクラのサーバーを、ひとつの画面でまとめて動かせるアプリです。かんたんに使い方を案内します(30秒ほど)。' },
  { sel: '#btn-add', title: 'サーバーを作る', text: 'ここからサーバーを追加します。Paper・Fabric・Forge などの種類とバージョンを選ぶだけで、必要なものはアプリが全部ダウンロードします。' },
  { sel: '#page-switch', title: 'ハブ と 単体', text: '「ハブ」は、ロビーから /server でほかのサーバーへ移動できるネットワーク。「単体」は、ひとつずつ直接入るサーバーです。ここで行き来できます。' },
  { sel: '#server-list', title: 'サーバーの一覧', text: '押すとそのサーバーの画面が開きます。コンソール・プレイヤー・MOD/プラグイン・バックアップなどはそこから。右クリックでもいろいろできます。' },
  { sel: '.sidebar-footer', title: 'まとめて起動・停止', text: '「全部起動」で今のページのサーバーをまとめて起動します。止めるときも、ワールドを保存してから安全に止めます。' },
  { sel: '#btn-theme', title: 'ライト / ダーク', text: '画面の明るさをすぐ切り替えられます。' },
  { sel: '#btn-settings', title: 'アプリの設定', text: 'Discord通知・バックアップ・スマホからの操作・外観などはここ。この案内も、設定の「使い方の案内」からもう一度見られます。' },
];

function maybeStartTour() {
  if (ui.data && ui.data.settings && ui.data.settings.onboarded) { maybeShowWelcome(); return; }
  if (!ui.data) return;
  if (needsModeChoice()) return; // 最初の「どちらで使う？」を選んでから
  setTimeout(startTour, 500);
}

function startTour() {
  const old = $('#tour');
  if (old) old.remove();
  let i = 0;
  const hole = h('div', { class: 't-hole none' });
  const box = h('div', { class: 't-box' });
  const root = h('div', { id: 'tour', role: 'dialog' }, hole, box);
  document.body.append(root);
  const done = async () => {
    root.remove();
    window.removeEventListener('resize', place);
    document.removeEventListener('keydown', onKey, true);
    try { await api.setSettings({ onboarded: true, welcomeSeen: WELCOME_VERSION }); ui.data.settings.onboarded = true; ui.data.settings.welcomeSeen = WELCOME_VERSION; } catch { /* */ }
  };
  const onKey = (ev) => {
    if (ev.key === 'Escape') { ev.preventDefault(); done(); }
    else if (ev.key === 'ArrowRight' || ev.key === 'Enter') { ev.preventDefault(); next(); }
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); if (i > 0) { i--; show(); } }
  };
  const next = () => { if (i < TOUR_STEPS.length - 1) { i++; show(); } else done(); };
  function place() {
    const st = TOUR_STEPS[i];
    const el = st.sel && $(st.sel);
    if (!el || st.center) {
      hole.classList.add('none');
      box.classList.add('center');
      box.style.left = `${(innerWidth - 420) / 2}px`;
      box.style.top = `${Math.max(40, (innerHeight - box.offsetHeight) / 2)}px`;
      return;
    }
    box.classList.remove('center');
    hole.classList.remove('none');
    const r = el.getBoundingClientRect(), pad = 6;
    Object.assign(hole.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    // 吹き出しは、右に入ればターゲットの右、入らなければ下か上
    const bw = 340, bh = box.offsetHeight || 180;
    let left = r.right + 18, top = r.top + r.height / 2 - bh / 2;
    if (left + bw > innerWidth - 12) { left = Math.min(innerWidth - bw - 12, Math.max(12, r.left)); top = r.bottom + 16; if (top + bh > innerHeight - 12) top = r.top - bh - 16; }
    box.style.left = `${left}px`;
    box.style.top = `${Math.min(innerHeight - bh - 12, Math.max(12, top))}px`;
  }
  function show() {
    const st = TOUR_STEPS[i];
    const last = i === TOUR_STEPS.length - 1;
    const content = h('div', { class: 't-anim' },
      st.center ? h('img', { src: 'assets/logo.png', alt: '' }) : h('div', { class: 't-step' }, `${i} / ${TOUR_STEPS.length - 1}`),
      h('div', { class: 't-title' }, st.title),
      h('div', { class: 't-text' }, st.text),
      h('div', { class: 't-foot' },
        h('div', { class: 't-dots' }, TOUR_STEPS.slice(1).map((_, k) => h('i', { class: k + 1 === i ? 'on' : '' }))),
        last ? null : h('button', { class: 'btn ghost small', onclick: done }, 'スキップ'),
        i > 1 ? h('button', { class: 'btn small', onclick: () => { i--; show(); } }, '戻る') : null,
        h('button', { class: 'btn primary small', onclick: next }, st.center ? 'はじめる' : last ? '使いはじめる' : '次へ')));
    box.replaceChildren(content);
    requestAnimationFrame(place);
    const b = box.querySelector('.btn.primary'); if (b) b.focus();
  }
  window.addEventListener('resize', place);
  document.addEventListener('keydown', onKey, true);
  // 暗い部分を押してもスキップしない(うっかり閉じないように)。吹き出しの外を押したら次へは進めない
  show();
}

function renderTourCard() {
  return h('div', { class: 'card' },
    h('h3', {}, ic('info', 16), '使い方の案内'),
    h('p', { class: 'desc' }, '初めて開いたときに出る、画面の案内をもう一度見られます。'),
    h('button', { class: 'btn small', onclick: () => { ui.view = 'grid'; renderSidebar(); renderMain(); setTimeout(startTour, 350); } }, ic('play', 14), '案内を見る'));
}

// ===================== アプリの設定 =====================

/** 新しいサーバーの初期値 */
function renderDefaultsCard() {
  const st = appSettings();
  const mem = memoryPair({ max: st.defaultMemory || 4096, min: st.defaultMinMemory || 1024 });
  const args = h('input', { type: 'text', value: st.javaArgs || '', placeholder: '例: -XX:+UseG1GC (空欄でOK)' });
  return h('div', { class: 'card' },
    h('h3', {}, ic('memory', 16), '新しいサーバーの初期設定'),
    h('p', { class: 'desc' }, 'サーバーを追加するときに最初に入っている値です。作ったあとはサーバーごとの「設定」で変えられます。'),
    mem.el,
    h('div', { class: 'field' }, h('label', {}, '全サーバー共通のJava引数', h('small', {}, 'すべてのサーバーの起動時に付きます')), args),
    h('div', { class: 'row-end' }, h('button', { class: 'btn primary', onclick: async () => {
      try {
        await api.setSettings({ defaultMemory: mem.max, defaultMinMemory: mem.min, javaArgs: args.value });
        toast('保存しました');
        await refresh(true);
      } catch (err) { toast(cleanError(err), true); }
    } }, ic('check', 14), '保存')));
}

/** 新しいサーバーの初期プロパティ (server.properties) */
const DEFAULT_PROP_KEYS = ['motd', 'max-players', 'gamemode', 'difficulty', 'hardcore', 'pvp', 'online-mode', 'white-list', 'allow-flight',
  'spawn-protection', 'view-distance', 'simulation-distance', 'level-type', 'level-seed', 'generate-structures', 'allow-nether',
  'spawn-monsters', 'enable-command-block', 'force-gamemode', 'player-idle-timeout'];

function renderDefaultPropsCard() {
  const saved = { ...(appSettings().defaultProps || {}) };
  const values = { ...saved };
  const base = (k) => (k === 'motd' ? '{name}' : PROP_DEFAULTS[k] ?? '');
  const rows = DEFAULT_PROP_KEYS.map((k) => {
    const m = PROP_META[k] || { label: k, type: 'text' };
    const v = values[k] ?? base(k);
    const set = (nv) => { if (String(nv) === base(k)) delete values[k]; else values[k] = String(nv); };
    let control;
    if (m.type === 'bool') control = switchEl(v === 'true', (on) => set(on ? 'true' : 'false'));
    else if (m.type === 'select') control = h('select', { class: 'select', onchange: (ev) => set(ev.target.value) }, m.options.map((o) => h('option', { value: o.value, selected: o.value === v ? true : null }, o.label)));
    else control = h('input', { type: m.type === 'number' ? 'number' : 'text', value: v, min: m.min, max: m.max, oninput: (ev) => set(ev.target.value) });
    const desc = k === 'motd' ? '{name} はサーバーの表示名に置き換わります'
      : k === 'online-mode' ? '単体サーバーだけに使います(ハブ経由のサーバーはアプリが自動で決めます)' : m.desc || '';
    return h('div', { class: 'prop' },
      h('div', { class: 'prop-text' }, h('div', { class: 'prop-label' }, m.label), h('div', { class: 'prop-desc' }, desc ? desc + ' ' : '', h('code', {}, k))),
      h('div', { class: 'prop-control' }, control));
  });
  return h('div', { class: 'card' },
    h('h3', {}, ic('sliders', 16), '新しいサーバーの初期プロパティ'),
    h('p', { class: 'desc' }, 'サーバーを作るときに、最初から server.properties に書いておく値です。今あるサーバーは変わりません(サーバーごとの「プロパティ」タブで変えられます)。'),
    rows,
    h('div', { class: 'row-end' },
      h('button', { class: 'btn ghost', onclick: async () => {
        try { await api.setSettings({ defaultProps: {} }); toast('初期プロパティをMinecraftの既定値に戻しました'); await refresh(true); } catch (err) { toast(cleanError(err), true); }
      } }, ic('restart', 14), '既定値に戻す'),
      h('button', { class: 'btn primary', onclick: async () => {
        try { await api.setSettings({ defaultProps: values }); toast('保存しました。次に作るサーバーから使われます'); await refresh(true); } catch (err) { toast(cleanError(err), true); }
      } }, ic('check', 14), '保存')));
}

/** アプリの動作 */
function renderBehaviorCard() {
  const st = appSettings();
  const save = async (patch, msg) => {
    try { await api.setSettings(patch); Object.assign(ui.data.settings, patch); toast(msg || '保存しました'); } catch (err) { toast(cleanError(err), true); }
  };
  const row = (title, desc, control) => h('div', { class: 'prop' },
    h('div', { class: 'prop-text' }, h('div', { class: 'prop-label' }, title), h('div', { class: 'prop-desc' }, desc)),
    h('div', { class: 'prop-control' }, control));
  const closeSel = h('select', { class: 'select', onchange: (ev) => save({ closeAction: ev.target.value }) },
    h('option', { value: 'quit', selected: st.closeAction !== 'tray' ? true : null }, 'サーバーを止めて終了'),
    h('option', { value: 'tray', selected: st.closeAction === 'tray' ? true : null }, 'タスクトレイに残す'));
  return h('div', { class: 'card' },
    h('h3', {}, ic('settings', 16), '動作'),
    row('落ちたら自動で再起動', 'サーバーがクラッシュしたとき、5秒後に自動で起動し直します(10分に3回まで)', switchEl(!!st.autoRestart, (on) => save({ autoRestart: on }))),
    row('アプリを開いたらサーバーを起動', '「最初に開くページ」のサーバーを全部起動します', switchEl(!!st.autoStart, (on) => save({ autoStart: on }))),
    row('ウィンドウを閉じたとき', '作業中(サーバー作成など)は、この設定に関係なくトレイに残って作業を続けます', closeSel));
}

function renderAppSettings() {
  const key = h('input', { type: 'password', placeholder: ui.data.settings.curseforgeKey ? '設定済み (変更するときだけ入力)' : 'CurseForge の API キー' });
  return h('div', { class: 'page' },
    settingsLayout([['基本', [
      renderLookCard(),
      typeof renderPresetCard === 'function' ? renderPresetCard() : null,
      typeof renderCustomLookCard === 'function' ? renderCustomLookCard() : null,
      typeof renderLiteCard === 'function' ? renderLiteCard() : null,
      h('div', { class: 'card' },
        h('h3', {}, ic('globe', 16), '言語 / Language'),
        h('p', { class: 'desc' }, '画面の言語を選べます。変えるとすぐに画面を読み込み直します。'),
        (() => {
          const cur = (ui.data.settings && ui.data.settings.lang) || 'auto';
          const sel = h('select', { class: 'no-tr', style: 'max-width:320px', onchange: async () => {
            try { await api.setSettings({ lang: sel.value }); await api.reloadWindow(); } catch (err) { toast(cleanError(err), true); }
          } }, [['auto', '自動 (Windowsの言語) / Auto'], ['ja', '日本語'], ['en', 'English']].map(([v, l]) => h('option', { value: v, selected: v === cur ? true : null }, l)));
          return sel;
        })()),
      h('div', { class: 'card' },
        h('h3', {}, ic('grid', 16), '最初に開くページ'),
        h('p', { class: 'desc' }, 'アプリを開いたときに、どちらのページを表示するか選べます。左上の切り替えでいつでも行き来できます。'),
        (() => {
          const cur = (ui.data.settings && ui.data.settings.defaultMode) || 'hub';
          const sw = modeSwitch(cur === 'standalone' ? 'standalone' : 'hub', async (v) => {
            const mode = v === 'standalone' ? 'standalone' : 'hub';
            try { await api.setSettings({ defaultMode: mode }); ui.data.settings.defaultMode = mode; toast(`最初に開くページを「${mode === 'hub' ? 'ハブ' : '単体'}」にしました`); } catch (err) { toast(cleanError(err), true); }
          }, ['ハブ', '単体']);
          return h('div', { style: 'max-width:320px' }, sw.el);
        })()),
      renderBehaviorCard()]],
    ['新しいサーバー', [
      renderDefaultsCard(),
      renderDefaultPropsCard(),
      renderBackupSettingsCard()]],
    ['通知・連携', [
      renderDiscordCard(),
      renderWebCard(),
      h('div', { class: 'card' },
        h('h3', {}, ic('key', 16), 'CurseForge の API キー'),
        h('p', { class: 'desc' }, 'CurseForgeからアドオン/MODを探すには、無料のAPIキーが必要です。',
          h('a', { href: '#', onclick: (ev) => { ev.preventDefault(); api.openUrl('https://console.curseforge.com/'); } }, ' console.curseforge.com '),
          'でログインして「API Keys」からコピーしてください。Modrinthはキーなしで使えます。'),
        h('div', { class: 'row-btns' }, key,
          h('button', { class: 'btn primary', onclick: async () => {
            try { await api.setSettings({ curseforgeKey: key.value.trim() }); key.value = ''; toast('保存しました'); refresh(true); } catch (err) { toast(cleanError(err), true); }
          } }, ic('check', 14), '保存'),
          ui.data.settings.curseforgeKey ? h('button', { class: 'btn ghost', onclick: async () => { await api.setSettings({ curseforgeKey: '' }); toast('削除しました'); refresh(true); } }, '削除') : null))]],
    ['アプリ', [
      renderAppUpdateCard(),
      renderTourCard(),
      h('div', { class: 'card' },
        h('h3', {}, ic('shield', 16), 'LAN・ファイアウォール'),
        h('p', { class: 'desc' }, `同じLANの人が入れるように、Windowsのファイアウォールでポート(${ui.firewall && ui.firewall.port || '25565'})を開けます。管理者の確認画面が出ます。`),
        h('div', { class: 'row-btns' },
          h('span', { class: `status-pill ${ui.firewall && ui.firewall.open ? 'running' : ''}` }, h('span', { class: `dot ${ui.firewall && ui.firewall.open ? 'running' : ''}` }), ui.firewall && ui.firewall.open ? '開放済み' : '未開放'),
          h('button', { class: 'btn', onclick: () => openFirewall() }, ic('shield', 14), 'LAN接続を許可する'))),
      h('div', { class: 'card' },
        h('h3', {}, ic('folder', 16), 'データの場所'),
        h('p', { class: 'desc' }, ui.data.baseDir),
        h('button', { class: 'btn small', onclick: () => api.openFolder() }, ic('folder', 14), 'フォルダを開く')),
      h('div', { class: 'card' },
        h('h3', {}, ic('link', 16), 'ショートカット'),
        h('p', { class: 'desc' }, 'デスクトップとスタートメニューにショートカットを作り直します。'),
        h('button', { class: 'btn small', onclick: makeShortcuts }, ic('link', 14), 'ショートカットを作る'))]]]));
}

// ===================== 初期設定画面 =====================

function renderWelcome() {
  const btn = h('button', { class: 'btn primary lg', disabled: true }, 'ネットワークを作成する');
  const ver = versionPicker({ type: 'paper', onChange: (v) => { btn.disabled = !v; } });
  const port = h('input', { type: 'number', value: (ui.data.proxy && ui.data.proxy.port) || 25565, min: 1, max: 65535 });
  const hubMem = memorySlider({ value: 4096, min: 1024 });
  const proxyMem = memorySlider({ value: 512, min: 256, max: Math.min(ui.info.totalMemMB, 4096), step: 128 });
  btn.addEventListener('click', () => runTask('ネットワークを作成中', async () =>
    api.createNetwork({ hubVersion: ver.value, port: Number(port.value), hubMemory: hubMem.value, proxyMemory: proxyMem.value }).then(() => { ui.view = 'grid'; })));
  const node = (icon, label) => h('span', { class: 'node' }, ic(icon, 14), label);
  return h('div', { class: 'welcome-wrap' }, h('div', { class: 'welcome' },
    h('div', { class: 'hero' }, h('img', { src: 'assets/logo.png', alt: '' }), h('div', {},
      h('h1', {}, ui.data.proxy ? 'ハブを作り直す' : 'ハブネットワークを作成'),
      h('p', { class: 'hint' }, 'プレイヤーの入口になる「プロキシ」と、最初に入る「ハブ」を自動でダウンロードして設定します。Javaも自動で用意するので、何も入れなくて大丈夫です。'))),
    h('div', { class: 'flow' }, node('user', 'プレイヤー'), h('span', { class: 'arr' }, '→'), node('network', 'プロキシ'), h('span', { class: 'arr' }, '→'), node('crown', 'ハブ'), h('span', { class: 'arr' }, '→'), node('server', '追加サーバー')),
    h('div', { class: 'card' },
      h('div', { class: 'field' }, h('label', {}, 'ハブのバージョン', h('small', {}, 'Paper')), ver.el),
      h('div', { style: 'height:18px' }),
      h('div', { class: 'field' }, h('label', {}, 'ハブのメモリ'), hubMem.el),
      h('div', { style: 'height:6px' }),
      h('div', { class: 'field' }, h('label', {}, 'プロキシのメモリ', h('small', {}, '512MBで十分です')), proxyMem.el),
      h('div', { style: 'height:6px' }),
      h('div', { class: 'field', style: 'max-width:200px' }, h('label', {}, '公開ポート', h('small', {}, '普通は 25565')), port)),
    h('div', { style: 'display:flex;justify-content:flex-end' }, btn),
    h('div', { class: 'or-line' }, h('span', {}, 'または')),
    h('div', { class: 'card alt-start' },
      h('div', {}, h('h3', {}, ic('plug', 16), 'ハブを使わないなら'),
        h('p', { class: 'hint' }, '1つずつ直接入るサーバーは、左上の「単体」ページで作れます。ハブはあとからいつでも作れます。')),
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn', onclick: () => switchPage('standalone') }, ic('plug', 14), '単体ページへ')))));
}

// ===================== 最初の起動: どちらのモードで使うか =====================

function renderModeChoice() {
  const choose = async (mode) => {
    try { await api.setSettings({ defaultMode: mode }); } catch { /* 保存できなくても続ける */ }
    ui.data.settings = { ...(ui.data.settings || {}), defaultMode: mode };
    ui.page = mode;
    ui.view = 'grid';
    renderSidebar();
    renderMain();
    maybeStartTour();
  };
  const card = (mode, icon, title, desc, points) =>
    h('div', { class: `card mode-card ${mode}`, onclick: () => choose(mode) },
      h('div', { class: 'mc-ico' }, ic(icon, 30)),
      h('h2', {}, title),
      h('p', { class: 'hint' }, desc),
      h('ul', {}, points.map((t) => h('li', {}, ic('check', 14), t))),
      h('div', { class: 'mc-go' }, 'これで始める', ic('arrowRight', 14)));
  return h('div', { class: 'welcome-wrap' }, h('div', { class: 'welcome mode-choice' },
    h('div', { class: 'hero' }, h('img', { src: 'assets/logo.png', alt: '' }), h('div', {},
      h('h1', {}, 'ようこそ！どっちで使いますか？'),
      h('p', { class: 'hint' }, '最初に開くページを選んでください。左上の切り替えで、いつでももう片方のページも使えます。'))),
    h('div', { class: 'mode-cards' },
      card('hub', 'network', 'ハブモード', 'プロキシとハブを作って、いくつものサーバーを1つの入口からつなぎます。',
        ['/server 名前 でサーバー間を移動', 'NPC・メニューで移動もできる', 'みんなが同じアドレスで入れる']),
      card('standalone', 'plug', '単体モード', 'サーバーを1つずつ直接動かします。普通のマイクラサーバーと同じです。',
        ['すぐ始められてシンプル', 'modpackのサーバーにおすすめ', 'localhost:ポート で直接入る'])),
    h('p', { class: 'hint', style: 'text-align:center' }, 'あとから「アプリの設定」で最初に開くページを変えられます。サーバーは右クリックでハブ ⇄ 単体に移動できます。')));
}

// ===================== 右クリックメニュー =====================

function closeContextMenu() {
  const m = $('#ctx-menu');
  if (m) m.remove();
}
window.addEventListener('click', closeContextMenu);
window.addEventListener('blur', closeContextMenu);
window.addEventListener('resize', closeContextMenu);
window.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeContextMenu(); });
document.addEventListener('scroll', closeContextMenu, true);

function serverMenu(ev, e) {
  ev.preventDefault();
  ev.stopPropagation();
  closeContextMenu();
  const isProxy = e.id === PROXY_ID;
  const busy = ui.data.busy;
  const item = (icon, label, fn, opts = {}) => h('div', {
    class: `ctx-item ${opts.danger ? 'danger' : ''} ${opts.disabled ? 'disabled' : ''}`,
    title: opts.title || null,
    onclick: (x) => { x.stopPropagation(); if (opts.disabled) return; closeContextMenu(); fn(); },
  }, ic(icon, 15), h('span', {}, label), opts.hint ? h('small', {}, opts.hint) : null);
  const sep = () => h('div', { class: 'ctx-sep' });
  const items = [h('div', { class: 'ctx-title' }, nameOf(e)), item('arrowRight', '開く', () => select(e.id))];
  if (e.status === 'stopped') items.push(item('play', '起動', () => act(() => api.start(e.id))));
  else items.push(item('stop', '停止', () => act(() => api.stop(e.id))), item('refresh', '再起動', () => act(() => api.restart(e.id))));
  if (!isProxy) {
    items.push(sep());
    if (e.isHub) {
      items.push(item('plug', '単体に移動', () => {}, { disabled: true, title: 'ハブはハブのページから動かせません' }));
    } else if (e.standalone) {
      const why = !hasNetwork() ? '先にハブのページでネットワークを作ってください'
        : SOLO_TYPES.includes(e.type) ? `${typeInfo(e.type).label} はハブの転送に対応していません` : null;
      items.push(item('network', 'ハブに移動', () => confirmMove(e, false), { disabled: !!why || busy, hint: why || null }));
    } else {
      items.push(item('plug', '単体に移動', () => confirmMove(e, true), { disabled: busy }));
    }
  }
  if (!isProxy) items.push(sep(), item('archive', 'バックアップを作る', () => runTask(`「${nameOf(e)}」をバックアップ中`, () => api.backup(e.id, 'world')), { disabled: busy }),
    item('copy', '複製する', () => openClone(e), { disabled: busy }),
    item('folder', e.folder ? `フォルダ「${e.folder}」から移す…` : 'フォルダに入れる…', () => openFolderPicker(e)));
  items.push(sep(), item('folder', 'フォルダを開く', () => api.openFolder(e.id)));
  if (!isProxy) items.push(item('settings', '設定', () => select(e.id, 'settings')));
  if (!isProxy && !e.isHub) items.push(sep(), item('trash', '削除', () => confirmDelete(e), { danger: true, disabled: busy }));

  const menu = h('div', { id: 'ctx-menu' }, items);
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.min(ev.clientX, window.innerWidth - r.width - 8) + 'px';
  menu.style.top = Math.min(ev.clientY, window.innerHeight - r.height - 8) + 'px';
}

function confirmMove(e, toStandalone) {
  const label = nameOf(e);
  let close;
  const ok = h('button', { class: 'btn primary' }, ic(toStandalone ? 'plug' : 'network', 14), toStandalone ? '単体に移動する' : 'ハブに移動する');
  ok.addEventListener('click', () => {
    close();
    runTask(`「${label}」を${toStandalone ? '単体' : 'ハブ経由'}に移動中`, async () => {
      await api.setConnection(e.id, toStandalone);
      ui.page = toStandalone ? 'standalone' : 'hub';
      ui.view = 'grid';
    });
  });
  const points = toStandalone
    ? ['ハブ(/server)からは移動できなくなり、Minecraftから「localhost:ポート」で直接入るようになります',
      'ポート番号が 25566〜 に変わります',
      MOD_TYPES.includes(e.type) ? 'プロキシ用MODはオフにします(消しません)' : e.type === 'paper' ? 'Velocityの転送設定をオフにします' : null]
    : ['直接は入れなくなり、ハブから /server ' + e.id + ' で入るようになります',
      'ポート番号が 30001〜 (このPCの中だけ) に変わります',
      MOD_TYPES.includes(e.type) ? 'プロキシ用MODを入れます(なければダウンロード)' : e.type === 'paper' ? 'Velocityの転送設定をオンにします' : null,
      'プロキシを再起動すると移動できるようになります'];
  close = openModal(h('div', { class: 'modal' },
    h('h2', {}, ic(toStandalone ? 'plug' : 'network', 18), `「${label}」を${toStandalone ? '単体' : 'ハブ'}に移動`),
    h('ul', { class: 'move-points' }, points.filter(Boolean).map((t) => h('li', {}, t))),
    e.status !== 'stopped' ? h('p', { class: 'hint' }, ic('info', 13), ' 動いているので、いったん保存して止めます。') : null,
    h('p', { class: 'hint' }, 'ワールドやMOD・プラグイン、設定はそのまま残ります。'),
    h('div', { class: 'footer' },
      inst && inst.onBack ? h('button', { class: 'btn ghost', style: 'margin-right:auto', onclick: () => { close(); inst.onBack(); } }, ic('arrowLeft', 14), '一覧に戻る') : null,
      h('button', { class: 'btn ghost', onclick: () => { close(); if (inst && inst.onBack) inst.onBack(); } }, 'キャンセル'), ok)));
}

// ===================== モーダル =====================

// 後ろのぼかしたところを押したら、キャンセルと同じ動きで閉じる(読み込み中の画面などボタンがないものは閉じない)
const CANCEL_RE = /^(キャンセル|閉じる|一覧に戻る|Cancel|Close|Back to the list)$/;
function backdropCancel(content, close) {
  if (content.dataset && content.dataset.backdrop === 'close') { close(); return; }
  const btns = [...content.querySelectorAll('.footer button, .modal-close, [data-cancel]')];
  const b = btns.find((x) => x.hasAttribute('data-cancel')) || btns.reverse().find((x) => CANCEL_RE.test((x.textContent || '').trim()));
  if (b && !b.disabled) b.click();
}
function openModal(content) {
  const overlay = h('div', { class: 'overlay' }, content);
  let downOnBack = false;
  overlay.addEventListener('mousedown', (ev) => { downOnBack = ev.target === overlay; });
  overlay.addEventListener('click', (ev) => { if (ev.target === overlay && downOnBack) backdropCancel(content, () => overlay.remove()); downOnBack = false; });
  $('#modal-root').append(overlay);
  return () => overlay.remove();
}

/** ハブ経由 / 単体 の切り替え */
function modeSwitch(initial, onChange, labels = ['ハブ経由', '単体 (直接接続)']) {
  let value = initial;
  const el = h('div', { class: 'seg' });
  const opts = [['hub', 'network', labels[0]], ['standalone', 'plug', labels[1]]];
  let disabledHub = false;
  const render = () => el.replaceChildren(...opts.map(([v, icon, label]) =>
    h('button', { type: 'button', class: `seg-btn ${value === v ? 'on' : ''}`, disabled: v === 'hub' && disabledHub ? true : null, onclick: () => { if (value !== v) { value = v; render(); onChange && onChange(v); } } }, ic(icon, 14), label)));
  render();
  return {
    el,
    get value() { return value; },
    set(v, lockHub) { disabledHub = !!lockHub; value = lockHub ? 'standalone' : v; render(); onChange && onChange(value); },
  };
}

function modeNote(mode, type) {
  if (type === 'bedrock') return [ic('info', 13), ' 統合版の「サーバー」→「サーバーを追加」から直接入ります(ポート19132〜)。Java版からは入れません。'];
  if (mode === 'standalone') {
    return [ic('info', 13), ` ハブを通さず、このサーバーに直接入ります。Minecraftのマルチプレイで「localhost:ポート」を追加して接続します(ポート${ui.data.proxy ? '25566' : '25565'}〜)。`];
  }
  return MOD_TYPES.includes(type)
    ? [ic('info', 13), ' ハブ(プロキシ)経由でつながり、/server 名前 で移動できます。入る人のPCにも同じMODが必要です。']
    : [ic('info', 13), ' ハブ(プロキシ)経由でつながり、/server 名前 で移動できます。Spigot用のプラグインもそのまま使えます。'];
}

/** 「表示名」と「サーバー名(ID)」の入力欄。表示名から英数字のサーバー名を自動で作る */
function nameFields({ display = '', id = '' } = {}) {
  const displayInput = h('input', { type: 'text', placeholder: '例: 天空の祝福サーバー', maxlength: 40, value: display });
  const idInput = h('input', { type: 'text', placeholder: '例: skyblessing', maxlength: 32, value: id });
  const err = h('div', { class: 'error-text' });
  let idTouched = !!id;
  const slug = (t) => t.toLowerCase().normalize('NFKD').replace(/[^a-z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 32);
  displayInput.addEventListener('input', () => { if (!idTouched) idInput.value = slug(displayInput.value); err.textContent = ''; });
  idInput.addEventListener('input', () => {
    idTouched = true;
    const v = idInput.value.toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (v !== idInput.value) idInput.value = v;
    err.textContent = '';
  });
  // 何も入れなかったときの名前: server-1 / 表示名「server (1)」(使われていたら番号を増やす)
  const nextDefault = () => {
    for (let i = 1; ; i++) if (!findEntry(`server-${i}`)) return { id: `server-${i}`, display: `server (${i})` };
  };
  const def = nextDefault();
  if (!display) displayInput.placeholder = `空欄なら「${def.display}」`;
  if (!id) idInput.placeholder = `空欄なら「${def.id}」`;
  const validate = () => {
    let n = idInput.value.trim();
    let dn = displayInput.value.trim();
    if (!n) {
      const d = nextDefault();
      n = d.id;
      if (!dn) dn = d.display;
    }
    if (!/^[a-z0-9_-]{1,32}$/.test(n)) { err.textContent = 'サーバー名は半角の英小文字・数字・「-」「_」で入れてください'; idInput.focus(); return null; }
    if (findEntry(n) || n === PROXY_ID) { err.textContent = `サーバー名「${n}」はすでに使われています`; idInput.focus(); return null; }
    return { id: n, displayName: dn };
  };
  const el = [
    h('div', { class: 'field' }, h('label', {}, '表示名', h('small', {}, 'アプリの中で表示される名前。日本語OK・空欄ならサーバー名')), displayInput),
    h('div', { class: 'field' }, h('label', {}, 'サーバー名', h('small', {}, 'フォルダ名と /server ○○ に使います (半角英小文字・数字)')), idInput, err),
  ];
  return { el, validate, focus: () => displayInput.focus() };
}

/** 最大・最小メモリのスライダー */
function memoryPair({ max, min }) {
  const maxS = memorySlider({ value: max, min: 512 });
  const minS = memorySlider({ value: Math.min(min, max), min: 256 });
  return {
    el: [
      h('div', { class: 'field' }, h('label', {}, '最大メモリ', h('small', {}, '-Xmx: これ以上は使いません')), maxS.el),
      h('div', { class: 'field' }, h('label', {}, '最小メモリ', h('small', {}, '-Xms: 起動したときに確保する量')), minS.el),
    ],
    get max() { return maxS.value; },
    get min() { return Math.min(minS.value, maxS.value); },
  };
}

const appSettings = () => (ui.data && ui.data.settings) || {};

function openAddServer({ standalone } = {}) {
  if (standalone == null) standalone = ui.page === 'standalone';
  const names = nameFields();
  const ok = h('button', { class: 'btn primary', disabled: true }, '作成する');
  const note = h('div', { class: 'hint type-note' });
  let world = null;
  const ver = versionPicker({ type: 'paper', onChange: (v) => { ok.disabled = !v; if (world) world.update(type.value, v); } });
  const noHub = !hasNetwork();
  let memBox = null;
  const eula = h('p', { class: 'hint' }, ic('info', 13), ' Mojang公式の統合版サーバーをダウンロードします。作成すると、', h('a', { href: '#', onclick: (ev) => { ev.preventDefault(); api.openUrl('https://www.minecraft.net/eula'); } }, 'Minecraftの使用許諾契約'), ' と ', h('a', { href: '#', onclick: (ev) => { ev.preventDefault(); api.openUrl('https://go.microsoft.com/fwlink/?LinkId=521839'); } }, 'プライバシーポリシー'), ' に同意したことになります。');
  const update = () => {
    const forced = noHub || SOLO_TYPES.includes(type.value);
    if (forced && mode.value !== 'standalone') mode.set('standalone', true);
    else if (!forced) mode.set(mode.value, false);
    if (memBox) memBox.style.display = type.value === 'bedrock' ? 'none' : '';
    eula.style.display = type.value === 'bedrock' ? '' : 'none';
    note.replaceChildren(...modeNote(mode.value, type.value),
      ...(noHub ? [h('div', { class: 'sub-note' }, 'ハブネットワークがまだないので、単体サーバーになります。')] :
        type.value === 'bedrock' ? [] : SOLO_TYPES.includes(type.value) ? [h('div', { class: 'sub-note' }, 'この種類はハブの転送に対応していないため、単体サーバーになります。ハブにつなげたいプラグインサーバーは Paper がおすすめです。')] : []));
  };
  let mode;
  const type = typeCards('paper', (t) => { ver.load(t); update(); });
  mode = modeSwitch(standalone || noHub ? 'standalone' : 'hub', () => {
    note.replaceChildren(...modeNote(mode.value, type.value));
  });
  update();
  const mem = memoryPair({ max: appSettings().defaultMemory || 4096, min: appSettings().defaultMinMemory || 1024 });
  world = worldFields({ type: 'paper', version: ver.value || '99', initial: WorldParse.fromProps(appSettings().defaultProps || {}) });
  let close;
  ok.addEventListener('click', () => {
    const v = names.validate();
    if (!v) return;
    const w = world.validate();
    if (!w) return;
    const n = v.id;
    close();
    runTask(`サーバー「${v.displayName || n}」を作成中`, async () => {
      await api.createServer({ name: n, displayName: v.displayName, type: type.value, mcVersion: ver.value, memory: mem.max, minMemory: mem.min, standalone: mode.value === 'standalone', world: w });
      ui.selected = n;
      ui.view = 'server';
      ui.tab = 'console';
      ui.page = mode.value === 'standalone' ? 'standalone' : 'hub';
      await loadLogs(n);
    });
  });
  // 「ほかのページから移す」: ハブ ⇄ 単体
  const toStandalone = standalone;
  const movable = (ui.data.servers || []).filter((x) => x.id !== PROXY_ID && !x.isHub && (toStandalone ? !x.standalone : x.standalone) && (toStandalone || !SOLO_TYPES.includes(x.type)));
  const moveBox = h('div', { class: 'add-move', style: 'display:none' },
    h('p', { class: 'hint' }, toStandalone ? 'ハブにあるサーバーを、直接入る単体サーバーにします。ワールドやMODはそのままです。' : '単体サーバーを、ハブ(/server で移動)につなげます。ワールドやMODはそのままです。'),
    !toStandalone && noHub ? h('div', { class: 'hint' }, ic('info', 13), ' ハブネットワークがまだないので、先にハブを作ってください。') :
      movable.length ? h('div', { class: 'wc-pick-list' }, ...movable.map((x) => h('button', { class: 'wc-pick-row', onclick: () => { close(); confirmMove(x, toStandalone); } },
        serverAvatar(x, 34),
        h('div', { class: 'ln-main' }, h('div', { class: 'ln-name' }, nameOf(x)), h('div', { class: 'ln-sub' }, `${typeInfo(x.type).label} ${x.mcVersion}`)),
        h('span', { class: 'tag' }, ic(toStandalone ? 'plug' : 'network', 12), toStandalone ? '単体に移す' : 'ハブに移す'))))
        : h('div', { class: 'hint' }, toStandalone ? 'ハブに移せるサーバーはありません。' : '単体のページに、ハブへ移せるサーバーはありません。'));
  const createParts = [];
  const addTabs = h('div', { class: 'seg add-tabs' });
  const setAddTab = (t) => {
    addTabs.replaceChildren(
      h('button', { type: 'button', class: `seg-btn ${t === 'new' ? 'on' : ''}`, onclick: () => setAddTab('new') }, ic('plus', 14), '新しく作る'),
      h('button', { type: 'button', class: `seg-btn ${t === 'move' ? 'on' : ''}`, onclick: () => setAddTab('move') }, ic(toStandalone ? 'plug' : 'network', 14), toStandalone ? 'ハブのサーバーを単体に移す' : '単体のサーバーをハブに移す', movable.length ? h('span', { class: 'ps-count' }, String(movable.length)) : null));
    for (const el of createParts) el.style.display = t === 'new' ? '' : 'none';
    moveBox.style.display = t === 'move' ? '' : 'none';
  };
  const p1 = h('div', { class: 'field-row' }, names.el);
  const p2 = h('div', { class: 'field' }, h('label', {}, '種類'), type.el);
  const p3 = h('div', { class: 'field' }, h('label', {}, '接続方法'), mode.el, note);
  const p4 = h('div', { class: 'field' }, h('label', {}, 'バージョン'), ver.el);
  memBox = h('div', {}, mem.el);
  update();
  const p5 = h('div', {}, memBox, eula);
  const pw = h('div', { class: 'field' }, h('label', {}, 'ワールド'), world.el);
  createParts.push(p1, p2, p3, p4, pw, p5, ok);
  close = openModal(h('div', { class: 'modal wide scroll' },
    h('h2', {}, ic('plus', 18), 'サーバーを追加'),
    addTabs, moveBox,
    p1, p2, p3, p4, pw, p5,
    h('div', { class: 'footer' },
      h('button', { class: 'btn ghost', style: 'margin-right:auto', onclick: () => { close(); openModpackImport(); } }, ic('package', 14), 'modpack(zip)から作る'),
      h('button', { class: 'btn ghost', onclick: () => { close(); openLauncherImport(); } }, ic('copy', 14), 'ランチャーからコピー'),
      h('button', { class: 'btn ghost', onclick: () => close() }, 'キャンセル'), ok)));
  setAddTab('new');
  names.focus();
}

// ===================== modpackの読み込み =====================

const PACK_FORMAT = { mrpack: 'Modrinth (.mrpack)', curseforge: 'CurseForge', serverpack: 'サーバーパック', instance: 'ランチャーからコピー' };

async function openModpackImport(file, inst = null) {
  if (!file && !inst) {
    file = await api.pickModpack();
    if (!file) return;
  }
  const closeLoading = openModal(h('div', { class: 'modal' }, h('h2', {}, h('div', { class: 'spinner' }), inst ? 'MOD構成を調べています…' : 'modpackを調べています…'), h('p', { class: 'hint' }, inst ? inst.dir : file)));
  let info;
  try {
    info = inst ? await api.analyzeInstance(inst.dir, inst.hint || {}) : await api.analyzeModpack(file);
  } catch (e) {
    closeLoading();
    toast(cleanError(e), true);
    return;
  }
  closeLoading();
  if (info.unsupported) { toast(info.unsupported, true); return; }

  const names = nameFields({ display: info.name, id: info.suggestedName });
  const ok = h('button', { class: 'btn primary' }, ic('package', 14), '作成する');
  const recommended = Math.max(info.modCount > 150 ? 8192 : info.modCount > 50 ? 6144 : 4096, appSettings().defaultMemory || 0);
  const mem = memoryPair({ max: recommended, min: appSettings().defaultMinMemory || 1024 });
  const noHub = !hasNetwork();
  const note = h('div', { class: 'hint type-note' });
  const mode = modeSwitch('standalone', () => note.replaceChildren(...modeNote(mode.value, 'forge')));
  mode.set(ui.page === 'hub' ? 'hub' : 'standalone', noHub);

  // 判定できなかったときだけ、種類とバージョンを選んでもらう
  let typeSel = null;
  let verSel = null;
  const pickers = [];
  if (!info.type || !info.mcVersion) {
    const modTypes = TYPE_DEFS.filter((d) => MOD_TYPES.includes(d.id));
    let t = info.type || 'neoforge';
    const cards = h('div', { class: 'types' });
    const renderCards = () => cards.replaceChildren(...modTypes.map((d) => {
      const ti = typeInfo(d.id);
      return h('div', { class: `type-card ${t === d.id ? 'on' : ''}`, style: `--c:${ti.color}`, onclick: () => { if (t !== d.id) { t = d.id; renderCards(); verSel.load(t); } } },
        h('div', { class: 't-ico' }, typeLogo(d.id, 24)), h('div', {}, h('div', { class: 't-name' }, ti.label), h('div', { class: 't-desc' }, d.desc)));
    }));
    renderCards();
    typeSel = { get value() { return t; } };
    verSel = versionPicker({ type: t });
    pickers.push(h('div', { class: 'field' }, h('label', {}, 'MODローダー'), cards), h('div', { class: 'field' }, h('label', {}, 'Minecraftのバージョン'), verSel.el));
  }

  const ti = info.type ? typeInfo(info.type) : null;
  const facts = h('div', { class: 'pack-facts' },
    h('div', {}, h('span', {}, inst ? 'コピー元' : '形式'), h('b', {}, inst ? info.launcherName : (PACK_FORMAT[info.format] || info.format))),
    h('div', {}, h('span', {}, 'Minecraft'), h('b', {}, info.mcVersion || '不明')),
    h('div', {}, h('span', {}, 'MODローダー'), h('b', {}, ti ? `${ti.label}${info.loaderVersion ? ' ' + info.loaderVersion : ''}` : '不明')),
    h('div', {}, h('span', {}, 'MOD'), h('b', {}, `${info.modCount} 個`)));

  const warns = [...(info.warnings || [])];
  if (info.skippedClient) warns.push(`クライアント専用のファイル ${info.skippedClient} 個は入れません`);
  const keyWarn = info.needsKey
    ? h('div', { class: 'banner' }, ic('key', 16), 'CurseForgeのmodpackからMODをダウンロードするには、CurseForge の API キーが必要です。',
      h('button', { class: 'btn small primary', onclick: () => { close(); ui.view = 'settings'; renderSidebar(); renderMain(); } }, ic('settings', 14), '設定を開く'))
    : null;
  if (info.needsKey) ok.disabled = true;

  let close;
  ok.addEventListener('click', () => {
    const v = names.validate();
    if (!v) return;
    const n = v.id;
    if (verSel && !verSel.value) { toast('Minecraftのバージョンを選んでください', true); return; }
    close();
    runTask(inst ? `「${info.name}」のMOD構成からサーバーを作成中` : `modpack「${info.name}」からサーバーを作成中`, async () => {
      await api.importModpack({ file, instanceDir: inst ? info.dir : undefined, hint: inst ? inst.hint : undefined, name: n, displayName: v.displayName, memory: mem.max, minMemory: mem.min, standalone: mode.value === 'standalone', type: typeSel && typeSel.value, mcVersion: verSel && verSel.value });
      ui.selected = n;
      ui.view = 'server';
      ui.tab = 'console';
      ui.page = mode.value === 'standalone' ? 'standalone' : 'hub';
      ui.logs.delete(n);
      await loadLogs(n);
    });
  });
  close = openModal(h('div', { class: 'modal wide scroll' },
    h('h2', {}, ic(inst ? 'copy' : 'package', 18), inst ? 'ランチャーのMOD構成からサーバーを作成' : 'modpackからサーバーを作成'),
    h('div', { class: 'pack-head' },
      h('div', { class: 'pack-ico' }, ic('package', 26)),
      h('div', {}, h('div', { class: 'pack-name' }, info.name, info.packVersion ? h('span', { class: 'muted' }, ' ' + info.packVersion) : null), h('div', { class: 'hint' }, inst ? `${info.launcherName} ・ ${info.dir}` : file))),
    facts,
    keyWarn,
    warns.length ? h('div', { class: 'hint' }, warns.map((w) => h('div', {}, ic('info', 13), ' ', w))) : null,
    pickers,
    h('div', { class: 'field-row' }, names.el),
    h('div', { class: 'field' }, h('label', {}, '接続方法'), mode.el, note),
    h('p', { class: 'hint' }, ic('info', 13), ` MOD ${info.modCount}個なら最大メモリ ${gb(recommended)} 以上がおすすめです`),
    mem.el,
    h('p', { class: 'hint' }, inst
      ? `MODのjar${info.extras && info.extras.length ? `と ${info.extras.join(' / ')} フォルダ` : ''}をコピーします(元のフォルダはそのまま)。サーバーでは動かないクライアント専用MODは自動でよけます。作成の最後に一度起動して、ちゃんと動くか確かめます(数分〜十数分)。`
      : 'MODはModrinth / CurseForgeから自動でダウンロードします。サーバーでは動かないクライアント専用MODは自動でよけます。作成の最後に一度起動して、ちゃんと動くか確かめます(数分〜十数分)。'),
    h('div', { class: 'footer' },
      inst && inst.onBack ? h('button', { class: 'btn ghost', style: 'margin-right:auto', onclick: () => { close(); inst.onBack(); } }, ic('arrowLeft', 14), '一覧に戻る') : null,
      h('button', { class: 'btn ghost', onclick: () => { close(); if (inst && inst.onBack) inst.onBack(); } }, 'キャンセル'), ok)));
}


// ===================== ほかのランチャーからMOD構成をコピー =====================
const LAUNCHER_STYLE = {
  modrinth: { c: '#1bd96a', t: 'M' }, curseforge: { c: '#f16436', t: 'CF' }, gdlauncher: { c: '#4b8bf5', t: 'GD' },
  prism: { c: '#9a6cf0', t: 'P' }, multimc: { c: '#b0b0b0', t: 'MM' }, official: { c: '#6aa84f', t: 'MC' }, folder: { c: '#888', t: '' },
};
function launcherBadge(kind) {
  const st = LAUNCHER_STYLE[kind] || LAUNCHER_STYLE.folder;
  return h('div', { class: 'ln-badge', style: `--c:${st.c}` }, st.t || ic('folder', 16));
}
function ago(ms) {
  if (!ms) return '';
  const d = Math.floor((Date.now() - ms) / 86400000);
  return d <= 0 ? '今日' : d === 1 ? '昨日' : d < 30 ? `${d}日前` : d < 365 ? `${Math.floor(d / 30)}か月前` : `${Math.floor(d / 365)}年前`;
}
let launcherCache = null;
async function openLauncherImport(useCache = false, onCancel = null) {
  const list = h('div', { class: 'ln-list' }, h('div', { class: 'ln-loading' }, h('div', { class: 'spinner' }), 'パソコンの中のランチャーを探しています…'));
  const filterBox = h('div', { class: 'ln-filter' });
  let close;
  const pickFolder = async () => {
    const dir = await api.pickInstanceFolder();
    if (!dir) return;
    close();
    openModpackImport(null, { dir, onBack: () => openLauncherImport(true, onCancel), hint: { launcher: 'folder' } });
  };
  close = openModal(h('div', { class: 'modal wide scroll ln-modal' },
    h('h2', {}, ic('copy', 18), 'ランチャーからMOD構成をコピー'),
    h('p', { class: 'hint' }, 'Modrinth App・CurseForge・GDLauncher・Prism Launcher・MultiMC・公式ランチャーで使っているMODの組み合わせを、そのままサーバーにします。元のフォルダは変えません。'),
    filterBox, list,
    h('div', { class: 'footer' },
      h('button', { class: 'btn ghost', style: 'margin-right:auto', onclick: pickFolder }, ic('folder', 14), 'フォルダを自分で選ぶ'),
      onCancel ? h('button', { class: 'btn ghost', onclick: () => { close(); onCancel(); } }, ic('arrowLeft', 14), 'ようこそ画面に戻る') : null,
      h('button', { class: 'btn ghost', onclick: () => { close(); if (onCancel) onCancel(); } }, 'キャンセル'))));
  let items = [];
  if (useCache && launcherCache) items = launcherCache;
  else { try { items = await api.scanLaunchers(); launcherCache = items; } catch (e) { toast(cleanError(e), true); } }
  if (!list.isConnected) return;
  if (!items.length) {
    list.replaceChildren(h('div', { class: 'empty' }, ic('search', 28), h('div', {}, 'MODの入ったインスタンスが見つかりませんでした'),
      h('div', { class: 'hint' }, 'ほかの場所に入れている場合は「フォルダを自分で選ぶ」から、mods フォルダがあるフォルダを選んでください。')));
    return;
  }
  const kinds = [...new Set(items.map((x) => x.launcher))];
  let cur = 'all';
  const render = () => {
    filterBox.replaceChildren(...['all', ...kinds].map((k) => h('button', { class: `chip ${cur === k ? 'on' : ''}`, onclick: () => { cur = k; render(); } },
      k === 'all' ? `すべて (${items.length})` : `${items.find((x) => x.launcher === k).launcherName} (${items.filter((x) => x.launcher === k).length})`)));
    list.replaceChildren(...items.filter((x) => cur === 'all' || x.launcher === cur).map((it, i) => {
      const ti = it.type ? typeInfo(it.type) : null;
      const bad = it.type === 'quilt';
      return h('button', { class: `ln-row ${bad ? 'bad' : ''}`, style: `animation-delay:${Math.min(i, 12) * 30}ms`, disabled: bad, title: it.gameDir,
        onclick: () => { close(); openModpackImport(null, { dir: it.gameDir, onBack: () => openLauncherImport(true, onCancel), hint: { name: it.name, launcher: it.launcher, mcVersion: it.mcVersion, type: it.type, loaderVersion: it.loaderVersion } }); } },
        launcherBadge(it.launcher),
        h('div', { class: 'ln-main' },
          h('div', { class: 'ln-name' }, it.name),
          h('div', { class: 'ln-sub' }, it.launcherName, it.lastUsed ? ` ・ ${ago(it.lastUsed)}に使用` : '')),
        h('div', { class: 'ln-tags' },
          ti ? h('span', { class: 'tag', style: `--c:${ti.color}` }, typeLogo(it.type, 13), ti.label) : h('span', { class: 'tag' }, bad ? 'Quilt (未対応)' : 'ローダー不明'),
          h('span', { class: 'tag' }, it.mcVersion || '?'),
          h('span', { class: 'tag' }, ic('package', 12), `${it.modCount}`)),
        h('span', { class: 'ln-go' }, ic('chevron', 16)));
    }));
  };
  render();
}

// zip / mrpack をウィンドウにドロップしたら読み込む
(() => {
  let depth = 0;
  const overlay = h('div', { id: 'drop-overlay' }, h('div', {}, ic('package', 40), h('div', { class: 'big' }, 'ここにドロップして modpack サーバーを作成'), h('div', { class: 'hint' }, '.zip (CurseForge / サーバーパック) と .mrpack (Modrinth) に対応')));
  const hasFiles = (ev) => ev.dataTransfer && [...ev.dataTransfer.types].includes('Files');
  window.addEventListener('dragenter', (ev) => { if (!hasFiles(ev)) return; ev.preventDefault(); if (depth++ === 0) document.body.append(overlay); });
  window.addEventListener('dragleave', () => { if (depth > 0 && --depth === 0) overlay.remove(); });
  window.addEventListener('dragover', (ev) => { ev.preventDefault(); });
  window.addEventListener('drop', (ev) => {
    ev.preventDefault();
    depth = 0;
    overlay.remove();
    const f = ev.dataTransfer && ev.dataTransfer.files[0];
    if (!f) return;
    if (!/\.(zip|mrpack)$/i.test(f.name)) { toast('modpackの .zip か .mrpack をドロップしてください', true); return; }
    if (ui.data && ui.data.busy) { toast('別の作業が実行中です。終わってからもう一度ドロップしてください', true); return; }
    const p = api.pathForFile(f);
    if (!p) { toast('ファイルの場所を読み取れませんでした', true); return; }
    openModpackImport(p);
  });
})();

function confirmDelete(e) {
  const input = h('input', { type: 'text', placeholder: e.id });
  const ok = h('button', { class: 'btn danger', disabled: true }, '完全に削除');
  input.addEventListener('input', () => { ok.disabled = input.value.trim() !== e.id; });
  const close = openModal(h('div', { class: 'modal' },
    h('h2', {}, ic('trash', 18), `「${nameOf(e)}」を削除しますか？`),
    h('p', { class: 'hint' }, 'ワールド・プラグイン・MOD・設定がすべて消え、元に戻せません。確認のためフォルダ名を入力してください。'),
    input,
    h('div', { class: 'footer' },
      inst && inst.onBack ? h('button', { class: 'btn ghost', style: 'margin-right:auto', onclick: () => { close(); inst.onBack(); } }, ic('arrowLeft', 14), '一覧に戻る') : null,
      h('button', { class: 'btn ghost', onclick: () => { close(); if (inst && inst.onBack) inst.onBack(); } }, 'キャンセル'), ok)));
  ok.addEventListener('click', async () => {
    close();
    await act(() => api.deleteServer(e.id), '削除しました');
    ui.logs.delete(e.id);
    ui.view = 'grid';
    await refresh(true);
  });
  input.focus();
}

/**
 * 時間のかかる作業(サーバー作成・MODの導入など)。
 * 最初からバックグラウンドで進めて、左下の「作業」欄に進み具合を出す。押すと詳しいログが開く。
 * いくつも同時に進められる。成功したら少しして消える。失敗したら赤く残る。
 */
let taskSeq = 0;
ui.tasks = [];
async function runTask(title, fn, opts = {}) {
  const task = { id: ++taskSeq, title, kind: opts.kind || 'main', state: 'running', last: '', lines: [], pct: null, started: Date.now(), modal: null };
  ui.tasks.push(task);
  ui.task = task; // 互換のため(いちばん新しい作業)
  renderTaskDock();
  let ok = false;
  try {
    await fn();
    ok = true;
    task.state = 'ok';
    task.last = '完了しました';
    toast(`${title} — 完了しました`);
    setTimeout(() => { removeTask(task); }, 4500);
  } catch (e) {
    task.state = 'error';
    task.error = cleanError(e);
    task.last = 'エラー — 押して確認';
    toast(`${title} — ${task.error}`, true);
  } finally {
    if (ui.task === task) ui.task = ui.tasks.find((t) => t.state === 'running') || null;
    renderTaskDock();
    updateTaskModal(task);
    // MODの導入などは、今見ている画面(検索結果など)を作り直さない
    await refresh(task.kind !== 'addon' && !opts.soft);
  }
  return ok;
}
function removeTask(task) {
  const card = document.querySelector(`.tk[data-id="${task.id}"]`);
  const done = () => { ui.tasks = ui.tasks.filter((t) => t !== task); renderTaskDock(); };
  if (card) { card.classList.add('leaving'); setTimeout(done, 300); } else done();
}

/** 左下の「作業」欄 */
function renderTaskDock() {
  $('#task-chip')?.remove();
  let dock = $('#task-dock');
  if (!ui.tasks.length) { if (dock) dock.remove(); return; }
  if (!dock) {
    dock = h('div', { id: 'task-dock' });
    $('#sidebar').insertBefore(dock, $('.sidebar-footer'));
  }
  const running = ui.tasks.filter((t) => t.state === 'running').length;
  const cards = ui.tasks.map((t) => {
    let card = dock.querySelector(`.tk[data-id="${t.id}"]`);
    if (!card) {
      card = h('div', { class: 'tk', 'data-id': t.id, role: 'button', tabindex: 0, title: '押すと詳しい内容を見られます', onclick: () => openTaskModal(t) },
        h('div', { class: 'tk-ic' }), h('div', { class: 'tc-text' }, h('div', { class: 'tc-title' }), h('div', { class: 'tc-sub' }), h('div', { class: 'uc-bar indet' }, h('i'))),
        h('button', { class: 'tk-x', 'aria-label': '閉じる', onclick: (ev) => { ev.stopPropagation(); removeTask(t); } }, ic('x', 12)));
    }
    card.className = `tk ${t.state}`;
    const icEl = card.querySelector('.tk-ic');
    const want = t.state;
    if (icEl.dataset.s !== want) {
      icEl.dataset.s = want;
      icEl.replaceChildren(want === 'running' ? h('div', { class: 'spinner sm' }) : ic(want === 'ok' ? 'check' : 'x', 15));
    }
    card.querySelector('.tc-title').textContent = t.title;
    card.querySelector('.tc-sub').textContent = t.last || '準備しています…';
    const bar = card.querySelector('.uc-bar');
    bar.style.display = t.state === 'running' ? '' : 'none';
    bar.classList.toggle('indet', t.pct == null);
    bar.querySelector('i').style.width = t.pct == null ? '' : `${t.pct}%`;
    return card;
  });
  const head = dock.querySelector('.td-head') || h('div', { class: 'td-head' });
  head.textContent = running ? `作業中 (${running})` : '作業';
  dock.replaceChildren(head, ...cards);
}

/** 作業の詳しいログ */
function openTaskModal(t) {
  if (t.modal) return;
  const log = h('div', { class: 'task-log' }, ...t.lines.map((l) => h('div', {}, l)));
  const heading = h('h2', {});
  const modal = h('div', { class: 'modal' }, heading, log,
    h('div', { class: 'footer' }, h('span', { class: 'hint', style: 'margin-right:auto' }, '閉じても作業は続きます'),
      h('button', { class: 'btn primary', onclick: () => close() }, '閉じる')));
  const closeModal = openModal(modal);
  const close = () => { closeModal(); t.modal = null; };
  t.modal = { modal, log, heading, close };
  updateTaskModal(t);
  log.scrollTop = log.scrollHeight;
}
function updateTaskModal(t) {
  if (!t.modal) return;
  const { heading, log } = t.modal;
  heading.replaceChildren(t.state === 'running' ? h('div', { class: 'spinner' }) : h('span', { class: `res ${t.state === 'ok' ? 'ok' : 'ng'}` }, ic(t.state === 'ok' ? 'check' : 'x', 18)), t.title);
  if (t.state === 'error' && !log.querySelector('.err')) log.append(h('div', { class: 'err' }, 'エラー: ' + t.error));
}

function taskMessage(raw) {
  const isAddon = raw && typeof raw === 'object';
  const msg = isAddon ? raw.msg : raw;
  const running = ui.tasks.filter((t) => t.state === 'running');
  if (!running.length) return;
  const t = [...running].reverse().find((x) => (isAddon ? x.kind === 'addon' : x.kind !== 'addon')) || running[running.length - 1];
  t.last = msg;
  const m = /([\d.]+) MB \/ ([\d.]+) MB/.exec(msg);
  t.pct = m ? Math.min(100, Math.round((parseFloat(m[1]) / parseFloat(m[2])) * 100)) : null;
  const key = (s) => (/^(.+?): [\d.]+ (?:MB|\/)/.exec(s) || [])[1];
  if (t.lines.length && key(msg) && key(t.lines[t.lines.length - 1]) === key(msg)) t.lines[t.lines.length - 1] = msg;
  else t.lines.push(msg);
  if (t.lines.length > 800) t.lines.splice(0, t.lines.length - 800);
  if (t.modal) {
    const log = t.modal.log;
    const last = log.lastElementChild;
    if (last && key(msg) && key(last.textContent) === key(msg)) last.textContent = msg;
    else log.append(h('div', {}, msg));
    log.scrollTop = log.scrollHeight;
  }
  renderTaskDock();
}
function renderTaskChip() { renderTaskDock(); }

let toastTimer;
function toast(msg, isError) {
  let el = $('#toast');
  if (!el) { el = h('div', { id: 'toast' }); document.body.append(el); }
  el.replaceChildren(ic(isError ? 'alert' : 'check', 16), h('span', {}, msg));
  el.className = isError ? 'error' : 'ok';
  el.style.display = 'flex';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.display = 'none'; }, isError ? 6000 : 2500);
}

async function act(fn, successMsg, full) {
  try {
    await fn();
    if (successMsg) toast(successMsg);
  } catch (e) {
    toast(cleanError(e), true);
  }
  // ほかにまだ保存していない入力があるときは、画面全体を作り直さない(入力が消えないように)
  await refresh((full || (ui.view === 'server' && ui.tab === 'settings')) && unsaved.count() <= 1);
}

// ===================== ファイアウォール・ショートカット =====================

async function checkFirewall() {
  try { ui.firewall = await api.firewallStatus(); } catch { ui.firewall = null; }
}

async function openFirewall() {
  toast('管理者の確認画面が出たら「はい」を押してください');
  try {
    ui.firewall = await api.openFirewall();
    toast(ui.firewall && ui.firewall.open ? 'LANから入れるようになりました' : '許可できませんでした(確認画面で「いいえ」が押された可能性があります)', !(ui.firewall && ui.firewall.open));
  } catch (e) { toast(cleanError(e), true); }
  renderMain();
}

async function makeShortcuts() {
  try {
    const r = await api.createShortcuts();
    toast(r.ok ? 'デスクトップとスタートメニューにショートカットを作りました' : 'ショートカットを作れませんでした: ' + (r.reason || ''), !r.ok);
  } catch (e) { toast(cleanError(e), true); }
}

// ===================== イベント =====================

const logTaps = new Set();
api.on('logs', (id, lines) => { appendLogs(id, lines); for (const f of logTaps) { try { f(id, lines); } catch { /* */ } } });
api.on('task', (msg) => taskMessage(msg));
api.on('status', (id, status) => {
  if (id === PROXY_ID && status === 'running' && ui.firewall && ui.firewall.supported && !ui.firewall.open && !localStorage.getItem('fwAsked')) {
    localStorage.setItem('fwAsked', '1');
    openFirewall();
  }
  const e = findEntry(id);
  if (e) e.status = status;
  renderSidebar();
  softRender();
  // 起動した時刻・失敗の原因は少しあとで決まるので、取り直す
  if (status === 'running' || status === 'stopped') {
    setTimeout(async () => { try { ui.data = await api.state(); renderSidebar(); softRender(); loadLivePlayers(); } catch { /* */ } }, 400);
  }
});
let changedTimer;
api.on('changed', () => {
  clearTimeout(changedTimer);
  changedTimer = setTimeout(async () => {
    ui.data = await api.state();
    renderSidebar();
    softRender();
  }, 150);
});
api.on('closing', () => {
  openModal(h('div', { class: 'modal' }, h('h2', {}, h('div', { class: 'spinner' }), 'サーバーを安全に停止しています…'), h('p', { class: 'hint' }, 'ワールドを保存しています。終わると自動で閉じます。')));
});

$('#btn-add').addEventListener('click', () => openAddServer());
$('#btn-start-all').addEventListener('click', () => act(() => api.startAll(curPage())));
$('#btn-stop-all').addEventListener('click', () => act(() => api.stopAll(curPage())));
$('#btn-theme').addEventListener('click', () => {
  const next = (window.mcsmLook ? mcsmLook.resolved : 'dark') === 'dark' ? 'light' : 'dark';
  setTheme(next);
  if (ui.view === 'settings') { for (const b of document.querySelectorAll('.theme-opt')) b.classList.toggle('on', b.querySelector('.theme-swatch').classList.contains(next)); }
});
try { window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => setTimeout(updateThemeButton, 50)); } catch { /* */ }
updateThemeButton();
$('#btn-open-base').addEventListener('click', () => api.openFolder());
$('#btn-settings').addEventListener('click', () => { ui.view = 'settings'; renderSidebar(); renderMain(); });
// 静的なボタンにもアイコンを入れる
for (const el of document.querySelectorAll('[data-ic]')) el.prepend(ic(el.dataset.ic, 15));

(async () => {
  ui.info = await api.info();
  $('#app-ver').textContent = 'v' + ui.info.version;
  $('#app-ver').title = '更新履歴など';
  $('#app-ver').onclick = (ev) => {
    ev.stopPropagation(); closeContextMenu();
    const item = (icon, label, fn) => h('div', { class: 'ctx-item', onclick: (x) => { x.stopPropagation(); closeContextMenu(); fn(); } }, ic(icon, 15), h('span', {}, label));
    const menu = h('div', { id: 'ctx-menu' }, h('div', { class: 'ctx-title' }, 'Shardhub v' + ui.info.version),
      item('history', '更新履歴', () => api.openUrl('https://kengo-studio.pages.dev/changelog/')),
      item('sparkles', 'ようこそ画面をもう一度見る', () => { if (typeof showWelcome === 'function') showWelcome(true); }),
      item('grid', '機能一覧', () => { if (typeof openFeatures === 'function') openFeatures(); }));
    document.body.append(menu);
    const r = ev.currentTarget.getBoundingClientRect();
    menu.style.left = r.left + 'px'; menu.style.top = (r.bottom + 6) + 'px';
  };
  await refresh(true);
  loadLivePlayers();
  maybeStartTour();
})();
