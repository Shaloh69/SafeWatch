/**
 * SafeWatch — local dev seed data.
 *
 * Creates a default admin + teacher login (idempotent -- safe to re-run,
 * skips whatever email already exists) so a fresh local DB is immediately
 * usable without hand-crafting an account first. Not for anything but
 * local development -- these are known, published credentials.
 *
 * Usage: node scripts/seed-dev-data.js
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '..', '.env') });
require('./refuse-production')('seed-dev-data.js');

const bcrypt = require('bcryptjs');
const { query } = require('../src/db');

const DEFAULT_PASSWORD = 'password123';

const ACCOUNTS = [
  { table: 'admin_users', name: 'Dev Admin',   email: 'admin@safewatch.local',   role: 'admin' },
  { table: 'teachers',    name: 'Dev Teacher', email: 'teacher@safewatch.local', role: 'teacher' },
];

async function main() {
  const hash = await bcrypt.hash(DEFAULT_PASSWORD, 10);

  for (const acct of ACCOUNTS) {
    const [existing] = await query(`SELECT id FROM ${acct.table} WHERE email = ?`, [acct.email]);
    if (existing) {
      console.log(`  [skip] ${acct.role} ${acct.email} already exists`);
      continue;
    }
    await query(
      `INSERT INTO ${acct.table} (name, email, password_hash) VALUES (?, ?, ?)`,
      [acct.name, acct.email, hash]
    );
    console.log(`  [created] ${acct.role} ${acct.email}`);
  }

  console.log('\nDefault dev login credentials (local dev only):');
  for (const acct of ACCOUNTS) {
    console.log(`  ${acct.role.padEnd(8)} ${acct.email}  /  ${DEFAULT_PASSWORD}`);
  }

  process.exit(0);
}

main().catch(err => {
  console.error('Seeding failed:', err.message);
  process.exit(1);
});
