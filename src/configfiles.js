// サーバーの設定ファイルを書き換える小さな道具たち
const fs = require('fs');
const path = require('path');

/** server.properties のキーを書き換える(なければ追加) */
async function setProperties(file, values) {
  let lines = [];
  try { lines = (await fs.promises.readFile(file, 'utf8')).split(/\r?\n/); } catch { /* 新規 */ }
  const left = new Map(Object.entries(values).map(([k, v]) => [k, String(v)]));
  lines = lines.map((line) => {
    const m = /^([^#=\s][^=]*)=/.exec(line);
    if (m && left.has(m[1].trim())) {
      const key = m[1].trim();
      const v = left.get(key);
      left.delete(key);
      return `${key}=${v}`;
    }
    return line;
  });
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  for (const [k, v] of left) lines.push(`${k}=${v}`);
  await fs.promises.writeFile(file, lines.join('\n') + '\n');
}

/**
 * YAMLの「velocity:」または「velocity-support:」ブロックを探して
 * enabled / online-mode / secret を書き換える。書き換えたらtrue。
 */
function patchVelocityYaml(text, secret, enabled = true) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^\s*velocity(-support)?:\s*$/.test(l));
  if (start < 0) return null;
  const baseIndent = lines[start].match(/^\s*/)[0].length;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') continue;
    const indent = line.match(/^\s*/)[0].length;
    if (indent <= baseIndent) break;
    const pad = ' '.repeat(indent);
    if (/^\s*enabled:/.test(line)) lines[i] = `${pad}enabled: ${enabled ? 'true' : 'false'}`;
    else if (/^\s*online-mode:/.test(line)) lines[i] = `${pad}online-mode: true`;
    else if (/^\s*secret:/.test(line)) lines[i] = `${pad}secret: '${secret}'`;
  }
  return lines.join('\n');
}

/** Paperのフォルダ内でVelocity転送を有効化する */
async function patchVelocityForwarding(serverDir, secret, enabled = true) {
  const candidates = [path.join(serverDir, 'config', 'paper-global.yml'), path.join(serverDir, 'paper.yml')];
  for (const file of candidates) {
    let text;
    try { text = await fs.promises.readFile(file, 'utf8'); } catch { continue; }
    const patched = patchVelocityYaml(text, secret, enabled);
    if (patched != null) {
      await fs.promises.writeFile(file, patched);
      return file;
    }
  }
  return null;
}

/** Proxy Compatible Forge の設定に転送キーを書き込む */
async function patchPcfConfig(serverDir, secret) {
  for (const name of ['proxy-compatible-forge.toml', 'pcf-common.toml']) {
    const file = path.join(serverDir, 'config', name);
    let text;
    try { text = await fs.promises.readFile(file, 'utf8'); } catch { continue; }
    let section = '';
    let changed = false;
    const out = text.split(/\r?\n/).map((line) => {
      const sec = /^\s*\[([^\]]+)\]/.exec(line);
      if (sec) { section = sec[1]; return line; }
      const m = /^(\s*)(forwardingSecret|secret)\s*=/.exec(line);
      if (m) { changed = true; return `${m[1]}${m[2]} = "${secret}"`; }
      const en = /^(\s*)enabled\s*=\s*false\s*$/.exec(line);
      if (en && /forward/i.test(section)) return `${en[1]}enabled = true`;
      return line;
    });
    if (changed) {
      await fs.promises.writeFile(file, out.join('\n'));
      return file;
    }
  }
  return null;
}

function fabricProxyToml(secret) {
  return [
    'hackOnlineMode = true',
    'hackEarlySend = false',
    'hackMessageChain = true',
    'disconnectMessage = "プロキシ(ハブ)経由で接続してください"',
    `secret = "${secret}"`,
    '',
  ].join('\n');
}

function velocityToml({ port, servers, hubId, tryList }) {
  const order = tryList || (hubId ? [hubId] : []);
  const serverLines = servers.map((s) => `${s.id} = "127.0.0.1:${s.port}"`).join('\n');
  return `# このファイルは MC Server Manager が起動のたびに作り直します。
config-version = "2.7"
bind = "0.0.0.0:${port}"
motd = "<#4ade80>MC Server Manager Network"
show-max-players = 100
online-mode = true
force-key-authentication = false
prevent-client-proxy-connections = false
player-info-forwarding-mode = "modern"
forwarding-secret-file = "forwarding.secret"
announce-forge = false
kick-existing-players = false
ping-passthrough = "DISABLED"
sample-players-in-ping = false
enable-player-address-logging = true

[servers]
${serverLines}
try = [${order.map((id) => `"${id}"`).join(', ')}]

[forced-hosts]

[advanced]
compression-threshold = 256
compression-level = -1
login-ratelimit = 3000
connection-timeout = 5000
read-timeout = 30000
haproxy-protocol = false
tcp-fast-open = false
bungee-plugin-message-channel = true
show-ping-requests = false
failover-on-unexpected-server-disconnect = true
announce-proxy-commands = true
log-command-executions = false
log-player-connections = true
accepts-transfers = false

[query]
enabled = false
port = ${port}
map = "Velocity"
show-plugins = false
`;
}

module.exports = { patchPcfConfig, setProperties, patchVelocityYaml, patchVelocityForwarding, fabricProxyToml, velocityToml };
