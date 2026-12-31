BEGIN;
-- Reconcile old attendance without sending historical alerts.
ALTER TABLE scheduling.visits DISABLE TRIGGER alert_visit;
UPDATE scheduling.visits SET status='completed' WHERE attendance='Seen' AND status='confirmed';
ALTER TABLE scheduling.visits ENABLE TRIGGER alert_visit;
CREATE TABLE IF NOT EXISTS connect.tickets(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES identity.accounts,
 subject text NOT NULL, state text NOT NULL DEFAULT 'Open', updated timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ticket_owner ON connect.tickets(owner_id,updated DESC);
CREATE TABLE IF NOT EXISTS connect.replies(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, ticket uuid NOT NULL REFERENCES connect.tickets,
 sender uuid NOT NULL REFERENCES identity.accounts, body text NOT NULL, created timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS replies_ticket ON connect.replies(ticket,id);
COMMIT;
