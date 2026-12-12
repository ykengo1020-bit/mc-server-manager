// スマホのブラウザから操作するための小さなWebサーバー (同じWi-Fi / LAN の中だけ)
const http = require('http');
const crypto = require('crypto');

const PROXY_ID = 'proxy';

function page() {
  return `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>MC Server Manager</title><meta name="theme-color" content="#14171d">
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
<header><button id="back" style="display:none">‹ 戻る</button><h1 id="title">サーバー</h1><button id="reload">更新</button></header>
<div id="app" class="list"></div>
<script>
const $=(s)=>document.querySelector(s);const app=$('#app');let cur=null,since=0,timer=null;
const LABEL={running:'稼働中',starting:'起動中…',stopping:'停止中…',stopped:'停止'};
async function api(p,opt){const r=await fetch('/api/'+p,Object.assign({headers:{'Content-Type':'application/json'}},opt||{}));if(r.status===401){app.innerHTML='<div class="err">合言葉が違うか、期限切れです。アプリの設定に出ているURLを開き直してください。</div>';throw 0;}const j=await r.json();if(!r.ok)throw new Error(j.error||'エラー');return j;}
function esc(s){return String(s).replace(/[&<>"]/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
async function act(id,a){try{await api(id+'/'+a,{method:'POST'});}catch(e){if(e)alert(e.message);}setTimeout(cur?openServer.bind(null,cur,true):list,600);}
async function list(){cur=null;clearInterval(timer);$('#back').style.display='none';$('#title').textContent='サーバー';
 const s=await api('state');app.className='list';
 app.innerHTML=s.servers.map((e)=>'<div class="card '+e.status+'"><div class="row" onclick="openServer(\\''+e.id+'\\')"><span class="dot"></span><span class="name">'+esc(e.name)+'</span><span class="sub">'+LABEL[e.status]+' ›</span></div>'+
 '<div class="sub">'+esc(e.info)+(e.page==='standalone'?'<span class="tag">単体</span>':'')+'</div>'+(e.players.length?'<div class="players">● '+e.players.map(esc).join(', ')+'</div>':'')+
 '<div class="btns"><button class="go" '+(e.status!=='stopped'?'disabled':'')+' onclick="act(\\''+e.id+'\\',\\'start\\')">起動</button><button class="stop" '+(e.status==='stopped'?'disabled':'')+' onclick="act(\\''+e.id+'\\',\\'stop\\')">停止</button><button '+(e.status!=='running'?'disabled':'')+' onclick="act(\\''+e.id+'\\',\\'restart\\')">再起動</button></div></div>').join('')||'<div class="sub">サーバーがありません</div>';
 timer=setInterval(()=>{if(!cur)list().catch(()=>{});},5000);}
async function openServer(id,keep){cur=id;clearInterval(timer);if(!keep)since=0;$('#back').style.display='';const s=await api('state');const e=s.servers.find((x)=>x.id===id);if(!e)return list();$('#title').textContent=e.name;
 if(!keep||!$('#con')){app.className='list';app.innerHTML='<div class="card '+e.status+'" id="srv"></div>';}
 $('#srv').className='card '+e.status;
 $('#srv').innerHTML='<div class="row"><span class="dot"></span><span class="name">'+esc(e.name)+'</span><span class="sub">'+LABEL[e.status]+'</span></div><div class="sub">'+esc(e.info)+'</div>'+(e.players.length?'<div class="players">● '+e.players.map(esc).join(', ')+'</div>':'')+
 '<div class="btns"><button class="go" '+(e.status!=='stopped'?'disabled':'')+' onclick="act(\\''+id+'\\',\\'start\\')">起動</button><button class="stop" '+(e.status==='stopped'?'disabled':'')+' onclick="act(\\''+id+'\\',\\'stop\\')">停止</button><button '+(e.status!=='running'?'disabled':'')+' onclick="act(\\''+id+'\\',\\'restart\\')">再起動</button></div>'+
 '<div class="con" id="con"></div><form class="send" id="f"><input id="cmd" placeholder="コマンド (例: say こんにちは)" autocomplete="off" autocapitalize="off"><button>送信</button></form>';
 $('#f').onsubmit=async(ev)=>{ev.preventDefault();const c=$('#cmd').value.trim();if(!c)return;$('#cmd').value='';try{await api(id+'/command',{method:'POST',body:JSON.stringify({cmd:c})});}catch(e){if(e)alert(e.message);}poll();};
 since=0;await poll();timer=setInterval(()=>{if(cur===id)poll().catch(()=>{});},2000);}
async function poll(){if(!cur)return;const r=await api(cur+'/logs?since='+since);const c=$('#con');if(!c)return;const atBottom=c.scrollHeight-c.scrollTop-c.clientHeight<40;if(r.reset)c.textContent='';c.textContent+=r.lines.join('\\n')+(r.lines.length?'\\n':'');since=r.next;if(atBottom)c.scrollTop=c.scrollHeight;}
$('#back').onclick=()=>list();$('#reload').onclick=()=>cur?openServer(cur):list();
list().catch((e)=>{if(e)app.innerHTML='<div class="err">'+esc(e.message)+'</div>';});
</script></body></html>`;
}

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
    return { enabled: !!w.enabled, port: Number(w.port) || 8123, token: w.token || '' };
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
    return { enabled: w.enabled, running: !!this.server, port: w.port, token: w.token, error: this.error || null };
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
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    if (!this._authed(req, w)) {
      if (url.pathname.startsWith('/api/')) return json(401, { error: 'unauthorized' });
      res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<meta name="viewport" content="width=device-width"><p style="font-family:sans-serif;padding:20px">MC Server Manager: アプリの「設定 → スマホから操作」に出ているURL(合言葉つき)を開いてください。</p>');
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
      if (url.searchParams.get('t')) headers['Set-Cookie'] = `mcsm=${encodeURIComponent(w.token)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Strict`;
      res.writeHead(200, headers);
      return res.end(page());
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
