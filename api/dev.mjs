import EmbeddedPostgres from "embedded-postgres";
import { randomBytes } from "node:crypto";
import { readFileSync, existsSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import pg from "pg";
export async function local(test = false) {
  const dir = test ? mkdtempSync(tmpdir() + "/swastha-") : resolve(".local");
  const pass = dir + ".password";
  const password = existsSync(pass)
    ? readFileSync(pass, "utf8")
    : randomBytes(20).toString("hex");
  if (!existsSync(pass)) writeFileSync(pass, password, { mode: 0o600 });
  const port = test ? 56448 : 56447;
  const server = new EmbeddedPostgres({
    databaseDir: dir,
    user: "postgres",
    password,
    port,
    persistent: !test,
    authMethod: "scram-sha-256",
    postgresFlags: ["-k", "", "-h", "127.0.0.1"],
    onLog: (msg) => {
      if (msg.includes("FATAL")) console.error(msg);
    },
  });
  if (!existsSync(dir + "/PG_VERSION")) await server.initialise();
  await server.start();
  process.env.DATABASE_URL =
    "postgres://postgres:" + password + "@127.0.0.1:" + port + "/postgres";
  process.env.WEB_ORIGIN = "http://127.0.0.1:3000";
  process.env.LOCAL_HTTP = "1";
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  try {
    await c.connect();
    if (
      !(await c.query("select to_regclass('identity.accounts') as t")).rows[0].t
    )
      await c.query(readFileSync("migrations/001.sql", "utf8"));
    if (
      !(await c.query("select to_regclass('clinical.requests') as t")).rows[0].t
    )
      await c.query(readFileSync("migrations/002.sql", "utf8"));
    if (!(await c.query("SELECT to_regclass('clinical.files') AS t")).rows[0].t)
      await c.query(readFileSync("migrations/003.sql", "utf8"));
    await c.query(readFileSync("migrations/005.sql", "utf8"));
    await c.query(readFileSync("migrations/006.sql", "utf8"));
    await c.query(readFileSync("migrations/007.sql", "utf8"));
    await c.query(readFileSync("migrations/008.sql", "utf8"));
    await c.query(readFileSync("migrations/009.sql", "utf8"));
    await c.query(readFileSync("migrations/010.sql", "utf8"));
    await c.query(readFileSync("migrations/011.sql", "utf8"));
    if (!test) await c.query(readFileSync("migrations/004.sql", "utf8"));
  } finally {
    await c.end();
  }
  return server;
}
if (process.env.NODE_ENV !== "test") {
  const server = await local();
  process.on("SIGINT", async () => {
    await (await import("./dist/db.js")).db.end();
    await server.stop();
    process.exit();
  });
  process.on("SIGTERM", async () => {
    await (await import("./dist/db.js")).db.end();
    await server.stop();
    process.exit();
  });
  await import("./dist/main.js");
  console.log("Swastha running at " + process.env.WEB_ORIGIN);
}
