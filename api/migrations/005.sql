CREATE TABLE IF NOT EXISTS identity.profiles (
 account uuid PRIMARY KEY REFERENCES identity.accounts(id) ON DELETE CASCADE,
 preferred text, phone text, city text, birthday date,
 emergency_name text, emergency_phone text,
 updated timestamptz NOT NULL DEFAULT now()
);
