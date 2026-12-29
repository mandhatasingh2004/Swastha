import pg from "pg";
import { db } from "./db.js";
// Durable outbox. New uploads commit in the core transaction. Copy and
// verify each immutable body before switching the read pointer.
const url = process.env.FILES_DATABASE_URL;
const pool = url
  ? new pg.Pool({
      connectionString: url,
      max: 2,
      connectionTimeoutMillis: 3000,
      statement_timeout: 8000,
    })
  : null;
pool?.on("error", () => console.warn("Document pool unavailable"));
let running = false;
let connected = false;
export function storageStatus() {
  return !pool ? "core" : connected ? "separate" : "pending";
}

export async function moveFiles() {
  if (!pool || running) return;
  running = true;
  try {
    await pool.query(
      "create table if not exists public.swastha_files(id uuid primary key,content bytea not null)",
    );
    connected = true;
    for (let i = 0; i < 5; i++) {
      const f = (
        await db.query(
          "select id,content from clinical.files where backend='queued' order by created limit 1",
        )
      ).rows[0];
      if (!f) break;
      await pool.query(
        "insert into public.swastha_files values($1,$2) on conflict(id) do nothing",
        [f.id, f.content],
      );
      const verified = (
        await pool.query(
          "select 1 from public.swastha_files where id=$1 and content=$2",
          [f.id, f.content],
        )
      ).rowCount;
      if (!verified) throw Error();
      await db.query(
        "update clinical.files set backend='vault',content=null where id=$1 and backend='queued'",
        [f.id],
      );
    }
  } catch {
    connected = false;
    console.warn("Document replication deferred");
  } finally {
    running = false;
  }
}
export async function readFileBody(id: string) {
  if (!pool) return null;
  return (
    await pool.query("select content from public.swastha_files where id=$1", [
      id,
    ])
  ).rows[0]?.content;
}
export const backend = pool ? "queued" : "core";
if (pool) {
  if (process.env.NODE_ENV !== "test") void moveFiles();
  setInterval(moveFiles, 30000).unref();
}
export async function closeVault() {
  await pool?.end();
}
