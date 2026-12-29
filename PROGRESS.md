# Readiness

Web update: lab and pharmacy registration, text orders and offline collections are available in the web portal. The remaining notes below describe the original Flutter client.
Implemented in this release: NestJS, Flutter client, PostgreSQL, email/password accounts, expiring sessions, manual provider approval, independent practices, doctor affiliation, city and specialty search, bed count, appointments, limited clinical notes and audit entries. No simulated payments or provider inventory. The empty directory is intentional.

Partial: identity has no email ownership check, OTP, password recovery or MFA. Manual review has no document upload, denial or suspension workflow. A doctor registration is unique only by normalized registration string. No cross-registry identity reconciliation. No multi-branch staffing. One fixed 30-minute grid, no leave calendar or removal of published times. No push updates. Search only covers the first 500 facilities and 1000 upcoming slots. No GPS. Notes have no correction workflow. Draft privacy and terms require professional review. Emergency is dialler-only.

Missing: signed prescriptions, lab, pharmacy, uploads, online payments, ledgers and payouts, AI, verified emergency dispatch, video, caregiver, localization, patient export and retention controls. No live hosting, Redis, object store, queues, failover, monitoring, backup restore drill, production security or load review. API role filtering is enforced in application queries. PostgreSQL row-level policies are not implemented. Throttling is process-local. Do not process real health information.

Next: add verified identity, recovery and MFA, branch-specific memberships and staff lifecycle, purpose-scoped consent history and independent access reviews before expanding clinical workflows.
