import { storageStatus } from "./vault.js";
import sharp from "sharp";
import { Res, Param, StreamableFile, NotFoundException } from "@nestjs/common";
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
export const available = `from scheduling.slots s join directory.facilities f on f.id=s.facility join identity.accounts o on o.id=f.owner_id join identity.accounts d on d.id=s.doctor join directory.memberships m on m.facility=s.facility and m.doctor=s.doctor where o.verified and not o.disabled and d.verified and not d.disabled and m.active and s.starts>now() and not exists(select 1 from scheduling.visits v where v.slot=s.id and v.status not in ('cancelled','declined'))`;
@Controller()
class Directory {
  @Get("listing") async listing(@Req() r: any) {
    const a = await user(r);
    check(a.facility && !(a.parent && a.kind === "doctor"));
    return (
      await db.query(
        "select id,name,city,address,about,hours,contact,departments,lat,lng,photo is not null as pictured from directory.facilities where owner_id=$1",
        [a.id],
      )
    ).rows[0];
  }
  @Get("photos/:id") async picture(
    @Req() r: any,
    @Param("id") id: string,
    @Res({ passthrough: true }) res: any,
  ) {
    const a = await user(r);
    const row = (
      await db.query(
        "select f.photo from directory.facilities f join identity.accounts o on o.id=f.owner_id where f.id=$1 and o.sandbox=$2 and o.verified and not o.disabled and (o.id=$3 or $4 in ('patient','doctor') or exists(select 1 from directory.memberships m join directory.facilities org on org.id=m.facility where m.doctor=o.id and org.owner_id=$3 and m.active))",
        [uuid(id), a.sandbox, a.id, a.kind],
      )
    ).rows[0];
    if (!row?.photo) throw new NotFoundException();
    res.type("image/webp");
    res.set("X-Content-Type-Options", "nosniff");
    return new StreamableFile(row.photo);
  }
  @Post("listing") async edit(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(
      a.facility &&
        !(a.parent && a.kind === "doctor") &&
        !("id" in b || "owner_id" in b),
    );
    const optional = (v: any, max: number) =>
      v == null || v === "" ? null : field(v, max);
    const contact = optional(b.contact, 24)?.replace(/[ ()-]/g, "") || null;
    if (contact && !/^\+?[0-9]{7,15}$/.test(contact))
      throw new BadRequestException("Check the public phone number.");
    const coords = [b.lat, b.lng].map((v) =>
      v == null || v === "" ? null : Number(field(v, 24)),
    );
    if (
      (coords[0] == null) !== (coords[1] == null) ||
      coords.some(
        (v, i) =>
          v != null && (!Number.isFinite(v) || Math.abs(v) > (i ? 180 : 90)),
      )
    )
      throw new BadRequestException("Check both map coordinates.");
    let photo: Buffer | null = null;
    if (b.photo) {
      try {
        const raw = Buffer.from(field(b.photo, 5600000), "base64");
        if (raw.length > 4194304) throw Error();
        const image = sharp(raw, {
          limitInputPixels: 24000000,
          failOn: "warning",
        });
        const meta = await image.metadata();
        if (
          !["jpeg", "webp", "png"].includes(meta.format) ||
          (meta.pages || 1) > 1
        )
          throw Error();
        photo = await image
          .rotate()
          .resize({
            width: 1200,
            height: 900,
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp({ quality: 83 })
          .toBuffer();
      } catch {
        throw new BadRequestException(
          "Choose a still JPG, PNG or WebP up to 4 MB and 24 megapixels.",
        );
      }
    }
    return tx(async (c) => {
      const result = await c.query(
        `update directory.facilities set city=$2,address=$3,contact=$4,about=$5,hours=$6,departments=$7,lat=$8,lng=$9,photo=case when $10 then null else coalesce($11,photo) end where owner_id=$1`,
        [
          a.id,
          field(b.city),
          field(b.address, 250),
          contact,
          optional(b.about, 600),
          optional(b.hours, 180),
          optional(b.departments, 300),
          ...coords,
          b.remove === true,
          photo,
        ],
      );
      check(result.rowCount);
      await log(c, a.id, "listing_updated", a.facility);
      return { ok: true };
    });
  }

  @Get("ready") async ready() {
    await db.query("SELECT 1 FROM scheduling.visits LIMIT 0");
    return { ready: true, documents: storageStatus() };
  }
  @Get("directory") async directory(@Req() r: any) {
    const a = await user(r);
    check(["patient", "doctor", "hospital", "clinic"].includes(a.kind));
    const ownerOnly = ["hospital", "clinic"].includes(a.kind);

    const facilities = (
      await db.query(
        `select f.id,f.name,f.city,f.address,f.beds,f.wards,f.updated,f.photo is not null pictured,f.hours,f.about,f.departments,f.contact,f.lat,f.lng,
 (select coalesce(json_agg(json_build_object('id',d.id,'fee',coalesce(m.consultation,(select fee from scheduling.slots where facility=m.facility and doctor=m.doctor order by starts desc limit 1)),'name',d.name,'specialty',d.specialty,'department',m.department,'photo',case when df.photo is not null then df.id end) order by d.name),'[]') from directory.memberships m join identity.accounts d on d.id=m.doctor join directory.facilities df on df.owner_id=d.id where m.facility=f.id and m.active and d.verified and not d.disabled and d.sandbox=o.sandbox) as doctors,o.kind,o.specialty from directory.facilities f join identity.accounts o on f.owner_id=o.id where o.verified and not o.disabled and not exists(select 1 from identity.staff z where z.account=o.id and z.kind='doctor') and o.sandbox=$1 and ($2::uuid is null or f.owner_id=$2) order by f.name limit 500`,
        [a.sandbox, ownerOnly ? a.id : null],
      )
    ).rows;
    const slots =
      a.kind === "patient"
        ? []
        : (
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
        `select f.id,f.name,d.id doctor,d.name clinician,d.specialty,m.consultation,m.department,m.active from directory.memberships m join directory.facilities f on m.facility=f.id join identity.accounts d on d.id=m.doctor join identity.accounts o on o.id=f.owner_id where (d.id=$1 or f.owner_id=$1) and d.verified and not d.disabled and o.verified and not o.disabled`,
        [a.id],
      )
    ).rows;
  }
  @Post("manage") async manage(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(a.verified && !(a.parent && a.kind === "doctor"));
    const id = uuid(b.id);
    return tx(async (c) => {
      switch (b.action) {
        case "apply":
          check(a.kind === "doctor" && !a.parent);
          check(
            (
              await c.query(
                `insert into directory.memberships(facility,doctor) select f.id,$1 from directory.facilities f join identity.accounts o on o.id=f.owner_id where f.id=$2 and o.sandbox=(select sandbox from identity.accounts where id=$1) and o.verified and o.kind in ('hospital','clinic')`,
                [a.id, id],
              )
            ).rowCount,
          );
          break;
        case "department":
          check(["hospital", "clinic"].includes(a.kind));
          check(
            (
              await c.query(
                "update directory.memberships m set department=$4 from directory.facilities f where f.id=m.facility and f.id=$1 and f.owner_id=$2 and m.doctor=$3 and m.active",
                [id, a.id, uuid(b.doctor), field(b.department, 90)],
              )
            ).rowCount,
          );
          break;
        case "decline":
          check(["hospital", "clinic"].includes(a.kind));
          check(
            (
              await c.query(
                "delete from directory.memberships m using directory.facilities f where f.id=m.facility and f.id=$1 and f.owner_id=$2 and m.doctor=$3 and not m.active",
                [id, a.id, uuid(b.doctor)],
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
        case "price":
          check(Number.isInteger(b.fee) && b.fee >= 0 && b.fee <= 1000000);
          check(
            (
              await c.query(
                "update directory.memberships m set consultation=$1 from directory.facilities f where m.facility=f.id and f.owner_id=$2 and m.facility=$3 and m.doctor=$4 and m.active",
                [b.fee, a.id, id, uuid(b.doctor)],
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
                `insert into scheduling.slots(facility,doctor,starts,fee) select m.facility,m.doctor,$1,$2 from directory.memberships m join directory.facilities f on f.id=m.facility where m.facility=$3 and m.doctor=$4 and m.active and f.owner_id=$5 and exists(select 1 from identity.accounts d where d.id=m.doctor and d.verified and not d.disabled)`,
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
