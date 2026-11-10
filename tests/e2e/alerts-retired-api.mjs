// R-9: unsupervised (outside-class) alerts are retired. Their table stays for history, readable by admins only:
// GET /api/alerts used to return EVERY camera's rows to any teacher (no S-3 scope), and no dashboard reads it now.
// Live APIserver + fixture DB. Usage: node tests/e2e/alerts-retired-api.mjs
const API = process.env.API || 'http://localhost:3001';
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const login = async (role) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json()).token;
const get = async (token) => { const r = await fetch(`${API}/api/alerts`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }); return { s: r.status, b: await r.json().catch(() => null) }; };

const admin = await login('admin'), teacher = await login('teacher');
check('no token → 401', (await get(null)).s === 401);
const t = await get(teacher);
check('teacher → 403 (history is admin-only; it had no class scope)', t.s === 403, `${t.s}`);
const a = await get(admin);
check('admin → 200, the history list (fixture rows)', a.s === 200 && Array.isArray(a.b), `${a.s} rows ${Array.isArray(a.b) ? a.b.length : '-'}`);
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
// exitCode, not process.exit(): exiting while fetch's keep-alive sockets are open crashed Node on gk (0xC0000409)
process.exitCode = failed ? 1 : 0;
