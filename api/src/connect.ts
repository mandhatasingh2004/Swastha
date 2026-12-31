import {
  Body,
  Controller,
  Post,
  Get,
  Req,
  ServiceUnavailableException,
  OnModuleInit,
  OnModuleDestroy,
} from "@nestjs/common";
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { db, check, tx, uuid, field, log } from "./db.js";
import { activeVisit } from "./encounter.js";
import { user } from "./identity.js";
const sender = process.env.SES_FROM;
const mail =
  sender && process.env.AWS_REGION
    ? new SESv2Client({ region: process.env.AWS_REGION })
    : null;
export async function reminders(asOf = new Date()) {
  await db.query(
    `select connect.alert(v.patient,'Reminder','Upcoming appointment within 24 hours','visits/confirmed',v.id)
 from scheduling.visits v left join connect.prefs p on p.account=v.patient
 where v.status='confirmed' and v.starts>$1::timestamptz and v.starts<=$1::timestamptz+interval '24 hours' and coalesce(p.remind,true)
 and not exists(select 1 from connect.alerts x where x.reference=v.id and x.category='Reminder')`,
    [asOf],
  );
}
async function sendNext() {
  if (!mail) return false;
  const x = (
    await db.query(`with pick as (select n.id,a.email from connect.alerts n join connect.prefs p on p.account=n.account join identity.accounts a on a.id=n.account
where n.mail='queued' and n.due<=now() and n.attempts<5 and not n.archived and not n.seen and p.email and not a.sandbox and a.verified and not a.disabled
and n.created>now()-interval '24 hours' and (n.category<>'Reminder' or (p.remind and exists(select 1 from scheduling.visits v where v.id=n.reference and v.status='confirmed' and v.starts>now())))
order by n.created for update of n skip locked limit 1)
update connect.alerts n set due=now()+interval '10 minutes',attempts=attempts+1 from pick where n.id=pick.id returning n.id,pick.email`)
  ).rows[0];
  if (!x) return false;
  try {
    await mail.send(
      new SendEmailCommand({
        FromEmailAddress: sender,
        Destination: { ToAddresses: [x.email] },
        Content: {
          Simple: {
            Subject: { Data: "New Swastha update" },
            Body: {
              Text: {
                Data: "Sign in to Swastha to check your inbox. Manage email preferences in Inbox settings.",
              },
            },
          },
        },
      }),
    );
    await db.query("update connect.alerts set mail='sent' where id=$1", [x.id]);
  } catch {
    await db.query(
      "update connect.alerts set mail=case when attempts>=5 then 'failed' else 'queued' end where id=$1",
      [x.id],
    );
  }
  return true;
}
const shared = ` from scheduling.visits v join scheduling.slots s on s.id=v.slot join identity.accounts p on p.id=v.patient join identity.accounts d on d.id=s.doctor where (v.patient=$1 or s.doctor=$1) and not p.disabled and not d.disabled and ${activeVisit}`;
@Controller()
export class Connect implements OnModuleInit, OnModuleDestroy {
  timer?: NodeJS.Timeout;
  onModuleInit() {
    if (process.env.NODE_ENV === "test") return;
    let running = false;
    const cycle = async () => {
      if (running) return;
      running = true;
      try {
        await reminders();
        for (let i = 0; i < 10; i++) if (!(await sendNext())) break;
      } catch {
        console.warn("Notification worker will retry");
      } finally {
        running = false;
      }
    };
    this.timer = setInterval(cycle, 60000);
    this.timer.unref();
    void cycle();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  @Get("updates") async updates(@Req() r: any) {
    const a = await user(r);
    return (
      await db.query(
        "select count(*)::int unread,(array_agg(id order by created desc,id desc))[1] latest,(array_agg(title order by created desc,id desc))[1] title from connect.alerts where account=$1 and not seen and not archived",
        [a.id],
      )
    ).rows[0];
  }
  @Get("inbox") async inbox(@Req() r: any) {
    const a = await user(r);
    const [alerts, prefs] = await Promise.all([
      db.query(
        "select id,reference,category,title,page,created,seen,archived,mail from connect.alerts where account=$1 order by created desc limit 200",
        [a.id],
      ),
      db.query("select email,remind from connect.prefs where account=$1", [
        a.id,
      ]),
    ]);
    return {
      alerts: alerts.rows,
      prefs: prefs.rows[0] || { email: false, remind: true },
      enabled: !!mail && !a.sandbox,
    };
  }
  @Post("inbox") async update(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    if (b.action === "settings") {
      check(typeof b.email === "boolean" && typeof b.remind === "boolean");
      if (b.email && (!mail || a.sandbox))
        throw new ServiceUnavailableException(
          "Email sending is not configured for this account.",
        );
      await tx(async (c) => {
        await c.query(
          "insert into connect.prefs values($1,$2,$3) on conflict(account) do update set email=$2,remind=$3",
          [a.id, b.email, b.remind],
        );
        if (!b.email)
          await c.query(
            "update connect.alerts set mail='off' where account=$1 and mail='queued'",
            [a.id],
          );
      });
    } else if (b.action === "readAll")
      await db.query(
        "update connect.alerts set seen=true where account=$1 and not archived",
        [a.id],
      );
    else {
      check(["read", "unread", "archive", "restore"].includes(b.action));
      check(
        (
          await db.query(
            "update connect.alerts set seen=case when $3='unread' then false when $3 in ('read','archive') then true else seen end,archived=case when $3='archive' then true when $3='restore' then false else archived end where id=$1 and account=$2",
            [uuid(b.id), a.id, b.action],
          )
        ).rowCount,
      );
    }
    return { ok: true };
  }
  @Get("threads") async threads(@Req() r: any) {
    const a = await user(r);
    check(["patient", "doctor"].includes(a.kind));
    return (
      await db.query(
        `select v.id,v.starts,(select name from directory.facilities where id=s.facility) facility,p.patient_code,case when v.patient=$1 then d.name else p.name end partner,(select count(*)::int from connect.messages m where m.visit=v.id and m.recipient=$1 and m.opened is null) unread` +
          shared +
          " order by v.starts",
        [a.id],
      )
    ).rows;
  }
  @Post("thread") async thread(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(["patient", "doctor"].includes(a.kind));
    const id = uuid(b.id);
    return tx(async (c) => {
      const v = (
        await c.query(
          "select v.patient,s.doctor,case when v.patient=$1 then d.name else p.name end partner,v.starts+interval '30 minutes' expires" +
            shared +
            " and v.id=$2 for update of v",
          [a.id, id],
        )
      ).rows[0];
      check(v);
      if (b.body !== undefined) {
        const recipient = a.id === v.patient ? v.doctor : v.patient;
        await c.query(
          "insert into connect.messages(visit,sender,recipient,body) values($1,$2,$3,$4)",
          [id, a.id, recipient, field(b.body, 1200)],
        );
        await log(c, a.id, "message_sent", id);
      }
      await c.query(
        "update connect.messages set opened=now() where visit=$1 and recipient=$2 and opened is null",
        [id, a.id],
      );
      const data = await c.query(
        "select id,body,created,sender=$2 mine,opened from connect.messages where visit=$1 order by created desc limit 150",
        [id, a.id],
      );
      return {
        partner: v.partner,
        expires: v.expires,
        messages: data.rows.reverse(),
      };
    });
  }
  @Get("saved") async saved(@Req() r: any) {
    const a = await user(r);
    check(a.kind === "patient");
    return (
      await db.query(
        "select f.id,f.name,f.city,f.address,o.kind from connect.saved z join directory.facilities f on f.id=z.facility join identity.accounts o on o.id=f.owner_id where z.account=$1 and o.verified and not o.disabled and o.sandbox=$2 order by f.name",
        [a.id, a.sandbox],
      )
    ).rows;
  }
  @Post("saved") async save(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(a.kind === "patient" && typeof b.save === "boolean");
    const id = uuid(b.id);
    if (b.save)
      check(
        (
          await db.query(
            `insert into connect.saved select $1,f.id from directory.facilities f join identity.accounts o on o.id=f.owner_id where f.id=$2 and o.sandbox=$3 and o.verified and not o.disabled and o.kind in ('hospital','clinic','doctor') and not exists(select 1 from identity.staff where account=o.id) on conflict do nothing`,
            [a.id, id, a.sandbox],
          )
        ).rowCount,
      );
    else
      await db.query(
        "delete from connect.saved where account=$1 and facility=$2",
        [a.id, id],
      );
    return { ok: true };
  }
  @Post("feedback") async feedback(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(
      a.kind === "patient" &&
        Number.isInteger(b.rating) &&
        b.rating >= 1 &&
        b.rating <= 5,
    );
    check(
      (
        await db.query(
          "insert into connect.feedback select v.id,$3 from scheduling.visits v where v.patient=$1 and v.id=$2 and v.status='completed' on conflict(visit) do update set rating=$3",
          [a.id, uuid(b.id), b.rating],
        )
      ).rowCount,
    );
    return { ok: true };
  }
  @Get("ratings") async ratings(@Req() r: any) {
    const a = await user(r);
    check(
      a.facility &&
        !a.parent &&
        ["hospital", "clinic", "doctor"].includes(a.kind),
    );
    return (
      await db.query(
        "select count(*)::int total,case when count(*)>=3 then round(avg(t.rating),1) end average from connect.feedback t join scheduling.visits v on v.id=t.visit join scheduling.slots s on s.id=v.slot where s.facility=$1",
        [a.facility],
      )
    ).rows[0];
  }
}
