# Swastha delivery notes

## AWS

The application template requires existing infrastructure. It starts with zero tasks. Fargate, load balancers, logging, egress, database instances, mail and secret storage may cost money. Review eligibility and projected costs before provisioning. A budget alert cannot cap spending.

1. Select a region and an account approved for the intended data. Configure billing alerts and restore-tested encrypted PostgreSQL backups. Use private subnets with egress for ECR, secrets, CloudWatch and SES. Allow port 3000 only from the HTTPS load balancer. Attach a dedicated IP target group with health path `/api/ready` to that listener. Use a valid certificate and a DNS name you control.
2. Build the root Dockerfile for linux/amd64 and push to private ECR. Supply the image digest. Use two separate Secrets Manager values containing PostgreSQL URLs for the application and document databases. Require TLS with server certificate and hostname validation. For RDS, include the matching AWS CA bundle in the deployment image and configure Node trust before connecting. Avoid disabling TLS checks. The execution role needs ECR pull, log write and read access only to these secrets and associated decrypt keys. The application role only needs ses:SendEmail on its verified sender identity when mail is enabled.
3. Validate the template and inspect a CloudFormation change set. Start with isolated test databases and one task. Keep FromEmail empty until domain verification, sandbox restrictions, complaint handling and recipient consent are checked. Alerts use generic text. Test email delivery and retries with authorized test addresses. Review all additional environment integrations, including payment settings, before cutover.
4. Before moving data, verify backup restoration of both databases and compare record counts and document checksums. Freeze writes for the final coordinated copy, stop duplicate workers, invalidate old sessions, and test tenant isolation, bookings and document retrieval. Require ready=true and documents=separate. Switch traffic only after checks. Rebuild mobile clients using --dart-define=API_URL=https://your-host and verify origin handling. Keep the original deployment for rollback. Reconcile any post-cutover writes before reverting.
5. Review privacy, clinical use, retention, incident response and app store requirements before using real patient information. Test accounts are opt-in on a fresh hosted database. Do not set SEED_SANDBOX on a clinical deployment. Existing accounts are preserved.

## Features in this revision

| Area | Capabilities |
| --- | --- |
| Staff | Appointment coordinator, read-only accounts, organization-scoped approval for both |
| Alerts | Personal inbox, unread count, unread filter, text search, mark all read, mark unread, archive and restore, preferences |
| Event delivery | Appointment changes, doctor check-in alerts, visit note alerts, lab and medicine progress, receipts, deduplicated 24-hour reminders, opt-in SES delivery with retries |
| Conversations | Active visit threads, unread counters, read receipts, quick replies, message search, background refresh while visible, automatic access cutoff |
| Patient tools | Save providers, search favorites, reopen bookings, calendar export with reminder, rate and update completed visit ratings |
| Providers | Aggregate ratings after three responses, collection CSV with commission and net amounts |
| Assistant | Local intent matching, English and Hindi shortcuts, next confirmed visit, unread summary, active conversation count, clear chat |

The web portal has the full workflows. Android uses the native portal for visits, inbox and sending messages. Some details including conversation history and record pages open in the external browser and may require a separate sign-in. The assistant only navigates services. It does not make clinical decisions.
