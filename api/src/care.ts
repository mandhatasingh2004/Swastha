import { validatePDF } from "./records.js";
import { backend } from "./vault.js";
import { rate } from "./billing.js";
import {
  Body,
  Controller,
  Post,
  Req,
  Get,
  Module,
  BadRequestException,
} from "@nestjs/common";
import { db, field, tx, check, log, uuid } from "./db.js";
import { user } from "./identity.js";
const links =
  " join scheduling.visits v on v.id=q.visit join scheduling.slots s on s.id=v.slot ";
@Controller()
class Care {
  @Get("orders") async orders(@Req() r: any) {
    const a = await user(r);
    check(
      a.verified && ["patient", "doctor", "lab", "pharmacy"].includes(a.kind),
    );
    return tx(async (c) => {
      const rows = (
        await c.query(
          `select q.*,case when v.patient=$1 or f.owner_id=$1 then q.delivery end as delivery,p.patient_code,p.name patient,d.name doctor,f.name destination from clinical.requests q ` +
            links +
            `join identity.accounts p on p.id=v.patient join identity.accounts d on d.id=s.doctor left join directory.facilities f on f.id=q.provider where v.patient=$1 or (s.doctor=$1 and v.consent) or f.owner_id=$1 order by q.created desc`,
          [a.id],
        )
      ).rows;
      if (rows.length)
        await c.query(
          "insert into identity.events(actor,action,subject) select $1,'view_order',unnest($2::uuid[])",
          [a.id, rows.map((x) => x.id)],
        );
      return rows;
    });
  }
  @Post("order") async order(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(a.verified);
    return tx(async (c) => {
      let id = uuid(b.id);
      const attach = async (patient: string, visit: string, title: string) => {
        if (!b.pdf) return;
        const file = (
          await c.query(
            "insert into clinical.files(patient,visit,title,content,backend) values($1,$2,$3,$4,$5) returning id",
            [patient, visit, title, await validatePDF(b.pdf), backend],
          )
        ).rows[0];
        await c.query(
          "update clinical.requests set attachment=$1 where id=$2",
          [file.id, id],
        );
        await log(c, a.id, "clinical_pdf", file.id);
      };
      if (b.action === "issue") {
        check(a.kind === "doctor" && ["lab", "pharmacy"].includes(b.kind));
        const v = (
          await c.query(
            "select v.id,v.patient from scheduling.visits v join scheduling.slots s on v.slot=s.id where v.id=$1 and s.doctor=$2 and v.consent and v.status='completed' for update of v",
            [id, a.id],
          )
        ).rows[0];
        check(v);
        id = (
          await c.query(
            "insert into clinical.requests(visit,kind,details) values($1,$2,$3) returning id",
            [id, b.kind, field(b.details, 1800)],
          )
        ).rows[0].id;
        if (b.kind === "pharmacy")
          await attach(v.patient, v.id, "Prescription · " + a.name);
      } else {
        const q = (
          await c.query(
            "select q.*,v.patient from clinical.requests q " +
              links +
              " where q.id=$1 for update of q",
            [id],
          )
        ).rows[0];
        check(q);
        if (b.action === "send") {
          if (
            q.patient === a.id &&
            b.delivery &&
            q.kind === "pharmacy" &&
            !q.attachment
          )
            throw new BadRequestException(
              "Home delivery requires a prescription PDF from your doctor.",
            );
          check(q.patient === a.id && ["issued", "declined"].includes(q.state));
          check(
            (
              await c.query(
                "update clinical.requests q set state='requested',provider=f.id,delivery=$3 from directory.facilities f join identity.accounts o on f.owner_id=o.id where q.id=$1 and f.id=$2 and o.kind=q.kind and o.verified and not o.disabled and o.sandbox=(select sandbox from identity.accounts where id=(select patient from scheduling.visits where id=q.visit))",
                [
                  id,
                  uuid(b.provider),
                  q.kind === "pharmacy" && b.delivery
                    ? field(b.delivery, 360)
                    : null,
                ],
              )
            ).rowCount,
          );
        } else {
          check(a.facility === q.provider && a.kind === q.kind);
          if (b.action === "receipt") {
            check(
              q.state === "complete" &&
                !q.paid_at &&
                Number.isInteger(b.amount) &&
                b.amount > 0 &&
                b.amount <= 1000000,
            );
            await c.query(
              "update clinical.requests set paid_at=now(),amount=$1,commission_paise=$2 where id=$3",
              [b.amount, Math.round((b.amount * rate()) / 100), id],
            );
          } else if (b.action === "complete") {
            check(q.state === "accepted");
            if (q.kind === "lab" && q.scheduled > new Date())
              throw new BadRequestException(
                "The scheduled test time has not arrived.",
              );
            if (q.kind === "lab")
              await attach(q.patient, q.visit, "Lab report · " + a.name);
            await c.query(
              "update clinical.requests set state='complete',result=$1 where id=$2",
              [field(b.result, 4000), id],
            );
          } else {
            check(
              q.state === "requested" &&
                ["accepted", "declined"].includes(b.action),
            );
            let time = null;
            if (q.kind === "lab" && b.action === "accepted") {
              time = new Date(field(b.scheduled));
              if (!(
                time.getTime() > Date.now() && time.getTime() % 1800000 === 0
              ))
                throw new BadRequestException(
                  "Select a future half-hour slot.",
                );
            }
            await c.query(
              "update clinical.requests set state=$1,scheduled=$2 where id=$3",
              [b.action, time, id],
            );
          }
        }
      }
      await log(c, a.id, "order_" + b.action, id);
      return { id };
    });
  }
  @Post("receipt") async receipt(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(
      a.verified &&
        ["hospital", "reception", "clinic", "doctor"].includes(a.kind),
    );
    return tx(async (c) => {
      const id = uuid(b.id);
      check(
        (
          await c.query(
            "select v.id from scheduling.visits v join scheduling.slots s on s.id=v.slot where v.id=$1 and s.facility=$2 for update of v",
            [id, a.kind === "reception" ? a.parent : a.facility],
          )
        ).rowCount,
      );
      check(
        !(
          await c.query(
            "select 1 from scheduling.checkout where visit=$1 and state not in ('expired','cancelled')",
            [id],
          )
        ).rowCount,
      );
      check(
        (
          await c.query(
            "insert into scheduling.receipts(visit,recorded_by,commission_paise) select v.id,$1,round(s.fee::numeric*$3/100) from scheduling.visits v join scheduling.slots s on s.id=v.slot join directory.facilities f on f.id=s.facility where v.id=$2 and f.id=$4 and v.status='completed'",
            [a.id, id, rate(), a.kind === "reception" ? a.parent : a.facility],
          )
        ).rowCount,
      );
      await log(c, a.id, "offline_receipt", id);
      return { ok: true };
    });
  }
  @Get("revenue") async revenue(@Req() r: any) {
    const a = await user(r);
    check(a.verified && ["hospital", "clinic", "doctor"].includes(a.kind));
    return (
      await db.query(
        "select count(*) receipts,coalesce(sum(s.fee),0) collected from scheduling.receipts b join scheduling.visits v on b.visit=v.id join scheduling.slots s on s.id=v.slot join directory.facilities f on f.id=s.facility where f.owner_id=$1",
        [a.id],
      )
    ).rows[0];
  }
}
@Module({ controllers: [Care] })
export class CareModule {}
