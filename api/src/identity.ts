import {
  Body,
  Controller,
  Post,
  Req,
  Res,
  UnauthorizedException,
  BadRequestException,
  Module,
  Get,
} from "@nestjs/common";
import { scrypt, randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { db, field, tx, check, log, uuid } from "./db.js";
function derive(p: string, s: string) {
  return new Promise<Buffer>((ok, no) =>
    scrypt(
      p,
      s,
      64,
      { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 },
      (e, k) => (e ? no(e) : ok(k)),
    ),
  );
}
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const token = (r: any) =>
  r.headers.authorization?.replace(/^Bearer /, "") ||
  r.headers.cookie?.match(/(?:^|; *)sw=([a-f0-9]{64})/)?.[1] ||
  "";
const options = {
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.LOCAL_HTTP !== "1",
  path: "/api",
};
export async function user(req: any) {
  const a = (
    await db.query(
      "select a.id,a.name,a.kind,a.verified,a.specialty,(select id from directory.facilities where owner_id=a.id) facility from identity.accounts a join identity.sessions s on s.account=a.id where digest=$1 and expires>now()",
      [digest(token(req))],
    )
  ).rows[0];
  if (!a) throw new UnauthorizedException("Sign in to continue.");
  return a;
}
@Controller()
class Identity {
  @Post("register") async register(@Body() b: any) {
    const email = field(b.email, 254).toLowerCase(),
      kind = field(b.kind);
    if (
      !["doctor", "hospital", "clinic", "lab", "pharmacy", "patient"].includes(
        kind,
      ) ||
      !/^\S+@\S+\.\S+$/.test(email) ||
      typeof b.password !== "string" ||
      b.password.length < 12 ||
      b.password.length > 128
    )
      throw new BadRequestException(
        "Enter a valid email and 12–128 character password.",
      );
    const salt = randomBytes(16).toString("hex"),
      hash = salt + ":" + (await derive(b.password, salt)).toString("hex");
    return tx(async (c) => {
      const id = (
        await c.query(
          "insert into identity.accounts(name,email,password_hash,kind,registration,specialty,verified) values($1,$2,$3,$4,$5,$6,$7) returning id",
          [
            field(b.name),
            email,
            hash,
            kind,
            kind === "patient" ? null : field(b.registration),
            kind === "doctor" ? field(b.specialty) : null,
            kind === "patient",
          ],
        )
      ).rows[0].id;
      if (kind !== "patient") {
        const f = (
          await c.query(
            "insert into directory.facilities(owner_id,name,city,address) values($1,$2,$3,$4) returning id",
            [id, field(b.name), field(b.city), field(b.address, 250)],
          )
        ).rows[0].id;
        if (kind === "doctor")
          await c.query(
            "insert into directory.memberships values($1,$2,true)",
            [f, id],
          );
      }
      await log(c, id, "register", id);
      return { ok: true };
    });
  }
  @Post("login") async login(
    @Body() b: any,
    @Req() req: any,
    @Res({ passthrough: true }) res: any,
  ) {
    const a = (
      await db.query(
        "select id,password_hash from identity.accounts where email=$1",
        [field(b.email, 254).toLowerCase()],
      )
    ).rows[0];
    const [salt, hash] = (a?.password_hash ?? "missing:").split(":");
    const key = await derive(
      typeof b.password === "string" && b.password.length <= 128
        ? b.password
        : "",
      salt,
    );
    if (!a || !timingSafeEqual(key, Buffer.from(hash, "hex")))
      throw new UnauthorizedException("Incorrect email or password.");
    const t = randomBytes(32).toString("hex");
    await db.query(
      "insert into identity.sessions values($1,$2,now()+interval '8 hours')",
      [digest(t), a.id],
    );
    if (req.headers["x-native"] === "1" && !req.headers.origin)
      return { token: t };
    res.cookie("sw", t, { ...options, maxAge: 28800000 });
    return { ok: true };
  }
  @Post("logout") async logout(
    @Req() r: any,
    @Res({ passthrough: true }) res: any,
  ) {
    await db.query("delete from identity.sessions where digest=$1", [
      digest(token(r)),
    ]);
    res.clearCookie("sw", options);
    return { ok: true };
  }
  @Get("me") me(@Req() r: any) {
    return user(r);
  }
  @Get("review") async review(@Req() r: any) {
    const a = await user(r);
    check(a.kind === "admin" && a.verified);
    return (
      await db.query(
        "select a.id,a.name,a.kind,a.registration,a.specialty,f.address,f.city from identity.accounts a join directory.facilities f on f.owner_id=a.id where not verified",
      )
    ).rows;
  }
  @Post("verify") async verify(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(a.kind === "admin" && a.verified);
    return tx(async (c) => {
      check(
        (
          await c.query(
            "update identity.accounts set verified=true where id=$1 and not verified and kind in ('hospital','clinic','doctor','lab','pharmacy') returning id",
            [uuid(b.id)],
          )
        ).rowCount,
      );
      await log(c, a.id, "verify", b.id);
      return { ok: true };
    });
  }
}
@Module({ controllers: [Identity] })
export class IdentityModule {}
