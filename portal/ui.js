const $ = (s) => document.querySelector(s),
  work = $("#workspace"),
  dialog = $("#modal");
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const date = (x) =>
  new Date(x).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
const roles = {
  patient: ["Patient", "Book care and manage records"],
  doctor: ["Doctor", "Independent, hospital or clinic"],
  hospital: ["Hospital", "Teams, beds and schedules"],
  clinic: ["Clinic", "Doctors and appointments"],
  lab: ["Diagnostic lab", "Test requests and reports"],
  pharmacy: ["Pharmacy", "Review medicine requests"],
  head: ["Hospital head", "Read-only operations and revenue"],
  admin: ["Platform reviewer", "Review provider applications"],
};
const paths = [
  ["Book appointment", "Search by doctor, location or specialty", "book", 0],
  [
    "Hospitals & clinics",
    "Check facilities and bed updates",
    "find/hospital",
    2,
  ],
  ["Lab tests", "Send a doctor’s request to a lab", "orders", 1],
  ["Medicines", "Choose a pharmacy for a medicine request", "orders", 3],
  ["My records", "Visit notes, PDFs and sharing permissions", "records", 6],
];
$("#paths").innerHTML = paths
  .map(
    ([n, d, p, i]) =>
      `<a class="path rise" href="#${p}"><img src="/${i}.webp" alt=""><strong>${n}</strong><span>${d}</span><b>↗</b></a>`,
  )
  .join("");
let me,
  dir,
  epoch = 0,
  timer,
  actions = [],
  next = "",
  saving = false,
  profile;
const notify = (s) => {
  const t = $("#toast");
  t.textContent = s;
  t.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (t.hidden = true), 4400);
};
async function api(path, data) {
  const r = await fetch("/api/" + path, {
    method: data ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(18000),
  });
  if (r.status === 401 && path === "me") return null;
  if (r.status === 401 && path !== "login") {
    me = null;
    next = location.hash.slice(1);
    go("login");
  }
  const j = await r.json();
  if (!r.ok)
    throw Error(
      r.status === 429
        ? "Please wait a minute before trying again."
        : j.message || "Request failed.",
    );
  return j;
}
const link = (href, label, cls = "") =>
  `<a class="${cls}" href="#${href}">${label}</a>`;
const btn = (s, fn, cls = "secondary") =>
  `<button type="button" class="${cls}" data-act="${actions.push(fn) - 1}">${s}</button>`;
const go = (p) => (location.hash === "#" + p ? render() : (location.hash = p));
const tag = (t) => `<span class="tag">${esc(t)}</span>`;
const panel = (t, p = "", a = "", status = "") =>
  `<article class="card">${status ? tag(status) : ""}<h3>${esc(t)}</h3><p>${esc(p)}</p>${a ? '<div class="row">' + a + "</div>" : ""}</article>`;
const heading = (title, sub) =>
  tag(me ? roles[me.kind][0] : "Swastha") +
  `<h2>${esc(title)}</h2><p>${esc(sub)}</p>`;
const input = (k, l, type = "text", extra = "") =>
  `<label>${l}<input type="${type}" name="${k}" required ${extra}></label>`;
const pass = (reg) =>
  `<div class="pass">${input("password", "Password", "password", `autocomplete="${reg ? "new" : "current"}-password" maxlength="128" ${reg ? 'minlength="12"' : ""}`)}<button type="button" data-show>Show</button></div>`;
const err = '<div role="alert" class="error"></div>';
const hour = input(
  "starts",
  "Date & time · :00 or :30",
  "datetime-local",
  'step="1800"',
);
function modal(title, body, fn, submit = "Confirm") {
  dialog.innerHTML = `<h3>${esc(title)}</h3><form>${body}${err}<div class="row"><button class="action">${submit}</button><button type="button" class="secondary" data-close>Back</button></div></form>`;
  dialog.querySelector("form").onsubmit = (e) =>
    submitForm(e, async (b) => {
      await fn(b);
      dialog.close();
    });
  dialog.showModal();
}
async function submitForm(e, fn) {
  e.preventDefault();
  if (saving) return;
  const f = e.currentTarget,
    button = f.querySelector(".action"),
    error = f.querySelector(".error");
  button.disabled = true;
  saving = true;
  error.textContent = "";
  try {
    await fn(Object.fromEntries(new FormData(f)));
  } catch (ex) {
    error.textContent = ex.message;
  } finally {
    button.disabled = saving = false;
  }
}
async function change(path, data, dest) {
  await api(path, data);
  notify("Saved");
  dialog.close();
  if (dest) go(dest);
  else await render(true);
}
function confirmAction(title, detail, fn, submit) {
  modal(title, "<p>" + esc(detail) + "</p>", fn, submit);
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.hasAttribute("data-show")) {
    const p = b.previousElementSibling.querySelector("input");
    p.type = p.type === "password" ? "text" : "password";
    b.textContent = p.type === "text" ? "Hide" : "Show";
  }
  if (b.hasAttribute("data-close")) dialog.close();
  if (b.dataset.act != null) {
    try {
      await actions[+b.dataset.act]?.();
    } catch (ex) {
      notify(ex.message);
    }
  }
});
const clinic = () => ["hospital", "clinic", "doctor"].includes(me?.kind);
const canOrder = () =>
  ["patient", "doctor", "lab", "pharmacy"].includes(me?.kind);
function header(page) {
  let items = me ? [["dashboard", "Home"]] : [];
  if (orgAdmin()) items.push(["staff", "Staff"]);
  if (me?.kind === "head" || me?.kind === "admin")
    items.push(["finance", "Finance"]);
  if (me?.facility) items.push(["listing", "Listing"]);
  $(".sos").hidden = !me || me.kind !== "patient";
  if (me?.kind === "patient")
    items.push(["records", "My records"], ["find", "Find care"]);
  if (me?.kind === "doctor") items.push(["records", "Patient records"]);
  if (!me) items.push(["services", "Services"], ["join", "For providers"]);
  else if (me.verified) {
    if (me.kind === "patient" || clinic())
      items.push(["visits", "Appointments"]);
    if (canOrder())
      items.push([
        "orders",
        me.kind === "patient" ? "Tests & medicines" : "Orders",
      ]);
    if (clinic()) items.push(["practice", "Practice"]);
    if (me.kind === "admin") items.push(["review", "Review"]);
  }
  $("#nav").className = "";
  $("#nav").innerHTML = items
    .map(([p, t]) => link(p, t, p === page ? "active" : ""))
    .join("");
  $("#controls").innerHTML =
    (me
      ? link("profile", (me.sandbox ? "Test · " : "") + "Profile", "primary")
      : link("login", "Sign in") + link("register", "Register", "primary")) +
    btn("Menu", () => $("#nav").classList.toggle("open"), "menu");
}
function ownerSetup() {
  if (me) {
    work.innerHTML = panel(
      "Sign out first",
      "Use a private browser window or sign out before activating the owner account.",
      link("profile", "My profile", "secondary"),
    );
    return;
  }
  work.innerHTML =
    '<div class="auth"><aside>' +
    heading(
      "Set up your admin account",
      "You’ll need your private invitation and an authenticator app. Keep this page private.",
    ) +
    '</aside><form class="card" id="activate">' +
    input("email", "Admin email", "email", 'autocomplete="username"') +
    input(
      "invite",
      "Private invitation code",
      "password",
      'autocomplete="off" maxlength="100"',
    ) +
    err +
    '<button class="action">Continue</button></form></div>';
  const form = $("#activate");
  form.onsubmit = (e) =>
    submitForm(e, async ({ email, invite }) => {
      const info = await api("owner/setup", {
        step: "begin",
        email,
        invite: invite.trim(),
      });
      if (!form.isConnected) return;
      work.innerHTML =
        '<div class="auth"><aside>' +
        heading(
          "Connect your phone",
          "Open your authenticator app, tap + and scan this QR code. Never share a screenshot.",
        ) +
        '<img style="width:min(260px,100%);height:auto;display:block;position:static" src="' +
        esc(info.qr) +
        '" alt="Private authenticator QR code"><details><summary>Can’t scan? Enter a time-based key</summary><code style="overflow-wrap:anywhere">' +
        esc(info.manual) +
        '</code></details></aside><form class="card" id="finishOwner"><h3>' +
        esc(email) +
        "</h3>" +
        input(
          "password",
          "New password · at least 14 characters",
          "password",
          'autocomplete="new-password" minlength="14" maxlength="128"',
        ) +
        input(
          "repeat",
          "Repeat new password",
          "password",
          'autocomplete="new-password"',
        ) +
        input(
          "code",
          "6 digits from the authenticator app",
          "text",
          'pattern="[0-9]{6}" inputmode="numeric" autocomplete="one-time-code"',
        ) +
        err +
        '<button class="action">Activate admin account</button></form></div>';
      const finish = $("#finishOwner");
      finish.onsubmit = (e) =>
        submitForm(e, async (b) => {
          if (b.password !== b.repeat) throw Error("Passwords do not match.");
          await api("owner/setup", {
            step: "finish",
            email,
            invite: invite.trim(),
            password: b.password,
            code: b.code,
          });
          if (finish.isConnected)
            work.innerHTML =
              heading(
                "Admin account activated",
                "Wait for the next code in your authenticator, then sign in to review registrations.",
              ) + link("admin", "Administrator sign in", "primary");
        });
    });
}
function auth(reg, kind, admin = false) {
  const pick = reg && !roles[kind],
    provider = kind === "provider";
  if (kind === "admin") return go("login");
  work.innerHTML = `<div class="auth"><aside>${heading(reg ? (pick ? "Join Swastha." : roles[kind][0] + " registration") : admin ? "Administrator sign in" : "Welcome back.", reg ? (pick ? "Choose the account that fits your work or care." : "Access starts after an independent identity check. " + (kind === "patient" ? "You control who can read your notes." : "We review provider details before publishing your listing.")) : "Sign in with your registered email. Your account opens the right workspace automatically.")}<img src="care.webp" alt=""></aside><div class="card">${
    pick
      ? `<h3>Choose your role</h3><div class="grid">${Object.entries(roles)
          .filter(
            ([k]) =>
              !["admin", "head"].includes(k) && (!provider || k !== "patient"),
          )
          .map(([k, [n, d]]) =>
            link("register/" + k, n + " ↗<small>" + d + "</small>", "role"),
          )
          .join(
            "",
          )}</div><p>Already invited? <a class="textbtn" href="#staff-join">Activate staff account ↗</a> Independent doctors can apply after approval.</p>`
      : `
<form id="auth"><h3>${reg ? "Your details" : "Sign in"}</h3>
${reg ? link("register", "← Change role", "textbtn") + input("name", ["patient", "doctor"].includes(kind) ? "Full name" : "Facility name", "text", 'maxlength="100" autocomplete="name"') : ""}
${reg && kind !== "patient" ? input("registration", "Registration or licence number") + (kind === "doctor" ? input("specialty", "Specialty") : "") + input("city", "City") + input("address", "Public practice address") : ""}
${input("email", "Email", "email", 'autocomplete="username" maxlength="254"')}${pass(reg)}${admin ? input("code", "Authenticator code", "text", 'inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code"') : ""}
${reg ? "<small>Use at least 12 characters.</small>" + input("repeat", "Confirm password", "password", 'autocomplete="new-password"') + '<label><input type="checkbox" required> I agree to the <a target="_blank" class="textbtn" href="#terms">terms</a> and have read the <a target="_blank" class="textbtn" href="#privacy">privacy notice</a>.</label>' : ""}
${err}<button class="action">${reg ? "Create account" : "Sign in"} ↗</button></form>`
  }
<br>${admin ? "" : reg ? link("login", "Already registered? Sign in", "textbtn") : link("register", "New here? Create account", "textbtn") + "<br>" + link("staff-join", "Activate staff invitation", "textbtn")}</div></div>`;
  if (!pick)
    $("#auth").onsubmit = (e) =>
      submitForm(e, async (b) => {
        if (reg) {
          if (b.password !== b.repeat) throw Error("Passwords do not match.");
          delete b.repeat;
          await api("register", { ...b, kind });
          work.innerHTML =
            heading(
              "Registration received",
              "Your account stays locked until a reviewer independently verifies your identity and email. Providers also need a licence check.",
            ) + link("login", "Return to sign in", "primary");
          return;
        }
        await api("login", {
          email: b.email,
          password: b.password,
          code: b.code,
        });
        me = await api("me");
        if (!me)
          throw Error(
            "Session could not be saved. Allow cookies and try again.",
          );
        const dest = next;
        next = "";
        go(
          !me.verified
            ? "account"
            : dest && me.kind === "patient"
              ? dest
              : "dashboard",
        );
      });
}
function directions(f) {
  const dest =
    f.lat != null && f.lng != null
      ? f.lat + "," + f.lng
      : [f.address, f.city].join(", ");
  return (
    '<a class="secondary" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/dir/?api=1&amp;destination=' +
    encodeURIComponent(dest) +
    '">Directions ↗</a>'
  );
}
function portrait(id, name) {
  return id
    ? '<img loading="lazy" class="portrait" src="/api/photos/' +
        esc(id) +
        '" alt="' +
        esc(name) +
        '">'
    : '<span class="portrait">' + esc(name.slice(0, 1)) + "</span>";
}
function listingCard(f, actions, distance) {
  const people = f.doctors
    .map(
      (d) =>
        '<div class="staff">' +
        portrait(d.photo, d.name) +
        "<div><b>" +
        esc(d.name) +
        "</b><small>" +
        esc([d.specialty, d.department].filter(Boolean).join(" · ")) +
        "</small></div></div>",
    )
    .join("");
  return (
    '<article class="card directoryCard">' +
    (f.pictured && f.kind !== "doctor"
      ? '<img class="cover" loading="lazy" src="/api/photos/' +
        esc(f.id) +
        '" alt="' +
        esc(f.name) +
        '">'
      : "") +
    '<div class="listingBody"><div class="staff">' +
    (f.kind === "doctor" ? portrait(f.pictured && f.id, f.name) : "") +
    "<div>" +
    tag(
      [
        roles[f.kind][0],
        f.specialty,
        Number.isFinite(distance) ? distance.toFixed(1) + " km away" : "",
      ]
        .filter(Boolean)
        .join(" · "),
    ) +
    "<h3>" +
    esc(f.name) +
    "</h3></div></div>" +
    "<p>" +
    esc(
      [f.address + ", " + f.city, f.hours, f.contact, f.departments, f.about]
        .filter(Boolean)
        .join("\n"),
    ) +
    "</p>" +
    '<div class="row">' +
    directions(f) +
    (f.contact
      ? '<a class="secondary" href="tel:' +
        esc(f.contact) +
        '">Call practice</a>'
      : "") +
    (f.beds != null ? tag(f.beds + " beds · " + date(f.updated)) : "") +
    "</div>" +
    (people ? '<div class="teamList">' + people + "</div>" : "") +
    '<div class="row slots">' +
    (actions || "<small>No open slots right now</small>") +
    "</div></div></article>"
  );
}
async function listingEditor() {
  const f = await api("listing");
  const entry = (key, label, size = 100, required = false) =>
    "<label>" +
    label +
    '<input name="' +
    key +
    '" maxlength="' +
    size +
    '" value="' +
    esc(f[key]) +
    '" ' +
    (required ? "required" : "") +
    "></label>";
  return (
    heading(
      "Practice listing",
      "These details appear in Find care. Your private profile stays separate.",
    ) +
    '<form id="listingForm" class="card"><div class="staff">' +
    portrait(f.pictured && f.id, f.name) +
    "<div><h3>" +
    esc(f.name) +
    "</h3>" +
    tag(roles[me.kind][0]) +
    "</div></div>" +
    "<label>" +
    (me.kind === "doctor" ? "Doctor portrait" : "Facility photo") +
    ' · JPG, PNG or WebP up to 4 MB<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label>' +
    (f.pictured
      ? '<label><input type="checkbox" name="remove"> Remove current photo</label>'
      : "") +
    '<div class="formgrid">' +
    entry("address", "Street address & landmark", 250, true) +
    entry("city", "City", 100, true) +
    entry("contact", "Public phone", 24) +
    entry("hours", "Opening hours", 180) +
    entry("departments", "Departments or services", 300) +
    entry("about", "About this practice", 600) +
    "</div>" +
    "<h3>Map pin</h3><p>Optional. For nearby search, set the pin while at your practice. Without a pin, directions use your address. Clear both coordinates if you move.</p>" +
    '<div class="formgrid">' +
    entry("lat", "Latitude", 24) +
    entry("lng", "Longitude", 24) +
    '</div><div class="row">' +
    btn("Use current location", () =>
      locate(({ latitude, longitude }) => {
        const form = $("#listingForm");
        if (form) {
          form.elements.lat.value = latitude.toFixed(6);
          form.elements.lng.value = longitude.toFixed(6);
        }
      }),
    ) +
    '<a class="secondary" id="previewMap" target="_blank" rel="noopener noreferrer">Check directions ↗</a></div>' +
    err +
    '<div class="row"><button class="action">Save listing</button>' +
    link("profile", "Private profile", "secondary") +
    "</div></form>"
  );
}
function locate(fn) {
  if (!navigator.geolocation)
    return notify("Location unavailable. Enter the address or city manually.");
  navigator.geolocation.getCurrentPosition(
    (p) => fn(p.coords),
    () => notify("Could not access location. Enter the city manually."),
    { timeout: 12000, enableHighAccuracy: true },
  );
}
function bindListing(form) {
  const update = () => {
    const f = Object.fromEntries(new FormData(form));
    if (!f.lat || !f.lng) f.lat = f.lng = null;
    const a = document.createElement("div");
    a.innerHTML = directions(f);
    $("#previewMap").href = a.firstChild.href;
  };
  update();
  form.oninput = update;
  $("#previewMap").onclick = update;
  form.onsubmit = (e) =>
    submitForm(e, async (b) => {
      const file = b.photo;
      delete b.photo;
      b.remove = b.remove === "on";
      if (file?.size) {
        if (b.remove) throw Error("Choose either replacement or removal.");
        if (file.size > 4194304) throw Error("Choose a photo up to 4 MB.");
        b.photo = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result.split(",")[1]);
          r.onerror = () => reject(Error("Could not read photo."));
          r.readAsDataURL(file);
        });
      }
      await change("listing", b);
    });
}
function requestSlot(s, f) {
  confirmAction(
    "Request appointment",
    s.name +
      " at " +
      f.name +
      "\n" +
      f.address +
      ", " +
      f.city +
      "\n" +
      date(s.starts) +
      " · 30 minutes · ₹" +
      s.fee +
      "\nThe practice must confirm. Pay at the practice.",
    () => change("book", { id: s.id }, "visits"),
    "Request appointment",
  );
}
function slotButton(s, f) {
  return btn(
    esc(
      "Book · " +
        s.name +
        " · " +
        s.specialty +
        " · " +
        date(s.starts) +
        " · ₹" +
        s.fee,
    ),
    () => requestSlot(s, f),
  );
}
async function booking() {
  const directory = await api("directory");
  const facilities = new Map(directory.facilities.map((f) => [f.id, f]));
  const available = directory.slots.filter((s) => facilities.has(s.facility));
  const intro =
    heading(
      "Book appointment",
      "Choose a doctor and a 30-minute slot. Times use your device time zone.",
    ) +
    '<div class="row">' +
    link("visits", "My appointments", "secondary") +
    link("find", "All providers", "secondary") +
    "</div>";
  if (!available.length)
    return (
      intro +
      panel(
        "No bookable times right now",
        facilities.size
          ? "Practices have no open appointment slots. Check provider contact details or try again later."
          : "No approved providers have listed their practice here yet. Only verified practices appear.",
        btn("Refresh availability", () => render()),
      )
    );
  const day = (s) => {
    const d = new Date(s.starts);
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0"),
    ].join("-");
  };
  return (
    intro +
    '<div class="formgrid bookingFilters"><label>Doctor, specialty, city or practice<input id="bookSearch" type="search" placeholder="Search available appointments"></label><label>Appointment date<select id="bookDate"><option value="">All available dates</option>' +
    Array.from(new Set(available.map(day)))
      .map(
        (d) =>
          '<option value="' +
          d +
          '">' +
          esc(
            new Date(d + "T12:00:00").toLocaleDateString("en-IN", {
              weekday: "short",
              day: "numeric",
              month: "long",
              year: "numeric",
            }),
          ) +
          "</option>",
      )
      .join("") +
    '</select></label></div><p id="matches" role="status"></p><div id="times">' +
    available
      .map((s) => {
        const f = facilities.get(s.facility);
        return (
          '<article class="timeRow" data-day="' +
          day(s) +
          '"><div>' +
          tag(s.specialty) +
          "<h3>" +
          esc(s.name) +
          "</h3><small>" +
          esc(f.name + " · " + f.city) +
          "</small></div><div><b>" +
          esc(date(s.starts)) +
          "</b><small>30 min · ₹" +
          esc(s.fee) +
          "</small></div>" +
          btn("Book appointment", () => requestSlot(s, f), "primary") +
          "</article>"
        );
      })
      .join("") +
    "</div>"
  );
}
function bindBooking() {
  const filter = () => {
    const date = $("#bookDate").value,
      term = $("#bookSearch").value.toLowerCase().trim();
    let found = 0;
    for (const row of document.querySelectorAll(".timeRow")) {
      row.hidden = !!(
        (date && row.dataset.day !== date) ||
        !row.textContent.toLowerCase().includes(term)
      );
      if (!row.hidden) found++;
    }
    $("#matches").textContent = found
      ? found + " open times"
      : "No matches. Change the date or search term.";
  };
  $("#bookDate").onchange = $("#bookSearch").oninput = filter;
  filter();
}
const orgAdmin = () => ["hospital", "clinic"].includes(me?.kind);
const financial = () =>
  me && me.kind !== "patient" && !(me.kind === "doctor" && me.parent);
function activation() {
  if (me) return go("dashboard");
  work.innerHTML =
    heading(
      "Activate staff account",
      "Your employer supplies your email and a single-use invitation. Set your own password here.",
    ) +
    '<form class="card" id="staffJoin">' +
    input("email", "Invited email", "email") +
    input(
      "invite",
      "Private invitation code",
      "password",
      'autocomplete="off"',
    ) +
    input("name", "Your full name") +
    input(
      "registration",
      "Professional registration, facility licence or staff ID",
    ) +
    '<label>Specialty · required for doctors<input name="specialty"></label>' +
    input(
      "password",
      "New password · 12 characters minimum",
      "password",
      'minlength="12" autocomplete="new-password"',
    ) +
    '<label><input type="checkbox" required name="accept"> I accept the <a target="_blank" href="#terms">terms</a> and <a target="_blank" href="#privacy">privacy notice</a>.</label>' +
    err +
    '<button class="action">Submit for verification</button></form>';
  $("#staffJoin").onsubmit = (e) =>
    submitForm(e, async (b) => {
      await api("staff/activate", { ...b, accept: b.accept === "on" });
      work.innerHTML =
        heading(
          "Submitted for review",
          "Your login will work after independent verification.",
        ) + link("login", "Sign in", "primary");
    });
}
async function staffPage() {
  const team = await api("staff");
  function invite() {
    const form =
      '<label>Access<select name="kind"><option value="doctor">Doctor</option>' +
      (me.kind === "hospital"
        ? '<option value="lab">Hospital laboratory</option><option value="pharmacy">Hospital pharmacy</option><option value="head">Hospital head · read only</option>'
        : "") +
      "</select></label>" +
      input("email", "New staff email", "email") +
      '<label>Department · required for doctors<input name="department"></label>';
    modal(
      "Invite staff",
      form,
      async (b) => {
        const result = await api("staff", { ...b, action: "invite" });
        await render(true);
        const out = $("#issuedCode");
        if (out) {
          out.hidden = false;
          out.querySelector("code").textContent = result.invite;
          out.scrollIntoView({ block: "center" });
        }
      },
      "Create invite",
    );
  }
  return (
    heading(
      "Staff access",
      "Each invite is valid for 48 hours. Staff set their own password and require platform approval.",
    ) +
    btn("Invite staff", invite, "primary") +
    '<article class="card" id="issuedCode" hidden><h3>Share privately</h3><p>Send the invitation code and setup address only to the intended staff member. The code will disappear when you leave this page.</p><code style="overflow-wrap:anywhere;user-select:all"></code><p>' +
    esc(location.origin + "/#staff-join") +
    "</p></article>" +
    team
      .map((t) =>
        panel(
          t.name || t.email,
          [
            t.name ? t.email : "",
            roles[t.kind][0],
            t.department,
            t.status === "Invited" ? "Expires " + date(t.expires) : "",
          ]
            .filter(Boolean)
            .join(" · "),
          ["Invited", "Active", "Under review"].includes(t.status)
            ? btn("Revoke access", () =>
                confirmAction(
                  "Revoke staff access?",
                  t.email +
                    " will lose access immediately. Review outstanding visits and orders first.",
                  () => change("staff", { id: t.id, action: "revoke" }),
                ),
              )
            : "",
          t.status,
        ),
      )
      .join("")
  );
}
async function finance() {
  const { rows, rate } = await api("finance");
  const gross = rows.reduce((n, x) => n + Number(x.gross), 0),
    fees = rows.reduce((n, x) => n + Number(x.commission), 0) / 100;
  const money = (v) =>
    Number(v).toLocaleString("en-IN", { style: "currency", currency: "INR" });
  return (
    heading(
      me.kind === "admin" ? "Platform revenue" : "Collections",
      "Recorded receipts · Commission is accrued, not settled. Current rate " +
        rate / 100 +
        "%.",
    ) +
    '<div class="recordID"><div>Gross collected<strong>' +
    money(gross) +
    "</strong></div><div>Platform commission<strong>" +
    money(fees) +
    "</strong></div><div>Provider net<strong>" +
    money(gross - fees) +
    "</strong></div></div>" +
    (rows
      .map((x) =>
        panel(
          x.name,
          [
            x.address + ", " + x.city,
            x.departments,
            x.hours,
            x.contact,
            x.roster,
            x.beds != null ? x.beds + " available beds" : "",
            ["hospital", "clinic"].includes(x.kind)
              ? x.doctors + " doctors · " + x.confirmed + " confirmed visits"
              : "",
            x.receipts +
              " receipts · " +
              money(x.gross) +
              " gross · " +
              money(x.commission / 100) +
              " commission",
          ]
            .filter(Boolean)
            .join("\n"),
          "",
          roles[x.kind][0],
        ),
      )
      .join("") || panel("No approved practices yet"))
  );
}
async function checkout(id) {
  const state = await api("checkout", { id });
  if (state.paid) {
    await render(true);
    notify("Payment recorded");
    return;
  }
  dialog.innerHTML =
    "<h3>Payment status</h3><p>" +
    esc(state.state) +
    "</p>" +
    (state.url
      ? '<a class="primary" href="' +
        esc(state.url) +
        '" target="_blank" rel="noopener noreferrer">Continue to Razorpay ↗</a><p>After paying, come back and check payment status.</p>'
      : "") +
    '<button class="secondary" data-close>Close</button>';
  dialog.showModal();
}

function bindGuide() {
  const form = $("#guide");
  form.onsubmit = (e) =>
    submitForm(e, async (b) => {
      const rows = await api("guide", b);
      if (!form.isConnected) return;
      $("#suggestions").innerHTML =
        rows
          .map((x) => link(x.page, esc(x.label) + " ↗", "secondary"))
          .join("") ||
        "<p>Try a service name such as appointments or reports.</p>";
    });
}
function emergencyPanel() {
  const show = () =>
    locate(({ latitude, longitude, accuracy }) => {
      const box = $("#accidentPosition");
      if (!box) return;
      const url =
        "https://www.google.com/maps/search/?api=1&query=" +
        latitude +
        "," +
        longitude;
      box.innerHTML =
        "<p>Approximate location · within " +
        Math.round(accuracy) +
        ' m</p><input aria-label="Map link" readonly value="' +
        esc(url) +
        '"><div class="row">' +
        btn("Copy location", async () => {
          await navigator.clipboard.writeText(url);
          notify("Location copied");
        }) +
        (navigator.share
          ? btn("Share location", () =>
              navigator.share({ text: "My approximate location", url }),
            )
          : "") +
        "</div>";
    });
  return (
    heading(
      "Emergency & accident",
      "In India, call 112 for emergency help. Calling opens your dialler. Swastha does not dispatch an ambulance.",
    ) +
    '<div class="row"><a class="action" href="tel:112">Call 112</a>' +
    link("find/hospital", "Find hospitals", "secondary") +
    btn("Show my location", show) +
    '</div><article class="card" id="accidentPosition">Your location stays on this device until you choose to share it.</article><div id="contactCard"></div>'
  );
}

function dashboard() {
  const k = me.kind,
    patient = k === "patient",
    doctor = k === "doctor";
  const cards = [];
  const add = (path, title, detail) =>
    cards.push(
      link(path, "<b>" + title + " ↗</b><small>" + detail + "</small>", "role"),
    );
  const main =
    k === "head"
      ? ["finance", "Hospital overview"]
      : patient
        ? ["book", "Book appointment"]
        : clinic()
          ? ["visits", "Appointments"]
          : k === "admin"
            ? ["review", "Review registrations"]
            : k === "lab"
              ? ["orders", "Lab bookings"]
              : ["orders", "Medicine orders"];
  const secondary = patient
    ? ["visits", "My appointments"]
    : clinic()
      ? ["practice", me.parent ? "My practice" : "Manage schedule"]
      : ["profile", "My profile"];
  if (patient) {
    add(
      "find",
      "Find care",
      "Doctors, hospitals, clinics, nearby care and beds",
    );
    add("records", "My records", "Patient ID, PDFs, visit notes and receipts");
    add("orders/lab", "Lab tests", "Choose a lab and check your results");
    add(
      "orders/pharmacy",
      "Medicines",
      "Send a doctor’s request to a pharmacy",
    );
    add("emergency", "Emergency", "Call 112 in India");
  }
  if (clinic() && !(doctor && me.parent)) {
    add(
      "visits/requested",
      "Appointment requests",
      "Review requests awaiting confirmation",
    );
    add(
      "practice/team",
      "Doctors & schedules",
      "Team, departments and appointment slots",
    );
    add(
      "practice",
      "Collections" + (k === "hospital" ? " & beds" : ""),
      "Offline receipts for your own practice" +
        (k === "hospital" ? " and bed availability" : ""),
    );
  }
  if (doctor) {
    add("records", "Patient records", "Search shared records by patient ID");
    if (!me.parent)
      add(
        "affiliations",
        "Join a hospital or clinic",
        "Apply for a position with a practice",
      );
    add(
      "orders",
      "Tests & medicines",
      "Track orders issued after consultations",
    );
  }
  if (k === "lab")
    add(
      "orders",
      "Lab appointments & reports",
      "Accept requests, schedule tests and send results",
    );
  if (k === "pharmacy")
    add("orders", "Pharmacy requests", "Review orders and update fulfilment");
  if (me.facility)
    add(
      "listing",
      "Practice listing",
      "Photo, address, hours, services and map pin",
    );
  if (k === "admin")
    add(
      "review",
      "Approval queue",
      "Review patient and provider registrations",
    );
  if (orgAdmin())
    add("staff", "Staff access", "Invite team members and manage access");
  if (financial())
    add("finance", "Revenue & receipts", "Collections and commission");
  add("profile", "My profile", "Private contact details and sign out");
  return (
    '<section class="welcome">' +
    tag((me.parent && k !== "head" ? "Staff · " : "") + roles[k][0]) +
    "<h2>" +
    esc(me.name) +
    "</h2>" +
    (patient ? "<p>Patient ID · " + esc(me.patient_code) + "</p>" : "") +
    '<div class="row">' +
    link(main[0], main[1], "primary") +
    link(secondary[0], secondary[1], "secondary") +
    '<\/div></section><form class="card" id="guide"><label>Service finder · AI navigation<input name="query" type="search" required maxlength="160" placeholder="Try “appointment book” or “reports”"></label><small>Use service names only. No medical details. Suggestions run on Swastha and never diagnose or submit an action.</small>' +
    err +
    '<div class="row"><button class="action">Find a service</button><div class="row" id="suggestions" aria-live="polite"></div></div></form><div class="grid hub">' +
    cards.join("") +
    "</div>"
  );
}
async function search(kind, version) {
  let position;
  function distance(f) {
    if (!position || f.lat == null || f.lng == null) return Infinity;
    const rad = Math.PI / 180;
    const h =
      Math.sin(((position.latitude - f.lat) * rad) / 2) ** 2 +
      Math.cos(position.latitude * rad) *
        Math.cos(f.lat * rad) *
        Math.sin(((position.longitude - f.lng) * rad) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
  }

  dir = await api("directory");
  if (version !== epoch) return;
  work.innerHTML =
    heading(
      me.kind === "doctor" ? "Join a practice" : "Find care",
      me.kind === "doctor"
        ? "Apply to a hospital or clinic."
        : "Choose a verified provider. Times are shown in your device time zone.",
    ) +
    `<div class="formgrid">${input("search", "Doctor, facility or specialty", "search", 'placeholder="Search by name or specialty"')}${input("city", "City", "search", 'placeholder="All cities"')}</div><div class="tabs" id="filters"></div><div class="row" id="locationTools"></div><div class="directoryGrid" id="results"></div>`;
  const initialActions = actions.length;
  const filter = () => {
    actions.length = initialActions;
    $("#locationTools").innerHTML =
      btn(position ? "Clear location" : "Near me", () => {
        if (position) {
          position = null;
          filter();
          return;
        }
        locate((coords) => {
          if (version !== epoch) return;
          position = coords;
          filter();
        });
      }) +
      "<small>" +
      (position
        ? "Straight-line distance · providers without pins appear last."
        : "Sort by distance on this device. Directions open Google Maps.") +
      "</small>";

    let q = $("[name=search]").value.toLowerCase().trim(),
      city = $("[name=city]").value.toLowerCase().trim();
    $("#filters").innerHTML = Object.entries({
      "": "All",
      doctor: "Doctors",
      hospital: "Hospitals",
      clinic: "Clinics",
      lab: "Labs",
      pharmacy: "Pharmacies",
    })
      .filter(
        ([k]) =>
          me.kind === "patient" || ["", "hospital", "clinic"].includes(k),
      )
      .map(([k, t]) =>
        btn(
          t,
          () => {
            kind = k;
            filter();
          },
          k === (kind || "") ? "active" : "",
        ),
      )
      .join("");
    $("#results").innerHTML =
      dir.facilities
        .slice()
        .sort((a, b) => distance(a) - distance(b))
        .filter(
          (f) =>
            me.kind === "patient" || ["hospital", "clinic"].includes(f.kind),
        )
        .map((f) => {
          if ((kind && f.kind !== kind) || !f.city.toLowerCase().includes(city))
            return "";
          let times = dir.slots.filter((x) => x.facility === f.id);
          if (
            ![
              f.name,
              f.address,
              f.departments,
              f.specialty,
              f.kind,
              ...f.doctors.map((d) =>
                [d.name, d.specialty, d.department].join(" "),
              ),
            ]
              .join(" ")
              .toLowerCase()
              .includes(q)
          ) {
            times = times.filter((s) =>
              (s.name + " " + s.specialty).toLowerCase().includes(q),
            );
            if (!times.length) return "";
          }
          const services = ["lab", "pharmacy"].includes(f.kind);
          let a = services
            ? link("orders", "View doctor requests", "secondary")
            : me.kind === "patient"
              ? times.map((s) => slotButton(s, f)).join("")
              : "";
          if (
            me?.kind === "doctor" &&
            me.verified &&
            ["hospital", "clinic"].includes(f.kind)
          )
            a = btn("Apply to join", () =>
              confirmAction("Join this team?", f.name, () =>
                change("manage", { id: f.id, action: "apply" }, "practice"),
              ),
            );
          return listingCard(f, a, distance(f));
        })
        .join("") ||
      panel(
        "No matching providers",
        q || city || kind
          ? "Try another filter or city."
          : "Providers appear here once their registration is approved.",
        q || city || kind
          ? btn("Clear filters", () => {
              $("[name=search]").value = $("[name=city]").value = "";
              kind = "";
              filter();
            })
          : !me
            ? link("register/provider", "Register a practice", "secondary")
            : "",
      );
  };
  work.querySelectorAll("input").forEach((x) => (x.oninput = filter));
  filter();
}
async function workspace(page, section) {
  const k = me.kind,
    doctor = k === "doctor",
    patient = k === "patient";
  if (page === "book" && patient) return booking();
  if (page === "staff" && orgAdmin()) return staffPage();
  if (page === "finance" && financial()) return finance();
  if (page === "dashboard") return dashboard();
  if (page === "listing" && me.facility) return listingEditor();
  if (page === "records" && (doctor || patient)) {
    const { visits, requests, documents } = await api("records");
    const upload = () =>
      modal(
        "Add a report or prescription",
        "<p>Choose an existing PDF from your device. It stays private unless you link it to a shared visit.</p>" +
          input("title", "Document name", "text", 'maxlength="100"') +
          input(
            "file",
            "PDF · up to 4 MB",
            "file",
            'accept="application/pdf"',
          ) +
          '<label>Sharing<select name="visit"><option value="">Private · only me</option>' +
          visits
            .filter((v) => ["confirmed", "completed"].includes(v.status))
            .map(
              (v) =>
                '<option value="' +
                esc(v.id) +
                '">' +
                esc(
                  v.doctor +
                    " · " +
                    date(v.starts) +
                    (v.consent ? " · shared" : " · sharing off"),
                ) +
                "</option>",
            )
            .join("") +
          "</select></label><p>Linking a file gives that doctor access while sharing is enabled for the visit. Manage permission in Visits.</p>",
        async (b) => {
          if (b.file.size > 4194304) throw Error("Choose a PDF up to 4 MB.");
          const data = await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result.split(",")[1]);
            r.onerror = () => reject(Error("Cannot read this file."));
            r.readAsDataURL(b.file);
          });
          await change("records/upload", {
            data,
            title: b.title,
            visit: b.visit,
          });
        },
        "Save PDF",
      );
    const rows = [];
    function add(x, type, title, details, status, time) {
      const owner = x.patient + " · " + x.patient_code;
      rows.push({
        time: new Date(time),
        html:
          '<div data-record="' +
          esc([owner, title, details, status].join(" ")) +
          '">' +
          panel(
            title,
            (doctor ? owner + "\n" : "") + date(time) + " · " + details,
            '<a class="secondary" href="/api/records/' +
              type +
              "/" +
              esc(x.id) +
              '" download>Download PDF ↓</a>',
            status,
          ) +
          "</div>",
      });
    }
    for (const v of visits) {
      add(
        v,
        "visit",
        v.has_note ? "Consultation notes" : "Visit summary",
        v.doctor + " · " + v.facility,
        v.status,
        v.starts,
      );
      if (patient && v.recorded)
        add(v, "receipt", "Payment receipt", v.facility, "Paid", v.recorded);
    }
    for (const q of requests)
      add(
        q,
        "order",
        q.kind === "lab" ? "Lab request & results" : "Medicine request",
        [q.doctor, q.destination].filter(Boolean).join(" · "),
        q.state,
        q.created,
      );
    for (const f of documents) {
      const v = visits.find((v) => v.id === f.visit);
      add(
        f,
        "file",
        f.title,
        v ? v.doctor + " · " + date(v.starts) : "Uploaded PDF",
        v?.consent ? "Shared with visit doctor" : "Private",
        f.created,
      );
    }
    return (
      heading(
        patient ? "My records" : "Patient records",
        patient
          ? "Add an older report or prescription as a PDF. Visit notes and results appear here automatically."
          : "Only records shared for your assigned visits appear here.",
      ) +
      (patient
        ? '<div class="recordID"><div>Patient ID<strong>' +
          esc(me.patient_code) +
          "</strong>" +
          esc(me.name) +
          '</div><div class="row">' +
          btn("Add report (PDF)", upload, "primary") +
          link("visits", "Visits & sharing", "secondary") +
          "</div></div>"
        : "") +
      (rows.length
        ? '<label>Search documents<input type="search" id="filterRecords" placeholder="' +
          (patient
            ? "Document, doctor or facility"
            : "Patient ID, name or document") +
          '"></label><p id="recordCount" aria-live="polite">' +
          rows.length +
          " documents</p>" +
          rows
            .sort((a, b) => b.time - a.time)
            .map((x) => x.html)
            .join("")
        : panel(
            "No records yet",
            patient
              ? "Add an existing report or book a visit."
              : "Records appear when a patient allows sharing.",
            patient ? link("find", "Find care", "primary") : "",
          ))
    );
  }
  if (page === "profile" || page === "account") {
    const info = await api("profile");
    const initials = me.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((x) => Array.from(x)[0])
      .join("")
      .toUpperCase();
    const item = (label, value) =>
      value
        ? "<div><dt>" + esc(label) + "</dt><dd>" + esc(value) + "</dd></div>"
        : "";
    const edit = (name, label, type = "text", extra = "") =>
      "<label>" +
      esc(label) +
      '<input type="' +
      type +
      '" name="' +
      name +
      '" value="' +
      esc(info[name] || "") +
      '" maxlength="80" ' +
      extra +
      "></label>";
    const signout = btn("Sign out", async () => {
      await api("logout", {});
      me = null;
      next = "";
      go("home");
    });
    return (
      heading("My profile", "Manage your private contact details.") +
      (me.facility
        ? link("listing", "Edit practice photo & address ↗", "primary")
        : "") +
      '<div class="profileGrid"><aside class="card identity"><span class="monogram">' +
      esc(initials) +
      "</span><h3>" +
      esc(info.preferred || me.name) +
      "</h3>" +
      tag(me.sandbox ? "Test account" : "Active account") +
      "<dl>" +
      item("Registered name", me.name) +
      item("Sign-in email", info.email) +
      item("Patient ID", me.patient_code) +
      item("Specialty", me.specialty) +
      item("Registration", info.registration) +
      item(
        "Practice",
        [info.facility, info.address, info.practice_city]
          .filter(Boolean)
          .join(", "),
      ) +
      '</dl><div class="row">' +
      (patient ? link("records", "My records", "primary") : "") +
      signout +
      "</div></aside>" +
      '<form class="card" id="editProfile"><h3>Contact details</h3><p>Only you can see the details you enter here. They won’t change your registered identity or appear in visit PDFs.</p><div class="formgrid">' +
      edit("preferred", "Preferred name") +
      edit("phone", "Phone number", "tel") +
      edit("city", "City") +
      (patient
        ? edit(
            "birthday",
            "Date of birth",
            "date",
            'min="1900-01-01" max="' +
              new Date().toISOString().slice(0, 10) +
              '"',
          )
        : "") +
      "</div>" +
      (patient
        ? '<hr><h3>Emergency contact</h3><p>For your reference. This person will not be contacted automatically.</p><div class="formgrid">' +
          edit("emergency_name", "Contact name") +
          edit("emergency_phone", "Contact phone", "tel") +
          "</div>"
        : "") +
      err +
      '<div class="row"><button class="action">Save changes</button><button type="reset" class="secondary">Reset</button></div></form></div>'
    );
  }
  if (page === "review" && k === "admin") {
    const list = await api("review");
    return (
      heading(
        "Registration review",
        "Check registration and identity independently before approving.",
      ) +
      (list
        .map((a) =>
          panel(
            a.name,
            [
              a.email,
              a.patient_code,
              a.employer,
              a.registration,
              a.specialty,
              a.address,
              a.city,
            ]
              .filter(Boolean)
              .join(" · "),
            btn("Review", () =>
              modal(
                "Review registration",
                "<p>" +
                  esc(a.name + " · " + a.email) +
                  '</p><label>Decision<select name="decision" required><option value="">Choose decision</option><option value="approve">Approve</option><option value="reject">Reject and disable</option></select></label><label><input type="checkbox" required name="checked"> I checked identity, email ownership and applicable licence and address independently. My decision reflects these checks.</label>',
                (b) =>
                  change("verify", {
                    id: a.id,
                    decision: b.decision,
                    checked: b.checked === "on",
                  }),
                "Save decision",
              ),
            ),
            roles[a.kind][0],
          ),
        )
        .join("") || panel("Queue clear", "No pending applications."))
    );
  }
  if (page === "visits" && (clinic() || patient)) {
    const list = await api("visits");
    return (
      heading(
        "Appointments",
        "Requests, confirmed times and consultation notes · Local device time",
      ) +
      '<div class="row">' +
      (patient
        ? link("book", "Book appointment", "primary")
        : link("practice", "Manage schedule", "primary")) +
      btn("Refresh", () => render(true)) +
      "</div>" +
      '<div class="tabs">' +
      ["all", "requested", "confirmed", "completed", "cancelled", "declined"]
        .map((x) =>
          link(
            "visits/" + x,
            x[0].toUpperCase() +
              x.slice(1) +
              " (" +
              list.filter((v) => x === "all" || v.status === x).length +
              ")",
            (section || "all") === x ? "primary" : "secondary",
          ),
        )
        .join("") +
      "</div>" +
      (list
        .filter((v) => !section || section === "all" || v.status === section)
        .sort((a, b) => {
          const rank = {
            requested: 0,
            confirmed: 1,
            completed: 2,
            cancelled: 3,
            declined: 3,
          };
          return (
            rank[a.status] - rank[b.status] ||
            (rank[a.status] < 2
              ? new Date(a.starts) - new Date(b.starts)
              : new Date(b.starts) - new Date(a.starts))
          );
        })
        .map((v) => {
          let buttons = "";
          const id = v.id;
          const act = (s, a, d) =>
            btn(s, () =>
              confirmAction(s + "?", d || date(v.starts), () =>
                change("visit", { id, action: a }),
              ),
            );
          if (patient && ["requested", "confirmed"].includes(v.status))
            buttons += act("Cancel visit", "cancelled");
          if (clinic() && v.ownPractice && v.status === "requested")
            buttons +=
              act("Confirm visit", "confirmed") + act("Decline", "declined");
          if (patient && ["confirmed", "completed"].includes(v.status))
            buttons += v.consent
              ? act(
                  "Revoke sharing",
                  "revoke",
                  "Your doctor will lose access to the note and related orders. Previously sent requests stay with the chosen provider.",
                )
              : act(
                  "Allow doctor access",
                  "share",
                  "The assigned doctor can write and read this note and issue related requests until you revoke access.",
                );
          if (doctor && v.status === "confirmed" && v.consent)
            buttons += btn("Finalize visit", () =>
              modal(
                "Final visit note",
                '<label>Visible to the patient. Cannot be edited.<textarea required name="note" maxlength="4000"></textarea></label>',
                (b) => change("visit", { id, action: "completed", ...b }),
              ),
            );
          if (v.status === "completed") {
            if (patient || (doctor && v.consent))
              buttons += btn("Read note", async () => {
                const data = await api("visit", { id, action: "read" });
                dialog.innerHTML =
                  "<h3>Consultation note</h3><p>" +
                  esc(data.note) +
                  '</p><button class="secondary" data-close>Close</button>';
                dialog.showModal();
              });
            if (doctor && v.consent)
              for (const kind of ["lab", "pharmacy"])
                buttons += btn(
                  kind === "lab" ? "Request lab test" : "Medicine request",
                  () =>
                    modal(
                      "New request",
                      '<p>This is not a signed prescription.</p><label>Instructions<textarea name="details" required maxlength="1800"></textarea></label>',
                      (b) =>
                        change(
                          "order",
                          { id, kind, action: "issue", ...b },
                          "orders",
                        ),
                    ),
                );
            if (
              !v.paid &&
              v.online &&
              (patient || (v.ownPractice && v.checkout))
            )
              buttons += btn(v.checkout ? "Check payment" : "Pay online", () =>
                checkout(id),
              );
            if (v.ownPractice && !v.paid && !v.checkout)
              buttons += btn("Record payment", () =>
                confirmAction(
                  "Confirm offline payment",
                  "Record ₹" +
                    v.fee +
                    " received at the practice. This cannot be undone.",
                  () => change("receipt", { id }),
                ),
              );
          }
          return panel(
            patient
              ? v.doctor
              : [v.patient, v.patient_code].filter(Boolean).join(" · "),
            date(v.starts) +
              " · " +
              v.facility +
              (patient ? " · " + v.address + ", " + v.city : "") +
              " · ₹" +
              v.fee +
              (v.paid ? " · Paid " + v.method : "") +
              (!patient ? "\nDoctor · " + v.doctor : "") +
              (doctor && v.status === "confirmed" && !v.consent
                ? "\nAwaiting patient consent"
                : ""),
            buttons + (patient ? directions(v) : ""),
            v.status,
          );
        })
        .join("") ||
        panel(
          section ? "No appointments in this view" : "No appointments yet",
          section
            ? "Select All to see other appointments."
            : "New requests and appointments appear here.",
          patient
            ? link("find", "Find care", "primary")
            : link("practice", "Manage practice", "primary"),
        ))
    );
  }
  if (page === "practice" && clinic()) {
    const [members, d, rev] = await Promise.all([
      api("team"),
      api("directory"),
      api("revenue"),
    ]);
    if (me.parent && doctor)
      return (
        heading(
          "Assigned practices",
          "Your practice manages appointment slots and fees.",
        ) +
        members
          .map((m) =>
            panel(
              m.name,
              [m.department, m.specialty].filter(Boolean).join(" · "),
              link("visits", "Appointments", "primary"),
              m.active ? "Active" : "Pending",
            ),
          )
          .join("")
      );
    const own = d.facilities.find((f) => f.id === me.facility);
    return (
      heading("Practice", me.name) +
      link("listing", "Edit photo & address", "secondary") +
      panel(
        "₹" + rev.collected + " collected",
        rev.receipts + " offline receipts · Your own practice",
        k === "hospital"
          ? btn("Update beds", () =>
              modal(
                "Bed availability",
                input(
                  "beds",
                  "Available beds",
                  "number",
                  'min="0" max="100000"',
                ),
                (b) =>
                  change("manage", {
                    id: me.facility,
                    beds: +b.beds,
                    action: "beds",
                  }),
              ),
            )
          : "",
        own?.beds != null ? own.beds + " beds available" : "Collections",
      ) +
      '<h3 id="clinicalTeam">Clinical team</h3>' +
      (members
        .map((m) =>
          panel(
            m.clinician,
            [m.specialty, m.department, m.name].filter(Boolean).join(" · "),
            m.id === me.facility
              ? m.active
                ? (doctor
                    ? ""
                    : btn(
                        m.department
                          ? "Change department"
                          : "Assign department",
                        () =>
                          modal(
                            "Department for " + m.clinician,
                            input(
                              "department",
                              "Department",
                              "text",
                              'maxlength="90" value="' +
                                esc(m.department || m.specialty) +
                                '"',
                            ),
                            (b) =>
                              change("manage", {
                                action: "department",
                                id: m.id,
                                doctor: m.doctor,
                                department: b.department,
                              }),
                            "Save department",
                          ),
                      )) +
                  btn("Publish a slot", () =>
                    modal(
                      "New 30-minute slot",
                      hour +
                        input(
                          "fee",
                          "Visit fee in ₹",
                          "number",
                          'min="0" max="1000000"',
                        ),
                      (b) =>
                        change("manage", {
                          id: m.id,
                          doctor: m.doctor,
                          starts: new Date(b.starts).toISOString(),
                          fee: +b.fee,
                          action: "publish",
                        }),
                    ),
                  )
                : btn("Decline", () =>
                    confirmAction("Decline application?", m.clinician, () =>
                      change("manage", {
                        action: "decline",
                        id: m.id,
                        doctor: m.doctor,
                      }),
                    ),
                  ) +
                  btn("Approve membership", () =>
                    confirmAction("Add doctor?", m.clinician, () =>
                      change("manage", {
                        action: "accept",
                        id: m.id,
                        doctor: m.doctor,
                      }),
                    ),
                  )
              : "",
            m.active ? "Active" : "Pending",
          ),
        )
        .join("") ||
        panel(
          "No applications yet",
          "Verified doctors can apply from Home → Join a practice.",
        )) +
      (doctor && !me.parent
        ? link("affiliations", "Apply to a practice ↗", "secondary")
        : "") +
      "<h3>Open slots</h3>" +
      (d.slots
        .filter((s) => s.facility === me.facility)
        .map((s) => panel(s.name, date(s.starts) + " · ₹" + s.fee))
        .join("") || "<p>No published times available.</p>")
    );
  }
  if (page === "orders" && canOrder()) {
    const list = (await api("orders")).filter(
        (q) => !section || q.kind === section,
      ),
      providers = patient ? (await api("directory")).facilities : [];
    return (
      heading(
        k === "lab"
          ? "Lab bookings & reports"
          : k === "pharmacy"
            ? "Medicine orders"
            : section === "lab"
              ? "Lab tests"
              : section === "pharmacy"
                ? "Medicines"
                : "Tests & medicines",
        "Text requests are not valid prescriptions or diagnostic reports.",
      ) +
      (patient || doctor
        ? '<div class="row">' +
          link("orders", "All", "secondary") +
          link("orders/lab", "Lab tests", "secondary") +
          link("orders/pharmacy", "Medicines", "secondary") +
          "</div>"
        : "") +
      (list
        .map((q) => {
          const id = q.id;
          let a = "";
          if (patient && ["issued", "declined"].includes(q.state)) {
            const opts = providers.filter((x) => x.kind === q.kind);
            a = opts.length
              ? btn("Choose provider", () =>
                  modal(
                    "Send request",
                    '<label>Share these instructions and your name with<select name="provider">' +
                      opts
                        .map(
                          (x) =>
                            '<option value="' +
                            x.id +
                            '">' +
                            esc(x.name + " · " + x.city) +
                            "</option>",
                        )
                        .join("") +
                      "</select></label>",
                    (b) => change("order", { id, action: "send", ...b }),
                    "Send",
                  ),
                )
              : "No approved provider available yet.";
          }
          if (k === q.kind && q.state === "requested")
            a =
              btn("Accept", () =>
                modal(
                  "Accept request",
                  k === "lab"
                    ? hour
                    : "<p>Confirm you reviewed the medicine request.</p>",
                  (b) =>
                    change("order", {
                      id,
                      action: "accepted",
                      scheduled: b.starts
                        ? new Date(b.starts).toISOString()
                        : null,
                    }),
                ),
              ) +
              btn("Decline", () =>
                confirmAction("Decline request?", q.patient, () =>
                  change("order", { id, action: "declined" }),
                ),
              );
          if (k === q.kind && q.state === "accepted")
            a = btn("Complete", () =>
              modal(
                "Complete request",
                '<label>Result or fulfillment note<textarea required name="result" maxlength="4000"></textarea></label>',
                (b) => change("order", { id, action: "complete", ...b }),
              ),
            );
          if (q.state === "complete" && q.kind === k && !q.paid_at)
            a += btn("Record payment", () =>
              modal(
                "Payment received",
                input(
                  "amount",
                  "Amount received in ₹",
                  "number",
                  'min="1" max="1000000" step="1"',
                ),
                (b) =>
                  change("order", { id, action: "receipt", amount: +b.amount }),
                "Confirm receipt",
              ),
            );
          if (patient)
            a +=
              '<a class="secondary" download href="/api/records/order/' +
              esc(id) +
              '">Download PDF</a>';
          return panel(
            q.kind === "lab" ? "Lab test" : "Medicine request",
            [
              [q.patient, q.patient_code, q.doctor].filter(Boolean).join(" · "),
              q.details,
              q.destination,
              q.scheduled ? date(q.scheduled) : "",
              q.result,
              q.paid_at ? "Paid ₹" + q.amount + " · " + date(q.paid_at) : "",
            ]
              .filter(Boolean)
              .join("\n"),
            a,
            q.state,
          );
        })
        .join("") ||
        panel(
          "No orders yet",
          patient
            ? "Once your doctor issues a request, you can choose a lab or pharmacy here."
            : "Assigned orders appear here.",
        ))
    );
  }
  return panel(
    "Access unavailable",
    "This section is not available for your account.",
    link("account", "My account", "secondary"),
  );
}
const publicText = {
  privacy: [
    "Privacy notice · draft",
    "Use sample information during testing. Swastha stores optional private profile details, uploaded PDFs, account details, visit requests, sharing choices, clinical text and activity logs. Practice photos, addresses, map pins and public contact details appear in the directory. Nearby sorting uses your location on this device. Directions open Google Maps with the destination. Your assigned doctor needs your permission to access your note. A chosen lab or pharmacy receives your name and the relevant order. The service finder processes short navigation requests on our server. Avoid entering health data. Hospital administrators manage staff accounts. Hospital heads see operational and collection totals. A configured payment gateway receives the amount and a transaction reference. Downloaded files and records already sent to a provider are outside your sharing toggle. Contact the operator for access, correction and deletion requests. Retention periods and the grievance contact must be confirmed before clinical use.",
  ],
  terms: [
    "Terms · draft",
    "Use sample information during testing. Do not use it for treatment or dispensing. Practices set fees and must confirm bookings. Pay only the displayed amount to your chosen provider. Online checkout depends on provider configuration. Ask the practice about cancellation and refund terms before paying. Only licensed providers may enter clinical instructions. Generated documents are unsigned. Protect your login, keep staff invitations private and use only authorized records. The service finder provides navigation only. No ambulance is dispatched.",
  ],
  emergency: [
    "Emergency assistance",
    "India · The call button opens your dialler. Swastha cannot send an ambulance or confirm emergency care.",
  ],
};
async function render(keep = false) {
  const v = ++epoch;
  if (dialog.open) dialog.close();
  actions = [];
  let [page, kind] = location.hash.slice(1).split("/");
  page = page || "home";
  if (me && ["home", "services", "join"].includes(page)) page = "dashboard";
  header(page);
  const home = ["home", "join", "services"].includes(page);
  $("#home").hidden = !home;
  work.hidden = home;
  if (!keep) window.scrollTo({ top: 0, behavior: "instant" });
  if (home) {
    if (page !== "home") $("#" + page).scrollIntoView();
    return;
  }
  work.innerHTML = "<p>Loading…</p>";
  try {
    if (me && page === "emergency") {
      work.innerHTML = emergencyPanel();
      if (me.kind === "patient") {
        const contact = await api("profile").catch(() => null);
        if (v === epoch && contact?.emergency_phone)
          $("#contactCard").innerHTML = panel(
            "Emergency contact",
            contact.emergency_name,
            '<a class="secondary" href="tel:' +
              esc(contact.emergency_phone) +
              '">Call contact</a>',
          );
      }
      return;
    }
    if (Object.hasOwn(publicText, page) && (me || page !== "emergency")) {
      work.innerHTML =
        heading(...publicText[page]) +
        (page === "emergency"
          ? '<a class="action" href="tel:112">Call 112</a>'
          : "");
      return;
    }

    if (page === "staff-join") return activation();
    if (page === "owner-setup") return ownerSetup();
    if (["login", "register", "admin"].includes(page)) {
      if (me) return go("account");
      return auth(page === "register", kind, page === "admin");
    }
    if (!me) {
      next = [
        "book",
        "find",
        "orders",
        "visits",
        "records",
        "emergency",
      ].includes(page)
        ? page
        : "";
      return go("login");
    }
    if (
      (page === "find" && me.kind === "patient") ||
      (page === "affiliations" && me.kind === "doctor")
    )
      return await search(kind, v);
    const html = await workspace(page, kind);
    if (v !== epoch) return;
    work.innerHTML = html;
    if (page === "practice" && kind === "team")
      $("#clinicalTeam")?.scrollIntoView();
    if ($("#guide")) bindGuide();
    if ($("#bookSearch")) bindBooking();
    if ($("#listingForm")) bindListing($("#listingForm"));
    const form = $("#editProfile");
    if (form)
      form.onsubmit = (e) =>
        submitForm(e, async (b) => {
          await api("profile", b);
          await render(true);
          notify("Profile saved");
        });
    const filter = $("#filterRecords");
    if (filter)
      filter.oninput = () => {
        let shown = 0;
        for (const row of work.querySelectorAll("[data-record]")) {
          row.hidden = !row.dataset.record
            .toLowerCase()
            .includes(filter.value.trim().toLowerCase());
          if (!row.hidden) shown++;
        }
        $("#recordCount").textContent = shown + " matching documents";
      };
  } catch (e) {
    if (v === epoch)
      work.innerHTML = panel(
        "Could not load this page",
        e.message,
        btn("Try again", () => render()),
      );
  }
}
addEventListener("hashchange", () => render());
addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
api("me")
  .then((a) => {
    me = a;
  })
  .catch(() => notify("Could not check your session. Please refresh."))
  .finally(() => render());
