import {
  Body,
  Controller,
  Post,
  Get,
  Req,
  BadRequestException,
  ConflictException,
} from "@nestjs/common";
import { db, tx, check, log, uuid, field } from "./db.js";
import { user } from "./identity.js";
const scope = (a: any) =>
  ["reception", "coordinator"].includes(a.kind)
    ? a.parent
    : ["clinic", "doctor"].includes(a.kind) && !a.parent
      ? a.facility
      : null;
const local = (ms: number) => new Date(ms + 19800000).toISOString();
const eligible = ` from directory.memberships m join directory.facilities f on f.id=m.facility
join identity.accounts o on o.id=f.owner_id join identity.accounts d on d.id=m.doctor
where m.active and o.verified and not o.disabled and d.verified and not d.disabled
and o.sandbox=$1 and d.sandbox=$1 and m.facility=$2 and m.doctor=$3
and not exists(select 1 from identity.staff where account=o.id)`;
@Controller()
export class Desk {
  @Post("book") async request(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(
      a.kind === "patient" &&
        Object.keys(b).every((k) => ["day", "facility", "doctor"].includes(k)),
    );
    const day = field(b.day, 10);
    if (
      !/^\d{4}-\d\d-\d\d$/.test(day) ||
      !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day ||
      day < local(Date.now()).slice(0, 10) ||
      day > local(Date.now() + 90 * 86400000).slice(0, 10)
    )
      throw new BadRequestException("Choose today or a date within 90 days.");
    return tx(async (c) => {
      const args = [a.sandbox, uuid(b.facility), uuid(b.doctor)];
      const price = (
        await c.query(
          `select coalesce(m.consultation,(select fee from scheduling.slots where doctor=m.doctor and facility=m.facility order by starts desc limit 1)) fee` +
            eligible,
          args,
        )
      ).rows[0];
      check(price);
      if (price.fee == null)
        throw new ConflictException("Consultation fee not set.");
      const { rows } = await c.query(
        "insert into scheduling.requests(patient,facility,doctor,day,fee) values($1,$2,$3,$4,$5) returning id",
        [a.id, args[1], args[2], day, price.fee],
      );
      await log(c, a.id, "request_date", rows[0].id);
      return rows[0];
    });
  }
  @Get("requests") async queue(@Req() r: any) {
    const a = await user(r),
      org = scope(a);
    check(a.kind === "patient" || org);
    const { rows } = await db.query(
      `select q.id,q.day::text,q.fee,q.state,p.patient_code,p.name patient,d.name doctor,f.name facility,q.created,q.patient pid,q.doctor did
from scheduling.requests q join identity.accounts p on p.id=q.patient join identity.accounts d on d.id=q.doctor join directory.facilities f on f.id=q.facility
where (q.patient=$1 or q.facility=$2) and q.state<>'assigned' order by (q.state='pending') desc,q.day,q.created,q.id`,
      [a.id, org],
    );
    if (org && rows.some((x) => x.state === "pending")) {
      // Learn the doctor's usual appointment hours from recent confirmed visits.
      // Reserve suggestions in FIFO order, never expose other practices' schedules.
      const busy = new Set<string>(),
        hist = new Map<string, number>(),
        published = new Map<string, number>();
      const slots = await db.query(
        `select s.doctor,s.starts,s.facility,s.fee,v.patient from scheduling.slots s left join scheduling.visits v on v.slot=s.id and v.status in ('confirmed','requested','completed')
where s.starts between now()-interval '90 days' and now()+interval '92 days' and (s.doctor=any($1::uuid[]) or v.patient=any($2::uuid[]))`,
        [rows.map((x) => x.did), rows.map((x) => x.pid)],
      );
      for (const s of slots.rows) {
        const dt = local(+s.starts),
          k = s.doctor + dt.slice(11, 16);
        if (s.starts < new Date()) {
          if (s.patient && org === s.facility)
            hist.set(k, 1 + (hist.get(k) || 0));
          continue;
        }
        if (s.patient) busy.add(s.patient + dt.slice(0, 16));
        if (s.patient || org !== s.facility)
          busy.add(s.doctor + dt.slice(0, 16));
        else published.set(s.doctor + dt.slice(0, 16), s.fee);
      }
      for (const x of rows.filter((x) => x.state === "pending")) {
        let best = -1;
        for (let i = 0; i < 48; i++) {
          const t = String(i >> 1).padStart(2, "0") + (i % 2 ? ":30" : ":00"),
            dt = x.day + "T" + t,
            k = x.did + dt;
          const fee = published.get(k);
          if (fee == null ? i < 18 || i >= 36 : fee !== x.fee) continue;
          if (
            dt <= local(Date.now()).slice(0, 16) ||
            busy.has(k) ||
            busy.has(x.pid + dt)
          )
            continue;
          const score = (fee != null ? 10000 : 0) + (hist.get(x.did + t) || 0);
          if (score > best) {
            best = score;
            x.suggested = t;
          }
        }
        if (x.suggested)
          for (const id of [x.did, x.pid])
            busy.add(id + x.day + "T" + x.suggested);
      }
    }
    return rows.map(({ pid, did, ...x }) => x);
  }
  @Post("allocate") async allocate(@Req() r: any, @Body() b: any) {
    const a = await user(r),
      id = uuid(b.id);
    return tx(async (c) => {
      const q = (
        await c.query(
          "select *,day::text as preferred from scheduling.requests where id=$1 and state='pending' for update",
          [id],
        )
      ).rows[0];
      check(
        q &&
          (b.action === "cancelled"
            ? q.patient === a.id
            : scope(a) === q.facility),
      );
      let visit = null;
      if (b.action === "assigned") {
        const time = field(b.time, 5),
          starts = new Date(q.preferred + "T" + time + ":00+05:30");
        if (!/^([01]\d|2[0-3]):(00|30)$/.test(time) || !(starts > new Date()))
          throw new BadRequestException(
            "Choose a future half hour on the requested day (IST).",
          );
        check(
          (
            await c.query(
              "select 1" +
                eligible +
                " and exists(select 1 from identity.accounts where id=$4 and verified and not disabled) for share of m,o,d",
              [a.sandbox, q.facility, q.doctor, q.patient],
            )
          ).rowCount,
        );
        const slot = (
          await c.query(
            `insert into scheduling.slots as s(facility,doctor,starts,fee) values($1,$2,$3,$4)
on conflict(doctor,starts) do update set fee=s.fee where s.facility=excluded.facility and s.fee=excluded.fee returning id`,
            [q.facility, q.doctor, starts, q.fee],
          )
        ).rows[0];
        if (!slot)
          throw new ConflictException("Time unavailable or fee changed.");
        visit = (
          await c.query(
            "insert into scheduling.visits(patient,slot,starts,status) values($1,$2,$3,'confirmed') returning id",
            [q.patient, slot.id, starts],
          )
        ).rows[0].id;
      } else check(["declined", "cancelled"].includes(b.action));
      await c.query(
        "update scheduling.requests set state=$1,visit=$2 where id=$3",
        [b.action, visit, id],
      );
      await log(c, a.id, "request_" + b.action, id);
      return { visit };
    });
  }
  @Post("arrival") async arrival(@Req() r: any, @Body() b: any) {
    const a = await user(r),
      org = scope(a);
    check(org && ["Checked in", "Seen"].includes(b.status));
    return tx(async (c) => {
      check(
        (
          await c.query(
            `update scheduling.visits v set attendance=$1,status=case when $1='Seen' then 'completed' else v.status end from scheduling.slots s where s.id=v.slot and s.facility=$2 and v.id=$3 and v.status in ('confirmed','completed') and (v.starts at time zone 'Asia/Kolkata')::date<=(now() at time zone 'Asia/Kolkata')::date and (($1='Checked in' and attendance is null) or ($1='Seen' and attendance='Checked in'))`,
            [b.status, org, uuid(b.id)],
          )
        ).rowCount,
      );
      await log(c, a.id, "attendance_" + b.status, b.id);
      return { ok: true };
    });
  }
  @Get("overview") async overview(@Req() r: any) {
    const a = await user(r);
    check(["hospital", "head", "reception"].includes(a.kind));
    const id = a.kind === "hospital" ? a.facility : a.parent;
    const f = (
      await db.query(
        "select name,beds,wards,updated from directory.facilities where id=$1",
        [id],
      )
    ).rows[0];
    check(f);
    if (a.kind !== "reception")
      Object.assign(
        f,
        (
          await db.query(
            `select
(select count(*) from directory.memberships m join identity.accounts d on d.id=m.doctor where m.facility=$1 and m.active and d.verified and not d.disabled) doctors,
(select count(*) from identity.staff t join identity.accounts d on t.account=d.id where facility=$1 and not revoked and d.verified and not d.disabled and t.kind='nurse') nurses,
(select count(distinct patient) from scheduling.visits v join scheduling.slots s on s.id=v.slot where s.facility=$1 and v.status in ('confirmed','completed')) patients,
(select count(*) from scheduling.requests where facility=$1 and state='pending') waiting`,
            [id],
          )
        ).rows[0],
      );
    return f;
  }
  @Post("beds") async beds(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(a.kind === "reception" && a.parent);
    let total = 0;
    const wards: any = {};
    for (const k of ["General", "ICU", "Paediatric", "Private"]) {
      const { free, capacity } = b[k] || {};
      if (
        !Number.isInteger(free) ||
        !Number.isInteger(capacity) ||
        free < 0 ||
        free > capacity ||
        capacity > 25000
      )
        throw new BadRequestException(
          "Available beds must fit each ward's capacity.",
        );
      wards[k] = { free, capacity };
      total += free;
    }
    return tx(async (c) => {
      await c.query(
        "update directory.facilities set beds=$1,wards=$2,updated=now() where id=$3",
        [total, wards, a.parent],
      );
      await log(c, a.id, "wards", a.parent);
      return { ok: true };
    });
  }
}
