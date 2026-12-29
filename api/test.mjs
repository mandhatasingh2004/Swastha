import sharp from "sharp";
import { randomBytes, createHash } from "node:crypto";
import { TOTP } from "otpauth";
import { test } from "node:test";
import assert from "node:assert/strict";
process.env.NODE_ENV = "test";
const { local } = await import("./dev.mjs");
test("Swastha PostgreSQL workflows", async (t) => {
  const pg = await local(true);
  const files = new URL(process.env.DATABASE_URL);
  files.pathname = "/files_test";
  process.env.FILES_DATABASE_URL = files.toString();
  const { build } = await import("./dist/main.js");
  const { db } = await import("./dist/db.js");
  await db.query("create database files_test");
  const { moveFiles, closeVault } = await import("./dist/vault.js");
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
    await t.test(
      "First owner requires a valid invitation and authenticator, then consumes the invite",
      async () => {
        const invite = randomBytes(32).toString("base64url");
        const req = { invite, email: "owner@example.org", step: "begin" };
        await db.query(
          "insert into identity.owner_setup(digest,expires) values($1,now()-interval '1 hour')",
          [createHash("sha256").update(invite).digest("hex")],
        );
        await call("guest", "owner/setup", req, 400);
        await db.query(
          "update identity.owner_setup set expires=now()+interval '1 hour'",
        );
        await call(
          "guest",
          "owner/setup",
          { ...req, invite: invite + "z" },
          400,
        );
        const setup = await call("guest", "owner/setup", req);
        assert.ok(setup.qr.startsWith("data:image/png;base64,"));
        await call(
          "guest",
          "owner/setup",
          { ...req, email: "other@example.org" },
          400,
        );
        const data = {
          ...req,
          step: "finish",
          password: "testing-password-only",
        };
        await call("guest", "owner/setup", { ...data, code: "invalid" }, 400);
        const otp = new TOTP({ secret: setup.manual });
        await call("guest", "owner/setup", { ...data, code: otp.generate() });
        await call("guest", "owner/setup", req, 400);
        await call("guest", "login", data, 401);
        assert.equal(
          (
            await db.query(
              "select seed from identity.owner_setup where consumed is not null",
            )
          ).rows[0].seed,
          null,
        );
      },
    );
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
        lab: "lab",
        shop: "pharmacy",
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
        ids[name] = (
          await db.query("select id from identity.accounts where email=$1", [
            fields.email,
          ])
        ).rows[0].id;
        if (name === "admin") {
          const auth = new TOTP();
          await db.query(
            "update identity.accounts set kind='admin',verified=true,totp=$1 where id=$2",
            [auth.secret.base32, ids.admin],
          );
          await call(name, "login", fields, 401);
          await call(name, "login", { ...fields, code: auth.generate() });
        } else if (kind === "patient") {
          await call(name, "login", fields, 401);
          await call("admin", "verify", {
            id: ids[name],
            decision: "approve",
            checked: true,
          });
          await call(name, "login", fields);
        }
      }
      await db.query("update identity.accounts set kind='admin' where id=$1", [
        ids.admin,
      ]);
    });
    await t.test(
      "Profile belongs to the session and cannot modify verified identity",
      async () => {
        const values = {
          preferred: "A",
          phone: "+91 90000 00000",
          city: "Delhi",
          birthday: "2000-02-29",
          emergency_name: "B",
          emergency_phone: "9999999999",
        };
        await call("guest", "profile", undefined, 401);
        await call("pa", "profile", values);
        assert.equal((await call("pa", "profile")).phone, "+919000000000");
        assert.equal((await call("pb", "profile")).phone, null);
        await call("pa", "profile", { ...values, birthday: "2023-02-29" }, 400);
        await call("pa", "profile", { ...values, id: ids.pb }, 400);
        await call("pa", "profile", { ...values, kind: "admin" }, 400);
      },
    );
    let f, slot, v;
    await t.test(
      "Unverified providers hidden, only admin verifies",
      async () => {
        await call("guest", "directory", undefined, 401);
        assert.deepEqual((await call("pa", "directory")).facilities, []);
        await call("pa", "verify", { id: ids.ha, role: "admin" }, 403);
        for (const row of await call("admin", "review")) {
          await call("admin", "verify", {
            id: row.id,
            decision: "approve",
            checked: true,
          });
          await call(row.name, "login", {
            email: row.email,
            password: "long-enough-password",
          });
        }
        f = Object.fromEntries(
          (await call("pa", "directory")).facilities.map((x) => [x.name, x.id]),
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
        const assign = {
          ...accept,
          action: "department",
          department: "Heart Centre",
        };
        await call("hb", "manage", assign, 403);
        await call("ha", "manage", assign);
        await call("ha", "manage", { ...accept, action: "decline" }, 403);
        assert.equal(
          (await call("pa", "directory")).facilities.find((x) => x.id === f.ha)
            .doctors[0].department,
          "Heart Centre",
        );
        const publish = { ...accept, action: "publish", starts, fee: 500 };
        await call("ha", "manage", publish);
        await call("doc", "manage", { ...publish, id: f.doc }, 409);
        slot = (await call("pa", "directory")).slots[0].id;
      },
    );
    await t.test(
      "Only owners change listings and photos, active doctors show without slots",
      async () => {
        const photo = (
          await sharp({
            create: { width: 120, height: 90, channels: 3, background: "blue" },
          })
            .png()
            .toBuffer()
        ).toString("base64");
        const data = {
          city: "Pune",
          address: "Park Road",
          contact: "+91 9000000000",
          departments: "Cardiology",
          lat: "18.51",
          lng: "73.85",
          photo,
        };
        await call("pa", "listing", data, 403);
        await call("ha", "listing", { ...data, id: f.hb }, 403);
        await call("ha", "listing", { ...data, lat: "-92" }, 400);
        await call("ha", "listing", { ...data, photo: "invalid" }, 400);
        await call("ha", "listing", data);
        await call("doc", "listing", data);
        const directory = await call("pa", "directory");
        const hospital = directory.facilities.find((x) => x.id === f.ha);
        assert.equal(hospital.address, "Park Road");
        assert.equal(hospital.doctors[0].photo, f.doc);
        assert.equal(hospital.lat, 18.51);
        const get = (who) =>
          fetch(root + "photos/" + f.ha, {
            headers: { cookie: cookies[who] || "" },
          });
        assert.equal((await get("guest")).status, 401);
        assert.equal((await get("hb")).status, 404);
        assert.equal(
          (await get("pa")).headers.get("content-type"),
          "image/webp",
        );
        await call("ha", "listing", { ...data, photo: null, remove: true });
        assert.equal((await get("pa")).status, 404);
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
    await t.test("Receipts are isolated by ownership", async () => {
      await call("hb", "receipt", { id: v }, 403);
      await call("ha", "receipt", { id: v });
      await call("ha", "receipt", { id: v }, 409);
      assert.equal((await call("ha", "revenue")).collected, "500");
      assert.equal((await call("hb", "revenue")).collected, "0");
      await call(owner, "revenue", undefined, 403);
    });
    await t.test(
      "Orders require consent and explicit patient routing",
      async () => {
        const issue = {
          id: v,
          action: "issue",
          kind: "pharmacy",
          details: "Synthetic order",
        };
        await call("doc", "order", issue, 403);
        await call(owner, "visit", { id: v, action: "share" });
        const { id } = await call("doc", "order", issue);
        await call(
          other,
          "order",
          { id, action: "send", provider: f.shop },
          403,
        );
        await call(
          owner,
          "order",
          { id, action: "send", provider: f.lab },
          403,
        );
        await call(owner, "order", { id, action: "send", provider: f.shop });
        await call("lab", "order", { id, action: "accepted" }, 403);
        await call("shop", "order", { id, action: "accepted" });
        await call("shop", "order", {
          id,
          action: "complete",
          result: "fulfilled",
        });
        assert.equal((await call(owner, "orders"))[0].result, "fulfilled");
        assert.deepEqual(await call(other, "orders"), []);
        const lab = await call("doc", "order", { ...issue, kind: "lab" });
        await call(owner, "order", {
          id: lab.id,
          action: "send",
          provider: f.lab,
        });
        await call("lab", "order", {
          id: lab.id,
          action: "accepted",
          scheduled: starts,
        });
        await call(owner, "visit", { id: v, action: "revoke" });
        assert.deepEqual(await call("doc", "orders"), []);
      },
    );
    await t.test("Patient PDFs and consent checks", async () => {
      const a = await call(owner, "me"),
        b = await call(other, "me");
      assert.notEqual(a.patient_code, b.patient_code);
      assert.match(a.patient_code, /^SW-[0-9A-F]{12}$/);
      const pdf = (who, path) =>
        fetch(root + "records/" + path, { headers: { cookie: cookies[who] } });
      const response = await pdf(owner, "visit/" + v);
      assert.equal(response.status, 200);
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
      const u = await call(owner, "records/upload", {
        title: "Test file",
        visit: v,
        data: bytes.toString("base64"),
      });
      await moveFiles();
      assert.equal(
        (
          await db.query("select backend from clinical.files where id=$1", [
            u.id,
          ])
        ).rows[0].backend,
        "vault",
      );
      for (const role of [other, "ha", "doc", "lab", "admin"])
        assert.equal((await pdf(role, "file/" + u.id)).status, 403);
      await call(owner, "visit", { id: v, action: "share" });
      assert.equal((await pdf("doc", "file/" + u.id)).status, 200);
      assert.equal((await pdf("doc", "receipt/" + v)).status, 403);
      assert.equal((await pdf(owner, "receipt/" + v)).status, 200);
      await call(owner, "visit", { id: v, action: "revoke" });
      assert.equal((await pdf("doc", "file/" + u.id)).status, 403);
      await call(
        owner,
        "records/upload",
        { title: "Fake PDF", data: "abc" },
        400,
      );
    });
    await t.test(
      "Hospital staff, review, isolated work queues and read-only finance",
      async () => {
        const req = {
          action: "invite",
          kind: "head",
          email: "director@example.org",
        };
        await call("hb", "staff", req, 403);
        await call("pa", "staff", req, 403);
        for (const kind of ["head", "lab", "pharmacy", "doctor"]) {
          const email = kind + "-staff@example.org",
            password = "test-only-secret";
          const { invite } = await call("ha", "staff", {
            ...req,
            email,
            kind,
            department: "Cardiology",
          });
          const data = {
            invite,
            email,
            password,
            name: "Test " + kind,
            registration: "TEST-" + kind,
            specialty: "Cardiology",
            accept: true,
          };
          await call("guest", "staff/activate", data);
          await call("guest", "staff/activate", data, 400);
          await call("guest", "login", { email, password }, 401);
          const row = (await call("admin", "review")).find(
            (x) => x.email === email,
          );
          assert.equal(row.employer, "ha");
          await call("admin", "verify", {
            id: row.id,
            decision: "approve",
            checked: true,
          });
          await call("unit" + kind, "login", { email, password });
          assert.equal((await call("unit" + kind, "me")).parent, f.ha);
        }
        const finance = await call("unithead", "finance");
        assert.equal(finance.rows.length, 3);
        assert.ok(finance.rows.every((x) => x.id !== f.hb));
        await call("unithead", "visits", undefined, 403);
        await call("unithead", "staff", req, 403);
        await call("unithead", "orders", undefined, 403);
        await call("unitdoctor", "finance", undefined, 403);
        assert.deepEqual(await call("unitlab", "orders"), []);
        await call(owner, "visit", { id: v, action: "share" });
        const issue = await call("doc", "order", {
          action: "issue",
          kind: "pharmacy",
          id: v,
          details: "Sample",
        });
        const provider = (await call("unitpharmacy", "me")).facility;
        await call(owner, "order", { id: issue.id, action: "send", provider });
        await call("shop", "order", { id: issue.id, action: "accepted" }, 403);
        await call("unitpharmacy", "order", {
          id: issue.id,
          action: "accepted",
        });
        await call("unitpharmacy", "order", {
          id: issue.id,
          action: "complete",
          result: "Sample",
        });
        process.env.PLATFORM_COMMISSION_BPS = "250";
        await call("unitpharmacy", "order", {
          id: issue.id,
          action: "receipt",
          amount: 100,
        });
        delete process.env.PLATFORM_COMMISSION_BPS;
        const unit = (await call("unithead", "finance")).rows.find(
          (x) => x.id === provider,
        );
        assert.equal(Number(unit.commission), 250);
        assert.equal(Number(unit.gross), 100);
        const staff = (await call("ha", "staff")).find(
          (x) => x.kind === "head",
        );
        await call("ha", "staff", { id: staff.id, action: "revoke" });
        await call("unithead", "finance", undefined, 401);
        await call("pa", "finance", undefined, 403);
        assert.ok((await call("admin", "finance")).rows.length > 3);
      },
    );
    await t.test("Service suggestions respect roles", async () => {
      assert.equal(
        (await call("pa", "guide", { query: "appointment book" }))[0].page,
        "book",
      );
      assert.deepEqual(await call("pa", "guide", { query: "revenue" }), []);
      assert.equal(
        (await call("ha", "guide", { query: "revenue" }))[0].page,
        "finance",
      );
    });
    await t.test(
      "Checkout reads the gateway amount and blocks offline duplication",
      async () => {
        const id = (
          await db.query(
            "with slot as (insert into scheduling.slots(facility,doctor,starts,fee) values($1,$2,'2024-02-01T10:00:00Z',700) returning *) insert into scheduling.visits(patient,slot,starts,status) select $3,id,starts,'completed' from slot returning id",
            [f.ha, ids.doc, ids[owner]],
          )
        ).rows[0].id;
        await call(other, "checkout", { id }, 403);
        await call(owner, "checkout", { id }, 400);
        const actual = globalThis.fetch;
        process.env.RAZORPAY_MERCHANTS_JSON = JSON.stringify({
          [f.ha]: { id: "test-only", secret: "test-only" },
        });
        let paid = 1;
        globalThis.fetch = async (url, opts) => {
          if (!String(url).startsWith("https://api.razorpay.com/"))
            return actual(url, opts);
          return Response.json({
            amount: 70000,
            amount_paid: paid,
            currency: "INR",
            reference_id: id,
            id: "plink_sample",
            short_url: "https://rzp.io/sample",
            status: opts.method === "POST" ? "created" : "paid",
          });
        };
        try {
          assert.equal((await call(owner, "checkout", { id })).paid, false);
          await call("ha", "receipt", { id }, 403);
          await call(owner, "checkout", { id }, 403);
          paid = 70000;
          assert.equal((await call(owner, "checkout", { id })).paid, true);
          assert.equal((await call(owner, "checkout", { id })).paid, true);
          assert.equal((await call("ha", "revenue")).collected, "1200");
        } finally {
          globalThis.fetch = actual;
          delete process.env.RAZORPAY_MERCHANTS_JSON;
        }
      },
    );
    await t.test("Logout revokes session", async () => {
      await call(owner, "logout", {});
      await call(owner, "me", undefined, 401);
    });
  } finally {
    await app.close();
    await closeVault();
    await db.end();
    await pg.stop();
  }
});
