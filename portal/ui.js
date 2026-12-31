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
const mobilePatient =
  navigator.userAgentData?.mobile ||
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
if (mobilePatient) $("#join").hidden = true;
const roles = {
  patient: ["Patient", "Book care and manage records"],
  doctor: ["Doctor", "Independent, hospital or clinic"],
  hospital: ["Hospital", "Teams, beds and schedules"],
  clinic: ["Clinic", "Doctors and appointments"],
  lab: ["Diagnostic lab", "Test requests and reports"],
  pharmacy: ["Pharmacy", "Review medicine requests"],
  reception: ["Reception", "Visit queue and wards"],
  coordinator: ["Appointment coordinator", "Scheduling and attendance"],
  accounts: ["Accounts", "Collections and exports"],
  nurse: ["Nurse", "Hospital staff"],
  head: ["Hospital head", "Read-only operations and revenue"],
  admin: ["Platform reviewer", "Review provider applications"],
};
const paths = [
  ["Book appointment", "Search by doctor, location or specialty", "book", 0],
  ["Hospitals", "Check facilities and bed updates", "find/hospital", 2],
  ["Lab tests", "Send a doctor’s request to a lab", "orders", 1],
  ["Medicines", "Choose a pharmacy for a medicine request", "orders", 3],
  ["My records", "Visit notes, reports and photos", "records", 6],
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
    throw Object.assign(
      Error(
        r.status === 429
          ? "Please wait a minute before trying again."
          : j.message || "Request failed.",
      ),
      { status: r.status },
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
const canList = () => me?.facility && !(me.kind === "doctor" && me.parent);
let recentAlert,
  alertUser,
  pollingAlerts = false,
  focusVisit = "";
async function updateBell() {
  if (!me || document.hidden || pollingAlerts) return;
  const account = me.id;
  pollingAlerts = true;
  try {
    const info = await api("updates");
    if (me?.id !== account) return;
    if ($("#alertCount")) $("#alertCount").textContent = info.unread || "";
    if (alertUser === account && info.latest && recentAlert !== info.latest) {
      notify(info.title + " · Open notifications");
      if (location.hash === "#inbox" && !saving && !dialog.open) render(true);
    }
    recentAlert = info.latest;
    alertUser = account;
  } catch {
  } finally {
    pollingAlerts = false;
  }
}
setInterval(updateBell, 25000);
document.addEventListener("visibilitychange", updateBell);
function settings() {
  const items = [
    ["profile", "My profile", "Contact details and sign out"],
    ...(canList()
      ? [["listing", "Public listing", "Photo, address, services and map pin"]]
      : []),
    ...(clinic() && !me.parent
      ? [
          [
            "practice/team",
            "Practice settings",
            "Departments, consultation fees and availability",
          ],
          ["ratings", "Patient feedback", "Ratings after visits"],
        ]
      : []),
    ...(me.kind === "doctor" && !me.parent
      ? [["affiliations", "Join a practice", "Apply to a hospital or clinic"]]
      : []),
    ["inbox", "Notifications", "Updates, email and reminders"],
    ["assistant", "Care assistant", "Find a service or get help"],
    [
      "support",
      me.kind === "admin" ? "Support queue" : "Customer support",
      me.kind === "admin"
        ? "Read and respond to tickets"
        : "Get help from the Swastha team",
    ],
  ];
  return (
    heading("Settings", "Manage your account and get help.") +
    '<div class="settingsList">' +
    items
      .map(([p, t, d]) =>
        link(
          p,
          "<span><b>" +
            t +
            "</b><small>" +
            d +
            "</small></span><strong>↗</strong>",
        ),
      )
      .join("") +
    "</div>"
  );
}
async function supportPage(id) {
  const admin = me.kind === "admin";
  const title = admin ? "Support queue" : "Customer support";
  const warning =
    "For app, account and payment issues only. Never share medical records, passwords or OTPs.";
  const compose = (create) =>
    modal(
      create ? "New ticket" : "Reply",
      "<p>" +
        warning +
        "</p>" +
        (create ? input("subject", "Subject", "text", 'maxlength="90"') : "") +
        '<label>Message<textarea name="body" required maxlength="1200"></textarea></label>',
      async (b) => {
        const t = await api("support", {
          ...b,
          id,
          action: create ? "create" : "reply",
        });
        go("support/" + t.id);
      },
      "Send",
    );
  if (!id) {
    const tickets = await api("support");
    return (
      heading(title, warning) +
      '<div class="row">' +
      (admin ? "" : btn("New ticket", () => compose(true), "primary")) +
      btn("Refresh", () => render(true)) +
      link("assistant", "Care assistant", "secondary") +
      "</div>" +
      filterBox +
      '<div id="filtered">' +
      (tickets
        .map((t) =>
          panel(
            t.subject,
            (admin ? roles[t.kind][0] + " · " : "") + date(t.updated),
            link("support/" + t.id, "View conversation", "secondary"),
            t.state,
          ),
        )
        .join("") || panel("No tickets yet")) +
      "</div>"
    );
  }
  const t = await api("support/" + encodeURIComponent(id));
  const closed = t.state === "Closed";
  return (
    heading(t.subject, warning) +
    link("support", "← All tickets", "secondary") +
    '<section class="conversation">' +
    tag(t.state) +
    t.messages
      .map(
        (m) =>
          '<article class="' +
          (m.mine ? "mine" : "theirs") +
          '"><small>' +
          esc(
            (m.mine ? "You" : admin ? roles[t.kind][0] : "Swastha support") +
              " · " +
              date(m.created),
          ) +
          "</small><p>" +
          esc(m.body) +
          "</p></article>",
      )
      .join("") +
    '<div class="row">' +
    (closed ? "" : btn("Reply", () => compose(false), "primary")) +
    btn(closed ? "Reopen" : "Mark resolved", () =>
      change("support", { id, action: closed ? "reopen" : "close" }),
    ) +
    btn("Refresh", () => render(true)) +
    "</div></section>"
  );
}

function header(page) {
  let items = me ? [["dashboard", "Home"]] : [];
  if (["hospital", "reception", "head"].includes(me?.kind))
    items.push(["overview", me.kind === "reception" ? "Beds" : "Overview"]);
  if (orgAdmin()) items.push(["staff", "Staff"], ["review", "Staff review"]);
  if (["accounts", "head"].includes(me?.kind) || me?.kind === "admin")
    items.push(["finance", "Finance"]);
  $(".sos").hidden = !me || me.kind !== "patient";
  if (me?.kind === "patient")
    items.push(["records", "My records"], ["find", "Find care"]);

  if (!me) {
    items.push(["services", "Services"]);
    if (!mobilePatient) items.push(["join", "For providers"]);
  } else if (me.verified) {
    if (me.kind === "admin") items.push(["support", "Support"]);
    if (
      ["patient", "coordinator", "reception", "clinic", "doctor"].includes(
        me.kind,
      )
    )
      items.push(["visits", "Appointments"]);
    if (canOrder())
      items.push([
        "orders",
        me.kind === "patient" ? "Tests & medicines" : "Orders",
      ]);
    if (me.kind === "admin") items.push(["review", "Review"]);
  }
  $("#nav").className = "";
  $("#nav").innerHTML = items
    .map(([p, t]) => link(p, t, p === page ? "active" : ""))
    .join("");
  $("#controls").innerHTML =
    (me
      ? link(
          "inbox",
          '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-label="Notifications"><path d="M5 17h14l-1.4-3V9a5.6 5.6 0 0 0-11.2 0v5zM10 20q2 2 4 0"/></svg><span id="alertCount"></span>',
          "bell",
        ) + link("settings", "Settings", "primary")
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
  const pick = reg && !Object.hasOwn(roles, kind),
    provider = kind === "provider";
  if (kind === "admin") return go("login");
  if (
    reg &&
    ["coordinator", "accounts", "head", "nurse", "reception"].includes(kind)
  )
    return go("staff-join");
  work.innerHTML = `<div class="auth"><aside>${heading(reg ? (pick ? "Join Swastha." : roles[kind][0] + " registration") : admin ? "Administrator sign in" : "Welcome back.", reg ? (pick ? "Choose the account that fits your work or care." : "Access starts after an independent identity check. " + (kind === "patient" ? "Your assigned doctor can read your records during a confirmed appointment." : "We review provider details before publishing your listing.")) : "Sign in with your registered email. Your account opens the right workspace automatically.")}<img src="care.webp" alt=""></aside><div class="card">${
    pick
      ? `<h3>Choose your role</h3><div class="grid">${Object.entries(roles)
          .filter(
            ([k]) =>
              ![
                "coordinator",
                "accounts",
                "admin",
                "head",
                "reception",
                "nurse",
              ].includes(k) &&
              (!provider || k !== "patient"),
          )
          .map(([k, [n, d]]) =>
            link("register/" + k, n + " ↗<small>" + d + "</small>", "role"),
          )
          .join(
            "",
          )}</div><p>Already invited? <a class="textbtn" href="#staff-join">Activate staff account ↗</a> Independent doctors can apply after approval.</p>`
      : `
<form id="auth"><h3>${reg ? "Your details" : "Sign in"}</h3>
${reg ? (mobilePatient ? "" : link("register", "← Change role", "textbtn")) + input("name", ["patient", "doctor"].includes(kind) ? "Full name" : "Facility name", "text", 'maxlength="100" autocomplete="name"') : ""}
${reg && kind !== "patient" ? input("registration", "Registration or licence number") + (kind === "doctor" ? input("specialty", "Specialty") : "") + input("city", "City") + input("address", "Public practice address") : ""}
${input("email", "Email", "email", 'autocomplete="username" maxlength="254"')}${pass(reg)}${admin ? input("code", "Authenticator code", "text", 'inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code"') : ""}
${reg ? "<small>Use at least 12 characters.</small>" + input("repeat", "Confirm password", "password", 'autocomplete="new-password"') + '<label><input type="checkbox" required> I agree to the <a target="_blank" class="textbtn" href="#terms">terms</a> and have read the <a target="_blank" class="textbtn" href="#privacy">privacy notice</a>.</label>' : ""}
${err}<button class="action">${reg ? "Create account" : "Sign in"} ↗</button></form>`
  }
<br>${admin ? "" : reg ? link("login", "Already registered? Sign in", "textbtn") : link("register", "New here? Create account", "textbtn") + "<br>" + (mobilePatient ? "" : link("staff-join", "Activate staff invitation", "textbtn"))}</div></div>`;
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
            : dest &&
                (me.kind === "patient" ||
                  (me.kind === "doctor" && /^consult\/[a-f0-9-]+$/.test(dest)))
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
const attachmentInput =
  '<label>Attach original PDF · up to 4 MB<input name="file" type="file" accept="application/pdf"></label>';
async function clinicalOrder(b, data, dest, path = "order") {
  let pdf;
  if (b.file?.size) {
    if (b.file.size > 4194304) throw Error("Choose a file up to 4 MB.");
    pdf = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = () => reject(Error("Cannot read the file"));
      reader.readAsDataURL(b.file);
    });
  }
  return change(path, { ...data, pdf }, dest);
}
const categories = [
  ["hospital", "Hospitals", "Explore departments & beds"],
  ["clinic", "Clinics", "Browse specialist teams"],
  ["doctor", "Doctors", "Visit an independent practice"],
];
const todayIST = (n = 0) =>
  new Date(Date.now() + 19800000 + n * 86400000).toISOString().slice(0, 10);
const wards = (f) =>
  Object.entries(f.wards || {})
    .map(([name, w]) => name + " " + w.free + "/" + w.capacity)
    .join(" · ");
let nearby = null,
  careQuery = "",
  careKind = "";
function askDate(f, d) {
  modal(
    "Request a visit",
    "<p>" +
      esc(
        [d.name, d.specialty, f.name, "₹" + d.fee].filter(Boolean).join(" · "),
      ) +
      "</p>" +
      input(
        "day",
        "Preferred date · India",
        "date",
        'min="' + todayIST() + '" max="' + todayIST(90) + '"',
      ) +
      "<p>Your provider will assign a time. Once confirmed, your assigned doctor can view your medical history until the visit ends. Check Appointments for confirmation before travelling.</p>",
    (b) =>
      change(
        "book",
        { day: b.day, facility: f.id, doctor: d.id },
        "visits/requested",
      ),
    "Send request",
  );
}
async function finder(page, section) {
  const category = categories.find((x) => x[0] === section);
  if (page !== "place" && !category)
    return (
      heading("Find care", "Where would you like to start?") +
      '<div class="choices">' +
      categories
        .map(([k, label, d], i) =>
          link(
            "find/" + k,
            '<span class="cover" style="background-position:' +
              i * 50 +
              '% center"></span><span class="choiceText"><strong>' +
              label +
              " ↗</strong><small>" +
              d +
              "</small></span>",
            "choice",
          ),
        )
        .join("") +
      "</div>"
    );
  const { facilities } = await api("directory");
  if (page !== "place") {
    if (careKind !== section) careQuery = "";
    careKind = section;
    return (
      link("find", "← Find care", "secondary") +
      heading(
        category[1],
        "Search by name, neighbourhood, city or specialty.",
      ) +
      '<div class="carebar"><input type="search" id="careSearch" aria-label="Search providers" placeholder="Search ' +
      category[1].toLowerCase() +
      '…" value="' +
      esc(careQuery) +
      '">' +
      btn(
        "◎ Near me",
        () =>
          locate((p) => {
            if ($("#careSearch") && me?.kind === "patient") {
              nearby = p;
              sortCare();
            }
          }),
        "primary",
      ) +
      btn("Reset", () => {
        nearby = null;
        $("#careSearch").value = "";
        sortCare();
      }) +
      '</div><p id="careCount" aria-live="polite"></p><div class="places">' +
      facilities
        .filter((f) => f.kind === section)
        .map((f) => {
          const words = [
            f.name,
            f.address,
            f.city,
            f.specialty,
            f.departments,
            ...f.doctors.flatMap((d) => [d.name, d.department, d.specialty]),
          ].join(" ");
          return (
            '<a class="facility" href="#place/' +
            f.id +
            '" data-terms="' +
            esc(words.toLowerCase()) +
            '" data-geo="' +
            esc([f.lat, f.lng].join(",")) +
            '">' +
            facilityPhoto(f) +
            '<div><span class="distance"></span>' +
            tag(
              section === "hospital" && f.beds != null
                ? f.beds + " beds available"
                : f.specialty || f.city,
            ) +
            "<h3>" +
            esc(f.name) +
            " ↗</h3><p>" +
            esc([f.address, f.city].filter(Boolean).join(", ")) +
            "</p><small>" +
            esc(
              section === "doctor"
                ? f.doctors[0]?.fee != null
                  ? "₹" + f.doctors[0].fee + " consultation"
                  : "Fee pending"
                : f.doctors.length +
                    " doctors · " +
                    (f.departments || f.hours || "See details"),
            ) +
            "</small></div></a>"
          );
        })
        .join("") +
      "</div>"
    );
  }
  const [id, key] = section.split("~"),
    f = facilities.find(
      (x) => x.id === id && categories.some((c) => c[0] === x.kind),
    );
  if (!f) return panel("Provider unavailable", "", link("find", "Find care"));
  const dept = (d) => d.department || d.specialty || "General";
  const groups = [
    ...new Set([
      ...(f.departments || "")
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter(Boolean),
      ...f.doctors.map(dept),
    ]),
  ];
  const selected = key ? decodeURIComponent(key) : "",
    solo = f.kind === "doctor";
  const doctors = f.doctors.filter((d) => !selected || dept(d) === selected);
  const back = link(
    selected ? "place/" + id : "find/" + f.kind,
    "← " + esc(selected ? f.name : categories.find((c) => c[0] === f.kind)[1]),
    "secondary",
  );
  const saved = (await api("saved")).some((x) => x.id === id);
  const hero =
    '<section class="providerHero">' +
    facilityPhoto(f) +
    "<div>" +
    tag(f.specialty || roles[f.kind][0]) +
    "<h2>" +
    esc(f.name) +
    "</h2><p>" +
    esc([f.address, f.city].join(", ")) +
    "</p><p>" +
    esc([f.hours, f.contact].filter(Boolean).join(" · ")) +
    "</p>" +
    directions(f) +
    btn(saved ? "Unsave" : "Save provider", () =>
      change("saved", { id, save: !saved }),
    ) +
    link("saved", "Saved care", "secondary") +
    "</div></section>";
  return (
    back +
    (selected
      ? heading(selected, f.name)
      : hero +
        (f.about ? "<p>" + esc(f.about) + "</p>" : "") +
        (f.kind === "hospital"
          ? panel(
              f.beds == null ? "Beds not reported" : f.beds + " available beds",
              wards(f) +
                (f.updated ? " · Updated " + date(f.updated) : "") +
                " · Check with reception before travelling.",
            )
          : "")) +
    (!selected && !solo
      ? '<h3>Departments</h3><div class="places">' +
        (groups
          .map((g) =>
            link(
              "place/" +
                id +
                "~" +
                encodeURIComponent(g).replaceAll("~", "%7E"),
              "<b>" +
                esc(g) +
                " ↗</b><small>" +
                f.doctors.filter((d) => dept(d) === g).length +
                " doctors</small>",
              "role",
            ),
          )
          .join("") || panel("No departments listed yet")) +
        "</div>"
      : '<div class="places">' +
        (doctors
          .map(
            (d) =>
              '<article class="card">' +
              portrait(d.photo, d.name) +
              "<h3>" +
              esc(d.name) +
              "</h3><p>" +
              esc(d.specialty || dept(d)) +
              "</p>" +
              (d.fee == null
                ? tag("Fee pending")
                : "<p>₹" +
                  d.fee +
                  " consultation</p>" +
                  btn("Request a date", () => askDate(f, d), "primary")) +
              "</article>",
          )
          .join("") || panel("No doctors listed here yet")) +
        "</div>")
  );
}
function facilityPhoto(f) {
  return f.pictured
    ? '<img loading="lazy" class="facilityImg" src="/api/photos/' +
        f.id +
        '" alt="' +
        esc(f.name) +
        '">'
    : '<span class="facilityImg monofill">' +
        esc(f.name.slice(0, 1)) +
        "</span>";
}
function sortCare() {
  careQuery = $("#careSearch").value;
  let count = 0,
    mapped = 0;
  const root = $(".places"),
    rad = Math.PI / 180;
  for (const card of [...root.children]) {
    card.hidden = !careQuery
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .every((t) => card.dataset.terms.includes(t));
    if (!card.hidden) count++;
    let km = Infinity;
    if (nearby && card.dataset.geo !== ",") {
      const [lat, lng] = card.dataset.geo.split(",").map(Number);
      km =
        12742 *
        Math.asin(
          Math.sqrt(
            Math.min(
              1,
              Math.sin(((lat - nearby.latitude) * rad) / 2) ** 2 +
                Math.cos(lat * rad) *
                  Math.cos(nearby.latitude * rad) *
                  Math.sin(((lng - nearby.longitude) * rad) / 2) ** 2,
            ),
          ),
        );
      if (!card.hidden) mapped++;
    }
    card.querySelector(".distance").textContent = isFinite(km)
      ? km.toFixed(1) + " km"
      : "";
    card.km = km;
  }
  root.append(
    ...[...root.children].sort(
      (a, b) => a.km - b.km || a.dataset.terms.localeCompare(b.dataset.terms),
    ),
  );
  $("#careCount").textContent = count
    ? count +
      " found" +
      (nearby
        ? " · " + mapped + " mapped, nearest first · straight-line distance"
        : "")
    : "No matches. Clear the search or try another category.";
}
const deskRole = () =>
  ["clinic", "coordinator", "reception"].includes(me.kind) ||
  (me.kind === "doctor" && !me.parent);
async function overview() {
  const f = await api("overview"),
    desk = me.kind === "reception";
  function editBeds() {
    const names = ["General", "ICU", "Paediatric", "Private"];
    modal(
      "Ward availability",
      names
        .map(
          (k) =>
            '<div class="formgrid">' +
            ["free", "capacity"]
              .map((v) =>
                input(
                  k + v,
                  k + " · " + v,
                  "number",
                  'min="0" max="25000" value="' +
                    (f.wards?.[k]?.[v] ?? 0) +
                    '"',
                ),
              )
              .join("") +
            "</div>",
        )
        .join(""),
      (b) =>
        change(
          "beds",
          Object.fromEntries(
            names.map((k) => [
              k,
              { free: +b[k + "free"], capacity: +b[k + "capacity"] },
            ]),
          ),
        ),
      "Publish counts",
    );
  }
  return (
    heading(
      f.name,
      desk ? "Reception · ward availability" : "Hospital overview",
    ) +
    (desk
      ? link("visits", "Appointment queue", "primary")
      : '<div class="places">' +
        [
          ["Doctors", f.doctors],
          ["Nurses", f.nurses],
          ["Patients with visits", f.patients],
          ["Pending requests", f.waiting],
        ]
          .map(([label, n]) => panel(n, label))
          .join("") +
        "</div>" +
        link("finance", "Revenue & receipts", "primary")) +
    panel(
      f.beds == null ? "Beds not reported" : f.beds + " beds available",
      wards(f) + (f.updated ? " · Updated " + date(f.updated) : ""),
      desk ? btn("Update beds", editBeds) : "",
    )
  );
}
function requestPanel(v) {
  const { id } = v,
    patient = me.kind === "patient";
  const cancel = patient ? "cancelled" : "declined",
    label = patient ? "Cancel request" : "Decline";
  return panel(
    patient ? v.doctor : v.patient + " · " + v.patient_code,
    [
      v.day + " · Preferred date (IST)",
      patient ? v.facility : v.doctor,
      "₹" + v.fee,
      v.state === "pending"
        ? patient
          ? "Waiting for provider confirmation"
          : v.suggested
            ? "Suggested " + v.suggested + " IST"
            : "No suggested time"
        : "",
    ]
      .filter(Boolean)
      .join("\n"),
    v.state === "pending"
      ? (!patient
          ? btn(
              "Assign time",
              () =>
                modal(
                  "Confirm visit",
                  "<p>" +
                    esc([v.patient, v.doctor, v.day].join(" · ")) +
                    "</p>" +
                    input(
                      "time",
                      "Time in India · 30 minute intervals",
                      "time",
                      'step="1800" value="' + (v.suggested || "") + '"',
                    ) +
                    "<p>Check the doctor’s hours. Suggestions use availability and past visit times.</p>",
                  (b) =>
                    change(
                      "allocate",
                      { id, action: "assigned", time: b.time },
                      "visits/confirmed",
                    ),
                  "Confirm time",
                ),
              "primary",
            )
          : "") +
          btn(label, () =>
            confirmAction(label + "?", v.day, () =>
              change("allocate", { id, action: cancel }),
            ),
          )
      : "",
    v.state === "pending" ? "Awaiting time" : v.state,
  );
}
const orgAdmin = () => ["hospital", "clinic"].includes(me?.kind);
const financial = () =>
  me &&
  !["patient", "coordinator", "reception", "nurse"].includes(me.kind) &&
  !(me.kind === "doctor" && me.parent);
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
          "Your hospital or clinic administrator will review your staff details. You can sign in after approval.",
        ) + link("login", "Sign in", "primary");
    });
}
async function staffPage() {
  const team = await api("staff");
  function invite() {
    const form =
      '<label>Access<select name="kind"><option value="doctor">Doctor</option><option value="coordinator">Appointment coordinator</option><option value="accounts">Accounts · read only</option>' +
      (me.kind === "hospital"
        ? '<option value="lab">Hospital laboratory</option><option value="pharmacy">Hospital pharmacy</option><option value="reception">Reception</option><option value="nurse">Nurse</option><option value="head">Hospital head · read only</option>'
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
      "Each invite is valid for 48 hours. Staff set their own password and need approval from your organisation.",
    ) +
    btn("Invite staff", invite, "primary") +
    link(
      "review",
      "Review staff (" +
        team.filter((t) => t.status === "Under review").length +
        ")",
      "secondary",
    ) +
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
    btn("Export collections CSV", () => exportFinance(rows)) +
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
            x.doctors != null && ["hospital", "clinic"].includes(x.kind)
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
  const form = $("#guide"),
    out = $("#suggestions");
  let context = "";
  form.onsubmit = (e) =>
    submitForm(e, async (b) => {
      const rows = await api("guide", b);
      if (!form.isConnected) return;
      const q = b.query.toLowerCase(),
        cat = categories.find(([k]) => q.includes(k));
      const intent = rows[0]?.page;
      const links = rows
        .map((x) => link(x.page, esc(x.label) + " ↗", "secondary"))
        .join("");
      if (me.kind !== "patient" || intent === "emergency") {
        out.innerHTML = links || "Try a service name.";
        return;
      }
      const followUp = !intent && context;
      if (cat || followUp || ["book", "find"].includes(intent)) {
        const directory = await api("directory");
        if (!form.isConnected) return;
        context = cat?.[0] || context;
        const parts = q.match(/[\p{L}\p{M}0-9]+/gu) || [];
        const matches = directory.facilities
          .filter(
            (f) =>
              categories.some(([k]) => k === f.kind) &&
              (!context || f.kind === context),
          )
          .map((f) => {
            const name = [
              f.name,
              f.city,
              f.address,
              f.departments,
              ...f.doctors.flatMap((d) => [d.name, d.specialty, d.department]),
            ]
              .join(" ")
              .toLowerCase();
            return {
              f,
              score: parts.filter(
                (x) =>
                  x.length >= 3 &&
                  name.includes(x) &&
                  ![
                    "the",
                    "and",
                    "hospital",
                    "clinic",
                    "doctor",
                    "near",
                  ].includes(x),
              ).length,
            };
          })
          .filter((x) => x.score)
          .sort((a, b) => b.score - a.score)
          .slice(0, 3);
        out.innerHTML =
          "<p>" +
          (matches.length
            ? "Open a match to choose a doctor and request a date."
            : context
              ? "Type a city, practice or specialty next, or open the directory and choose Near me."
              : "Start with a hospital, clinic or doctor. You can include a city or specialty.") +
          "</p>" +
          matches
            .map(({ f }) =>
              link("place/" + f.id, esc(f.name + " · " + f.city), "secondary"),
            )
            .join("") +
          categories
            .filter(([k]) => !context || k === context)
            .map(([k, n]) => link("find/" + k, n + " ↗", "primary"))
            .join("");
      } else {
        context = "";
        const copy = {
          visits:
            "Your provider sets the time. Check Appointments for confirmation or cancel a pending request there.",
          records:
            "Open My records to find reports, prescriptions and receipts. Confirmed doctors have temporary chart access.",
          orders:
            "Choose an order from your doctor. You can request delivery with an attached prescription.",
          profile:
            "Your patient ID, phone number and blood group are in My profile.",
        };
        out.innerHTML =
          "<p>" +
          (copy[intent] ||
            "I can help with bookings, reports, orders and your account.") +
          "</p>" +
          links;
      }
      form.reset();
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
  if (["hospital", "head", "reception"].includes(k))
    add(
      "overview",
      k === "reception" ? "Ward availability" : "Hospital overview",
      "Capacity and hospital activity",
    );
  if (patient || doctor)
    add(
      "messages",
      patient ? "Message your doctor" : "Patient messages",
      "Confirmed visits only",
    );
  if (patient) add("saved", "Saved care", "Return to your regular providers");
  const main =
    k === "accounts"
      ? ["finance", "Collections"]
      : k === "coordinator"
        ? ["visits", "Appointment queue"]
        : k === "hospital"
          ? ["overview", "Hospital overview"]
          : k === "reception"
            ? ["visits", "Reception queue"]
            : k === "nurse"
              ? ["profile", "Staff profile"]
              : k === "head"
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
    : clinic() && !me.parent
      ? ["practice", "Team & fees"]
      : ["settings", "Settings"];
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
    if (k !== "hospital")
      add(
        "visits/requested",
        "Appointment requests",
        "Review requests awaiting confirmation",
      );
    add(
      "practice/team",
      "Doctors & fees",
      "Teams, departments and consultation fees",
    );
    add(
      "practice",
      "Collections" + (k === "hospital" ? " & beds" : ""),
      "Offline receipts for your own practice" +
        (k === "hospital" ? " and bed availability" : ""),
    );
  }
  if (doctor) {
    add(
      "visits/confirmed",
      "Consultations",
      "Open a confirmed patient by name or patient ID",
    );
    add("orders", "Tests & medicines", "Orders during active appointments");
  }
  if (k === "lab")
    add(
      "orders",
      "Lab appointments & reports",
      "Accept requests, schedule tests and send results",
    );
  if (k === "pharmacy")
    add("orders", "Pharmacy requests", "Review orders and update fulfilment");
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
  if (k === "admin")
    add("support", "Support queue", "Answer account and service questions");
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
    link("assistant", "✦ Care assistant", "secondary") +
    "</div></section>" +
    '<div class="grid hub">' +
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
        .filter((f) => ["hospital", "clinic"].includes(f.kind))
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
              ? ""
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
let chartTimer, statusTimer;
function consultation(c, history, count) {
  const lab = [
    "Complete blood count (CBC)",
    "HbA1c",
    "Blood glucose",
    "Lipid profile",
    "Liver function",
    "Kidney function",
    "Thyroid profile",
    "Urinalysis",
    "Vitamin B12",
    "Vitamin D",
  ];
  return (
    link("visits/confirmed", "← Appointments", "secondary") +
    '<section class="visitHero"><div>' +
    tag("Confirmed consultation") +
    "<h2>" +
    esc(c.name) +
    "</h2><strong>" +
    esc(c.patient_code) +
    "</strong><p>" +
    esc([c.facility, date(c.starts)].join(" · ")) +
    "</p></div><div>" +
    [
      ["Date of birth", c.birthday],
      ["Blood group · self-reported", c.blood],
      ["Access ends by", date(c.expires)],
    ]
      .map(
        ([title, value]) =>
          "<small>" +
          title +
          "</small><b>" +
          esc(value || "Not recorded") +
          "</b>",
      )
      .join("") +
    "</div></section>" +
    '<div class="visitLayout"><form id="consult" data-id="' +
    esc(c.id) +
    '" data-expires="' +
    esc(c.expires) +
    '" data-start="' +
    esc(c.starts) +
    '" class="card"><h3>Consultation</h3><label>Visit note<textarea name="note" required maxlength="4000" rows="4" placeholder="Findings, plan and follow-up"></textarea></label><h3>Prescription</h3><label>Medicines · optional<textarea name="prescription" maxlength="1800" rows="4" placeholder="Medicine, strength, dose, frequency and duration"></textarea></label>' +
    attachmentInput +
    '<small>Attach a signed prescription for home delivery. The patient can forward it to their pharmacy.</small><h3>Lab tests</h3><div class="testGrid">' +
    lab
      .map(
        (name) =>
          '<label><input type="checkbox" name="test" value="' +
          esc(name) +
          '">' +
          esc(name) +
          "</label>",
      )
      .join("") +
    '</div><label>Other tests or lab instructions<textarea name="other" maxlength="900" rows="2"></textarea></label><p id="when">' +
    (c.ready
      ? "Ready to complete"
      : "You can prepare the note now. Finish after check-in or the scheduled start.") +
    "</p>" +
    err +
    '<button type="submit" class="action" ' +
    (c.ready ? "" : "disabled") +
    '>Review & finish</button></form><aside><details class="chartRecords" open><summary>Patient records · ' +
    count +
    "</summary>" +
    history +
    "</details></aside></div>"
  );
}

function bindChart(form) {
  const { id, expires, start } = form.dataset;
  const close = () => {
    if (form.isConnected) {
      dialog.close();
      work.replaceChildren();
      go("visits");
      notify("This appointment has ended. The chart is closed.");
    }
  };
  function watch() {
    if (!form.isConnected) return;
    const left = Date.parse(expires) - Date.now();
    if (left <= 0) return close();
    chartTimer = setTimeout(watch, Math.min(left, 3600000));
  }
  watch();
  const status = async () => {
    if (!form.isConnected) return;
    try {
      const r = await api("encounter/" + id);
      if (!form.isConnected) return;
      if (r.ready && !saving) {
        form.querySelector(".action").disabled = false;
        $("#when").textContent = "Ready to complete";
      }
    } catch (e) {
      if (e.status === 403 || e.status === 401) return close();
    }
    if (form.isConnected) statusTimer = setTimeout(status, 20000);
  };
  statusTimer = setTimeout(
    status,
    Math.max(500, Math.min(20000, Date.parse(start) - Date.now() + 100)) ||
      20000,
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    const data = new FormData(form),
      prescription = data.get("prescription").trim(),
      file = data.get("file");
    const tests = [...data.getAll("test"), data.get("other").trim()]
        .filter(Boolean)
        .join("\n"),
      note = data.get("note").trim();
    if (!note) return notify("Add a visit note.");
    if (file.size && !prescription)
      return notify("Enter the prescription details for this PDF.");
    const body = [
      [
        "Patient",
        $("#consult")
          .closest(".visitLayout")
          .previousElementSibling.querySelector("h2").textContent,
      ],
      ["Visit note", note],
      ["Prescription", prescription],
      ["Attachment", file.name],
      ["Lab tests", tests],
    ]
      .filter(([, v]) => v)
      .map(
        ([k, v]) => "<b>" + k + '</b><p class="previewText">' + esc(v) + "</p>",
      )
      .join("");
    modal(
      "Finish consultation?",
      body +
        "<p>This saves the note and selected orders together, then closes your access to this patient’s records.</p>",
      async () => {
        try {
          await clinicalOrder(
            { file },
            { id, action: "completed", note, prescription, tests },
            "visits/completed",
            "visit",
          );
        } catch (e) {
          if (e.status === 403) close();
          else throw e;
        }
      },
      "Save & finish",
    );
  };
}

function downloadText(name, type, content) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 6000);
}
function calendar(v) {
  const stamp = (t) =>
    new Date(t).toISOString().replace(/[-:]/g, "").replace(".000", "");
  const t = Date.parse(v.starts);
  downloadText(
    "appointment.ics",
    "text/calendar",
    [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Swastha//Care//EN",
      "BEGIN:VEVENT",
      "UID:" + v.id + "@swastha",
      "DTSTAMP:" + stamp(Math.floor(Date.now() / 1000) * 1000),
      "DTSTART:" + stamp(t),
      "DTEND:" + stamp(t + 1800000),
      "SUMMARY:Appointment",
      "BEGIN:VALARM",
      "TRIGGER:-PT30M",
      "ACTION:DISPLAY",
      "DESCRIPTION:Appointment",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n"),
  );
}
function exportFinance(rows) {
  const cell = (x) =>
    '"' +
    String(x)
      .replace(/^[\s]*[=+@-]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  downloadText(
    "collections.csv",
    "text/csv",
    "Provider,Receipts,Gross INR,Commission INR,Net INR\r\n" +
      rows
        .map((x) =>
          [
            x.name,
            x.receipts,
            x.gross,
            x.commission / 100,
            (x.gross - x.commission / 100).toFixed(2),
          ]
            .map(cell)
            .join(","),
        )
        .join("\r\n"),
  );
}
const filterBox =
  '<input id="filterList" type="search" placeholder="Search this list" aria-label="Search this list">';
async function communications(page, section) {
  if (page === "saved") {
    const items = await api("saved");
    return (
      heading("Saved care", "Keep your regular providers close.") +
      link("find", "Find care", "primary") +
      filterBox +
      '<div id="filtered">' +
      (items
        .map((x) =>
          panel(
            x.name,
            [x.address, x.city].filter(Boolean).join(", "),
            link("place/" + x.id, "View and book", "primary") +
              directions(x) +
              btn("Remove", () => change("saved", { id: x.id, save: false })),
            roles[x.kind][0],
          ),
        )
        .join("") ||
        panel(
          "No saved providers",
          "Open a provider and select Save provider.",
        )) +
      "</div>"
    );
  }
  if (page === "ratings") {
    const x = await api("ratings");
    return (
      heading(
        "Patient feedback",
        "Only completed visits count. Each visit contributes one rating.",
      ) +
      panel(
        x.average ? x.average + " / 5" : "Waiting for three ratings",
        x.total + " responses · Individual ratings are hidden.",
      )
    );
  }
  if (page === "inbox") {
    const { alerts, prefs, enabled } = await api("inbox");
    const update = (action, id) => change("inbox", { action, id });
    const list = alerts.filter((x) =>
      section === "archive"
        ? x.archived
        : !x.archived && (section !== "unread" || !x.seen),
    );
    return (
      heading(
        "Notifications",
        alerts.filter((x) => !x.seen && !x.archived).length +
          " unread · Latest 200 updates",
      ) +
      '<div class="row">' +
      link("inbox", "Latest", "secondary") +
      link("inbox/unread", "Unread", "secondary") +
      link("inbox/archive", "Archive", "secondary") +
      btn("Mark all read", () => update("readAll")) +
      btn("Preferences", () =>
        modal(
          "Notifications",
          '<label><input type="checkbox" name="remind" ' +
            (prefs.remind ? "checked" : "") +
            '> 24-hour appointment reminders</label><label><input type="checkbox" name="email" ' +
            (enabled ? (prefs.email ? "checked" : "") : "disabled") +
            "> Email alerts</label><p>" +
            (enabled
              ? "Only a generic notice goes to your verified address."
              : "Email delivery is unavailable for this account.") +
            "</p>",
          (b) =>
            change("inbox", {
              action: "settings",
              email: !!b.email,
              remind: !!b.remind,
            }),
          "Save",
        ),
      ) +
      "</div>" +
      filterBox +
      '<div id="filtered">' +
      (list
        .map((x) =>
          panel(
            x.title,
            date(x.created),
            btn(
              "Open",
              async () => {
                await api("inbox", { action: "read", id: x.id });
                focusVisit = x.page.startsWith("visits") ? x.reference : "";
                go(x.page);
              },
              "primary",
            ) +
              (x.archived
                ? ""
                : btn(x.seen ? "Mark unread" : "Mark read", () =>
                    update(x.seen ? "unread" : "read", x.id),
                  )) +
              btn(x.archived ? "Restore" : "Archive", () =>
                update(x.archived ? "restore" : "archive", x.id),
              ),
            (x.seen ? "" : "● ") + x.category,
          ),
        )
        .join("") || panel("You're all caught up")) +
      "</div>"
    );
  }
  if (page === "messages") {
    if (!section) {
      const list = await api("threads");
      return (
        heading(
          "Messages",
          me.kind === "patient"
            ? "Talk to your assigned doctor during a confirmed visit. For account or booking help, contact support."
            : "Only patients assigned to you appear here. Chat closes when their appointment ends.",
        ) +
        link("support", "Customer support", "secondary") +
        filterBox +
        '<div id="filtered">' +
        (list
          .map((x) =>
            panel(
              x.partner,
              [
                me.kind === "patient" ? "Assigned doctor" : x.patient_code,
                x.facility,
                date(x.starts),
              ].join(" · "),
              link("messages/" + x.id, "Open conversation", "primary"),
              x.unread ? x.unread + " new" : "Confirmed",
            ),
          )
          .join("") ||
          panel(
            "No active conversations",
            "A confirmed visit opens a conversation with your care partner.",
            link("visits", "Appointments", "secondary"),
          )) +
        "</div>"
      );
    }
    const data = await api("thread", { id: section });
    return (
      heading(
        (me.kind === "patient" ? "Doctor · " : "Patient · ") + data.partner,
        "Closes when the visit ends or by " +
          date(data.expires) +
          ". For emergencies call 112.",
      ) +
      link("messages", "← Conversations", "secondary") +
      '<section class="conversation" id="chat" data-id="' +
      esc(section) +
      '" data-end="' +
      Date.parse(data.expires) +
      '">' +
      filterBox +
      '<div id="filtered" aria-live="polite">' +
      bubbles(data) +
      '</div><div class="row">' +
      ["I have arrived", "Please confirm", "Thank you"]
        .map((x) =>
          btn(x, () => {
            $("#compose").value = x;
            $("#compose").focus();
          }),
        )
        .join("") +
      '</div><form id="sendMsg"><textarea id="compose" name="body" required maxlength="1200" placeholder="Write a message" aria-label="Message"></textarea>' +
      err +
      '<button class="action">Send ↗</button></form></section>'
    );
  }
  if (page === "assistant")
    return (
      heading(
        "Care assistant",
        "Ask about Swastha features in English or Hinglish. Avoid sharing symptoms or personal details.",
      ) +
      '<section class="conversation"><div id="answers" aria-live="polite"></div><div class="row">' +
      ["My updates", "Appointments", "Messages", "Help"]
        .map((q) =>
          btn(q, () => {
            $("#askText").value = q;
            $("#askForm").requestSubmit();
          }),
        )
        .join("") +
      '</div><form id="askForm"><input id="askText" required name="query" maxlength="120" placeholder="What can I help you find?">' +
      err +
      '<button class="action">Ask ↗</button></form>' +
      btn("Clear chat", () => $("#answers").replaceChildren()) +
      "</section>"
    );
}
const bubbles = (d) =>
  d.messages
    .map(
      (m) =>
        '<article class="' +
        (m.mine ? "mine" : "theirs") +
        '">' +
        esc(m.body) +
        "<small>" +
        esc(date(m.created)) +
        (m.mine ? (m.opened ? " · Read" : " · Sent") : "") +
        "</small></article>",
    )
    .join("") || "<p>Start a conversation</p>";
function bindCommunications() {
  const search = $("#filterList"),
    list = $("#filtered");
  if (search)
    search.oninput = () => {
      for (const x of list.children)
        x.hidden = !x.textContent
          .toLowerCase()
          .includes(search.value.trim().toLowerCase());
    };
  const chat = $("#chat");
  if (chat) {
    const id = chat.dataset.id;
    let turn = 0;
    const close = () => {
      if (chat.isConnected)
        chat.replaceWith(
          document.createTextNode(
            "Conversation closed. Return to Messages to check active visits.",
          ),
        );
    };
    const expiry = () => {
      if (!chat.isConnected) return;
      const ms = Number(chat.dataset.end) - Date.now();
      if (ms <= 0) close();
      else setTimeout(expiry, Math.min(ms, 60000));
    };
    async function refresh(body) {
      const seq = ++turn;
      const data = await api("thread", { id, body });
      if (seq !== turn || !chat.isConnected) return;
      const down = list.scrollHeight - list.scrollTop - list.clientHeight < 50;
      list.innerHTML = bubbles(data);
      search.oninput();
      if (down || body) list.scrollTop = list.scrollHeight;
    }
    async function poll() {
      if (!chat.isConnected) return;
      try {
        if (!document.hidden && !saving) await refresh();
      } catch {
        return close();
      }
      setTimeout(poll, 12000);
    }
    $("#sendMsg").onsubmit = (e) =>
      submitForm(e, async (b) => {
        await refresh(b.body);
        if (chat.isConnected) $("#compose").value = "";
      });
    list.scrollTop = list.scrollHeight;
    expiry();
    setTimeout(poll, 12000);
  }
  const form = $("#askForm");
  if (form)
    form.onsubmit = (e) =>
      submitForm(e, async ({ query }) => {
        const links = await api("guide", { query });
        let reply = links[0]?.answer || "Choose a shortcut below.";
        if (links[0]?.page === "inbox")
          reply =
            (await api("inbox")).alerts.filter((a) => !a.archived && !a.seen)
              .length + " unread updates in your recent inbox.";
        if (links[0]?.page === "visits") {
          const next = (await api("visits"))
            .filter(
              (x) =>
                x.status === "confirmed" &&
                x.attendance !== "Seen" &&
                Date.parse(x.starts) + 1800000 > Date.now(),
            )
            .sort((a, b) => Date.parse(a.starts) - Date.parse(b.starts))[0];
          reply = next
            ? "Next confirmed visit · " + date(next.starts)
            : "No upcoming confirmed visits. Check requests for pending dates.";
        }
        if (links[0]?.page === "messages")
          reply = (await api("threads")).length + " active conversations.";
        if (!links.length) {
          reply =
            "I can help with navigation. For medical questions contact a clinician.";
          links.push({ page: "support", label: "Customer support" });
        }
        if (!form.isConnected) return;
        const out = $("#answers");
        out.insertAdjacentHTML(
          "beforeend",
          '<article class="mine">' +
            esc(query) +
            '</article><article class="theirs">' +
            esc(reply) +
            '<div class="row">' +
            links.map((x) => link(x.page, esc(x.label), "secondary")).join("") +
            "</div></article>",
        );
        out.scrollTop = out.scrollHeight;
        form.reset();
      });
}

async function workspace(page, section) {
  if (page === "settings") return settings();
  if (page === "support") return supportPage(section);
  if (
    me.parent &&
    me.kind === "doctor" &&
    ["listing", "practice", "affiliations"].includes(page)
  )
    return panel(
      "Managed by your organisation",
      "Your address, department and fees are set by your hospital or clinic.",
      link("profile", "View assignment", "primary"),
    );
  if (
    ["inbox", "assistant"].includes(page) ||
    (page === "messages" && ["patient", "doctor"].includes(me.kind)) ||
    (page === "saved" && me.kind === "patient") ||
    (page === "ratings" && (orgAdmin() || (me.kind === "doctor" && !me.parent)))
  )
    return communications(page, section);
  const k = me.kind,
    doctor = k === "doctor",
    patient = k === "patient";
  if (patient && ["find", "book", "place"].includes(page))
    return finder(page, section);
  if (page === "overview" && ["hospital", "head", "reception"].includes(k))
    return overview();
  if (page === "staff" && orgAdmin()) return staffPage();
  if (page === "finance" && financial()) return finance();
  if (page === "dashboard")
    return (
      dashboard() + (["hospital", "head"].includes(k) ? await overview() : "")
    );
  if (page === "listing" && canList()) return listingEditor();
  if (doctor && page === "records") return workspace("visits", "confirmed");
  if ((page === "records" && patient) || (page === "consult" && doctor)) {
    let data;
    try {
      data = await api(
        doctor ? "records?visit=" + encodeURIComponent(section) : "records",
      );
    } catch (e) {
      if (doctor && e.status === 403)
        return panel(
          "Chart closed",
          "Open a current confirmed appointment.",
          link("visits", "Appointments", "primary"),
        );
      throw e;
    }
    const { visits, requests, documents, chart } = data;
    const upload = () =>
      modal(
        "Add a medical record",
        "<p>Upload a report or a clear photo. Photos are saved as PDFs. Your assigned doctor can view your history during a confirmed appointment.</p>" +
          input("title", "Document name", "text", 'maxlength="100"') +
          input(
            "file",
            "PDF, JPG, PNG or WebP · up to 4 MB",
            "file",
            'accept="application/pdf,image/jpeg,image/png,image/webp"',
          ),
        async (b) => {
          if (b.file.size > 4194304) throw Error("Choose a file up to 4 MB.");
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
        "Save record",
      );
    const rows = [];
    function add(x, type, title, details, status, time) {
      const group =
        type === "order"
          ? x.kind
          : type === "file"
            ? title.startsWith("Prescription · ")
              ? "pharmacy"
              : title.startsWith("Lab report · ")
                ? "lab"
                : "file"
            : type;
      const owner = x.patient + " · " + x.patient_code;
      rows.push({
        time: new Date(time),
        html:
          '<article class="docLine" data-group="' +
          group +
          '" data-record="' +
          esc([owner, title, details, status].join(" ")) +
          '"><div><small>' +
          esc(date(time) + " · " + status) +
          "</small><h4>" +
          esc(title) +
          "</h4><p>" +
          esc(details) +
          '</p></div><div class="row">' +
          (type === "file"
            ? ""
            : '<a class="secondary" target="_blank" rel="noopener" href="/api/records/' +
              type +
              "/" +
              esc(x.id) +
              (doctor ? "?visit=" + esc(section) + "&amp;view=1" : "?view=1") +
              '">View PDF ↗</a>') +
          '<a class="secondary" download href="/api/records/' +
          type +
          "/" +
          esc(x.id) +
          (doctor ? "?visit=" + esc(section) : "") +
          '">Download PDF ↓</a></div></article>',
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
        q.kind === "lab"
          ? "Lab request & results"
          : "Prescription instructions",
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
        "Document",
        f.created,
      );
    }
    const history =
      (patient
        ? heading(
            "My records",
            "Reports, photos and consultation documents. From confirmation until the visit ends, your assigned doctor can see all records, including earlier uploads.",
          )
        : "") +
      (patient
        ? '<div class="recordID"><div>Patient ID<strong>' +
          esc(me.patient_code) +
          "</strong>" +
          esc(me.name) +
          '</div><div class="row">' +
          btn("Add PDF or photo", upload, "primary") +
          link("visits", "Appointments", "secondary") +
          "</div></div>"
        : "") +
      (rows.length
        ? '<div class="documentFilters"><label>Category<select id="recordType"><option value="">All records</option><option value="visit">Visits</option><option value="pharmacy">Prescriptions</option><option value="lab">Lab tests</option><option value="file">Uploads</option>' +
          (patient ? '<option value="receipt">Receipts</option>' : "") +
          '</select></label><label>Search documents<input type="search" id="filterRecords" placeholder="' +
          (patient
            ? "Document, doctor or facility"
            : "Patient ID, name or document") +
          '"></label></div><p id="recordCount" aria-live="polite">' +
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
              : "No previous reports or uploaded files.",
            patient ? link("find", "Find care", "primary") : "",
          ));
    return doctor ? consultation(chart, history, rows.length) : history;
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
      link("settings", "← Settings", "secondary") +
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
      item("Phone", info.phone) +
      item("Blood group · self-reported", info.blood) +
      item("Specialty", me.specialty) +
      item("Department", info.department) +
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
      '<form class="card" id="editProfile"><h3>Contact details</h3><p>Your contact details stay private. During a confirmed visit, the assigned doctor can see a patient’s date of birth and self-reported blood group.</p><div class="formgrid">' +
      edit("preferred", "Preferred name") +
      edit("phone", "Phone number", "tel") +
      edit("city", "City") +
      (patient
        ? '<label>Blood group · self-reported<select name="blood">' +
          ["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]
            .map(
              (x) =>
                '<option value="' +
                x +
                '" ' +
                (info.blood === x ? "selected" : "") +
                ">" +
                (x || "Unknown") +
                "</option>",
            )
            .join("") +
          "</select></label>" +
          edit(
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
  if (page === "review" && (k === "admin" || orgAdmin())) {
    const list = await api("review");
    return (
      heading(
        orgAdmin() ? "Staff review" : "Registration review",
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
  if (page === "visits" && (patient || doctor || deskRole())) {
    const [confirmed, requests] = await Promise.all([
      api("visits"),
      patient || deskRole() ? api("requests") : [],
    ]);
    const list = [
      ...requests.map((v) => ({
        ...v,
        status: v.state === "pending" ? "requested" : v.state,
      })),
      ...confirmed,
    ];
    return (
      heading(
        "Appointments",
        "Requests, confirmed times and consultation notes · Local device time",
      ) +
      '<div class="row">' +
      (patient
        ? link("book", "Book appointment", "primary")
        : k === "coordinator"
          ? ""
          : k === "reception"
            ? link("overview", "Bed availability", "primary")
            : doctor && me.parent
              ? link("messages", "Patient messages", "secondary")
              : link("settings", "Settings", "secondary")) +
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
      (doctor
        ? '<label>Find patient<input id="patientSearch" type="search" placeholder="Patient name or unique ID"></label><p id="patientCount" aria-live="polite"></p>'
        : "") +
      '<div id="visitRows">' +
      (list
        .filter((v) => !section || section === "all" || v.status === section)
        .sort((a, b) => {
          if (focusVisit && a.id !== b.id) {
            if (a.id === focusVisit) return -1;
            if (b.id === focusVisit) return 1;
          }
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
          if (v.state) return requestPanel(v);
          let buttons = "";
          const id = v.id;
          if (
            deskRole() &&
            v.ownPractice &&
            ["completed", "confirmed"].includes(v.status) &&
            v.attendance !== "Seen" &&
            new Date(+new Date(v.starts) + 19800000)
              .toISOString()
              .slice(0, 10) <= todayIST()
          ) {
            const status = v.attendance ? "Seen" : "Checked in";
            buttons += btn(
              status === "Seen" ? "Mark seen & complete" : "Check in",
              () =>
                confirmAction(
                  status === "Seen" ? "Complete visit?" : "Check in?",
                  v.patient +
                    (status === "Seen"
                      ? " · This closes the chart and chat immediately. Ensure the doctor has finished documentation."
                      : ""),
                  () => change("arrival", { id, status }),
                ),
            );
          }
          const act = (s, a, d) =>
            btn(s, () =>
              confirmAction(s + "?", d || date(v.starts), () =>
                change("visit", { id, action: a }),
              ),
            );
          if (patient && ["requested", "confirmed"].includes(v.status))
            buttons += act("Cancel visit", "cancelled");
          if (deskRole() && v.ownPractice && v.status === "requested")
            buttons +=
              act("Confirm visit", "confirmed") + act("Decline", "declined");
          if (
            patient &&
            v.status === "confirmed" &&
            v.attendance !== "Seen" &&
            Date.parse(v.starts) + 1800000 > Date.now()
          ) {
            buttons +=
              btn("Add to calendar", () => calendar(v)) +
              link("messages/" + id, "Message doctor", "secondary");
          }
          if (patient && v.status === "completed")
            buttons += btn(
              v.rating ? "Rated " + v.rating + "/5 · Edit" : "Rate visit",
              () =>
                modal(
                  "Your experience",
                  '<label>Overall rating<select name="rating">' +
                    [5, 4, 3, 2, 1]
                      .map(
                        (n) =>
                          "<option " +
                          (v.rating === n ? "selected" : "") +
                          ' value="' +
                          n +
                          '">' +
                          n +
                          " / 5</option>",
                      )
                      .join("") +
                    "</select></label>",
                  (b) => change("feedback", { id, rating: Number(b.rating) }),
                  "Save rating",
                ),
            );
          if (doctor && v.can_open)
            return (
              link(
                "consult/" + id,
                "<div><small>" +
                  esc(v.patient_code) +
                  "</small><h3>" +
                  esc(v.patient) +
                  "</h3><p>" +
                  esc(date(v.starts) + " · " + v.facility) +
                  "</p></div><strong>Open patient ↗</strong>",
                "patientLine",
              ) + link("messages/" + id, "Message patient", "secondary")
            );
          if (v.status === "completed") {
            if (patient && v.has_note)
              buttons += btn("Read note", async () => {
                const data = await api("visit", { id, action: "read" });
                dialog.innerHTML =
                  "<h3>Consultation note</h3><p>" +
                  esc(data.note) +
                  '</p><button class="secondary" data-close>Close</button>';
                dialog.showModal();
              });
            if (
              !v.paid &&
              v.online &&
              (patient ||
                (v.ownPractice &&
                  k !== "coordinator" &&
                  k !== "reception" &&
                  v.checkout))
            )
              buttons += btn(v.checkout ? "Check payment" : "Pay online", () =>
                checkout(id),
              );
            if (k !== "coordinator" && v.ownPractice && !v.paid && !v.checkout)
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
              (doctor && v.status === "confirmed" && !v.can_open
                ? "\nChart closed"
                : ""),
            buttons + (patient ? directions(v) : ""),
            [v.status, v.attendance].filter(Boolean).join(" · "),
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
            : ["coordinator", "reception"].includes(k)
              ? ""
              : doctor && me.parent
                ? ""
                : link("settings", "Settings", "secondary"),
        )) +
      "</div>"
    );
  }
  if (page === "practice" && clinic()) {
    const [members, d, rev] = await Promise.all([
      api("team"),
      api("directory"),
      me.parent && doctor ? null : api("revenue"),
    ]);
    const own = d.facilities.find((f) => f.id === me.facility);
    return (
      heading("Practice", me.name) +
      link("settings", "Settings", "secondary") +
      panel(
        "₹" + rev.collected + " collected",
        rev.receipts + " offline receipts · Your own practice",
        k === "hospital" ? link("overview", "View beds", "secondary") : "",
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
                  btn(
                    m.consultation == null
                      ? "Set consultation fee"
                      : "Change fee · ₹" + m.consultation,
                    () =>
                      modal(
                        "Consultation fee",
                        input(
                          "fee",
                          "Fee in ₹",
                          "number",
                          'min="0" max="1000000"',
                        ),
                        (b) =>
                          change("manage", {
                            action: "price",
                            doctor: m.doctor,
                            id: m.id,
                            fee: +b.fee,
                          }),
                      ),
                  ) +
                  (k === "hospital"
                    ? ""
                    : btn("Publish a slot", () =>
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
                      ))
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
          "Verified doctors can apply from Settings → Join a practice.",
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
                    '<label>Share your name, instructions and any attached prescription with<select name="provider">' +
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
                      "</select></label>" +
                      (q.kind === "pharmacy" && q.attachment
                        ? '<label>Home delivery · optional<textarea name="delivery" maxlength="360" placeholder="Full address, PIN and contact number"></textarea></label><small>Leave blank for pickup. The selected pharmacy must confirm delivery and charges.</small>'
                        : ""),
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
                '<label>Result or fulfillment note<textarea required name="result" maxlength="4000"></textarea></label>' +
                  (k === "lab" ? attachmentInput : ""),
                (b) =>
                  clinicalOrder(b, {
                    id,
                    action: "complete",
                    result: b.result,
                  }),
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
          if (
            q.attachment &&
            (patient || doctor || (k === "pharmacy" && q.state !== "declined"))
          )
            a +=
              '<a class="secondary" download href="/api/records/file/' +
              esc(q.attachment) +
              (doctor ? "?visit=" + esc(q.visit) : "") +
              '">' +
              (q.kind === "lab" ? "Lab report" : "Prescription") +
              " PDF ↓</a>";
          if (patient && q.kind === "pharmacy" && !q.attachment)
            a +=
              "<small>Ask your doctor for an attached prescription to request home delivery.</small>";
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
              q.delivery ? "Delivery requested · " + q.delivery : "",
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
    "Support tickets are stored for review by Swastha administrators. Avoid medical or identity documents in support chats. Use sample information during testing. Appointment messages are stored on the server. Only the assigned doctor and patient can read them during the active visit. Notifications, delivery preferences, saved providers and ratings are stored. Opting in to email shares your address with Amazon SES for generic updates. Calendar exports remain on your device and do not update after cancellation. Location sorting runs on your device. A selected pharmacy can see the attached prescription and optional delivery details when you send a request. Swastha stores optional private profile details including self-reported blood group, uploaded PDFs, account details, visit requests, access logs, clinical text and activity logs. Practice photos, addresses, map pins and public contact details appear in the directory. Nearby sorting uses your location on this device. Directions open Google Maps with the destination. From confirmation your assigned doctor can view your medical history, including older uploads, until completion, cancellation, a Seen update or the end of the 30-minute slot, whichever comes first. A chosen lab or pharmacy receives your name and the relevant order. The service finder processes short navigation requests on our server. Avoid entering health data. Hospital administrators manage staff accounts. Hospital heads see operational and collection totals. A configured payment gateway receives the amount and a transaction reference. Downloaded files and records already sent to a provider are outside the appointment access window. Contact the operator for access, correction and deletion requests. Retention periods and the grievance contact must be confirmed before clinical use.",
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
  clearTimeout(chartTimer);
  clearTimeout(statusTimer);
  const v = ++epoch;
  if (dialog.open) dialog.close();
  actions = [];
  let [page, kind] = location.hash.slice(1).split("/");
  page = page || "home";
  if (mobilePatient && page === "join") page = "home";
  if (me && ["home", "services", "join"].includes(page)) page = "dashboard";
  if (!me) {
    nearby = null;
    careQuery = "";
  }
  header(page);
  if (me) updateBell();
  else alertUser = null;
  const home = ["home", "join", "services"].includes(page);
  $("#home").hidden = !home;
  work.hidden = home;
  if (!keep) window.scrollTo({ top: 0, behavior: "instant" });
  if (home) {
    import("./scene.js");
    import("./journey.js");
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

    if (
      mobilePatient &&
      (["admin", "staff-join", "owner-setup"].includes(page) ||
        (page === "register" && kind && kind !== "patient"))
    ) {
      work.innerHTML = panel(
        "Desktop sign-in required",
        "Open Swastha on a computer to access a provider, staff or administrator account.",
        link("login", "Patient sign in", "primary"),
      );
      return;
    }
    if (mobilePatient && page === "register") kind = "patient";
    if (page === "staff-join") return activation();
    if (page === "owner-setup") return ownerSetup();
    if (["login", "register", "admin"].includes(page)) {
      if (me) return go("account");
      return auth(page === "register", kind, page === "admin");
    }
    if (!me) {
      next = [
        "consult",
        "book",
        "find",
        "orders",
        "visits",
        "records",
        "emergency",
      ].includes(page)
        ? page === "consult" && kind
          ? "consult/" + kind
          : page
        : "";
      return go("login");
    }
    if (page === "affiliations" && me.kind === "doctor" && !me.parent)
      return await search(kind, v);
    const html = await workspace(page, kind);
    if (v !== epoch) return;
    work.innerHTML =
      html +
      (me.kind === "patient" && ["book", "find", "place"].includes(page)
        ? '<details class="ask"><summary>✦ AI booking help</summary><form id="guide"><strong>Care guide</strong><p>Choose a provider, select a doctor and request a date. Your provider confirms the time.</p><div id="suggestions" class="row" aria-live="polite">' +
          link("find", "Find care", "secondary") +
          link("visits", "My visits", "secondary") +
          '</div><label>Service questions only<input required maxlength="160" name="query" placeholder="How do I book a clinic?"></label>' +
          err +
          '<button class="action">Ask guide ↗</button></form></details>'
        : "");
    if (page === "practice" && kind === "team")
      $("#clinicalTeam")?.scrollIntoView();
    if ($("#consult")) bindChart($("#consult"));
    if ($("#patientSearch"))
      $("#patientSearch").oninput = (e) => {
        let n = 0;
        for (const r of $("#visitRows").children) {
          r.hidden = !r.textContent
            .toLowerCase()
            .includes(e.target.value.trim().toLowerCase());
          if (!r.hidden) n++;
        }
        $("#patientCount").textContent = n + " matching visits";
      };
    bindCommunications();
    if ($("#guide")) bindGuide();
    if ($("#careSearch")) {
      $("#careSearch").oninput = sortCare;
      sortCare();
    }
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
      filter.oninput = $("#recordType").onchange = () => {
        let shown = 0;
        for (const row of work.querySelectorAll("[data-record]")) {
          row.hidden =
            (!!$("#recordType").value &&
              row.dataset.group !== $("#recordType").value) ||
            !row.dataset.record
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
