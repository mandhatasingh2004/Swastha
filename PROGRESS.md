# Release checks

See ARCHITECTURE.md for permissions, data flow and operational limitations. Use the root web portal for current features. Run npm test and node verify-hosted.mjs in api/. Automated tests use isolated PostgreSQL and synthetic fixtures. They do not contact a live merchant.

Outstanding before real use:
- Independent provider registry checks, verified email delivery, account recovery, legal review, grievance contact and retention enforcement.
- Clinician signatures, certified lab imports, pharmacy inventory and regulated dispensing workflows.
- Real merchant onboarding, gateway reconciliation and refunds, commission settlement, and accounting review.
- Native device testing and signed iOS/Android builds. Flutter source has partial coverage. The checked-in older Flutter Web build does not reflect current source.
- Failover, load testing, monitoring, backup recovery exercises, access review and file scanning.
