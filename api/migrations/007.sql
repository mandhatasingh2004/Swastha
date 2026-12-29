ALTER TABLE directory.facilities
 ADD COLUMN IF NOT EXISTS photo bytea,
 ADD COLUMN IF NOT EXISTS about text,
 ADD COLUMN IF NOT EXISTS departments text,
 ADD COLUMN IF NOT EXISTS hours text,
 ADD COLUMN IF NOT EXISTS contact text,
 ADD COLUMN IF NOT EXISTS lat double precision,
 ADD COLUMN IF NOT EXISTS lng double precision;
ALTER TABLE directory.memberships ADD COLUMN IF NOT EXISTS department text;
