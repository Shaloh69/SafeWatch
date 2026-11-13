// Read-only: which tables/columns the DB in server/APIserver/.env has, to see which migrations are applied.
// Prints names only, never credentials. Usage (in the checkout): node deploy/dev-hosts/db-check.js
const path = require('path');
const api = path.join(__dirname, '../../server/APIserver');
require(require.resolve('dotenv', { paths: [api] })).config({ path: path.join(api, '.env') });
const mysql = require(require.resolve('mysql2/promise', { paths: [api] }));
(async () => {
  const c = await mysql.createConnection({
    host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER,
    password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
  });
  const [t] = await c.query('SHOW TABLES');
  const tables = t.map((r) => Object.values(r)[0]);
  console.log(`db=${process.env.DB_NAME} tables(${tables.length}): ${tables.join(' ')}`);
  const has = async (tbl, col) => tables.includes(tbl) && (await c.query(`SHOW COLUMNS FROM \`${tbl}\` LIKE ?`, [col]))[0].length > 0;
  const checks = {
    s30_events: tables.includes('events'),
    s30b_processing_jobs: tables.includes('processing_jobs'),
    s37_entrance_region: await has('cameras', 'entrance_region'),
    s38_unknown_samples: await has('unknown_detections', 'samples'),
    s39_worker_status: tables.includes('worker_status'),
    r1_schedule_students: tables.includes('schedule_students'),
  };
  console.log(Object.entries(checks).map(([k, v]) => `${k}=${v ? 'yes' : 'NO'}`).join(' '));
  await c.end();
})().catch((e) => { console.error('db-check failed: ' + e.code + ' ' + e.message.split('\n')[0]); process.exit(1); });
