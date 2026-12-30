BEGIN;
ALTER TABLE identity.staff DROP CONSTRAINT IF EXISTS staff_kind_check;
ALTER TABLE identity.staff ADD CONSTRAINT staff_kind_check CHECK(kind IN ('doctor','head','lab','pharmacy','reception','nurse','coordinator','accounts'));
ALTER TABLE identity.profiles ADD COLUMN IF NOT EXISTS blood text;
ALTER TABLE directory.facilities ADD COLUMN IF NOT EXISTS wards jsonb;
ALTER TABLE directory.memberships ADD COLUMN IF NOT EXISTS consultation integer CHECK(consultation BETWEEN 0 AND 1000000);
ALTER TABLE clinical.requests ADD COLUMN IF NOT EXISTS delivery text;
ALTER TABLE scheduling.visits ADD COLUMN IF NOT EXISTS attendance text;
CREATE TABLE IF NOT EXISTS scheduling.requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),patient uuid NOT NULL REFERENCES identity.accounts,
 facility uuid NOT NULL REFERENCES directory.facilities,doctor uuid NOT NULL REFERENCES identity.accounts,
 day date NOT NULL,fee integer NOT NULL,created timestamptz NOT NULL DEFAULT now(),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','assigned','declined','cancelled')),
 visit uuid UNIQUE REFERENCES scheduling.visits);
CREATE UNIQUE INDEX IF NOT EXISTS pending_day ON scheduling.requests(patient,doctor,day) WHERE state='pending';
CREATE INDEX IF NOT EXISTS frontdesk ON scheduling.requests(facility,state,day,created);
CREATE INDEX IF NOT EXISTS my_requests ON scheduling.requests(patient,created);
ALTER TABLE clinical.requests ADD COLUMN IF NOT EXISTS attachment uuid REFERENCES clinical.files;
COMMIT;
