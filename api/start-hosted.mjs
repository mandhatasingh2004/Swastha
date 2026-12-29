import pg from "pg";
import { readFile } from "node:fs/promises";

const env = process.env;
if (!env.WEB_ORIGIN && env.RAILWAY_PUBLIC_DOMAIN) {
  env.WEB_ORIGIN = "https://" + env.RAILWAY_PUBLIC_DOMAIN;
}
if (
  !env.DATABASE_URL ||
  !env.WEB_ORIGIN?.startsWith("https://") ||
  new URL(env.WEB_ORIGIN).origin !== env.WEB_ORIGIN ||
  env.LOCAL_HTTP === "1"
) {
  throw Error(
    "Configure DATABASE_URL and an HTTPS WEB_ORIGIN without a trailing slash. Disable LOCAL_HTTP.",
  );
}
const c = new pg.Client({
  connectionString: env.DATABASE_URL,
  connectionTimeoutMillis: 10000,
});
await c.connect();
try {
  await c.query("SELECT pg_advisory_lock(752103,1)");
  const state = await c.query(
    "SELECT to_regclass('identity.accounts') AS accounts",
  );
  if (!state.rows[0].accounts) {
    await c.query(
      await readFile(new URL("./migrations/001.sql", import.meta.url), "utf8"),
    );
  }
  if (
    !(await c.query("SELECT to_regclass('clinical.requests') AS t")).rows[0].t
  )
    await c.query(
      await readFile(new URL("./migrations/002.sql", import.meta.url), "utf8"),
    );
  if (!(await c.query("SELECT to_regclass('clinical.files') AS t")).rows[0].t)
    await c.query(
      await readFile(new URL("./migrations/003.sql", import.meta.url), "utf8"),
    );
  await c.query(
    await readFile(new URL("./migrations/004.sql", import.meta.url), "utf8"),
  );
  await c.query(
    await readFile(new URL("./migrations/005.sql", import.meta.url), "utf8"),
  );
  await c.query(
    await readFile(new URL("./migrations/006.sql", import.meta.url), "utf8"),
  );
  await c.query(
    await readFile(new URL("./migrations/007.sql", import.meta.url), "utf8"),
  );
  await c.query("SELECT 1 FROM clinical.notes LIMIT 0");
} finally {
  await c.end();
}
await import("./dist/main.js");
