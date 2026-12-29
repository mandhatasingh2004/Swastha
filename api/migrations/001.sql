BEGIN;
create schema identity;
create schema directory;
create schema scheduling;
create schema clinical;
create table identity.accounts(
 id uuid primary key default gen_random_uuid(), email text unique not null,
 name text not null, password_hash text not null,
 kind text not null check(kind in ('patient','doctor','hospital','clinic','admin')),
 registration text, verified boolean not null default false,
 specialty text, created timestamptz default now());
create unique index unique_doctor on identity.accounts(lower(registration)) where kind='doctor' and verified;
create table identity.sessions(
 digest text primary key, account uuid references identity.accounts not null, expires timestamptz not null);
create table identity.events(actor uuid references identity.accounts, action text not null, subject uuid, at timestamptz default now());
create table directory.facilities(
 id uuid primary key default gen_random_uuid(), owner_id uuid references identity.accounts unique not null,
 name text not null, city text not null, address text not null,
 beds int check(beds>=0), updated timestamptz default now());
create table directory.memberships(
 facility uuid references directory.facilities, doctor uuid references identity.accounts,
 active boolean not null default false, primary key(facility,doctor));
create table scheduling.slots(
 id uuid primary key default gen_random_uuid(), facility uuid not null, doctor uuid not null, starts timestamptz not null,
 fee int not null check(fee>=0), foreign key(facility,doctor) references directory.memberships,
 check(mod(extract(epoch from starts),1800)=0), unique(doctor,starts), unique(id,starts));
create table scheduling.visits(
 id uuid primary key default gen_random_uuid(),patient uuid references identity.accounts not null,
 slot uuid not null, starts timestamptz not null,foreign key(slot,starts) references scheduling.slots(id,starts),
 status text not null default 'requested' check(status in ('requested','confirmed','cancelled','declined','completed')),
 consent boolean not null default false, created timestamptz default now());
create unique index one_visit on scheduling.visits(slot) where status not in ('declined','cancelled');
create unique index patient_busy on scheduling.visits(patient,starts) where status not in ('declined','cancelled');
create table clinical.notes(visit uuid primary key references scheduling.visits, note text not null, created timestamptz default now());
COMMIT;
