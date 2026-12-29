import {
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from "@nestjs/common";
import pg from "pg";
export const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
export function check(condition: any) {
  if (!condition)
    throw new ForbiddenException(
      "This action is unavailable for this account.",
    );
}
export function field(v: unknown, max = 100, min = 1) {
  if (typeof v !== "string" || v.trim().length < min || v.trim().length > max)
    throw new BadRequestException("Check required fields and length.");
  return v.trim();
}
export function uuid(v: any) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(field(v)))
    throw new BadRequestException();
  return v;
}
export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>) {
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e: any) {
    await c.query("ROLLBACK");
    if (e.code === "23505")
      throw new ConflictException(
        "Already registered or time unavailable. Refresh and try again.",
      );
    throw e;
  } finally {
    c.release();
  }
}
export async function log(
  c: pg.PoolClient,
  actor: string,
  action: string,
  subject: string,
) {
  await c.query(
    "insert into identity.events(actor,action,subject) values($1,$2,$3)",
    [actor, action, subject],
  );
}
db.on("error", (error) => console.error("Idle PostgreSQL connection closed", error.name));
