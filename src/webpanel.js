// スマホのブラウザから操作するための小さなWebサーバー (同じWi-Fi / LAN の中だけ)
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const i18n = require('../renderer/i18n.js');

const PROXY_ID = 'proxy';

function page(lang) {
  const t = (x) => (lang === 'en' ? i18n.tr(x) : x);
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Shardhub</title><meta name="theme-color" content="#14171d">
<style>
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP",sans-serif;background:#111419;color:#e6ebf2;-webkit-tap-highlight-color:transparent}
header{position:sticky;top:0;background:#171b22;padding:14px 16px;border-bottom:1px solid #262c36;display:flex;align-items:center;gap:10px;z-index:2}
header h1{font-size:17px;margin:0;flex:1}header button{background:none;border:0;color:#4c9dff;font-size:15px}
.list{padding:12px;display:flex;flex-direction:column;gap:10px}
.card{background:#1a1f27;border:1px solid #262c36;border-radius:14px;padding:14px}
.row{display:flex;align-items:center;gap:10px}.name{font-weight:700;font-size:16px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sub{color:#8b95a5;font-size:12.5px;margin-top:4px}.dot{width:10px;height:10px;border-radius:50%;background:#555;flex-shrink:0}
.running .dot{background:#22c55e;box-shadow:0 0 8px #22c55e}.starting .dot,.stopping .dot{background:#f5c451}
.btns{display:flex;gap:8px;margin-top:12px}.btns button,.send button{flex:1;padding:11px;border-radius:10px;border:0;font-size:14.5px;font-weight:700;color:#fff;background:#2a313c}
.btns .go{background:#16a34a}.btns .stop{background:#dc2626}.btns button:disabled{opacity:.35}
.con{background:#0b0d11;border-radius:10px;padding:10px;font:12px/1.5 ui-monospace,Menlo,Consolas,monospace;height:52vh;overflow:auto;white-space:pre-wrap;word-break:break-all;margin-top:12px}
.send{display:flex;gap:8px;margin-top:10px}.send input{flex:3;padding:11px;border-radius:10px;border:1px solid #2a313c;background:#0f1216;color:#fff;font-size:16px}
.tag{font-size:11px;padding:2px 7px;border-radius:99px;background:#26303d;color:#9fb3c8;margin-left:6px}
.players{color:#7dd3a8;font-size:12.5px;margin-top:4px}.err{color:#f87171;padding:16px}
</style></head><body>
<header><button id="back" style="display:none">${t('‹ 戻る')}</button><h1 id="title">${t('サーバー')}</h1><button id="reload">${lang === 'en' ? 'Refresh' : '更新'}</button></header>
<div id="app" class="list"></div>
<script>
const $=(s)=>document.querySelector(s);const app=$('#app');let cur=null,since=0,timer=null;
const LABEL={running:'${t('稼働中')}',starting:'${t('起動中…')}',stopping:'${t('停止中…')}',stopped:'${lang === 'en' ? 'Stopped' : '停止'}'};
async function api(p,opt){const r=await fetch('/api/'+p,Object.assign({headers:{'Content-Type':'application/json'}},opt||{}));if(r.status===401){app.innerHTML='<div class="err">${t('合言葉が違うか、期限切れです。アプリの設定に出ているURLを開き直してください。')}</div>';throw 0;}const j=await r.json();if(!r.ok)throw new Error(j.error||'${t('エラー')}');return j;}
function esc(s){return String(s).replace(/[&<>"]/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
async function act(id,a){try{await api(id+'/'+a,{method:'POST'});}catch(e){if(e)alert(e.message);}setTimeout(cur?openServer.bind(null,cur,true):list,600);}
async function list(){cur=null;clearInterval(timer);$('#back').style.display='none';$('#title').textContent='${t('サーバー')}';
 const s=await api('state');app.className='list';
 app.innerHTML=s.servers.map((e)=>'<div class="card '+e.status+'"><div class="row" onclick="openServer(\\''+e.id+'\\')"><span class="dot"></span><span class="name">'+esc(e.name)+'</span><span class="sub">'+LABEL[e.status]+' ›</span></div>'+
 '<div class="sub">'+esc(e.info)+(e.page==='standalone'?'<span class="tag">${t('単体')}</span>':'')+'</div>'+(e.players.length?'<div class="players">● '+e.players.map(esc).join(', ')+'</div>':'')+
 '<div class="btns"><button class="go" '+(e.status!=='stopped'?'disabled':'')+' onclick="act(\\''+e.id+'\\',\\'start\\')">${t('起動')}</button><button class="stop" '+(e.status==='stopped'?'disabled':'')+' onclick="act(\\''+e.id+'\\',\\'stop\\')">${t('停止')}</button><button '+(e.status!=='running'?'disabled':'')+' onclick="act(\\''+e.id+'\\',\\'restart\\')">${t('再起動')}</button></div></div>').join('')||'<div class="sub">${t('サーバーがありません')}</div>';
 timer=setInterval(()=>{if(!cur)list().catch(()=>{});},5000);}
async function openServer(id,keep){cur=id;clearInterval(timer);if(!keep)since=0;$('#back').style.display='';const s=await api('state');const e=s.servers.find((x)=>x.id===id);if(!e)return list();$('#title').textContent=e.name;
 if(!keep||!$('#con')){app.className='list';app.innerHTML='<div class="card '+e.status+'" id="srv"></div>';}
 $('#srv').className='card '+e.status;
 $('#srv').innerHTML='<div class="row"><span class="dot"></span><span class="name">'+esc(e.name)+'</span><span class="sub">'+LABEL[e.status]+'</span></div><div class="sub">'+esc(e.info)+'</div>'+(e.players.length?'<div class="players">● '+e.players.map(esc).join(', ')+'</div>':'')+
 '<div class="btns"><button class="go" '+(e.status!=='stopped'?'disabled':'')+' onclick="act(\\''+id+'\\',\\'start\\')">${t('起動')}</button><button class="stop" '+(e.status==='stopped'?'disabled':'')+' onclick="act(\\''+id+'\\',\\'stop\\')">${t('停止')}</button><button '+(e.status!=='running'?'disabled':'')+' onclick="act(\\''+id+'\\',\\'restart\\')">${t('再起動')}</button></div>'+
 '<div class="con" id="con"></div><form class="send" id="f"><input id="cmd" placeholder="${t('コマンド (例: say こんにちは)')}" autocomplete="off" autocapitalize="off"><button>${t('送信')}</button></form>';
 $('#f').onsubmit=async(ev)=>{ev.preventDefault();const c=$('#cmd').value.trim();if(!c)return;$('#cmd').value='';try{await api(id+'/command',{method:'POST',body:JSON.stringify({cmd:c})});}catch(e){if(e)alert(e.message);}poll();};
 since=0;await poll();timer=setInterval(()=>{if(cur===id)poll().catch(()=>{});},2000);}
async function poll(){if(!cur)return;const r=await api(cur+'/logs?since='+since);const c=$('#con');if(!c)return;const atBottom=c.scrollHeight-c.scrollTop-c.clientHeight<40;if(r.reset)c.textContent='';c.textContent+=r.lines.join('\\n')+(r.lines.length?'\\n':'');since=r.next;if(atBottom)c.scrollTop=c.scrollHeight;}
$('#back').onclick=()=>list();$('#reload').onclick=()=>cur?openServer(cur):list();
list().catch((e)=>{if(e)app.innerHTML='<div class="err">'+esc(e.message)+'</div>';});
</script></body></html>`;
}

function loginPage(msg, hasCode, lang) {
  const t = (x) => (lang === 'en' ? i18n.tr(x) : x);
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Shardhub</title><meta name="theme-color" content="#111419"><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP","Segoe UI",sans-serif;background:#111419;color:#e6ebf2}
form{width:min(360px,90vw);padding:30px 24px;border-radius:22px;background:#1a1f27;border:1px solid #262c36;text-align:center}
img{width:72px;height:72px}h1{font-size:19px;margin:12px 0 4px}p{color:#8b95a5;font-size:13.5px;margin:0 0 18px;line-height:1.6}
input{width:100%;padding:14px;border-radius:12px;border:1px solid #2f3846;background:#0f1216;color:#fff;font-size:22px;letter-spacing:.3em;text-align:center}
button{width:100%;margin-top:12px;padding:14px;border-radius:12px;border:0;background:linear-gradient(90deg,#22c55e,#3b82f6);color:#fff;font-size:16px;font-weight:800}
.err{color:#f87171;font-size:13px;margin-top:10px;min-height:1.4em}
</style></head><body><form method="POST" action="/app/login">
<img src="/app/assets/logo.png" alt=""><h1>Shardhub</h1>
<p>${t(hasCode ? 'アプリで決めた「秘密のコード」を入れてください。' : 'まだ秘密のコードが決まっていません。パソコンのアプリの「設定 → スマホ・連携」で決めてください。')}</p>
${hasCode ? '<input name="code" type="password" inputmode="text" autocomplete="current-password" autofocus required maxlength="32"><button>' + t('ひらく') + '</button>' : ''}
<div class="err">${t(msg || '')}</div></form></body></html>`;
}

// スマホのブラウザでは使えない(パソコンの画面にダイアログが出てしまう)もの
const REMOTE_BLOCK = /^(pick|open(?!Url)|show|setIcon$|reloadWindow$|quitApp$|exportMrpack$|importServer$|addAddonFiles$|createShortcut|exportTheme$|importTheme$)/;

class WebPanel {
  constructor(manager, extras) {
    this.m = manager;
    this.x = extras;
    this.server = null;
    this.logIndex = new Map(); // id -> 全体で何行目まで来たか
    manager.on('log', (id) => this.logIndex.set(id, (this.logIndex.get(id) || 0) + 1));
  }

  settings() {
    const w = this.m.settings().web || {};
    return { enabled: !!w.enabled, port: Number(w.port) || 8123, token: w.token || '', codeHash: w.codeHash || '', salt: w.salt || '' };
  }

  /** フル機能(アプリと同じ画面)をつなぐ。main.js から呼ぶ */
  attachFull(opts) {
    this.full = opts; // { handlers: Map, lang(), look(), rendererDir }
    this.clients = new Set();
    this.fails = new Map(); // IP → { n, until }
  }

  /** アプリからのお知らせ(ログ・状態など)を、つないでいるスマホに流す */
  broadcast(channel, args) {
    if (!this.clients || !this.clients.size) return;
    const data = `data: ${JSON.stringify({ c: channel, a: args })}\n\n`;
    for (const res of this.clients) { try { res.write(data); } catch { /* */ } }
  }

  _session(w) { return crypto.createHash('sha256').update(`${w.token}:${w.codeHash}`).digest('base64url'); }
  _fullAuthed(req, w) {
    if (!w.codeHash) return false;
    const c = /(?:^|;\s*)mcsmfull=([^;]+)/.exec(req.headers.cookie || '');
    const a = Buffer.from(c ? decodeURIComponent(c[1]) : '');
    const b = Buffer.from(this._session(w));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  async _body(req, limit = 4 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  /** 画面の言語。アプリの設定に合わせる */
  _lang() { try { return this.full && this.full.lang() === 'en' ? 'en' : 'ja'; } catch { return 'ja'; } }

  async _handleFull(req, res, w, url) {
    const ip = req.socket.remoteAddress || '';
    const html = (code, body, headers = {}) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers }); res.end(body); };
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    const p = url.pathname;
    if (!this.full) return json(404, { error: 'not ready' });
    // ログインの前でも見えていいもの(ロゴ)
    if (p === '/app/assets/logo.png') return this._static(res, 'assets/logo.png');
    if (p === '/app/login' && req.method === 'POST') {
      const f = this.fails.get(ip) || { n: 0, until: 0 };
      if (f.until > Date.now()) return html(429, loginPage(`間違いが多いので、${Math.ceil((f.until - Date.now()) / 60000)}分ほど待ってください。`, true, this._lang()));
      const body = new URLSearchParams(await this._body(req, 4096));
      const code = String(body.get('code') || '');
      const hash = crypto.createHash('sha256').update(w.salt + code).digest('hex');
      const ok = w.codeHash && hash.length === w.codeHash.length && crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(w.codeHash));
      if (!ok) {
        f.n += 1;
        if (f.n >= 5) { f.until = Date.now() + 5 * 60 * 1000; f.n = 0; }
        this.fails.set(ip, f);
        await new Promise((r) => setTimeout(r, 600));
        return html(401, loginPage('コードが違います。', true, this._lang()));
      }
      this.fails.delete(ip);
      return html(303, '', { Location: '/app/', 'Set-Cookie': `mcsmfull=${encodeURIComponent(this._session(w))}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Strict` });
    }
    if (!this._fullAuthed(req, w)) {
      if (p.startsWith('/app/rpc/') || p === '/app/events') return json(401, { error: 'unauthorized' });
      return html(200, loginPage('', !!w.codeHash, this._lang()));
    }
    if (p === '/app/logout') return html(303, '', { Location: '/app/', 'Set-Cookie': 'mcsmfull=; Path=/; Max-Age=0' });
    if (p === '/app/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 2000\n\n');
      this.clients.add(res);
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* */ } }, 20000);
      req.on('close', () => { clearInterval(ping); this.clients.delete(res); });
      return undefined;
    }
    if (p.startsWith('/app/rpc/') && req.method === 'POST') {
      const name = p.slice('/app/rpc/'.length);
      const fn = this.full.handlers.get(name);
      if (!fn) return json(404, { error: 'unknown' });
      if (REMOTE_BLOCK.test(name)) return json(200, { error: 'これはパソコンのアプリで操作してください(スマホからは使えません)' });
      let args = [];
      try { args = JSON.parse((await this._body(req)) || '{}').args || []; } catch { return json(400, { error: 'bad request' }); }
      try { return json(200, { result: await fn(...args) }); } catch (err) { return json(200, { error: err && err.message ? err.message : String(err) }); }
    }
    if (p === '/app' ) return html(302, '', { Location: '/app/' });
    if (p === '/app/' || p === '/app/index.html') {
      let s = fs.readFileSync(path.join(this.full.rendererDir, 'index.html'), 'utf8');
      const boot = { lang: this.full.lang(), look: this.full.look() };
      s = s.replace('<head>', `<head><base href="/app/"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><script>window.MCSM_REMOTE=${JSON.stringify(boot)}</script><script src="remote-api.js"></script>`);
      s = s.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/i, '');
      return html(200, s);
    }
    if (p.startsWith('/app/')) return this._static(res, p.slice('/app/'.length));
    return json(404, { error: 'not found' });
  }

  _static(res, rel) {
    const base = path.resolve(this.full.rendererDir);
    const file = path.resolve(base, decodeURIComponent(rel));
    if (!file.startsWith(base + path.sep)) { res.writeHead(403); return res.end(); }
    const type = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.html': 'text/html', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json', '.mp4': 'video/mp4', '.jpg': 'image/jpeg' }[path.extname(file).toLowerCase()] || 'application/octet-stream';
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': type + (/text|javascript|json/.test(type) ? '; charset=utf-8' : ''), 'Cache-Control': 'no-cache' });
      res.end(buf);
    });
    return undefined;
  }

  async apply() {
    const w = this.settings();
    if (w.enabled && !w.token) {
      w.token = crypto.randomBytes(12).toString('base64url');
      this.m.setSettings({ web: { ...this.m.settings().web, token: w.token } });
    }
    await this.stop();
    if (w.enabled) await this.start(w);
    return this.status();
  }

  status() {
    const w = this.settings();
    return { enabled: w.enabled, running: !!this.server, port: w.port, token: w.token, hasCode: !!w.codeHash, clients: this.clients ? this.clients.size : 0, error: this.error || null };
  }

  stop() {
    return new Promise((resolve) => {
      if (!this.server) return resolve();
      this.server.close(() => resolve());
      this.server = null;
    });
  }

  start(w) {
    this.error = null;
    return new Promise((resolve) => {
      const srv = http.createServer((req, res) => this._handle(req, res, w).catch((e) => {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }));
      srv.on('error', (e) => { this.error = e.code === 'EADDRINUSE' ? `ポート ${w.port} はほかで使われています` : e.message; this.server = null; resolve(); });
      srv.listen(w.port, '0.0.0.0', () => { this.server = srv; resolve(); });
    });
  }

  _authed(req, w) {
    const url = new URL(req.url, 'http://x');
    const fromQuery = url.searchParams.get('t');
    const cookie = /(?:^|;\s*)mcsm=([^;]+)/.exec(req.headers.cookie || '');
    const given = fromQuery || (cookie && decodeURIComponent(cookie[1])) || '';
    const a = Buffer.from(given);
    const b = Buffer.from(w.token);
    return a.length === b.length && b.length > 0 && crypto.timingSafeEqual(a, b);
  }

  async _handle(req, res, w) {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/app' || url.pathname.startsWith('/app/')) return this._handleFull(req, res, w, url);
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    if (!this._authed(req, w)) {
      if (url.pathname.startsWith('/api/')) return json(401, { error: 'unauthorized' });
      res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
      const need = 'アプリの「設定 → スマホから操作」に出ているURL(合言葉つき)を開いてください。';
      return res.end(`<meta name="viewport" content="width=device-width"><p style="font-family:sans-serif;padding:20px">Shardhub: ${this._lang() === 'en' ? i18n.tr(need) : need}</p>`);
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
      if (url.searchParams.get('t')) headers['Set-Cookie'] = `mcsm=${encodeURIComponent(w.token)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Strict`;
      res.writeHead(200, headers);
      return res.end(page(this._lang()));
    }
    const parts = url.pathname.split('/').filter(Boolean); // api, ...
    if (parts[0] !== 'api') return json(404, { error: 'not found' });
    if (parts[1] === 'state') {
      const st = this.m.state();
      const all = [st.proxy, ...st.servers].filter(Boolean);
      return json(200, {
        servers: all.map((e) => ({
          id: e.id,
          name: e.id === PROXY_ID ? 'プロキシ' : e.displayName || e.name,
          status: e.status,
          page: e.id === PROXY_ID || !e.standalone ? 'hub' : 'standalone',
          info: e.id === PROXY_ID ? `Velocity / ポート ${e.port}` : `${e.type} ${e.mcVersion} / ポート ${e.port}`,
          players: this.x.onlinePlayers(e.id),
        })),
      });
    }
    const id = parts[1];
    if (!this.m.entry(id)) return json(404, { error: 'サーバーが見つかりません' });
    const action = parts[2];
    if (req.method === 'GET' && action === 'logs') {
      const lines = this.m.getLogs(id);
      const total = this.logIndex.get(id) || lines.length;
      const since = Number(url.searchParams.get('since')) || 0;
      const firstIndex = total - lines.length; // ログはMAX_LOGで古いものが消える
      if (since < firstIndex || since > total || since === 0) return json(200, { lines: lines.slice(-300), next: total, reset: true });
      return json(200, { lines: lines.slice(since - firstIndex), next: total });
    }
    if (req.method !== 'POST') return json(405, { error: 'method' });
    if (action === 'start') { this.m.start(id).catch(() => {}); return json(200, { ok: true }); }
    if (action === 'stop') { this.m.stop(id).catch(() => {}); return json(200, { ok: true }); }
    if (action === 'restart') { this.m.restart(id).catch(() => {}); return json(200, { ok: true }); }
    if (action === 'command') {
      const body = await new Promise((resolve) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > 5000) req.destroy(); }); req.on('end', () => resolve(b)); });
      let cmd = '';
      try { cmd = String(JSON.parse(body).cmd || ''); } catch { /* */ }
      this.m.command(id, cmd.slice(0, 500));
      return json(200, { ok: true });
    }
    return json(404, { error: 'not found' });
  }
}

module.exports = { WebPanel };
