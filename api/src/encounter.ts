import { ConflictException } from "@nestjs/common";
import type { PoolClient } from "pg";
import { check, uuid } from "./db.js";

// Shared by chart reads, downloads and finalization. Hold a row lock while
// reading so cancellation, attendance and completion cannot race a chart read.
export const activeVisit = `v.status='confirmed' and v.attendance is distinct from 'Seen'
 and v.starts + interval '30 minutes' > clock_timestamp()
 and exists (select 1 from directory.memberships m where m.facility=s.facility and m.doctor=s.doctor and m.active)`;
export async function encounter(
  c: PoolClient,
  doctor: string,
  key: unknown,
  write = false,
) {
  check(key);
  const row = (
    await c.query(
      `select v.id,v.patient,v.starts,v.attendance, v.starts + interval '30 minutes' as expires,
(v.starts<=clock_timestamp() or v.attendance='Checked in') as ready, p.name,p.patient_code,f.name facility,
b.blood,b.birthday::text from scheduling.visits v join scheduling.slots s on s.id=v.slot
join directory.facilities f on f.id=s.facility join identity.accounts p on p.id=v.patient
left join identity.profiles b on b.account=p.id
where v.id=$1 and s.doctor=$2 and ${activeVisit} for ${write ? "update" : "share"} of v`,
      [uuid(key), doctor],
    )
  ).rows[0];
  check(row);
  if (write && !row.ready)
    throw new ConflictException(
      "Wait for check-in or the scheduled start before finishing the visit.",
    );
  return row;
}
