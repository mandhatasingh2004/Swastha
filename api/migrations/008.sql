BEGIN;
ALTER TABLE identity.accounts DROP CONSTRAINT IF EXISTS accounts_kind_check;
ALTER TABLE identity.accounts ADD CONSTRAINT accounts_kind_check CHECK(kind IN ('patient','doctor','hospital','clinic','admin','lab','pharmacy','head','reception','nurse','coordinator','accounts'));
CREATE TABLE IF NOT EXISTS identity.staff(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 facility uuid NOT NULL REFERENCES directory.facilities,
 email text NOT NULL, kind text NOT NULL CHECK(kind IN ('doctor','head','lab','pharmacy')),
 department text, digest text UNIQUE, expires timestamptz DEFAULT now()+interval '48 hours',
 account uuid UNIQUE REFERENCES identity.accounts, revoked boolean NOT NULL DEFAULT false,
 created timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS staff_facility ON identity.staff(facility);
ALTER TABLE scheduling.receipts ADD COLUMN IF NOT EXISTS commission_paise bigint NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS method text NOT NULL DEFAULT 'offline';
ALTER TABLE clinical.requests ADD COLUMN IF NOT EXISTS amount integer CHECK(amount between 0 and 1000000), ADD COLUMN IF NOT EXISTS paid_at timestamptz, ADD COLUMN IF NOT EXISTS commission_paise bigint NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS scheduling.checkout(visit uuid PRIMARY KEY REFERENCES scheduling.visits, link_id text UNIQUE NOT NULL, url text NOT NULL, amount bigint NOT NULL, state text NOT NULL, created timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS order_provider ON clinical.requests(provider,state);
CREATE INDEX IF NOT EXISTS order_visit ON clinical.requests(visit);
CREATE INDEX IF NOT EXISTS appointment_doctor ON scheduling.slots(doctor,starts);
ALTER TABLE clinical.files ADD COLUMN IF NOT EXISTS backend text NOT NULL DEFAULT 'core';
ALTER TABLE clinical.files ALTER COLUMN content DROP NOT NULL;
CREATE INDEX IF NOT EXISTS queued_files ON clinical.files(created) WHERE backend='queued';
COMMIT;
