const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // SSL in production (Render's Postgres requires it). DATABASE_SSL=false turns
  // it off for a database on a private network, such as the apps box, whose
  // Postgres is only reachable from its internal Docker network.
  ssl: process.env.NODE_ENV === 'production' && process.env.DATABASE_SSL !== 'false'
    ? { rejectUnauthorized: false }
    : false
});

pool.on('error', (err) => {
  console.error('Unexpected error on idle client', err);
  // Pool automatically removes errored clients and creates new ones
  // Do not crash the server on transient DB connection issues
});

module.exports = pool;
