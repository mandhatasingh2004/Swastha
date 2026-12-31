# Swastha operating model

## Request path

The primary client is the responsive web portal. NestJS serves the portal and the API from the same origin. The Flutter app is for patients only. The portal supports all roles on desktop and patients on mobile. The old Flutter web bundle is no longer served. The API rejects provider and staff accounts on native and recognized mobile requests, including registration and staff activation. Browser client hints and user-agent detection can be spoofed. Account permissions, tenant scope and encounter status remain the security controls. Browser sessions use an HttpOnly cookie and native sessions use a bearer token in memory. The API looks up a digest, expiration, staff status and approved account on each request. Public registration creates a pending application. Review requires independent manual verification. Non-test platform administrators also need TOTP.

## Roles and boundaries

| Workflow | Authority |
| --- | --- |
| Patient | Requests a published time, controls visit sharing, chooses the destination of each doctor request, and accesses their own PDFs. |
| Hospital | Invites staff, accepts independent practitioners, sets fees and slots, assigns departments, confirms visits, updates beds and reviews collections. |
| Hospital doctor | Uses their own credentials, sees assigned visits and can finalize notes after start with consent. |
| Hospital lab | Schedules only routed laboratory requests and records results and receipts. |
| Hospital pharmacy | Processes routed medicine requests and records fulfilment and receipts. |
| Hospital head | Reads operational and financial summaries of the parent hospital and linked units. No clinical notes. |
| Independent lab | Manages its listing and assigned test requests and results. |
| Independent pharmacy | Manages its listing and assigned medicine requests and receipts. |
| Clinic | Invites doctors, manages schedules and fees, accepts applications and reviews collections. |
| Clinic doctor | Same patient consent checks as a hospital doctor. |
| Independent doctor | Owns a practice, can apply to other organizations, and manages their own fees, slots and consultations. |
| Platform administrator | Reviews applications and sees platform financial totals and provider details. No blanket access to clinical records. |

Staff invitations bind email, employer and role for 48 hours. Staff choose their password. Platform review is required before login. Revoking an invited account disables its access and ends sessions. Existing independent doctors use membership applications and keep their identity. Schedule handovers and outstanding orders before revoking staff. A hospital unit is a distinct fulfilment destination. Patients explicitly select it. Parent membership does not grant access to routed clinical instructions.

## Data and reliability

The core PostgreSQL database keeps separate identity, directory, scheduling and clinical schemas. Doctor time slots, active reservations, patient times and scheduled lab slots use database uniqueness rules. Booking and consent changes use transactions. Identity events record sensitive actions. This keeps the main business invariants in one transactional store.

Hosted startup uses FILES_DATABASE_URL if configured. Otherwise it attempts to create a second logical PostgreSQL database on the same cluster. The name derives from the core database name. Keep that name stable on restore or explicitly point FILES_DATABASE_URL to the restored document database. If automatic creation is unavailable the app keeps uploads in the core database. Existing core files remain there. A dedicated pool copies new queued PDFs in batches of five every 30 seconds. It verifies byte equality before clearing the core body. Metadata and authorization stay in core. A read of a moved file can return 503 during a document outage. The rest of the application can continue. Monitor queued file age and the readiness field documents. Archive and restore both databases together. A second logical database shares compute, storage and outage risks. It does not provide failover.

Before clinical launch, test peak concurrency, recovery and deletion, enable independent backups and replicas with tested failover, deploy a shared rate limiter, isolate database privileges and scan files. No production uptime or response time guarantee has been established.

## Financial boundaries

Appointment charges come from the selected slot. A completed visit can receive one payment receipt. Online checkout uses the facility's merchant account only. The server reads the gateway status and compares merchant context, payment link, reference, currency and amount. A browser redirect cannot mark a visit paid. Recheck the payment from Appointments. Pending links block offline double collection. Automated reconciliation, disputes, refunds, payout splitting, and automatic commission transfers are not implemented. An operator must reconcile gateway failures before retrying payments. Lab and pharmacy receipts record payments already received. Commission is calculated at recording time and stored in paise.

## Service finder and safety

A small TF-IDF nearest-example classifier ranks permitted navigation destinations. It sends no data to an external model, cannot act on records, and does not diagnose. A location share requires a user action. The emergency dialler does not arrange ambulance dispatch. Clinical documents are unsigned, and medicines require separate professional verification. Use synthetic data until identity, legal, payment and clinical safeguards have been independently reviewed.
