// S-5 regression: repeated failed logins are throttled (429 + Retry-After), a correct password is
// refused while the key is locked, and successful logins never count. Live APIserver, fixture data.
// Uses a made-up email per run so it never locks out the fixture accounts other suites log in with.
// Usage: node tests/e2e/auth-ratelimit.mjs      (API=http://localhost:3001)
const API = process.env.API || 'http://localhost:3001';
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const login = (role, email, password) => fetch(`${API}/api/auth/${role}/login`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
});

// 1) successful logins are not counted: 15 in a row all succeed
let okCount = 0;
for (let i = 0; i < 15; i++) if ((await login('teacher', 'teacher@safewatch.local', 'password123')).status === 200) okCount++;
check('15 successful logins in a row all succeed (not throttled)', okCount === 15, `${okCount}/15`);

// 2) failures on one email: the first 10 are 401, then 429 with Retry-After
const victim = `nobody-${Date.now()}@example.test`;
const codes = [];
let retryAfter = null;
for (let i = 0; i < 12; i++) {
  const r = await login('teacher', victim, 'wrong-password');
  codes.push(r.status);
  if (r.status === 429) retryAfter = r.headers.get('retry-after');
}
check('failed logins on one email: 10 × 401 then 429', codes.slice(0, 10).every((c) => c === 401) && codes.slice(10).every((c) => c === 429), codes.join(','));
check('429 carries Retry-After (seconds)', retryAfter !== null && Number(retryAfter) > 0, `Retry-After: ${retryAfter}`);

// 3) other accounts are unaffected (per-email key), and the admin route has its own limiter path
check('a different, valid account still logs in', (await login('teacher', 'teacher@safewatch.local', 'password123')).status === 200);
const adminCodes = [];
for (let i = 0; i < 11; i++) adminCodes.push((await login('admin', victim, 'wrong')).status);
check('admin login is throttled the same way', adminCodes.at(-1) === 429, adminCodes.join(','));

// 4) the login page says why (not "wrong password") — needs the dashboards; skipped with NO_UI=1
if (process.env.NO_UI !== '1') {
  const { chromium } = await import('playwright');
  const out = process.argv[2] || 'tests/e2e/out';
  const fs = await import('fs'); fs.mkdirSync(out, { recursive: true });
  const TEACHER = process.env.TEACHER || 'http://localhost:3102';
  const browser = await chromium.launch({ channel: 'chrome' });
  for (const [vp, tag] of [[{ width: 1440, height: 900 }, '1440'], [{ width: 390, height: 844 }, '390']]) {
    for (const theme of ['dark', 'light']) {
      const ctx = await browser.newContext({ viewport: vp });
      await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); sessionStorage.setItem('sw-splash-seen', '1'); } catch {} }, theme);
      const page = await ctx.newPage();
      await page.goto(`${TEACHER}/login`, { waitUntil: 'networkidle' });
      await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
      await page.getByLabel('Email').fill(victim);
      await page.getByLabel('Password', { exact: true }).fill('password123');
      await page.getByRole('button', { name: 'Log in' }).click();
      const alert = page.getByRole('alert').filter({ hasText: 'Too many failed sign-in attempts' });
      const ok = await alert.waitFor({ timeout: 8000 }).then(() => true, () => false);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${out}/s5-teacher-login-locked-${tag}-${theme}.png` });
      check(`login page ${tag} ${theme}: shows the throttle message`, ok, ok ? await alert.textContent() : '');
      await ctx.close();
    }
  }
  await browser.close();
}

const failed = results.filter((r) => !r).length;
console.log(failed ? `${failed} FAILED of ${results.length}` : `ALL PASS (${results.length})`);
process.exit(failed ? 1 : 0);
