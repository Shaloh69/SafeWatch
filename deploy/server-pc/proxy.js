// SafeWatch production front proxy for the server PC (no dependencies; Node >= 18).
//
// The dashboards are built with NEXT_PUBLIC_API_URL empty, so they call /api and /socket.io on their
// own origin. This proxy gives each audience one origin:
//
//   PUBLIC  127.0.0.1:8080  <- cloudflared (Quick Tunnel)   /api, /socket.io -> API;  else -> Teacher Portal
//           Admin login is refused here (404): the Admin Console is reachable only over Tailscale.
//           CF-Connecting-IP is set by Cloudflare and passed through (API: TRUST_CF_CONNECTING_IP=1).
//   TAILNET 0.0.0.0:4080    <- Tailscale (firewall rule)      /api, /socket.io -> API;  else -> Admin Console
//           CF-Connecting-IP is OVERWRITTEN with the real peer address, so it cannot be forged here.
//   PUBLIC-ADMIN 127.0.0.1:8081 <- a SECOND Quick Tunnel, only while the owner turns it on (2026-11-13, for testing;
//           prod-services.ps1 -Action public-admin-on|off)   /api, /socket.io -> API;  else -> Admin Console.
//           CF-Connecting-IP passed through like PUBLIC, so the login limiter keys on each visitor (through 4080
//           every tunnel visitor would share one address and could lock the owner out).
//
// Ports come from the environment (defaults below). Run as a service (NSSM), see deploy/server-pc/README.md.
'use strict';
const http = require('http');
const net = require('net');
const { pipeline } = require('stream');

const API = +(process.env.API_PORT || 4001);
const ADMIN = +(process.env.ADMIN_PORT || 4100);
const TEACHER = +(process.env.TEACHER_PORT || 4102);
const PUBLIC_PORT = +(process.env.PUBLIC_PORT || 8080);
const TAILNET_PORT = +(process.env.TAILNET_PORT || 4080);
const PUBLIC_ADMIN_PORT = +(process.env.PUBLIC_ADMIN_PORT || 8081);

const isApi = (url) => url === '/api' || url.startsWith('/api/') || url.startsWith('/api?') || url.startsWith('/socket.io/') || url === '/health';
const peer = (req) => (req.socket.remoteAddress || '').replace(/^::ffff:/, '');

function headersFor(req, mode) {
  const h = { ...req.headers };
  if (mode === 'tailnet' || !h['cf-connecting-ip']) h['cf-connecting-ip'] = peer(req);
  h['x-forwarded-proto'] = mode === 'tailnet' ? 'http' : 'https';
  return h;
}

function blocked(req, mode) {
  return mode === 'public' && /^\/api\/auth\/admin(\/|$|\?)/.test(req.url);
}

function make(mode, appPort) {
  const server = http.createServer((req, res) => {
    if (blocked(req, mode)) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end('{"error":"Not found"}'); return; }
    const port = isApi(req.url) ? API : appPort;
    const up = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers: headersFor(req, mode) }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      // pipeline, not pipe: if the browser goes away mid-response, the upstream response is destroyed too
      pipeline(r, res, () => {});
    });
    up.on('error', () => { if (!res.headersSent) { res.writeHead(502, { 'Content-Type': 'text/plain' }); } res.end('SafeWatch: service unavailable'); });
    // 2026-11-26 (vf out of memory, 15 GB of kernel socket buffers): a client that hangs up before the response is
    // complete (video seek, tab closed, hls.js cancelling a segment) used to leave the API connection open forever,
    // the API writing into a socket nobody read. Now the upstream request dies with the client.
    res.on('close', () => { if (!res.writableFinished) up.destroy(); });
    pipeline(req, up, () => {});
  });
  // WebSocket upgrades (Socket.IO) go to the API only.
  server.on('upgrade', (req, socket, head) => {
    if (!req.url.startsWith('/socket.io/')) { socket.destroy(); return; }
    const up = net.connect(API, '127.0.0.1', () => {
      const h = headersFor(req, mode);
      let raw = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
      for (const [k, v] of Object.entries(h)) for (const one of [].concat(v)) raw += `${k}: ${one}\r\n`;
      up.write(raw + '\r\n'); if (head && head.length) up.write(head);
      up.pipe(socket); socket.pipe(up);
    });
    const close = () => { up.destroy(); socket.destroy(); };
    // either side closing (cleanly or not) closes the other: no half-open relays left behind
    up.on('error', close); socket.on('error', close);
    up.on('close', close); socket.on('close', close);
  });
  server.keepAliveTimeout = 65_000;
  return server;
}

make('public', TEACHER).listen(PUBLIC_PORT, '127.0.0.1', () => console.log(`public  127.0.0.1:${PUBLIC_PORT} -> teacher :${TEACHER}, api :${API}`));
make('tailnet', ADMIN).listen(TAILNET_PORT, '0.0.0.0', () => console.log(`tailnet 0.0.0.0:${TAILNET_PORT} -> admin :${ADMIN}, api :${API}`));
// Localhost only: reachable from outside solely through SafeWatchTunnelAdmin, when it exists.
make('public-admin', ADMIN).listen(PUBLIC_ADMIN_PORT, '127.0.0.1', () => console.log(`public-admin 127.0.0.1:${PUBLIC_ADMIN_PORT} -> admin :${ADMIN}, api :${API}`));
