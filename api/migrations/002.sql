BEGIN;
ALTER TABLE identity.accounts DROP CONSTRAINT IF EXISTS accounts_kind_check;
ALTER TABLE identity.accounts ADD CONSTRAINT accounts_kind_check CHECK (kind IN ('patient','doctor','hospital','clinic','admin','lab','pharmacy'));
CREATE TABLE IF NOT EXISTS clinical.requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), visit uuid NOT NULL REFERENCES scheduling.visits,
 kind text NOT NULL CHECK(kind IN ('lab','pharmacy')), details text NOT NULL,
 provider uuid REFERENCES directory.facilities,
 state text NOT NULL DEFAULT 'issued' CHECK(state IN ('issued','requested','accepted','complete','declined')),
 result text, scheduled timestamptz, created timestamptz DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS lab_booking ON clinical.requests(provider,scheduled) WHERE kind='lab' AND state='accepted';
CREATE TABLE IF NOT EXISTS scheduling.receipts(visit uuid PRIMARY KEY REFERENCES scheduling.visits, recorded_by uuid NOT NULL REFERENCES identity.accounts, recorded timestamptz DEFAULT now());
COMMIT;
