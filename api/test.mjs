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
          if (Date.now() % 30000 > 25000)
            await new Promise((resolve) =>
              setTimeout(resolve, 30100 - (Date.now() % 30000)),
            );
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
          blood: "AB+",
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
        assert.equal((await call("pa", "profile")).blood, "AB+");
        await call("pa", "profile", { ...values, blood: "wrong" }, 403);
        await call("pa", "profile", { ...values, birthday: "2023-02-29" }, 400);
        await call("pa", "profile", { ...values, id: ids.pb }, 400);
        await call("pa", "profile", { ...values, kind: "admin" }, 400);
      },
    );
    let f, slot, v, active;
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
    await t.test(
      "Only patient accounts can use the app or mobile website",
      async () => {
        const post = (path, name, headers = {}, kind = "patient") =>
          fetch(root + path, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...headers },
            body: JSON.stringify({
              kind,
              email: name + "@test.invalid",
              password: "long-enough-password",
            }),
          });
        const native = { "x-native": "1" };
        for (const who of ["doc", "ha", "hb", "shop", "lab", "admin"]) {
          const r = await post("login", who, native);
          assert.equal(r.status, 401);
          assert.equal(r.headers.get("set-cookie"), null);
          assert.equal((await r.json()).token, undefined);
        }
        for (const path of ["register", "staff/activate", "owner/setup"])
          assert.equal(
            (await post(path, "forbidden", native, "doctor")).status,
            401,
          );
        assert.equal(
          (
            await post("login", "doc", {
              "user-agent": "Mozilla/5.0 (iPhone) Mobile",
            })
          ).status,
          401,
        );
        assert.equal(
          (
            await fetch(root + "me", {
              headers: { cookie: cookies.doc, ...native },
            })
          ).status,
          401,
        );
        const r = await post("login", "pa", native);
        assert.equal(r.status, 201);
        const headers = {
          ...native,
          Authorization: "Bearer " + (await r.json()).token,
        };
        const me = await (await fetch(root + "me", { headers })).json();
        assert.equal(me.kind, "patient");
        assert.equal((await fetch(root + "finance", { headers })).status, 403);
        assert.equal(
          (await post("login", "pa", { "sec-ch-ua-mobile": "?1" })).status,
          201,
        );
        assert.equal((await call("doc", "me")).kind, "doctor");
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
        assert.deepEqual((await call("pa", "directory")).slots, []);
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
    await t.test(
      "Date requests and concurrent reception allocation",
      async () => {
        const email = "desk@example.org",
          password = "test-only-secret";
        const { invite } = await call("ha", "staff", {
          action: "invite",
          kind: "reception",
          email,
        });
        await call("guest", "staff/activate", {
          invite,
          email,
          password,
          name: "Desk user",
          registration: "TEST-DESK",
          accept: true,
        });
        const row = (await call("ha", "review")).find((x) => x.email === email);
        assert.equal(
          (await call("admin", "review")).some((x) => x.id === row.id),
          false,
        );
        for (const who of ["admin", "hb"])
          await call(
            who,
            "verify",
            { id: row.id, decision: "approve", checked: true },
            403,
          );
        await call("ha", "verify", {
          id: row.id,
          decision: "approve",
          checked: true,
        });
        await call("desk", "login", { email, password });
        await call("desk", "finance", undefined, 403);
        await call("ha", "beds", {}, 403);
        await call(
          "desk",
          "beds",
          Object.fromEntries(
            ["General", "ICU", "Paediatric", "Private"].map((k) => [
              k,
              { free: 1, capacity: 3 },
            ]),
          ),
        );
        assert.equal((await call("ha", "overview")).beds, 4);
        const local = new Date(+new Date(starts) + 19800000).toISOString(),
          day = local.slice(0, 10),
          time = local.slice(11, 16);
        const data = { facility: f.ha, doctor: ids.doc, day };
        await call("pa", "book", { ...data, time }, 403);
        const req = await Promise.all(
          ["pa", "pb"].map((x) => call(x, "book", data)),
        );
        for (const who of ["desk", "doc", "hb", "ha"]) {
          const alerts = (await call(who, "inbox")).alerts.filter((x) =>
            req.some((r) => r.id === x.reference),
          );
          assert.equal(alerts.length, who === "desk" ? 2 : 0);
        }
        const queue = await call("desk", "requests");
        assert.equal(queue.length, 2);
        assert.equal(queue[0].suggested, time);
        const assign = { id: req[0].id, action: "assigned", time };
        for (const who of ["ha", "pa", "hb"])
          await call(who, "allocate", assign, 403);
        const results = await Promise.all(
          req.map((x) => call("desk", "allocate", { ...assign, id: x.id }, 0)),
        );
        assert.deepEqual([...results].sort(), [201, 409]);
        owner = results[0] === 201 ? "pa" : "pb";
        other = owner === "pa" ? "pb" : "pa";
        v = (await call(owner, "visits"))[0].id;
        for (const who of [owner, "doc", other])
          assert.equal(
            (await call(who, "inbox")).alerts.some((x) => x.reference === v),
            who !== other,
          );
      },
    );
    await t.test("Organisation and patient separation", async () => {
      for (const x of ["hb", other]) {
        assert.deepEqual(await call(x, "visits"), []);
        await call(x, "visit", { action: "confirmed", id: v }, 403);
      }
      await call("ha", "visit", { id: v, action: "confirmed" }, 403);
    });
    active = v;
    await t.test(
      "Confirmed doctor chart, expiry and early finalization",
      async () => {
        const chart = await call("doc", "records?visit=" + active);
        assert.equal(chart.chart.id, active);
        await call(
          "doc",
          "visit",
          { id: active, action: "completed", note: "too early" },
          409,
        );
        await call("doc", "records", undefined, 403);
        for (const who of ["desk", "ha", "admin", "hb"])
          await call(who, "records?visit=" + active, undefined, 403);
        await db.query(
          "update scheduling.visits set attendance='Checked in' where id=$1",
          [active],
        );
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
        await call("doc", "records?visit=" + v, undefined, 403);
        await call(
          "doc",
          "visit",
          { id: v, action: "completed", note: "expired" },
          403,
        );
        await db.query(
          "update scheduling.visits set status='completed' where id=$1",
          [v],
        );
        await db.query(
          "insert into clinical.notes values($1,'private',now())",
          [v],
        );
        const read = { id: v, action: "read" };
        for (const x of ["doc", "ha", "hb", "admin", other])
          await call(x, "visit", read, 403);
        assert.equal((await call(owner, "visit", read)).note, "private");
      },
    );
    await t.test("Receipts are isolated by ownership", async () => {
      await call("hb", "receipt", { id: v }, 403);
      await call("ha", "receipt", { id: v });
      await call("ha", "receipt", { id: v }, 409);
      assert.equal((await call("ha", "revenue")).collected, "500");
      assert.equal((await call("hb", "revenue")).collected, "0");
      await call(owner, "revenue", undefined, 403);
    });
    await t.test(
      "Orders require an active visit and explicit patient routing",
      async () => {
        const issue = {
          id: v,
          action: "issue",
          kind: "pharmacy",
          details: "Synthetic order",
        };
        await call("doc", "order", issue, 403);
        issue.id = active;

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

        assert.ok((await call("doc", "orders")).length >= 2);
      },
    );
    await t.test(
      "Patient photos, PDFs and appointment-scoped access",
      async () => {
        const a = await call(owner, "me"),
          b = await call(other, "me");
        assert.notEqual(a.patient_code, b.patient_code);
        assert.match(a.patient_code, /^SW-[0-9A-F]{12}$/);
        const pdf = (who, path) =>
          fetch(root + "records/" + path, {
            headers: { cookie: cookies[who] },
          });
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

        assert.equal(
          (await pdf("doc", "file/" + u.id + "?visit=" + active)).status,
          200,
        );
        const image = await sharp({
          create: { width: 80, height: 90, channels: 3, background: "blue" },
        })
          .jpeg()
          .toBuffer();
        const photo = await call(owner, "records/upload", {
          title: "Photo",
          data: image.toString("base64"),
        });
        assert.equal(
          (await pdf("doc", "file/" + photo.id + "?visit=" + active)).status,
          200,
        );
        assert.equal(
          (await pdf("doc", "file/" + photo.id + "?visit=" + v)).status,
          403,
        );
        assert.equal((await pdf("doc", "receipt/" + v)).status, 403);
        const prescription = await call("doc", "order", {
          action: "issue",
          id: active,
          kind: "pharmacy",
          details: "test instructions",
          pdf: bytes.toString("base64"),
        });
        const send = {
          id: prescription.id,
          action: "send",
          provider: f.shop,
          delivery: "Sample delivery address",
        };
        await call(owner, "order", send);
        const file = (await call("shop", "orders")).find(
          (x) => x.id === prescription.id,
        );
        assert.equal(file.delivery, send.delivery);
        assert.equal(
          (await call("doc", "orders")).find((x) => x.id === prescription.id)
            .delivery,
          null,
        );
        assert.equal(
          (await pdf("shop", "file/" + file.attachment)).status,
          200,
        );
        assert.equal((await pdf("shop", "file/" + u.id)).status, 403);
        assert.equal((await pdf(other, "file/" + file.attachment)).status, 403);
        await call("shop", "order", {
          id: prescription.id,
          action: "declined",
        });
        assert.equal(
          (await pdf("shop", "file/" + file.attachment)).status,
          403,
        );
        const test = (await call("lab", "orders")).find(
          (x) => x.state === "accepted",
        );
        await db.query(
          "update clinical.requests set scheduled=now()-interval '1 day' where id=$1",
          [test.id],
        );
        await call("lab", "order", {
          id: test.id,
          action: "complete",
          result: "test report",
          pdf: bytes.toString("base64"),
        });
        const report = (await call(owner, "records")).documents.find((x) =>
          x.title.startsWith("Lab report"),
        );
        assert.equal((await pdf(owner, "file/" + report.id)).status, 200);
        assert.equal((await pdf("desk", "file/" + report.id)).status, 403);
        await call("desk", "arrival", { id: v, status: "Checked in" });
        await call("desk", "arrival", { id: v, status: "Seen" });
        await call("desk", "arrival", { id: active, status: "Seen" });
        const done = (await call(owner, "visits")).find((x) => x.id === active);
        assert.equal(done.status, "completed");
        assert.equal(done.has_note, false);
        await call("doc", "records?visit=" + active, undefined, 403);
        await db.query(
          "update scheduling.visits set status='confirmed',attendance='Checked in' where id=$1",
          [active],
        );
        await call("desk", "arrival", { id: v, status: "Checked in" }, 403);

        assert.equal((await pdf(owner, "receipt/" + v)).status, 200);

        assert.equal((await pdf("doc", "file/" + u.id)).status, 403);
        await call(
          owner,
          "records/upload",
          { title: "Fake PDF", data: "abc" },
          400,
        );
      },
    );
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
        for (const kind of [
          "head",
          "lab",
          "pharmacy",
          "doctor",
          "nurse",
          "coordinator",
          "accounts",
        ]) {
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
          const row = (await call("ha", "review")).find(
            (x) => x.email === email,
          );
          assert.equal(row.employer, "ha");
          await call("ha", "verify", {
            id: row.id,
            decision: "approve",
            checked: true,
          });
          await call("unit" + kind, "login", { email, password });
          assert.equal((await call("unit" + kind, "me")).parent, f.ha);
        }
        await call("unitnurse", "visits", undefined, 403);
        await call("unitnurse", "finance", undefined, 403);
        assert.equal((await call("ha", "overview")).nurses, "1");
        const finance = await call("unithead", "finance");
        assert.equal(finance.rows.length, 3);
        assert.ok(finance.rows.every((x) => x.id !== f.hb));
        await call("unithead", "visits", undefined, 403);
        await call("unithead", "staff", req, 403);
        await call("unithead", "orders", undefined, 403);
        await call("unitdoctor", "finance", undefined, 403);
        assert.deepEqual(await call("unitlab", "orders"), []);

        const issue = await call("doc", "order", {
          action: "issue",
          kind: "pharmacy",
          id: active,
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
    await t.test(
      "Clinic and independent queues stay separate and prices are scoped",
      async () => {
        await call("doc", "manage", { action: "apply", id: f.hb });
        await call("hb", "manage", {
          action: "accept",
          id: f.hb,
          doctor: ids.doc,
        });
        const day = new Date(Date.now() + 4 * 86400000)
          .toISOString()
          .slice(0, 10);
        for (const [who, fee] of [
          ["hb", 350],
          ["doc", 600],
        ]) {
          const data = { facility: f[who], doctor: ids.doc, day };
          await call(
            "ha",
            "manage",
            { action: "price", id: f[who], doctor: ids.doc, fee },
            403,
          );
          await call(who, "manage", {
            action: "price",
            id: f[who],
            doctor: ids.doc,
            fee,
          });
          const { id } = await call("pa", "book", data);
          const item = (await call(who, "requests")).find((x) => x.id === id);
          assert.equal(item.fee, fee);
          await call("desk", "allocate", { id, action: "declined" }, 403);
          await call(who, "allocate", {
            id,
            action: "assigned",
            time: item.suggested,
          });
        }
      },
    );
    await t.test(
      "Clinic staff are reviewed only by the clinic, and cannot open other doctors' charts",
      async () => {
        const email = "clinic-test@example.org",
          password = "pass-test-only-123";
        const { invite } = await call("hb", "staff", {
          action: "invite",
          email,
          kind: "doctor",
          department: "General",
        });
        await call("guest", "staff/activate", {
          invite,
          email,
          password,
          name: "Test clinic doctor",
          registration: "clinic-test-doc",
          specialty: "General",
          accept: true,
        });
        const row = (await call("hb", "review")).find((x) => x.email === email);
        assert.ok(row);
        for (const who of ["ha", "admin"])
          await call(
            who,
            "verify",
            { id: row.id, decision: "approve", checked: true },
            403,
          );
        await call("hb", "verify", {
          id: row.id,
          decision: "approve",
          checked: true,
        });
        await call("clinicstaff", "login", { email, password });
        for (const who of ["unitdoctor", "clinicstaff"]) {
          await call(who, "listing", undefined, 403);
          await call(who, "listing", {}, 403);
          await call(who, "manage", { action: "price" }, 403);
          assert.ok(
            !(await call(who, "guide", { query: "address" })).some(
              (x) => x.page === "listing",
            ),
          );
        }
        assert.equal(
          (await call("clinicstaff", "profile")).department,
          "General",
        );
        for (const who of ["unitdoctor", "clinicstaff"])
          await call(who, "records?visit=" + active, undefined, 403);
      },
    );
    await t.test("Coordinator and accounts are separate", async () => {
      await call("unitcoordinator", "visits");
      await call("unitcoordinator", "finance", undefined, 403);
      await call("unitaccounts", "visits", undefined, 403);
      assert.ok(
        (await call("unitaccounts", "finance")).rows.every(
          (x) => x.id !== f.hb,
        ),
      );
      for (const who of ["unitcoordinator", "unitaccounts"])
        await call(who, "records?visit=" + active, undefined, 403);
    });
    await t.test(
      "Messages and receipts follow the assigned encounter",
      async () => {
        assert.ok((await call(owner, "threads")).some((x) => x.id === active));
        await call(owner, "thread", { id: active, body: "Hello doctor" });
        assert.equal(
          (await call("doc", "threads")).find((x) => x.id === active).unread,
          1,
        );
        for (const who of [other, "unitdoctor", "unitcoordinator"])
          await call(who, "thread", { id: active }, 403);
        assert.equal(
          (await call("doc", "thread", { id: active })).messages[0].body,
          "Hello doctor",
        );
        assert.ok(
          (await call(owner, "thread", { id: active })).messages[0].opened,
        );
      },
    );
    await t.test(
      "Appointment reminders are idempotent and opt-out is respected",
      async () => {
        const { reminders } = await import("./dist/connect.js");
        const now = (
          await db.query(
            "select starts-interval '10 hours' as simulated from scheduling.visits where id=$1",
            [active],
          )
        ).rows[0].simulated;
        await call(owner, "inbox", {
          action: "settings",
          remind: false,
          email: false,
        });
        const count = async () =>
          (
            await db.query(
              "select count(*)::int n from connect.alerts where reference=$1 and category='Reminder'",
              [active],
            )
          ).rows[0].n;
        await reminders(now);
        assert.equal(await count(), 0);
        await call(owner, "inbox", {
          action: "settings",
          remind: true,
          email: false,
        });
        await reminders(now);
        await reminders(now);
        assert.equal(await count(), 1);
      },
    );
    await t.test(
      "Support tickets isolate users, notify the responder and enforce closure",
      async () => {
        const { id } = await call("pa", "support", {
          action: "create",
          subject: "Booking help",
          body: "Can I change a date?",
        });
        await call("pb", "support/" + id, undefined, 403);
        await call("ha", "support", { action: "reply", id, body: "test" }, 403);
        assert.ok((await call("admin", "support")).some((t) => t.id === id));
        await call("admin", "support", {
          action: "reply",
          id,
          body: "Check visits",
        });
        assert.equal((await call("pa", "support/" + id)).messages.length, 2);
        assert.ok(
          (await call("pa", "inbox")).alerts.some((x) => x.reference === id),
        );
        await call("pa", "support", { action: "close", id });
        await call(
          "admin",
          "support",
          { action: "reply", id, body: "test" },
          403,
        );
        await call("pa", "support", { action: "reopen", id });
      },
    );
    await t.test("Notification ownership and preferences", async () => {
      const id = (await call("doc", "inbox")).alerts.find(
        (x) => x.category === "Messages",
      ).id;
      await call(owner, "inbox", { id, action: "archive" }, 403);
      for (const action of ["read", "unread", "archive", "restore", "readAll"])
        await call("doc", "inbox", { action, id });
      await call(owner, "inbox", {
        action: "settings",
        remind: false,
        email: false,
      });
      assert.equal((await call(owner, "inbox")).prefs.remind, false);
    });
    await t.test(
      "Saved care is personal and feedback requires completion",
      async () => {
        await call(owner, "saved", { id: f.ha, save: true });
        assert.equal((await call(owner, "saved"))[0].id, f.ha);
        assert.equal((await call(other, "saved")).length, 0);
        await call(owner, "saved", { id: f.ha, save: false });
        await call(owner, "feedback", { id: active, rating: 5 }, 403);
      },
    );
    await t.test(
      "Finish once, deliver both orders and close chart immediately",
      async () => {
        const data = {
          id: active,
          action: "completed",
          note: "follow-up",
          prescription: "sample instructions",
          tests: "CBC",
        };
        await call("doc", "visit", { ...data, tests: "a".repeat(1801) }, 400);
        await call("doc", "visit", data);
        await call("doc", "visit", data, 403);
        await call("doc", "records?visit=" + active, undefined, 403);
        await call("doc", "thread", { id: active }, 403);
        await call(owner, "thread", { id: active }, 403);
        await call(other, "feedback", { id: active, rating: 5 }, 403);
        await call(owner, "feedback", { id: active, rating: 5 });
        assert.equal((await call("ha", "ratings")).average, null);
        await call(
          "doc",
          "order",
          { id: active, kind: "lab", action: "issue", details: "test" },
          403,
        );
        const r = await fetch(
          root + "records/visit/" + v + "?visit=" + active,
          { headers: { cookie: cookies.doc } },
        );
        assert.equal(r.status, 403);
        assert.deepEqual(await call("doc", "orders"), []);
        assert.equal(
          (await call(owner, "visit", { id: active, action: "read" })).note,
          data.note,
        );
        const all = await call(owner, "orders");
        for (const d of [data.prescription, data.tests])
          assert.equal(all.filter((x) => x.details === d).length, 1);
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
