BEGIN;
CREATE SCHEMA IF NOT EXISTS connect;
CREATE TABLE IF NOT EXISTS connect.prefs(account uuid PRIMARY KEY REFERENCES identity.accounts,email boolean NOT NULL DEFAULT false,remind boolean NOT NULL DEFAULT true);
CREATE TABLE IF NOT EXISTS connect.alerts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account uuid NOT NULL REFERENCES identity.accounts,category text NOT NULL,title text NOT NULL,page text NOT NULL,created timestamptz NOT NULL DEFAULT now(),seen boolean DEFAULT false,archived boolean DEFAULT false,mail text NOT NULL DEFAULT 'off',due timestamptz DEFAULT now(),attempts integer NOT NULL DEFAULT 0,reference uuid);
CREATE INDEX IF NOT EXISTS alerts_user ON connect.alerts(account,created DESC);
CREATE INDEX IF NOT EXISTS due_mail ON connect.alerts(due) WHERE mail='queued';
CREATE UNIQUE INDEX IF NOT EXISTS one_reminder ON connect.alerts(account,reference) WHERE category='Reminder';
CREATE TABLE IF NOT EXISTS connect.messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),visit uuid NOT NULL REFERENCES scheduling.visits,sender uuid NOT NULL REFERENCES identity.accounts,recipient uuid NOT NULL REFERENCES identity.accounts,body text NOT NULL,created timestamptz DEFAULT now(),opened timestamptz);
CREATE INDEX IF NOT EXISTS message_thread ON connect.messages(visit,created);
CREATE TABLE IF NOT EXISTS connect.saved(account uuid REFERENCES identity.accounts,facility uuid REFERENCES directory.facilities,primary key(account,facility));
CREATE TABLE IF NOT EXISTS connect.feedback(visit uuid PRIMARY KEY REFERENCES scheduling.visits,rating integer NOT NULL CHECK(rating BETWEEN 1 AND 5));
CREATE OR REPLACE FUNCTION connect.alert(who uuid,kind text,label text,destination text,ref uuid DEFAULT null) RETURNS void LANGUAGE sql AS $$
insert into connect.alerts(account,category,title,page,reference,mail)
select a.id,$2,$3,$4,$5,case when p.email and not a.sandbox then 'queued' else 'off' end
from identity.accounts a left join connect.prefs p on p.account=a.id
where a.id=who and not a.disabled and a.verified on conflict do nothing
$$;
CREATE OR REPLACE FUNCTION connect.changes() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE who uuid; doc uuid;
BEGIN
IF TG_TABLE_SCHEMA='scheduling' AND TG_TABLE_NAME='visits' THEN
select doctor into doc from scheduling.slots where id=new.slot;
IF TG_OP='INSERT' OR old.status is distinct from new.status THEN
perform connect.alert(new.patient,'Appointment','Appointment '||new.status||' · '||to_char(new.starts at time zone 'Asia/Kolkata','DD Mon, HH24:MI')||' IST','visits/'||new.status,new.id);
IF new.status<>'requested' THEN
perform connect.alert(doc,'Appointment','Appointment '||new.status||' · '||to_char(new.starts at time zone 'Asia/Kolkata','DD Mon, HH24:MI')||' IST','visits/'||new.status,new.id);
END IF;
IF new.status='cancelled' THEN
perform connect.alert(t.account,'Appointment','Confirmed time cancelled','visits/cancelled',new.id) from identity.staff t join scheduling.slots s on s.facility=t.facility where s.id=new.slot and not t.revoked and t.kind in ('reception','coordinator');
END IF;
IF new.status='completed' AND exists(select 1 from clinical.notes where visit=new.id) THEN perform connect.alert(new.patient,'Records','Your visit note is available','records'); END IF;
ELSIF new.attendance='Checked in' THEN perform connect.alert(doc,'Appointment','Patient checked in · '||to_char(new.starts at time zone 'Asia/Kolkata','HH24:MI')||' IST','visits/confirmed',new.id); END IF;
ELSIF TG_TABLE_NAME='receipts' THEN
select patient into who from scheduling.visits where id=new.visit;
perform connect.alert(who,'Payments','Your receipt is ready','records');
ELSIF TG_TABLE_NAME='messages' THEN
perform connect.alert(new.recipient,'Messages','New appointment message','messages/'||new.visit,new.visit);
ELSIF TG_TABLE_SCHEMA='clinical' THEN
select patient into who from scheduling.visits where id=new.visit;
IF TG_OP='INSERT' OR old.state is distinct from new.state THEN
perform connect.alert(who,'Orders',(case when new.kind='lab' then 'Lab request ' else 'Medicine request ' end)||new.state,'orders/'||new.kind);
IF new.state='requested' THEN perform connect.alert((select owner_id from directory.facilities where id=new.provider),'Orders','New order to review','orders'); END IF;
ELSIF new.paid_at is not null THEN perform connect.alert(who,'Payments','Order payment recorded','orders'); END IF;
ELSE
IF new.state='pending' THEN
perform connect.alert(new.patient,'Appointment','Date request received','visits/requested');
perform connect.alert(a.id,'Appointment','Assign a time · '||to_char(new.day,'DD Mon YYYY'),'visits/requested',new.id) from directory.facilities f join identity.accounts a on a.id=f.owner_id where f.id=new.facility and a.kind in ('clinic','doctor');
perform connect.alert(t.account,'Appointment','Assign a time · '||to_char(new.day,'DD Mon YYYY'),'visits/requested',new.id) from identity.staff t where t.facility=new.facility and not t.revoked and t.kind in ('reception','coordinator');
ELSIF new.state='cancelled' THEN
perform connect.alert(t.account,'Appointment','Date request withdrawn','visits/cancelled',new.id) from identity.staff t where t.facility=new.facility and not t.revoked and t.kind in ('reception','coordinator');
ELSIF new.state='declined' THEN perform connect.alert(new.patient,'Appointment','Date request declined','visits/declined'); END IF;
END IF;
RETURN new;
END $$;
CREATE OR REPLACE TRIGGER alert_visit AFTER INSERT OR UPDATE OF status,attendance ON scheduling.visits FOR EACH ROW EXECUTE FUNCTION connect.changes();
CREATE OR REPLACE TRIGGER alert_date AFTER INSERT OR UPDATE OF state ON scheduling.requests FOR EACH ROW EXECUTE FUNCTION connect.changes();
CREATE OR REPLACE TRIGGER alert_order AFTER INSERT OR UPDATE OF state,paid_at ON clinical.requests FOR EACH ROW EXECUTE FUNCTION connect.changes();
CREATE OR REPLACE TRIGGER alert_receipt AFTER INSERT ON scheduling.receipts FOR EACH ROW EXECUTE FUNCTION connect.changes();
CREATE OR REPLACE TRIGGER alert_message AFTER INSERT ON connect.messages FOR EACH ROW EXECUTE FUNCTION connect.changes();
COMMIT;
