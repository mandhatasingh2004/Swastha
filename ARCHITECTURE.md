# Swastha 0.1 | Implemented architecture

Flutter Web and mobile share client/lib. NestJS serves web assets and same-origin /api endpoints. One PostgreSQL instance has four schemas. The API acts as the authorization boundary. The browser uses an HttpOnly SameSite cookie. Native builds use a bearer token held in memory. Session digests expire after eight hours. Passwords use randomized salts and scrypt.

```mermaid
erDiagram
  ACCOUNTS ||--o{ SESSIONS : authenticates
  ACCOUNTS ||--o{ EVENTS : performs
  ACCOUNTS ||--o| FACILITIES : owns
  ACCOUNTS ||--o{ MEMBERSHIPS : practices
  FACILITIES ||--o{ MEMBERSHIPS : accepts
  MEMBERSHIPS ||--o{ SLOTS : publishes
  SLOTS ||--o{ VISITS : requests
  ACCOUNTS ||--o{ VISITS : attends
  VISITS ||--o| NOTES : finalizes
```

The database enforces one slot per doctor and time regardless of facility. Every time is aligned to a UTC half hour. Partial unique indexes prevent multiple active reservations per slot and per patient/time. Decline or cancellation frees the slot. Booking starts as requested. The practice owner can confirm or decline. A patient can cancel before completion. Confirmation enables per-visit consent. The assigned doctor can finalize one note when the appointment starts and consent is active. Note reads and consent changes lock the same visit and write an audit event in the transaction.

| Scope | Endpoints relative to /api | Allowed actions |
|---|---|---|
| Public | GET directory, POST register/login | Approved practices and available slots, signup except admin |
| Account | GET me, POST logout | Own identity, revoke current session |
| Reviewer | GET review, POST verify | View pending profiles and approve after external checks |
| Doctor | GET team, POST manage | Apply to verified facilities, publish for own independent practice |
| Facility owner | GET team, POST manage | Approve own applicants, publish for active members, hospital bed counts |
| Patient | POST book, GET visits, POST visit | Request, view own appointments, cancel, share, revoke and read own note |
| Practice | GET visits, POST visit | View scheduling details and confirm or decline for own facility |
| Assigned doctor | GET visits, POST visit | View own appointments, finalize and read consented notes |

No financial dashboard or revenue endpoint is exposed. Displayed fees are consultation prices. The reviewer cannot read notes. No implicit staff access to clinical records. Current screens are Discover, Find care, account dialog, Visits, Practice and Review.

## Risks and boundaries
Public signup does not prove identity. Prevent provider impersonation with document checks before approval. A malicious privileged operator or database leak remains a risk. Restrict operator access and add independent audit storage, tenant database policies and secure backups. A lost session can be used until logout or expiry. Add MFA and remote revocation. Concurrent reservations are protected by indexes but abandoned bookings currently require manual cancellation or decline. Do not use this build for treatment or emergency dispatch.
