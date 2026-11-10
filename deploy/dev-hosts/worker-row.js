// Read-only: the worker_status rows in the DB of server/APIserver/.env (dev on vf), with heartbeat age from the DB's
// own clock. Usage (in the vf checkout): node deploy/dev-hosts/worker-row.js
const path = require('path');
const api = path.join(__dirname, '../../server/APIserver');
require(require.resolve('dotenv', { paths: [api] })).config({ path: path.join(api, '.env') });
const mysql = require(require.resolve('mysql2/promise', { paths: [api] }));
(async () => {
  const c = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  const [rows] = await c.query('SELECT *, TIMESTAMPDIFF(SECOND, heartbeat_at, NOW()) AS age_s FROM worker_status ORDER BY heartbeat_at DESC');
  for (const r of rows) {
    const { config, ...rest } = r;   // the effective-values blob is long; the model/backend fields are enough here
    console.log(JSON.stringify(rest));
  }
  if (!rows.length) console.log('no worker_status rows');
  await c.end();
})().catch((e) => { console.error('worker-row failed: ' + e.message); process.exit(1); });
