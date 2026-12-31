# Swastha | Care directory and visits
Development release. Use only fictional information. Separate test accounts and providers are seeded once and expire after seven days.

## Local run
Use Node 24 and npm on Linux x64 as a non-root user. Other platforms are untested. On Windows use WSL2 with the folder inside the Linux filesystem. The archive includes a Flutter Web build. Run from the extracted Swastha folder.

```sh
cd api
npm ci
npm test
npm run local
```

Open **http://127.0.0.1:3000** using this exact origin. The first run initializes PostgreSQL on loopback port 56447. Its database and password live in api/.local and api/.local.password. Keep both private. Stop with Ctrl+C. Tests use a different temporary cluster on 56448. If npm blocks the embedded-postgres install script on Linux x64, run the package's symlink setup in its own folder with `(cd node_modules/@embedded-postgres/linux-x64 && node scripts/hydrate-symlinks.js)`.

While the server runs, create a private reviewer in a second terminal, using a new, unused email. Save its randomly generated password privately. This command runs on the server, never via public registration.

```sh
cd api
npm run reviewer -- reviewer@example.invalid
```

## Walkthrough
1. Register a hospital and a doctor separately with fictional registration numbers, locations and passwords of at least 12 characters. Doctor registration creates a public practice address after approval. Each public email has one account type. Sign out between accounts or use separate browser profiles.
2. Reviewer → Review. Check registration separately and approve the two listings. Approval is manual. No external registry is contacted.
3. Doctor → Home → Join a hospital or clinic → Apply to join the hospital. Hospital → Practice → Approve membership. Refresh after switching between sessions.
4. Hospital → Practice → set a consultation fee for each active doctor. Invite Reception in Staff. The receptionist activates the invitation at /#staff-join and completes independent review. Reception updates General, ICU, Paediatric and Private capacity and availability under Beds.
5. Patient → Find care → Hospitals, Clinics or Doctors → a provider → department if applicable → doctor → preferred date. Reception, the clinic owner or the independent doctor assigns the time in Appointments. The patient can cancel a pending request.
6. Doctor → Appointments → Confirmed → Open patient. Search by name or patient ID. Review history, write the note and prescription and select tests. Review and finish writes the note, optional signed attachment and orders in one transaction. The patient can open the resulting documents in My records.
7. Emergency opens a confirmation for the phone dialler. It does not request transport.

## Swastha Care for patients

The Flutter app uses patient registration only. Sign-in resolves the server identity before opening the home screen. A non-patient session returned by an older server is revoked. Care search includes approximate location sorting on device. Patients request dates and the assigned practice chooses the time. Record export uses the system file picker. Exported files are outside the application and must be stored safely. Conversations and bookmarks require the communication endpoints from migration 010. Payment links and maps launch in an external app.

Android v2 uses in.swastha.patient, a separate installation from the original multi-role test build. The test signing configuration is for evaluation only. Use a controlled upload key and configure store signing for production. Do not include signing material in source control.

## Rebuild the client
Flutter 3.50.4 with Dart 3.14.4 was used. From client/ run

```sh
flutter pub get
flutter analyze
flutter test
flutter build apk --release --target-platform android-arm64 --dart-define=API_URL=https://your-host.example
```

Mobile builds require the platform toolchain. Point the app at a reachable HTTPS API origin without a trailing slash or /api suffix using `flutter run --dart-define=API_URL=https://your-host.example`. No signing or store provisioning is included. iOS needs macOS/Xcode. Browser requests use same-origin cookies. Mobile sessions reside in memory until restart or logout.

## External PostgreSQL
Apply api/migrations/001.sql through 003.sql and then 005.sql through 010.sql in order to an empty database once with a migration owner. Supply DATABASE_URL and WEB_ORIGIN to the API and run npm run build followed by npm start in api/. Default binding is loopback on port 3000. Use TLS. LOCAL_HTTP=1 is for the local runner only. Use separate runtime database privileges and restrict administrative access before deployment. Review PROGRESS.md before any pilot.

## Hosted evaluation build
The root Dockerfile serves the responsive portal and the NestJS API on one origin. The historical Flutter web bundle is excluded from the server. On Railway attach a dedicated empty PostgreSQL database using DATABASE_URL, generate an HTTPS domain and set WEB_ORIGIN to its origin without a trailing slash if RAILWAY_PUBLIC_DOMAIN is unavailable. Keep LOCAL_HTTP unset. Startup initializes the schema once under an advisory lock. GET /api/ready checks database connectivity. Do not connect the local database. Use only synthetic test data. No hosted deployment is implied by this configuration.

## Web portal update
The root portal includes a scroll-driven perspective sequence, a role-scoped directory and orders. The legacy /flutter.html route redirects to the portal. Local and hosted startup apply database migrations. Use synthetic data until the clinical and operational controls are independently validated.

## Account review and patient files

Patients can use the portal or the Swastha Care app. Professionals and administrators use the desktop portal. Independent registrations stay blocked until a platform reviewer checks identity and email ownership independently and verifies the relevant professional or facility registration. Registration review does not send an SMS or email. Previously active patients keep access.

In a private, interactive Railway SSH session for the web service, run `cd /app/api` and `node admin.mjs owner@example.com` with an unused email you control. Enter the displayed setup key into an authenticator, then enter its current code. Save the one-time password output in a password manager. Do not record the terminal. Sign in at /#admin with the password and a fresh authenticator code. Older admin sessions are revoked. Protect database access and backups because authenticator seeds are stored in the identity table. There is no self-service recovery.

Hosted and local startup seed a separate set of test accounts once via 004.sql. They expire after seven days. Use only test data. Test accounts share the database with other accounts and are filtered by the API. A test reviewer only reviews test applications. For clinical use remove test seeding, implement validated identity checks, harden storage and file scanning, and complete privacy and security review. PDF exports are unsigned copies. Uploads stay private unless attached to a shared visit.

## Private web profile
Open /#profile after login. Contact preferences are separate from registered identity and public practice listings. Patients can optionally save a birthday and emergency contact for personal reference. No automated messages are sent. Use sample data for shared test accounts. Migration 005.sql creates the owner-scoped profile table.

## First owner activation
Open /#owner-setup in a signed-out browser. A private deployment invitation is required. Deployment owners may provision one row in identity.owner_setup with the SHA-256 hex digest of a fresh 32-byte random base64url invitation, intended lowercase email and short expiry. Never store the invitation in source, logs, URLs or command history. The migration creates an empty table by default. The web flow will not promote an existing account or run if any non-test admin exists. Complete setup privately and wait for the next authenticator code before signing in. Revoke an unused invitation by clearing the setup row.

## Provider directory and role navigation
The signed-in Home menu groups tools by role. A verified provider can edit their own Listing under Profile. Uploaded photos are decoded, rotated, resized and stored as WebP without the original metadata. Only use practice images or headshots you have permission to share. Photos and contact details are separate from private profiles and records. Changes to directory fields are provider-supplied and appear immediately without a second review.

Teams appear on hospital and clinic cards even when no appointment is open. Doctors use Home → Join a practice. A practice owner acts on pending memberships and assigns departments from Practice. Map pins are optional. Nearby sorting runs in the browser for the loaded results. Directions open an external map using the provider coordinates or address. The original Flutter client does not contain these web changes. For manual databases, apply 006.sql and 007.sql after 005.sql.

## Appointment workflow
Use /#login for account access. Hospital administrators manage the directory, team and fees and see aggregate activity and revenue. Reception works within the inviting facility and records attendance and offline payments. Nurses have a private profile only. Reception and nurses have no clinical record or finance dashboard access. Only the assigned doctor can finish a visit after check-in or the scheduled start. From confirmation, the doctor can access the patient's full history, including existing uploads, until completion, cancellation, Seen or the end of the 30-minute slot. Every chart request and download rechecks the visit. Downloaded copies cannot be recalled. Patients can add PDFs and JPG, PNG or WebP images. Images are rotated, stripped of metadata and stored as PDF pages.

The booking API accepts a facility, doctor and preferred day in India within 90 days. It snapshots the consultation fee, falling back to the fee from the latest published slot for older practices. Pending requests are sorted by day and arrival. The scheduler ranks available half-hours using published times, then recent visit frequency per doctor within the facility. The fallback window is 09:00–18:00 IST. Staff must verify working hours. Suggestions do not reserve a slot. PostgreSQL constraints enforce uniqueness for both the doctor and patient when staff confirm.

The guide matches service intents locally on the API. Directory follow-ups run in the browser. It never submits a booking. Prescriptions and lab PDFs are optional clinician attachments to a completed visit. Home delivery requests require an attached prescription. The pharmacy must verify it and arrange fulfilment separately. PDF parsing checks structure, not signatures or safety. No courier, clinical validation, external alerts or automated diagnosis is included.


## Hospital staff and collections
Use Hospital or Clinic → Staff → Invite staff. Share the code privately with the intended staff member, who opens /#staff-join while signed out. The inviting hospital or clinic administrator reviews the application at /#review. The platform reviewer handles non-staff registrations only. An invited doctor belongs to the organization. A lab or pharmacy gets a separate listing under the hospital. A hospital head sees read-only totals under Finance.

PLATFORM_COMMISSION_BPS defaults to zero. Set a rate only once the commercial agreement is in place. RAZORPAY_MERCHANTS_JSON is a server-only JSON object keyed by facility UUID, with an id and secret entry per merchant. Configure secrets in deployment settings only. Never commit them or share them in chat. Without merchant configuration only offline receipt recording is available. Use gateway test credentials for supervised integration testing before accepting actual payments. See ARCHITECTURE.md for required operational checks.
