import QRCode from "qrcode";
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
import { TOTP } from "otpauth";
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
// Client hints select the supported interface. Role and tenant permissions
// always come from the verified account, never the client.
function enforceChannel(req: any, kind: string) {
  const h = req.headers;
  if (
    kind !== "patient" &&
    (h["x-native"] === "1" ||
      h.authorization?.startsWith("Bearer ") ||
      h["sec-ch-ua-mobile"] === "?1" ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(h["user-agent"] || ""))
  )
    throw new UnauthorizedException(
      "This account uses the desktop website. The mobile app is for patients.",
    );
}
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
      "select a.id,a.name,a.kind,a.verified,a.specialty,a.patient_code,a.sandbox,(select facility from identity.staff where account=a.id and not revoked) parent,(select id from directory.facilities where owner_id=a.id) facility from identity.accounts a join identity.sessions s on s.account=a.id where digest=$1 and expires>now() and not a.disabled and a.verified and (not a.sandbox or a.created>now()-interval '7 days')",
      [digest(token(req))],
    )
  ).rows[0];
  if (!a) throw new UnauthorizedException("Sign in to continue.");
  enforceChannel(req, a.kind);
  return a;
}
@Controller()
class Identity {
  @Get("staff") async staff(@Req() r: any) {
    const a = await user(r);
    check(["hospital", "clinic"].includes(a.kind));
    return (
      await db.query(
        `select t.id,t.kind,t.email,t.department,t.expires,a.name,
 case when t.revoked then 'Revoked' when a.disabled then 'Declined' when a.verified then 'Active' when t.account is not null then 'Under review' when now()>t.expires then 'Expired' else 'Invited' end status
 from identity.staff t left join identity.accounts a on a.id=t.account where t.facility=$1 order by t.created desc`,
        [a.facility],
      )
    ).rows;
  }
  @Post("staff") async invite(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(["hospital", "clinic"].includes(a.kind));
    return tx(async (c) => {
      if (b.action === "revoke") {
        const row = (
          await c.query(
            "update identity.staff set revoked=true,digest=null where facility=$1 and id=$2 and not revoked returning account,kind",
            [a.facility, uuid(b.id)],
          )
        ).rows[0];
        check(row);
        if (row.account) {
          await c.query(
            "update identity.accounts set disabled=true where id=$1",
            [row.account],
          );
          await c.query("delete from identity.sessions where account=$1", [
            row.account,
          ]);
          if (row.kind === "doctor")
            await c.query(
              "update directory.memberships set active=false where doctor=$1 and facility=$2",
              [row.account, a.facility],
            );
        }
        await log(c, a.id, "staff_revoke", b.id);
        return { ok: true };
      }
      check(
        b.action === "invite" &&
          (["doctor", "coordinator", "accounts"].includes(b.kind) ||
            (a.kind === "hospital" &&
              ["lab", "pharmacy", "head", "reception", "nurse"].includes(
                b.kind,
              ))),
      );
      const email = field(b.email, 254).toLowerCase();
      if (
        !/^\S+@\S+\.\S+$/.test(email) ||
        email.endsWith("@demo.swastha.invalid")
      )
        throw new BadRequestException("Enter a valid email.");
      if (
        (
          await c.query("select id from identity.accounts where email=$1", [
            email,
          ])
        ).rowCount
      )
        throw new BadRequestException(
          "Use a new staff email. Existing doctors can apply from their dashboard.",
        );
      const invite = randomBytes(24).toString("base64url");
      const row = (
        await c.query(
          "insert into identity.staff(facility,email,kind,department,digest) values($1,$2,$3,$4,$5) returning id",
          [
            a.facility,
            email,
            b.kind,
            b.kind === "doctor" ? field(b.department) : null,
            digest(invite),
          ],
        )
      ).rows[0];
      await log(c, a.id, "staff_invite", row.id);
      return { invite };
    });
  }
  @Post("staff/activate") async activate(@Body() b: any, @Req() req: any) {
    enforceChannel(req, "staff");
    const email = field(b.email, 254).toLowerCase(),
      name = field(b.name);
    if (
      typeof b.password !== "string" ||
      b.password.length < 12 ||
      b.password.length > 128 ||
      b.accept !== true
    )
      throw new BadRequestException(
        "Use a 12–128 character password and accept the terms.",
      );
    return tx(async (c) => {
      const t = (
        await c.query(
          `select t.*,o.sandbox,o.created owner_created,f.name practice,f.address,f.city from identity.staff t join directory.facilities f on f.id=t.facility join identity.accounts o on o.id=f.owner_id where t.digest=$1 and t.email=$2 and t.account is null and not t.revoked and t.expires>now() and o.verified and not o.disabled and (not o.sandbox or o.created>now()-interval '7 days') for update of t`,
          [digest(field(b.invite)), email],
        )
      ).rows[0];
      if (!t)
        throw new BadRequestException(
          "Check the invitation, email and expiry.",
        );
      const salt = randomBytes(16).toString("hex");
      const hash =
        salt + ":" + (await derive(b.password, salt)).toString("hex");
      const id = (
        await c.query(
          `insert into identity.accounts(name,email,password_hash,kind,registration,specialty,verified,sandbox,created) values($1,$2,$3,$4,$5,$6,false,$7,case when $7 then $8::timestamptz else now() end) returning id`,
          [
            name,
            email,
            hash,
            t.kind,
            field(b.registration),
            t.kind === "doctor" ? field(b.specialty) : null,
            t.sandbox,
            t.owner_created,
          ],
        )
      ).rows[0].id;
      if (
        !["head", "reception", "nurse", "coordinator", "accounts"].includes(
          t.kind,
        )
      ) {
        await c.query(
          "insert into directory.facilities(owner_id,name,address,city) values($1,$2,$3,$4)",
          [
            id,
            t.kind === "doctor"
              ? name
              : t.practice + " · " + (t.kind === "lab" ? "Lab" : "Pharmacy"),
            t.address,
            t.city,
          ],
        );
        if (t.kind === "doctor")
          await c.query(
            "insert into directory.memberships(facility,doctor,active,department) values($1,$2,true,$3)",
            [t.facility, id, t.department],
          );
      }
      await c.query(
        "update identity.staff set account=$1,digest=null where id=$2",
        [id, t.id],
      );
      await log(c, id, "staff_activation", t.id);
      return { ok: true };
    });
  }

  @Post("owner/setup") async setup(@Body() b: any, @Req() req: any) {
    enforceChannel(req, "staff");
    const key = digest(field(b.invite, 100, 30));
    return tx(async (c) => {
      const invite = (
        await c.query(
          "select email,seed from identity.owner_setup where digest=$1 and consumed is null and expires>now() for update",
          [key],
        )
      ).rows[0];
      if (
        !invite ||
        (
          await c.query(
            "select 1 from identity.accounts where kind='admin' and not sandbox",
          )
        ).rowCount
      )
        throw new BadRequestException(
          "Invitation unavailable, already used or expired.",
        );
      const email = field(b.email, 254).toLowerCase();
      if (
        !/^\S+@\S+\.\S+$/.test(email) ||
        email.endsWith(".invalid") ||
        (invite.email && invite.email !== email)
      )
        throw new BadRequestException("Use the email for this invitation.");
      if (
        (
          await c.query("select 1 from identity.accounts where email=$1", [
            email,
          ])
        ).rowCount
      )
        throw new BadRequestException(
          "This email is already registered. Existing accounts cannot be converted.",
        );
      const otp = new TOTP({
        issuer: "Swastha",
        label: email,
        ...(invite.seed ? { secret: invite.seed } : {}),
      });
      if (b.step === "begin") {
        await c.query(
          "update identity.owner_setup set seed=$1,email=$2 where digest=$3",
          [otp.secret.base32, email, key],
        );
        return {
          qr: await QRCode.toDataURL(otp.toString(), { width: 260 }),
          manual: otp.secret.base32,
        };
      }
      if (
        b.step !== "finish" ||
        !invite.seed ||
        typeof b.password !== "string" ||
        b.password.length < 14 ||
        b.password.length > 128
      )
        throw new BadRequestException(
          "Start setup and use a password of 14–128 characters.",
        );
      const now = Date.now();
      if (
        typeof b.code !== "string" ||
        !/^\d{6}$/.test(b.code) ||
        otp.validate({ token: b.code, timestamp: now, window: 0 }) !== 0
      )
        throw new BadRequestException(
          "Enter the current six digits from the Swastha entry in your authenticator.",
        );
      const salt = randomBytes(16).toString("hex");
      const hash =
        salt + ":" + (await derive(b.password, salt)).toString("hex");
      const id = (
        await c.query(
          "insert into identity.accounts(email,name,kind,verified,approved_at,password_hash,totp,last_step) values($1,'Platform owner','admin',true,now(),$2,$3,$4) returning id",
          [email, hash, invite.seed, Math.floor(now / 30000)],
        )
      ).rows[0].id;
      await c.query(
        "update identity.owner_setup set consumed=now(),seed=null,email=null,digest='used' where digest=$1",
        [key],
      );
      await log(c, id, "owner_setup", id);
      return { ok: true };
    });
  }

  @Post("register") async register(@Body() b: any, @Req() req: any) {
    enforceChannel(req, b.kind);
    const email = field(b.email, 254).toLowerCase(),
      kind = field(b.kind);
    if (
      !["doctor", "hospital", "clinic", "lab", "pharmacy", "patient"].includes(
        kind,
      ) ||
      email.endsWith("@demo.swastha.invalid") ||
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
            false,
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
        "select id,password_hash,verified,disabled,kind,sandbox,created,totp from identity.accounts where email=$1",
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
    if (
      !a ||
      hash.length !== key.length * 2 ||
      !timingSafeEqual(key, Buffer.from(hash, "hex"))
    )
      throw new UnauthorizedException("Incorrect email or password.");
    enforceChannel(req, a.kind);
    if (a.disabled)
      throw new UnauthorizedException(
        "This account is inactive. For staff accounts, contact your employer. For independent accounts, contact the platform reviewer.",
      );
    if (!a.verified)
      throw new UnauthorizedException(
        "Identity review pending. Invited staff should contact their hospital or clinic administrator. Other applicants should contact the platform reviewer.",
      );
    if (a.sandbox && Date.now() - a.created.getTime() > 7 * 86400000)
      throw new UnauthorizedException("Test access has expired.");
    if (a.kind === "admin" && !a.sandbox) {
      if (!a.totp || typeof b.code !== "string" || !/^\d{6}$/.test(b.code))
        throw new UnauthorizedException(
          "Use administrator sign in with an authenticator code.",
        );
      const timestamp = Date.now(),
        step = Math.floor(timestamp / 30000);
      const tfa = new TOTP({ secret: a.totp });
      if (
        tfa.validate({ token: b.code, window: 0, timestamp }) !== 0 ||
        !(
          await db.query(
            "update identity.accounts set last_step=$1 where id=$2 and (last_step is null or last_step<$1)",
            [step, a.id],
          )
        ).rowCount
      )
        throw new UnauthorizedException("Invalid or previously used code.");
    }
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
  @Get("profile") async profile(@Req() r: any) {
    const a = await user(r);
    return (
      await db.query(
        `select a.email,a.registration,f.name facility,f.city practice_city,f.address,m.department,
 p.blood,p.preferred,p.phone,p.city,p.birthday::text,p.emergency_name,p.emergency_phone
 from identity.accounts a left join directory.facilities f on f.id=$2 left join directory.memberships m on m.facility=f.id and m.doctor=a.id and m.active
 left join identity.profiles p on p.account=a.id where a.id=$1`,
        [a.id, a.kind === "doctor" && a.parent ? a.parent : a.facility],
      )
    ).rows[0];
  }
  @Post("profile") async saveProfile(@Req() r: any, @Body() b: any) {
    const a = await user(r),
      patient = a.kind === "patient";
    if (patient && b.blood !== undefined)
      check(
        typeof b.blood === "string" &&
          (!b.blood || /^(A|B|AB|O)[+-]$/.test(b.blood)),
      );
    const allowed = [
      ...(patient && b.blood !== undefined ? ["blood"] : []),
      "preferred",
      "phone",
      "city",
      ...(patient ? ["birthday", "emergency_name", "emergency_phone"] : []),
    ];
    if (
      Object.keys(b).some((k) => !allowed.includes(k)) ||
      allowed.some((k) => typeof b[k] !== "string")
    )
      throw new BadRequestException("Check profile fields.");
    const read = (key: string) => (b[key]?.trim() ? field(b[key], 80) : null);
    const phone = (key: string) => {
      const value = read(key)?.replace(/[ ()-]/g, "") || null;
      if (value && !/^\+?[0-9]{7,15}$/.test(value))
        throw new BadRequestException("Use 7–15 digits for phone numbers.");
      return value;
    };
    const date = read("birthday"),
      contact = read("emergency_name"),
      number = phone("emergency_phone");
    if (Boolean(contact) !== Boolean(number))
      throw new BadRequestException(
        "Provide both emergency contact name and phone, or leave both blank.",
      );
    if (
      date &&
      (!/^\d{4}-\d\d-\d\d$/.test(date) ||
        date < "1900-01-01" ||
        date > new Date().toISOString().slice(0, 10) ||
        !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date)
    )
      throw new BadRequestException("Check your date of birth.");
    return tx(async (c) => {
      await c.query(
        `insert into identity.profiles(account,preferred,phone,city,birthday,emergency_name,emergency_phone)
 values($1,$2,$3,$4,$5,$6,$7) on conflict(account) do update set preferred=excluded.preferred,phone=excluded.phone,city=excluded.city,birthday=excluded.birthday,emergency_name=excluded.emergency_name,emergency_phone=excluded.emergency_phone,updated=now()`,
        [
          a.id,
          read("preferred"),
          phone("phone"),
          read("city"),
          date,
          contact,
          number,
        ],
      );
      if (patient && b.blood !== undefined)
        await c.query(
          "update identity.profiles set blood=$1 where account=$2",
          [b.blood || null, a.id],
        );
      await log(c, a.id, "profile_update", a.id);
      return { ok: true };
    });
  }
  @Get("review") async review(@Req() r: any) {
    const a = await user(r);
    check(["admin", "hospital", "clinic"].includes(a.kind) && a.verified);
    return (
      await db.query(
        "select a.id,a.name,a.kind,a.email,a.patient_code,a.registration,a.specialty,f.address,f.city,(select org.name from identity.staff st join directory.facilities org on org.id=st.facility where st.account=a.id) employer from identity.accounts a left join directory.facilities f on f.owner_id=a.id where not verified and not disabled and a.sandbox=$1 and a.kind<>'admin' and (case when $2::uuid is null then not exists(select 1 from identity.staff t where t.account=a.id) else exists(select 1 from identity.staff t where t.account=a.id and not t.revoked and t.facility=$2) end) order by a.created",
        [a.sandbox, a.kind === "admin" ? null : uuid(a.facility)],
      )
    ).rows;
  }
  @Post("verify") async verify(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(["admin", "hospital", "clinic"].includes(a.kind) && a.verified);
    check(["approve", "reject"].includes(b.decision) && b.checked === true);
    return tx(async (c) => {
      check(
        (
          await c.query(
            "update identity.accounts set verified=$3,disabled=not $3,approved_at=case when $3 then now() end where id=$1 and sandbox=$2 and not verified and not disabled and kind<>'admin' and (case when $4::uuid is null then not exists(select 1 from identity.staff t where t.account=identity.accounts.id) else exists(select 1 from identity.staff t where t.account=identity.accounts.id and not t.revoked and t.facility=$4) end) returning id",
            [
              uuid(b.id),
              a.sandbox,
              b.decision === "approve",
              a.kind === "admin" ? null : uuid(a.facility),
            ],
          )
        ).rowCount,
      );
      await log(c, a.id, b.decision, b.id);
      return { ok: true };
    });
  }
}
@Module({ controllers: [Identity] })
export class IdentityModule {}
