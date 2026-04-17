const mysql = require('mysql2/promise');
const fs    = require('fs');
const path  = require('path');

let pool;

function buildSsl() {
  // Render: paste the CA cert as base64 in DB_SSL_CERT env var
  if (process.env.DB_SSL_CERT) {
    return { ca: Buffer.from(process.env.DB_SSL_CERT, 'base64').toString('utf8') };
  }
  // Local dev: path to downloaded ca.pem from Aiven dashboard
  if (process.env.DB_SSL_CA) {
    return { ca: fs.readFileSync(path.resolve(process.env.DB_SSL_CA)) };
  }
  return undefined;
}

function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host:               process.env.DB_HOST,
      port:               parseInt(process.env.DB_PORT || '3306'),
      user:               process.env.DB_USER,
      password:           process.env.DB_PASSWORD,
      database:           process.env.DB_NAME,
      ssl:                buildSsl(),
      waitForConnections: true,
      connectionLimit:    10,
      timezone:           '+00:00',
    });
  }
  return pool;
}

async function query(sql, params) {
  const [rows] = await getPool().execute(sql, params);
  return rows;
}

module.exports = { getPool, query };
