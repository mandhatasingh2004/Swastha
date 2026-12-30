import { online } from "./billing.js";
import { Body, Controller, Post, Req, Module, Get } from "@nestjs/common";
import { db, field, tx, check, log, uuid } from "./db.js";
import { user } from "./identity.js";
import { Desk } from "./desk.js";
const joins =
  " from scheduling.visits v join scheduling.slots s on v.slot=s.id join directory.facilities f on f.id=s.facility ";
@Controller()
class Visits {
  @Get("visits") async visits(@Req() r: any) {
    const a = await user(r);
    check(
      a.verified &&
        ["doctor", "patient", "reception", "clinic"].includes(a.kind),
    );
    return (
      await db.query(
        `select v.attendance,(f.owner_id=$1 or f.id is not distinct from $2) as "ownPractice",v.id,v.status,v.starts,s.fee,s.facility facility_id,(select method from scheduling.receipts where visit=v.id) method,exists(select 1 from scheduling.checkout where visit=v.id and state not in ('expired','cancelled')) checkout,exists(select 1 from scheduling.receipts where visit=v.id) paid,p.patient_code,p.name patient,d.name doctor,f.name facility,f.address,f.city,f.lat,f.lng,case when v.patient=$1 or s.doctor=$1 then v.consent end consent` +
          joins +
          `join identity.accounts p on p.id=v.patient join identity.accounts d on d.id=s.doctor where v.patient=$1 or s.doctor=$1 or f.owner_id=$1 or f.id=$2 order by v.starts desc`,
        [a.id, a.kind === "reception" ? a.parent : null],
      )
    ).rows.map((x) => ({ ...x, online: !a.sandbox && online(x.facility_id) }));
  }
  @Post("visit") async visit(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(a.verified);
    return tx(async (c) => {
      const id = uuid(b.id);
      const v = (
        await c.query(
          "select v.*,s.doctor,s.facility,f.owner_id" +
            joins +
            "where v.id=$1 for update of v",
          [id],
        )
      ).rows[0];
      check(v);
      const mine = a.id === v.patient,
        doctor = a.id === v.doctor,
        manager =
          (a.kind === "reception" && a.parent === v.facility) ||
          (a.kind !== "hospital" && a.id === v.owner_id);
      const confirmed = v.status === "confirmed",
        pending = v.status === "requested";
      switch (b.action) {
        case "cancelled":
          check(mine && (pending || confirmed));
          break;
        case "confirmed":
        case "declined":
          check(manager && pending);
          break;
        case "share":
        case "revoke":
          check(mine && (confirmed || v.status === "completed"));
          await c.query("update scheduling.visits set consent=$1 where id=$2", [
            b.action === "share",
            id,
          ]);
          break;
        case "completed":
          check(doctor && confirmed && v.consent && v.starts <= new Date());
          await c.query("insert into clinical.notes values($1,$2,now())", [
            id,
            field(b.note, 4000),
          ]);
          break;
        case "read": {
          check(v.status === "completed" && (mine || (doctor && v.consent)));
          await log(c, a.id, b.action, id);
          return (
            await c.query("select note from clinical.notes where visit=$1", [
              id,
            ])
          ).rows[0];
        }
        default:
          check(false);
      }
      if (!["share", "revoke"].includes(b.action))
        await c.query("update scheduling.visits set status=$1 where id=$2", [
          b.action,
          id,
        ]);
      await log(c, a.id, b.action, id);
      return { ok: true };
    });
  }
}
@Module({ controllers: [Visits, Desk] })
export class VisitsModule {}
