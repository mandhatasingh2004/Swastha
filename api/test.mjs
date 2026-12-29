import { test } from "node:test";
import assert from "node:assert/strict";
process.env.NODE_ENV = "test";
const { local } = await import("./dev.mjs");
test("Swastha PostgreSQL workflows", async (t) => {
  const pg = await local(true);
  const { build } = await import("./dist/main.js");
  const { db } = await import("./dist/db.js");
  const app = await build();
  try {
    await app.listen(0, "127.0.0.1");
    const root = (await app.getUrl()) + "/api/";
    const cookies = {};
    async function call(who, path, data, expected = data ? 201 : 200) {
      const res = await fetch(root + path, {
        method: data ? "POST" : "GET",
        body: JSON.stringify(data),
        headers: {
          cookie: cookies[who] || "",
          "Content-Type": "application/json",
        },
      });
      const result = await res.json();
      if (path === "login" && res.ok)
        cookies[who] = res.headers.get("set-cookie").split(";")[0];
      if (expected)
        assert.equal(res.status, expected, path + JSON.stringify(result));
      return expected ? result : res.status;
    }
    const ids = {};
    await t.test("Registration, login and server identity", async () => {
      await call("guest", "visits", undefined, 401);
      await call(
        "guest",
        "register",
        { kind: "admin", email: "a@b.in", password: "long-enough-password" },
        400,
      );
      for (const [name, kind] of Object.entries({
        admin: "patient",
        pa: "patient",
        pb: "patient",
        doc: "doctor",
        ha: "hospital",
        hb: "clinic",
      })) {
        const fields = {
          email: name + "@test.invalid",
          password: "long-enough-password",
        };
        await call(name, "register", {
          ...fields,
          name,
          kind,
          specialty: "ENT",
          registration: name,
          city: "Delhi",
          address: "A",
        });
        await call(name, "login", fields);
        ids[name] = (await call(name, "me")).id;
      }
      await db.query("update identity.accounts set kind='admin' where id=$1", [
        ids.admin,
      ]);
    });
    let f, slot, v;
    await t.test(
      "Unverified providers hidden, only admin verifies",
      async () => {
        assert.deepEqual((await call("guest", "directory")).facilities, []);
        await call("pa", "verify", { id: ids.ha, role: "admin" }, 403);
        for (const row of await call("admin", "review"))
          await call("admin", "verify", { id: row.id });
        f = Object.fromEntries(
          (await call("guest", "directory")).facilities.map((x) => [
            x.name,
            x.id,
          ]),
        );
      },
    );
    const starts = new Date(
      Math.ceil(Date.now() / 1800000) * 1800000 + 3600000,
    ).toISOString();
    await t.test(
      "Membership and doctor availability across organisations",
      async () => {
        await call("doc", "manage", { action: "apply", id: f.ha });
        const accept = { action: "accept", id: f.ha, doctor: ids.doc };
        await call("hb", "manage", accept, 403);
        await call("ha", "manage", accept);
        const publish = { ...accept, action: "publish", starts, fee: 500 };
        await call("ha", "manage", publish);
        await call("doc", "manage", { ...publish, id: f.doc }, 409);
        slot = (await call("pa", "directory")).slots[0].id;
      },
    );
    let owner, other;
    await t.test("Concurrent booking yields one winner", async () => {
      const results = await Promise.all(
        ["pa", "pb"].map((x) => call(x, "book", { id: slot }, 0)),
      );
      assert.deepEqual([...results].sort(), [201, 409]);
      owner = results[0] === 201 ? "pa" : "pb";
      other = owner === "pa" ? "pb" : "pa";
      v = (await call(owner, "visits"))[0].id;
    });
    await t.test("Organisation and patient separation", async () => {
      for (const x of ["hb", other]) {
        assert.deepEqual(await call(x, "visits"), []);
        await call(x, "visit", { action: "confirmed", id: v }, 403);
      }
      await call("ha", "visit", { id: v, action: "confirmed" });
    });
    await t.test("Consent, clinical note, audit and revocation", async () => {
      const past = (
        await db.query(
          "insert into scheduling.slots(facility,doctor,starts,fee) values($1,$2,'2025-01-01T10:00:00Z',500) returning id",
          [f.ha, ids.doc],
        )
      ).rows[0];
      v = (
        await db.query(
          "insert into scheduling.visits(patient,slot,starts,status) values($1,$2,'2025-01-01T10:00:00Z','confirmed') returning id",
          [ids[owner], past.id],
        )
      ).rows[0].id;
      const finish = { id: v, action: "completed", note: "private" };
      await call("doc", "visit", finish, 403);
      await call(owner, "visit", { id: v, action: "share" });
      await call("doc", "visit", finish);
      await call(owner, "visit", { id: v, action: "revoke" });
      const read = { id: v, action: "read" };
      for (const x of ["doc", "ha", "hb", "admin", other])
        await call(x, "visit", read, 403);
      await call(owner, "visit", { id: v, action: "share" });
      assert.equal((await call("doc", "visit", read)).note, "private");
      await call(owner, "visit", { id: v, action: "revoke" });
      await call("doc", "visit", read, 403);
      assert.equal((await call(owner, "visit", read)).note, "private");
      assert.equal(
        (await db.query("select * from identity.events where action='read'"))
          .rowCount,
        2,
      );
    });
    await t.test("Logout revokes session", async () => {
      await call(owner, "logout", {});
      await call(owner, "me", undefined, 401);
    });
  } finally {
    await app.close();
    await db.end();
    await pg.stop();
  }
});
