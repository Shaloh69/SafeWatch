const { validationResult } = require('express-validator');

// express-validator has been a package.json dependency since before this
// audit but was never actually imported anywhere (SAFEWATCH_AUDIT_AND_
// MAINTENANCE.md §1.1, "are student_id, camera_id, etc. actually validated
// as the right type/range before hitting a query?" -- they weren't). This is
// the shared "did the validators declared on this route pass?" check --
// pair it with express-validator's own param()/body() chains on the route.
function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ error: errors.array()[0].msg, errors: errors.array() });
  }
  next();
}

module.exports = { validate };
