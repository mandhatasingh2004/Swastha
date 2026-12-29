BEGIN;
ALTER TABLE identity.accounts ADD COLUMN patient_code text UNIQUE, ADD COLUMN sandbox boolean NOT NULL DEFAULT false, ADD COLUMN approved_at timestamptz, ADD COLUMN totp text, ADD COLUMN last_step bigint, ADD COLUMN disabled boolean NOT NULL DEFAULT false;
UPDATE identity.accounts SET patient_code='SW-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)) WHERE kind='patient';
CREATE FUNCTION identity.assign_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind='patient' THEN NEW.patient_code='SW-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER number_patient BEFORE INSERT ON identity.accounts FOR EACH ROW EXECUTE FUNCTION identity.assign_number();
UPDATE identity.accounts SET approved_at=created WHERE verified AND kind<>'patient';
DELETE FROM identity.sessions WHERE account IN (SELECT id FROM identity.accounts WHERE kind='admin');
CREATE TABLE clinical.files(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), patient uuid NOT NULL REFERENCES identity.accounts, visit uuid REFERENCES scheduling.visits, title text NOT NULL, content bytea NOT NULL CHECK(octet_length(content)<=4194304), created timestamptz NOT NULL DEFAULT now());
CREATE INDEX file_owner ON clinical.files(patient,created DESC);
CREATE INDEX visit_owner ON scheduling.visits(patient,created DESC);
COMMIT;
