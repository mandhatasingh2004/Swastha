CREATE TABLE IF NOT EXISTS identity.owner_setup(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 digest text NOT NULL, expires timestamptz NOT NULL,
 email text, consumed timestamptz, seed text
);
