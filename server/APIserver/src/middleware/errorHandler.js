const winston = require('winston');

const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(winston.format.timestamp(), winston.format.simple()),
  transports: [new winston.transports.Console()],
});

// Every route previously did catch (e) { res.status(500).json({ error: e.message }) }
// for its unexpected-failure fallback -- meaning raw MySQL error text (column
// names, constraint names, sometimes query fragments) went straight to the
// browser (SAFEWATCH_AUDIT_AND_MAINTENANCE.md §1.1, "decide if leaking raw DB
// error messages to the client is acceptable, and centralize if not"). Routes
// now call next(e) for that fallback case instead; this is the one place that
// decides what the client actually sees. Deliberate, expected error responses
// (404s, 409s, 400s) stay as direct res.status(...).json(...) calls in each
// route -- only the *unexpected* 500 case funnels through here.
function errorHandler(err, req, res, _next) {
  logger.error(`${req.method} ${req.originalUrl} — ${err.stack || err.message}`);
  res.status(err.status || 500).json({ error: 'Internal server error' });
}

module.exports = { errorHandler };
