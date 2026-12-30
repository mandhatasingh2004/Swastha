import {
  Controller,
  Body,
  Req,
  Get,
  Post,
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { user } from "./identity.js";
import { check, db, tx, log, uuid } from "./db.js";

export function rate() {
  const n = Number(process.env.PLATFORM_COMMISSION_BPS || 0);
  if (!Number.isInteger(n) || n < 0 || n > 10000)
    throw new ServiceUnavailableException("Invalid commission configuration.");
  return n;
}
function merchant(facility: string) {
  try {
    const key = JSON.parse(process.env.RAZORPAY_MERCHANTS_JSON || "{}")[
      facility
    ];
    return key?.id && key?.secret ? key : null;
  } catch {
    return null;
  }
}
export function online(facility: string) {
  return Boolean(merchant(facility));
}
@Controller()
export class Billing {
  @Get("finance") async finance(@Req() r: any) {
    const a = await user(r);
    check(
      a.kind === "admin" ||
        (["head", "accounts"].includes(a.kind) && a.parent) ||
        (a.facility && !a.parent) ||
        (a.parent && ["lab", "pharmacy"].includes(a.kind)),
    );
    const scope =
      a.kind === "admin"
        ? null
        : ["head", "accounts"].includes(a.kind)
          ? a.parent
          : a.facility;
    const rows = (
      await db.query(
        `with payments as (
 select s.facility,s.fee amount,b.commission_paise from scheduling.receipts b join scheduling.visits v on v.id=b.visit join scheduling.slots s on s.id=v.slot
 union all select provider,amount,commission_paise from clinical.requests where paid_at is not null)
 select f.id,f.name,f.address,f.city,f.beds,f.departments,f.hours,f.contact,o.kind,
 (select string_agg(concat_ws(' · ',d.name,m.department,d.specialty),E'\\n' order by d.name) from directory.memberships m join identity.accounts d on d.id=m.doctor where m.facility=f.id and m.active and d.verified and not d.disabled) roster,
 (select count(*) from directory.memberships m join identity.accounts d on d.id=m.doctor where m.facility=f.id and m.active and d.verified and not d.disabled) doctors,
 (select count(*) from scheduling.visits v join scheduling.slots s on s.id=v.slot where s.facility=f.id and v.status='confirmed') confirmed,
 count(p.amount) receipts,coalesce(sum(p.amount),0) gross,coalesce(sum(p.commission_paise),0) commission
 from directory.facilities f join identity.accounts o on f.owner_id=o.id
 left join identity.staff t on t.account=o.id left join payments p on p.facility=f.id
 where o.sandbox=$1 and o.verified and ($2::uuid is null or f.id=$2 or t.facility=$2) and not(o.kind='doctor' and t.id is not null)
 group by f.id,o.kind order by f.name`,
        [a.sandbox, scope],
      )
    ).rows;
    if (a.kind === "accounts")
      return {
        rows: rows.map(
          ({ id, name, address, city, kind, gross, commission, receipts }) => ({
            id,
            name,
            address,
            city,
            kind,
            gross,
            commission,
            receipts,
          }),
        ),
        rate: rate(),
      };
    return { rows, rate: rate() };
  }
  @Post("checkout") async checkout(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(!a.sandbox);
    const id = uuid(b.id);
    return tx(async (c) => {
      const v = (
        await c.query(
          `select s.fee,s.facility,v.patient,f.owner_id from scheduling.visits v join scheduling.slots s on v.slot=s.id join directory.facilities f on f.id=s.facility where v.id=$1 and v.status='completed' and (v.patient=$2 or f.owner_id=$2) for update of v`,
          [id, a.id],
        )
      ).rows[0];
      check(v);
      if (
        (
          await c.query(
            "select visit from scheduling.receipts where visit=$1",
            [id],
          )
        ).rowCount
      )
        return { paid: true };
      const key = merchant(v.facility);
      if (!key || !v.fee)
        throw new BadRequestException(
          "Online payments are unavailable for this practice.",
        );
      const prev = (
        await c.query("select * from scheduling.checkout where visit=$1", [id])
      ).rows[0];
      check(prev || a.id === v.patient);
      const amount = v.fee * 100;
      const res = await fetch(
        "https://api.razorpay.com/v1/payment_links" +
          (prev ? "/" + encodeURIComponent(prev.link_id) : ""),
        {
          method: prev ? "GET" : "POST",
          signal: AbortSignal.timeout(9000),
          redirect: "error",
          headers: {
            "Content-Type": "application/json",
            Authorization:
              "Basic " +
              Buffer.from(key.id + ":" + key.secret).toString("base64"),
          },
          body: prev
            ? undefined
            : JSON.stringify({
                amount,
                currency: "INR",
                accept_partial: false,
                reference_id: id,
                description: "Consultation payment",
              }),
        },
      );
      if (!res.ok)
        throw new ServiceUnavailableException(
          "Gateway unavailable. Check with the practice before retrying.",
        );
      const data = (await res.json()) as any;
      check(
        data.amount === amount &&
          data.currency === "INR" &&
          data.reference_id === id &&
          (!prev || data.id === prev.link_id),
      );
      if (!prev) {
        check(
          data.status === "created" &&
            /^https:\/\/(rzp\.io|rzp\.to|rzp\.co|[a-z0-9.-]+\.razorpay\.com)\//.test(
              data.short_url,
            ),
        );
        await c.query(
          "insert into scheduling.checkout(visit,link_id,url,amount,state) values($1,$2,$3,$4,$5)",
          [id, data.id, data.short_url, amount, data.status],
        );
      } else {
        await c.query(
          "update scheduling.checkout set state=$1 where visit=$2",
          [data.status, id],
        );
        if (data.status === "paid") {
          check(data.amount_paid === amount);
          await c.query(
            "insert into scheduling.receipts(visit,recorded_by,method,commission_paise) values($1,$2,'online',$3)",
            [id, a.id, Math.round((amount * rate()) / 10000)],
          );
          await log(c, a.id, "online_receipt", id);
          return { paid: true };
        }
      }
      return {
        paid: false,
        state: data.status,
        url:
          v.patient === a.id && data.status === "created"
            ? data.short_url
            : undefined,
      };
    });
  }
}
