/**
 * Fixed-window rate limiting (S-5: no login throttling; S6.4: the public Request-access POST).
 *
 * In-memory on purpose: APIserver runs as one process on the server PC (R-25), and no new
 * dependency is needed. If it is ever scaled out, move the counters to MySQL or Redis.
 *
 * Client IP: behind the Cloudflare Tunnel every request arrives from the tunnel's local address,
 * so set TRUST_CF_CONNECTING_IP=1 there to key on Cloudflare's `CF-Connecting-IP` header. Leave it
 * unset anywhere the API is reachable directly, or that header could be forged.
 */
const buckets = new Map(); // key -> { count, resetAt }

function clientIp(req) {
  if (process.env.TRUST_CF_CONNECTING_IP === '1' && req.headers['cf-connecting-ip']) return String(req.headers['cf-connecting-ip']);
  return req.socket?.remoteAddress || req.ip || 'unknown';
}

function hit(key, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.resetAt <= now) { b = { count: 0, resetAt: now + windowMs }; buckets.set(key, b); }
  b.count += 1;
  return b;
}
function peek(key) {
  const b = buckets.get(key);
  return b && b.resetAt > Date.now() ? b : null;
}

// Drop expired windows so the map cannot grow without bound.
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
}, 60_000).unref();

function tooMany(res, b, message) {
  const retry = Math.max(1, Math.ceil((b.resetAt - Date.now()) / 1000));
  res.set('Retry-After', String(retry));
  return res.status(429).json({ error: message, retry_after_s: retry });
}

/**
 * Login throttle: counts FAILED attempts only (a 401 from the handler), per IP+email and per IP.
 * While a key is over its limit every attempt is refused, the correct password included, so a
 * guess that happens to be right gives the attacker no signal.
 */
function loginLimiter({ scope, windowMs = 15 * 60_000, perAccount = 10, perIp = 30 } = {}) {
  return (req, res, next) => {
    const ip = clientIp(req);
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 255);
    const kAcct = `login:${scope}:acct:${ip}:${email}`;
    const kIp = `login:${scope}:ip:${ip}`;
    const msg = 'Too many failed sign-in attempts. Try again later.';
    const a = peek(kAcct); if (a && a.count >= perAccount) return tooMany(res, a, msg);
    const i = peek(kIp); if (i && i.count >= perIp) return tooMany(res, i, msg);
    res.on('finish', () => {
      if (res.statusCode === 401) { hit(kAcct, windowMs); hit(kIp, windowMs); }
    });
    next();
  };
}

/** Plain per-IP limiter: every request counts (public, unauthenticated endpoints). */
function ipLimiter({ name, windowMs, max, message }) {
  return (req, res, next) => {
    const b = hit(`ip:${name}:${clientIp(req)}`, windowMs);
    if (b.count > max) return tooMany(res, b, message);
    next();
  };
}

module.exports = { loginLimiter, ipLimiter, _buckets: buckets };
