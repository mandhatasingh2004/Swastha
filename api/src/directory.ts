import {
  Body,
  Controller,
  Post,
  Req,
  Module,
  Get,
  BadRequestException,
} from "@nestjs/common";
import { db, field, tx, check, log, uuid } from "./db.js";
import { user } from "./identity.js";
export const available = `from scheduling.slots s join directory.facilities f on f.id=s.facility join identity.accounts o on o.id=f.owner_id join identity.accounts d on d.id=s.doctor join directory.memberships m on m.facility=s.facility and m.doctor=s.doctor where o.verified and d.verified and m.active and s.starts>now() and not exists(select 1 from scheduling.visits v where v.slot=s.id and v.status not in ('cancelled','declined'))`;
@Controller()
class Directory {
  @Get("ready") async ready() {
    await db.query("SELECT 1 FROM scheduling.visits LIMIT 0");
    return { ready: true };
  }
  @Get("directory") async directory(@Req() r: any) {
    const a = await user(r);
    check(["patient", "doctor", "hospital", "clinic"].includes(a.kind));
    const ownerOnly = ["hospital", "clinic"].includes(a.kind);

    const facilities = (
      await db.query(
        `select f.id,f.name,f.city,f.address,f.beds,f.updated,o.kind,o.specialty from directory.facilities f join identity.accounts o on f.owner_id=o.id where o.verified and o.sandbox=$1 and ($2::uuid is null or f.owner_id=$2) order by f.name limit 500`,
        [a.sandbox, ownerOnly ? a.id : null],
      )
    ).rows;
    const slots = (
      await db.query(
        "select s.id,s.starts,s.fee,s.facility,d.name,d.specialty " +
          available +
          " and o.sandbox=$1 and ($2::uuid is null or f.owner_id=$2) order by s.starts limit 1000",
        [a.sandbox, ownerOnly ? a.id : null],
      )
    ).rows;
    return { facilities, slots };
  }
  @Get("team") async team(@Req() r: any) {
    const a = await user(r);
    check(a.verified && ["clinic", "doctor", "hospital"].includes(a.kind));
    return (
      await db.query(
        `select f.id,f.name,d.id doctor,d.name clinician,d.specialty,m.active from directory.memberships m join directory.facilities f on m.facility=f.id join identity.accounts d on d.id=m.doctor join identity.accounts o on o.id=f.owner_id where (d.id=$1 or f.owner_id=$1) and d.verified and o.verified`,
        [a.id],
      )
    ).rows;
  }
  @Post("manage") async manage(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(a.verified);
    const id = uuid(b.id);
    return tx(async (c) => {
      switch (b.action) {
        case "apply":
          check(a.kind === "doctor");
          check(
            (
              await c.query(
                `insert into directory.memberships(facility,doctor) select f.id,$1 from directory.facilities f join identity.accounts o on o.id=f.owner_id where f.id=$2 and o.sandbox=(select sandbox from identity.accounts where id=$1) and o.verified and o.kind in ('hospital','clinic')`,
                [a.id, id],
              )
            ).rowCount,
          );
          break;
        case "accept":
          check(
            (
              await c.query(
                `update directory.memberships m set active=true from directory.facilities f where f.id=m.facility and f.id=$1 and f.owner_id=$2 and doctor=$3 and not active`,
                [id, a.id, uuid(b.doctor)],
              )
            ).rowCount,
          );
          break;
        case "beds":
          check(
            a.kind === "hospital" &&
              Number.isInteger(b.beds) &&
              b.beds >= 0 &&
              b.beds <= 100000,
          );
          check(
            (
              await c.query(
                "update directory.facilities set beds=$1,updated=now() where id=$2 and owner_id=$3",
                [b.beds, id, a.id],
              )
            ).rowCount,
          );
          break;
        case "publish": {
          const t = Date.parse(field(b.starts));
          if (!(
            t > Date.now() &&
            t % 1800000 === 0 &&
            Number.isInteger(b.fee) &&
            b.fee >= 0 &&
            b.fee <= 1000000
          ))
            throw new BadRequestException(
              "Choose a future half-hour slot and a whole rupee fee.",
            );
          check(
            (
              await c.query(
                `insert into scheduling.slots(facility,doctor,starts,fee) select m.facility,m.doctor,$1,$2 from directory.memberships m join directory.facilities f on f.id=m.facility where m.facility=$3 and m.doctor=$4 and m.active and f.owner_id=$5`,
                [new Date(t), b.fee, id, uuid(b.doctor), a.id],
              )
            ).rowCount,
          );
          break;
        }
        default:
          throw new BadRequestException();
      }
      await log(c, a.id, b.action, id);
      return { ok: true };
    });
  }
}
@Module({ controllers: [Directory] })
export class DirectoryModule {}
