import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import pg from "pg";
process.env.NODE_ENV = "test";
const { local } = await import("./dev.mjs");
const cluster = await local(true);
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  await db.query("CREATE DATABASE launch_test");
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = "/launch_test";
  for (let i = 0; i < 2; i++) {
    const server = spawn(process.execPath, ["start-hosted.mjs"], {
      stdio: "inherit",
      env: {
        ...process.env,
        NODE_ENV: "production",
        DATABASE_URL: url.href,
        WEB_ORIGIN: "https://test.invalid",
        LOCAL_HTTP: "0",
        PORT: "3226",
      },
    });
    try {
      const root = "http://127.0.0.1:3226";
      for (let k = 0; k < 60; k++) {
        try {
          if ((await fetch(root + "/api/ready")).ok) break;
        } catch {}
        await new Promise((done) => setTimeout(done, 200));
      }
      assert.equal(
        (await (await fetch(root + "/api/ready")).json()).ready,
        true,
      );
      assert.match(await (await fetch(root)).text(), /Swastha/);
      const script = await fetch(root + "/ui.js", {
        headers: { "Accept-Encoding": "gzip" },
      });
      assert.equal(script.headers.get("content-encoding"), "gzip");
      assert.match(await script.text(), /function consultation/);
      const res = await fetch(root + "/api/" + (i ? "login" : "register"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://test.invalid",
        },
        body: JSON.stringify({
          name: "Test",
          kind: "patient",
          email: "user@example.invalid",
          password: "sample-test-credentials",
        }),
      });
      assert.equal(res.status, i ? 401 : 201);
      if (i) assert.equal(res.headers.get("set-cookie"), null);
      console.log(
        i
          ? "Restart and pending login blocked"
          : "Fresh database and registration OK",
      );
    } finally {
      if (server.exitCode === null) {
        server.kill();
        await once(server, "exit");
      }
    }
  }
} finally {
  await db.end();
  await cluster.stop();
}
