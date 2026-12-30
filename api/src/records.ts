import sharp from "sharp";
import { encounter } from "./encounter.js";
import { backend, readFileBody } from "./vault.js";
import { ServiceUnavailableException } from "@nestjs/common";
import {
  Body,
  Controller,
  Get,
  Post,
  Module,
  Req,
  Param,
  Res,
  StreamableFile,
  BadRequestException,
} from "@nestjs/common";
import PDFDocument from "pdfkit";
import { PDFDocument as UploadedPDF } from "pdf-lib";
import { user } from "./identity.js";
import { db, tx, log, field, check, uuid } from "./db.js";
const accessible = `select v.id, v.starts,v.status,v.consent,p.patient_code,p.name patient,d.name doctor,f.name facility,s.fee,n.note,b.recorded
 from scheduling.visits v join scheduling.slots s on s.id=v.slot join identity.accounts p on p.id=v.patient join identity.accounts d on d.id=s.doctor join directory.facilities f on f.id=s.facility
 left join clinical.notes n on n.visit=v.id left join scheduling.receipts b on b.visit=v.id
 where v.patient=$1`;
const files = `select u.id,u.visit,u.title,u.created,p.patient_code,p.name patient from clinical.files u join identity.accounts p on p.id=u.patient where u.patient=$1`;
const orders = `select q.id,q.visit,q.kind,q.state,q.created,q.amount,q.paid_at,q.details,q.result,q.scheduled,f.name destination,v.patient_code,v.patient,v.doctor from clinical.requests q join allowed v on v.id=q.visit left join directory.facilities f on f.id=q.provider`;
export async function validatePDF(data: unknown) {
  const bytes = Buffer.from(field(data, 5600000), "base64");
  try {
    if (bytes.length > 4194304 || bytes.subarray(0, 5).toString() !== "%PDF-")
      throw Error();
    const doc = await UploadedPDF.load(bytes, { throwOnInvalidObject: true });
    if (doc.isEncrypted || doc.getPageCount() < 1 || doc.getPageCount() > 100)
      throw Error();
  } catch {
    throw new BadRequestException(
      "Select a readable, unencrypted PDF, 1–100 pages, up to 4 MB.",
    );
  }
  return bytes;
}
async function patientDocument(data: unknown) {
  const raw = Buffer.from(field(data, 5600000), "base64");
  if (raw.subarray(0, 5).toString() === "%PDF-") return validatePDF(data);
  try {
    if (raw.length > 4194304) throw Error();
    const image = sharp(raw, { limitInputPixels: 24000000, failOn: "warning" });
    const meta = await image.metadata();
    if (
      !["jpeg", "webp", "png"].includes(meta.format) ||
      (meta.pages || 1) !== 1
    )
      throw Error();
    const { data: jpg, info } = await image
      .rotate()
      .resize({
        width: 2600,
        height: 2600,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "white" })
      .jpeg({ quality: 88 })
      .toBuffer({ resolveWithObject: true });
    const doc = await UploadedPDF.create();
    const page = doc.addPage([info.width, info.height]);
    page.drawImage(await doc.embedJpg(jpg), {
      x: 0,
      y: 0,
      width: info.width,
      height: info.height,
    });
    const pdf = Buffer.from(await doc.save());
    if (pdf.length > 4194304) throw Error();
    return pdf;
  } catch {
    throw new BadRequestException(
      "Choose a PDF or still JPG, PNG or WebP up to 4 MB and 24 megapixels.",
    );
  }
}
async function viewer(r: any) {
  const a = await user(r);
  check(["patient", "doctor"].includes(a.kind));
  return a;
}
function pdf(title: string, row: any, body: string, sandbox: boolean) {
  const doc = new PDFDocument({
    size: "A4",
    margin: 48,
    info: { Title: title },
  });
  doc
    .fontSize(22)
    .fillColor("#123630")
    .text("Swastha")
    .fontSize(10)
    .text(
      sandbox
        ? "TEST WORKSPACE  /  SAMPLE DOCUMENT"
        : "PATIENT COPY  /  CONFIDENTIAL",
    )
    .moveDown(2);
  doc.fontSize(19).text(title).moveDown();
  doc
    .fontSize(12)
    .text(row.patient + "     |     " + row.patient_code)
    .moveDown()
    .fillColor("#203034")
    .text(body, { lineGap: 5 });
  doc
    .moveDown(2)
    .fontSize(9)
    .text("Generated " + new Date().toISOString() + "  /  Reference " + row.id);
  doc.text(
    "Unsigned copy. Not a valid prescription or certified laboratory report.",
  );
  doc.end();
  return doc;
}
@Controller()
class Records {
  @Get("records") async list(@Req() r: any) {
    const a = await viewer(r);
    return tx(async (c) => {
      const chart =
        a.kind === "doctor" ? await encounter(c, a.id, r.query.visit) : null;
      const patient = chart?.patient || a.id;
      const visits = (
        await c.query(
          "with allowed as (" +
            accessible +
            ") select id,starts,status,patient_code,patient,doctor,facility,recorded,note is not null has_note from allowed order by starts desc",
          [patient],
        )
      ).rows;
      const requests = (
        await c.query(
          "with allowed as (" +
            accessible +
            "), items as (" +
            orders +
            ") select id,visit,kind,state,created,patient_code,patient,doctor,destination from items order by created desc",
          [patient],
        )
      ).rows;
      const documents = (
        await c.query(
          "with allowed as (" +
            accessible +
            ") " +
            files +
            " order by u.created desc",
          [patient],
        )
      ).rows;
      await log(c, a.id, "record_index", chart?.id || a.id);
      return {
        visits,
        requests,
        documents,
        chart: chart ? { ...chart, patient: undefined } : null,
      };
    });
  }
  @Post("records/upload") async upload(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    check(a.kind === "patient");
    const bytes = await patientDocument(b.data);
    return tx(async (c) => {
      const visit = b.visit ? uuid(b.visit) : null;
      if (visit)
        check(
          (
            await c.query(
              "select 1 from scheduling.visits where patient=$1 and id=$2 and status in ('confirmed','completed')",
              [a.id, visit],
            )
          ).rowCount,
        );
      await c.query("select id from identity.accounts where id=$1 for update", [
        a.id,
      ]);
      if (
        Number(
          (
            await c.query(
              "select count(*) n from clinical.files where patient=$1",
              [a.id],
            )
          ).rows[0].n,
        ) >= 40
      )
        throw new BadRequestException("File limit reached.");
      const id = (
        await c.query(
          "insert into clinical.files(patient,visit,title,content,backend) values($1,$2,$3,$4,$5) returning id",
          [a.id, visit, field(b.title), bytes, backend],
        )
      ).rows[0].id;
      await log(c, a.id, "upload", id);
      return { id };
    });
  }
  @Get("records/:kind/:id") async download(
    @Req() r: any,
    @Res({ passthrough: true }) res: any,
    @Param("kind") kind: string,
    @Param("id") key: string,
  ) {
    const a = await user(r),
      id = uuid(key);
    check(
      ["patient", "doctor"].includes(a.kind) ||
        (kind === "file" && a.kind === "pharmacy"),
    );
    check(["file", "visit", "order", "receipt"].includes(kind));
    const row = await tx(async (c) => {
      const subject =
        a.kind === "doctor"
          ? (await encounter(c, a.id, r.query.visit)).patient
          : a.id;
      const query =
        a.kind === "pharmacy"
          ? "select f.id,f.content from clinical.files f join clinical.requests q on q.attachment=f.id join directory.facilities p on p.id=q.provider where p.owner_id=$1 and f.id=$2 and q.kind='pharmacy' and q.state in ('requested','accepted','complete')"
          : kind === "file"
            ? "select x.*,f.content from (" +
              files +
              ") x join clinical.files f on f.id=x.id where x.id=$2"
            : kind === "order"
              ? "select * from (" + orders + ") x where x.id=$2"
              : "select * from allowed where id=$2";
      const x = (
        await c.query("with allowed as (" + accessible + ") " + query, [
          subject,
          id,
        ])
      ).rows[0];
      check(x && (kind !== "receipt" || (a.kind === "patient" && x.recorded)));
      await log(c, a.id, "download_" + kind, id);
      return x;
    });
    res.set(
      "Content-Disposition",
      (kind !== "file" && r.query.view === "1" ? "inline" : "attachment") +
        '; filename="Swastha-' +
        kind +
        "-" +
        id +
        '.pdf"',
    );
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Content-Security-Policy", "sandbox; default-src 'none'");
    res.type("application/pdf");
    if (kind === "file") {
      const data = row.content ?? (await readFileBody(id).catch(() => null));
      if (!data)
        throw new ServiceUnavailableException(
          "Document storage temporarily unavailable.",
        );
      return new StreamableFile(data);
    }
    const when = (t: any) =>
      new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) +
      " IST";
    const content =
      kind === "order"
        ? [
            row.kind === "lab" ? "Lab request and result" : "Medicine request",
            "Doctor: " + row.doctor,
            "Created: " + when(row.created),
            "Status: " + row.state,
            row.destination,
            row.scheduled && when(row.scheduled),
            row.details,
            row.result,
            row.paid_at &&
              "Receipt: INR " + row.amount + " paid on " + when(row.paid_at),
          ]
        : [
            kind === "receipt"
              ? "Consultation payment receipt"
              : "Visit record",
            row.facility,
            "Doctor: " + row.doctor,
            when(row.starts),
            row.status,
            kind === "receipt"
              ? "Received INR " + row.fee + " on " + when(row.recorded)
              : row.note,
          ];
    return new StreamableFile(
      pdf(
        content.shift(),
        row,
        content.filter(Boolean).join("\n\n"),
        a.sandbox,
      ),
    );
  }
}
@Module({ controllers: [Records] })
export class RecordsModule {}
