// Create a dedicated reviewer. Never promote an unverified public signup.
import pg from "pg";
import { readFileSync } from "node:fs";
import { randomBytes, scryptSync } from "node:crypto";
const email = process.argv[2]?.toLowerCase();
if (!email || !/^\S+@\S+\.\S+$/.test(email))
  throw Error("Specify a reviewer email");
const connectionString =
  process.env.DATABASE_URL ||
  "postgres://postgres:" +
    readFileSync(".local.password", "utf8") +
    "@127.0.0.1:56447/postgres";
const c = new pg.Client({ connectionString });
const password = randomBytes(24).toString("base64url");
const salt = randomBytes(16).toString("hex");
const hash =
  salt +
  ":" +
  scryptSync(password, salt, 64, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 192 * 1024 * 1024,
  }).toString("hex");
await c.connect();
try {
  await c.query(
    "insert into identity.accounts(name,email,password_hash,kind,verified) values('Reviewer',$1,$2,'admin',true)",
    [email, hash],
  );
  console.log("Save this password privately. It is shown only once.", password);
} finally {
  await c.end();
}
