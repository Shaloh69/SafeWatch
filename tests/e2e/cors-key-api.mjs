// S-8 (S2.5): browsers may read APIserver responses only from the dashboards' origins, and the machine key is refused
// cleanly whatever its length. Live APIserver, no data touched. Production is same-origin (CORS never applies there);
// the dev dashboards on gk (ADMIN/TEACHER) are cross-origin and must keep working.
// The positive internal-key case runs on vf (the key never leaves it): deploy/dev-hosts/vf-internal-key-check.ps1.
// Usage: node tests/e2e/cors-key-api.mjs
const API = process.env.API || 'http://localhost:3001';
const ADMIN = new URL(process.env.ADMIN || 'http://localhost:3100').origin;
const TEACHER = new URL(process.env.TEACHER || 'http://localhost:3102').origin;
const EVIL = 'https://evil.example';
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const acao = (r) => r.headers.get('access-control-allow-origin');
const preflight = (origin, path = '/api/auth/teacher/login') => fetch(`${API}${path}`, { method: 'OPTIONS', headers: {
  Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,authorization' } });

for (const [label, origin] of [['admin dashboard', ADMIN], ['teacher dashboard', TEACHER]]) {
  const p = await preflight(origin);
  check(`preflight from the ${label} (${origin}) → allowed, origin echoed`, p.status < 300 && acao(p) === origin, `${p.status} ${acao(p)}`);
}
const pe = await preflight(EVIL);
check('preflight from another site → no Access-Control-Allow-Origin (the browser blocks the call)', !acao(pe), `${pe.status} ${acao(pe)}`);
const ge = await fetch(`${API}/health`, { headers: { Origin: EVIL } });
check('GET from another site → served, but no Access-Control-Allow-Origin (the page cannot read it)', ge.status === 200 && !acao(ge), `${ge.status} ${acao(ge)}`);
const gn = await fetch(`${API}/health`);
check('no Origin (server-to-server, curl) → 200', gn.status === 200);
const sp = await fetch(`${API}/socket.io/?EIO=4&transport=polling`, { headers: { Origin: EVIL } });
check('Socket.IO polling from another site → no Access-Control-Allow-Origin', !acao(sp), `${sp.status} ${acao(sp)}`);
const sa = await fetch(`${API}/socket.io/?EIO=4&transport=polling`, { headers: { Origin: ADMIN } });
check('Socket.IO polling from the admin dashboard → origin echoed', acao(sa) === ADMIN, `${sa.status} ${acao(sa)}`);

const relay = (key) => fetch(`${API}/api/internal/events`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key !== undefined ? { 'x-internal-key': key } : {}) },
  body: JSON.stringify({ event: 'attendance:marked', payload: {} }) }).then((r) => r.status);
for (const [label, key] of [['no key', undefined], ['empty key', ''], ['1-char key', 'x'], ['4 KB key', 'k'.repeat(4096)], ['wrong 64-char key', 'f'.repeat(64)]]) {
  const s = await relay(key);
  check(`internal relay with ${label} → 401 (never a 500)`, s === 401, `${s}`);
}

const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
