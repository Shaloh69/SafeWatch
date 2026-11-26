// proxy.js connection-leak test (2026-11-26: vf ran out of memory, 15 GB of kernel socket buffers held by proxy.js
// connections to the API that browsers had abandoned). Runs a FAKE upstream (no SafeWatch service involved), starts the
// given proxy.js on free localhost ports, then:
//   1. 20 clients each start a 50 MB download through the proxy, read ~64 KB and hang up (a video seek / closed tab);
//   2. 10 WebSocket-style upgrades through the proxy, then the client closes CLEANLY (FIN, not an error).
// Pass = every upstream connection the proxy opened for them is closed again within a few seconds.
// Usage: node deploy/server-pc/proxy-leak-test.mjs [path/to/proxy.js]
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const proxyFile = process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), 'proxy.js');
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

// ---- fake upstream: /api/video streams 50 MB (backpressure-aware), /socket.io/ upgrades and echoes
const upstreamSockets = new Set();
const upstream = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'video/mp4' });
  const chunk = Buffer.alloc(64 * 1024, 7);
  let sent = 0;
  const pump = () => { while (sent < 50 * 1024 * 1024) { sent += chunk.length; if (!res.write(chunk)) { res.once('drain', pump); return; } } res.end(); };
  pump();
});
upstream.on('connection', (s) => { upstreamSockets.add(s); s.on('close', () => upstreamSockets.delete(s)); });
upstream.on('upgrade', (req, socket) => {
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
  socket.on('data', (d) => socket.write(d));
  socket.on('end', () => socket.end());   // a well-behaved server answers a FIN with a FIN
});
const API = await freePort();
await new Promise((r) => upstream.listen(API, '127.0.0.1', r));

const [PUB, TAIL, PADM] = [await freePort(), await freePort(), await freePort()];
const proxy = spawn(process.execPath, [proxyFile], {
  env: { ...process.env, API_PORT: String(API), ADMIN_PORT: String(API), TEACHER_PORT: String(API), PUBLIC_PORT: String(PUB), TAILNET_PORT: String(TAIL), PUBLIC_ADMIN_PORT: String(PADM) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
proxy.stderr.on('data', (d) => process.stderr.write(`[proxy] ${d}`));
await sleep(800);

try {
  // 1. aborted downloads
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => {
      const req = http.get({ host: '127.0.0.1', port: PUB, path: '/api/video' }, (res) => {
        let got = 0;
        res.on('data', (d) => { got += d.length; if (got >= 64 * 1024) { req.destroy(); resolve(); } });
      });
      req.on('error', () => resolve());
    });
  }
  await sleep(3000);
  const afterAborts = upstreamSockets.size;
  check('20 downloads abandoned mid-stream: the proxy closed its upstream connections', afterAborts === 0, `${afterAborts} upstream connection(s) still open`);

  // 2. clean WebSocket closes
  const before = upstreamSockets.size;
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => {
      const s = net.connect(PUB, '127.0.0.1', () => {
        s.write('GET /socket.io/?EIO=4&transport=websocket HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n');
      });
      s.once('data', () => { s.end(); resolve(); });   // got the 101: close cleanly
      s.on('error', () => resolve());
    });
  }
  await sleep(3000);
  const afterWs = upstreamSockets.size - before;
  check('10 WebSockets closed cleanly by the client: their upstream sides closed too', afterWs === 0, `${afterWs} upstream socket(s) still open`);

  // 3. a normal request still works end to end
  const full = await new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port: PUB, path: '/api/video' }, (res) => { let n = 0; res.on('data', (d) => { n += d.length; }); res.on('end', () => resolve(n)); }).on('error', () => resolve(-1));
  });
  check('a complete download through the proxy still arrives whole (50 MB)', full === 50 * 1024 * 1024, `${full} bytes`);
} finally {
  proxy.kill();
  upstream.close();
  for (const s of upstreamSockets) s.destroy();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed (${path.basename(proxyFile)})`);
process.exit(failed ? 1 : 0);
