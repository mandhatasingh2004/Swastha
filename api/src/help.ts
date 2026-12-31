import { Controller, Get, Post, Body, Req, Param } from "@nestjs/common";
import { db, check, tx, field, uuid, log } from "./db.js";
import { user } from "./identity.js";

const scope =
  " from connect.tickets t join identity.accounts a on t.owner_id=a.id where a.sandbox=$2 and (t.owner_id=$1 or $3)";
@Controller()
export class Help {
  @Get("support") async list(@Req() r: any) {
    const a = await user(r);
    return (
      await db.query(
        "select t.id,t.subject,t.state,t.updated,a.kind" +
          scope +
          " order by (t.state='Closed'),t.updated desc",
        [a.id, a.sandbox, a.kind === "admin"],
      )
    ).rows;
  }
  @Get("support/:id") async detail(@Req() r: any, @Param("id") key: string) {
    const a = await user(r);
    const ticket = (
      await db.query(
        "select t.id,t.subject,t.state,t.updated,a.kind" +
          scope +
          " and t.id=$4",
        [a.id, a.sandbox, a.kind === "admin", uuid(key)],
      )
    ).rows[0];
    check(ticket);
    ticket.messages = (
      await db.query(
        "select body,created,sender=$2 mine from connect.replies where ticket=$1 order by id",
        [ticket.id, a.id],
      )
    ).rows;
    return ticket;
  }
  @Post("support") async reply(@Req() r: any, @Body() b: any) {
    const a = await user(r),
      staff = a.kind === "admin";
    return tx(async (c) => {
      const action = field(b.action);
      check(["create", "reply", "close", "reopen"].includes(action));
      let ticket;
      if (action === "create") {
        check(!staff);
        ticket = (
          await c.query(
            "insert into connect.tickets(owner_id,subject) values($1,$2) returning *",
            [a.id, field(b.subject, 90)],
          )
        ).rows[0];
      } else {
        ticket = (
          await c.query("select t.*" + scope + " and t.id=$4 for update of t", [
            a.id,
            a.sandbox,
            staff,
            uuid(b.id),
          ])
        ).rows[0];
        check(ticket && (action === "reopen") === (ticket.state === "Closed"));
      }
      const state =
        action === "close"
          ? "Closed"
          : action === "reopen"
            ? "Open"
            : staff
              ? "Answered"
              : "Open";
      if (action === "create" || action === "reply")
        await c.query(
          "insert into connect.replies(ticket,sender,body) values($1,$2,$3)",
          [ticket.id, a.id, field(b.body, 1200)],
        );
      await c.query(
        "update connect.tickets set state=$2,updated=clock_timestamp() where id=$1",
        [ticket.id, state],
      );
      await c.query(
        "select connect.alert(id,'Support',$1,'support/'||$2::uuid::text,$2::uuid) from identity.accounts where sandbox=$3 and " +
          (staff ? "id=$4" : "kind='admin'"),
        [
          "Support ticket · " + state,
          ticket.id,
          a.sandbox,
          ...(staff ? [ticket.owner_id] : []),
        ],
      );
      await log(c, a.id, "support_" + action, ticket.id);
      return { id: ticket.id, state };
    });
  }
}
