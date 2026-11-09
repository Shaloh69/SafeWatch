// Creates one admin account in the DB named by server/APIserver/.env. Inputs come from the
// environment (NEW_ADMIN_EMAIL, NEW_ADMIN_NAME, NEW_ADMIN_PASSWORD) so the password never appears on a
// command line. Leaves an existing account with that email untouched. Prints no secret.
'use strict';
const path = require('path');
const { createRequire } = require('module');
const apiDir = path.resolve(__dirname, '../../server/APIserver');
const r = createRequire(path.join(apiDir, 'package.json'));
r('dotenv').config({ path: path.join(apiDir, '.env') });
const bcrypt = r('bcryptjs');
const { query } = require(path.join(apiDir, 'src/db'));

(async () => {
  const { NEW_ADMIN_EMAIL: email, NEW_ADMIN_NAME: name, NEW_ADMIN_PASSWORD: pw } = process.env;
  if (!email || !name || !pw || pw.length < 16) throw new Error('NEW_ADMIN_EMAIL, NEW_ADMIN_NAME and a 16+ char NEW_ADMIN_PASSWORD are required');
  const [existing] = await query('SELECT id FROM admin_users WHERE email = ?', [email]);
  if (existing) { console.log(`admin ${email} already exists (id ${existing.id}); unchanged`); process.exit(0); }
  const hash = await bcrypt.hash(pw, 12);
  const res = await query('INSERT INTO admin_users (name, email, password_hash) VALUES (?, ?, ?)', [name, email, hash]);
  console.log(`admin ${email} created (id ${res.insertId}) in ${process.env.DB_NAME}`);
  process.exit(0);
})().catch((e) => { console.error('create-admin failed: ' + e.message); process.exit(1); });
