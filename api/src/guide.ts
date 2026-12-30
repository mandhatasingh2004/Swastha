import { Controller, Post, Body, Req } from "@nestjs/common";
import { user } from "./identity.js";
import { field } from "./db.js";
// Nearest-example intent classifier. No medical advice or tools.
const corpus = [
  [
    "patient hospital clinic doctor reception head admin lab pharmacy nurse coordinator accounts",
    "inbox",
    "Notifications",
    "inbox reminder notifications notification alerts email reminders updates suchna",
  ],
  [
    "patient doctor",
    "messages",
    "Appointment messages",
    "chat messages message baat sandesh conversation reply text",
  ],
  [
    "patient",
    "saved",
    "Saved care",
    "saved favourites pinned favorites bookmark",
  ],
  [
    "patient",
    "visits/completed",
    "Rate a visit",
    "review experience rating feedback stars",
  ],
  [
    "coordinator",
    "visits",
    "Appointment queue",
    "booking queue requests schedule appointments",
  ],
  [
    "accounts",
    "finance",
    "Collections",
    "fees income receipts finance revenue collections payments",
  ],
  [
    "hospital clinic",
    "review",
    "Staff review",
    "approval approve staff verify verification reject application employee",
  ],
  [
    "reception hospital head",
    "overview",
    "Hospital overview",
    "wards bed beds capacity nurses overview",
  ],
  [
    "reception",
    "visits",
    "Reception queue",
    "assign date queue patient reception schedule timing appointments",
  ],
  [
    "patient",
    "book",
    "Book appointment",
    "book appointment doctor consultation date time kab milna dikhana booking",
  ],
  [
    "patient",
    "find",
    "Find care",
    "hospital nearby paas clinic doctor location direction beds bed khali specialist",
  ],
  [
    "patient doctor reception clinic",
    "visits",
    "Appointments",
    "appointments visits reschedule cancel confirm prescription note doctor sharing patient permission fees receipt payment",
  ],
  [
    "patient doctor",
    "records",
    "Medical records",
    "medical records file pdf upload report tests history download prescription patient id",
  ],
  [
    "patient doctor lab pharmacy",
    "orders",
    "Tests & medicines",
    "medicine medicines dawa dawai order lab test pathology pharmacy result delivery prescription",
  ],
  [
    "doctor clinic hospital",
    "practice",
    "Practice",
    "schedule slots publish fees availability doctor team hours bed beds departments",
  ],
  [
    "hospital clinic",
    "staff",
    "Staff access",
    "invite staff login credentials add employee lab pharmacist head nurse reception",
  ],
  [
    "hospital clinic lab pharmacy head admin doctor",
    "finance",
    "Finance",
    "revenue commission collections money income earnings paisa",
  ],
  [
    "admin",
    "review",
    "Registration review",
    "approve verify reject hospital registration applications",
  ],
  [
    "hospital clinic doctor lab pharmacy",
    "listing",
    "Practice listing",
    "photo clinic direction address number phone logo location map",
  ],
  [
    "doctor",
    "affiliations",
    "Join a practice",
    "apply hospital clinic join work",
  ],
  [
    "patient doctor hospital clinic head lab pharmacy admin reception nurse accounts coordinator",
    "profile",
    "My profile",
    "profile contact personal name phone blood group logout sign out birthday",
  ],
];
const docs = corpus.map((row) => new Set(row[3].split(" ")));
const weights = new Map(
  [...new Set(docs.flatMap((x) => [...x]))].map((word) => [
    word,
    Math.log((1 + docs.length) / (1 + docs.filter((x) => x.has(word)).length)) +
      1,
  ]),
);
@Controller()
export class Guide {
  @Post("guide") async suggest(@Req() r: any, @Body() b: any) {
    const a = await user(r);
    const terms = new Set(
      field(b.query, 160)
        .replace(/अस्पताल|हॉस्पिटल/g, " hospital ")
        .replace(/डॉक्टर/g, " doctor ")
        .replace(/अपॉइंटमेंट|बुकिंग/g, " appointment ")
        .replace(/इमरजेंसी|दुर्घटना/g, " emergency ")
        .replace(/रिपोर्ट/g, " report ")
        .replace(/मैसेज|संदेश|चैट/g, " messages ")
        .replace(/नोटिफिकेशन|सूचना/g, " notifications ")
        .replace(/रेटिंग/g, " rating ")
        .replace(/दवा/g, " medicine ")
        .toLowerCase()
        .match(/[a-z]+/g) || [],
    );
    if (["emergency", "accident", "ambulance", "sos"].some((t) => terms.has(t)))
      return [{ page: "emergency", label: "Emergency assistance · 112" }];
    return corpus
      .map(([roles, page, label], i) => {
        const tokens = [...docs[i]];
        const score =
          tokens.reduce(
            (n, w) => n + (terms.has(w) ? weights.get(w)! ** 2 : 0),
            0,
          ) / Math.sqrt(tokens.reduce((n, w) => n + weights.get(w)! ** 2, 0));
        return { roles, page, label, score };
      })
      .filter(
        (x) =>
          x.score > 0 &&
          x.roles.split(" ").includes(a.kind) &&
          !(
            a.parent &&
            a.kind === "doctor" &&
            ["finance", "affiliations"].includes(x.page)
          ),
      )
      .sort((x, y) => y.score - x.score)
      .slice(0, 3)
      .map(({ page, label }) => ({ page, label }));
  }
}
