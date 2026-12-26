const { Client } = require("pg");

const HOST = process.env.PG_HOST || "49.234.18.17";
const PORT = Number(process.env.PG_PORT || 5432);
const USER = process.env.PG_USER;
const PASS = process.env.PG_PASSWORD;
const DB = process.env.PG_DATABASE || "postgres";

function log(s) { console.log(s); }

async function main() {
  const base = {
    host: HOST,
    port: PORT,
    user: USER,
    password: PASS,
    database: DB,
    ssl: false,
    connectionTimeoutMillis: 8000,
  };

  // Step 1: connectivity + identity
  let c = new Client(base);
  await c.connect();
  const ver = await c.query("select version() as v");
  const who = await c.query("select current_user as u, current_database() as d");
  log("CONNECT_OK host=" + HOST + ":" + PORT + " db=" + DB + " user=" + who.rows[0].u);
  log("SERVER " + ver.rows[0].v);

  // Step 2: privileges
  const pr = await c.query(
    "select rolcreatedb, rolsuper, rolcreaterole from pg_roles where rolname = current_user"
  );
  const r = pr.rows[0] || {};
  log("PRIVILEGES createdb=" + r.rolcreatedb + " superuser=" + r.rolsuper + " createrole=" + r.rolcreaterole);

  // Step 3: list databases
  const dbs = await c.query("select datname from pg_database order by datname");
  log("DATABASES " + dbs.rows.map((x) => x.datname).join(","));

  // Step 4: probe btree_gist in this database (rollback afterwards)
  const ext = await c.query("select name from pg_available_extensions where name = 'btree_gist'");
  log("BTREE_GIST_AVAILABLE " + (ext.rows.length === 1));

  if (ext.rows.length === 1) {
    try {
      await c.query("BEGIN");
      await c.query("CREATE EXTENSION IF NOT EXISTS btree_gist");
      const chk = await c.query("select extname from pg_extension where extname = 'btree_gist'");
      log("BTREE_GIST_CREATE_OK " + (chk.rows.length === 1));
      await c.query("ROLLBACK");
      log("BTREE_GIST_ROLLED_BACK true");
    } catch (e) {
      try { await c.query("ROLLBACK"); } catch (_) {}
      log("BTREE_GIST_CREATE_FAILED " + e.code + " " + e.message);
    }
  }

  await c.end();
}

main().catch((e) => {
  log("ERROR " + (e.code || "") + " " + e.message);
  process.exit(2);
});
