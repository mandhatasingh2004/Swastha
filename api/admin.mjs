// Run from an interactive terminal under the deployment owner's control only.
import pg from "pg";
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
  output: process.stdout,
});
try {
  console.log(
    "Add this time-based key to your authenticator privately:",
    t.secret.base32,
  );
  const code = await reader.question(
    "Enter current 6-digit code to confirm setup: ",
  );
  if (t.validate({ token: code.trim(), window: 0 }) !== 0)
    throw Error("Invalid code. No changes.");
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
