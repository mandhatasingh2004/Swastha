// Run from an interactive terminal under the deployment owner's control only.
import pg from "pg";
import { Writable } from "node:stream";
import { randomBytes, scryptSync } from "node:crypto";
import { TOTP } from "otpauth";
import { createInterface } from "node:readline/promises";
const email = process.argv[2]?.toLowerCase();
if (
  !process.stdin.isTTY ||
  !process.stdout.isTTY ||
  !process.env.DATABASE_URL ||
  !/^\S+@\S+\.\S+$/.test(email || "")
)
  throw Error(
    "Use an interactive service shell and specify a new admin email.",
  );
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
const password = randomBytes(24).toString("base64url"),
  salt = randomBytes(16).toString("hex");
const hash =
  salt +
  ":" +
  scryptSync(password, salt, 64, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 192 * 1024 * 1024,
  }).toString("hex");
const t = new TOTP({ issuer: "Swastha", label: email });
const reader = createInterface({
  input: process.stdin,
  terminal: true,
  output: new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  }),
});
try {
  console.log(
    "Open your authenticator app. Add an account manually, choose Time based and enter the key below. Never share the key or a screenshot. Your password will be generated after verification.",
  );
  console.log(
    "Add this time-based key to your authenticator privately:",
    t.secret.base32,
  );
  process.stdout.write(
    "Enter the 6 digits from your authenticator app (input hidden, never enter a password): ",
  );
  const code = await reader.question("");
  console.log();
  if (
    !/^\d{6}$/.test(code.trim()) ||
    t.validate({ token: code.trim(), window: 0 }) !== 0
  )
    throw Error(
      "Invalid code. No account created. Run setup again and use the new key.",
    );
  await client.connect();
  await client.query(
    "insert into identity.accounts(name,email,password_hash,kind,verified,approved_at,totp) values('Reviewer',$1,$2,'admin',true,now(),$3)",
    [email, hash, t.secret.base32],
  );
  console.clear();
  console.log(
    "Save in your password manager now, then clear the terminal history:",
    password,
  );
} finally {
  reader.close();
  await client.end();
}
