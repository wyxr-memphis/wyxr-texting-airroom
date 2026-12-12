-- 008: Listener contacts get a last name, and the DJ roster name wins.
--
-- When a listener contact's number is on the DJ roster and the roster has
-- both a first and a last name, the contact carries that same name. The
-- roster is the source of truth: it replaces whatever name the contact had.
-- Two triggers keep it that way on every write path (SMS webhook, web
-- sign-up, CSV import, the contact name editor, DJ add/edit, texted name).
--
-- Never creates a contact: a DJ who has never texted the listener line
-- does not join the listener list.
--
-- Safe to run more than once. Also appended to schema.sql, which
-- render-migrate.sh re-runs.

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS last_name VARCHAR(100);
-- Roster names can be up to 100 characters each. Only when needed: once the
-- trigger below watches first_name, Postgres refuses to change its type.
DO $$
BEGIN
  IF (SELECT character_maximum_length FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'contacts' AND column_name = 'first_name') < 100 THEN
    ALTER TABLE contacts ALTER COLUMN first_name TYPE VARCHAR(100);
  END IF;
END
$$;

-- Before a contact is written: if its number is a DJ with both names, use them.
CREATE OR REPLACE FUNCTION contacts_take_dj_name() RETURNS trigger AS $$
DECLARE
  dj RECORD;
BEGIN
  SELECT first_name, last_name INTO dj
  FROM dj_roster
  WHERE phone_number = NEW.phone_number
    AND btrim(COALESCE(first_name, '')) <> ''
    AND btrim(COALESCE(last_name, '')) <> ''
  LIMIT 1;
  IF FOUND THEN
    NEW.first_name := dj.first_name;
    NEW.last_name := dj.last_name;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS contacts_take_dj_name ON contacts;
CREATE TRIGGER contacts_take_dj_name
  BEFORE INSERT OR UPDATE OF phone_number, first_name, last_name ON contacts
  FOR EACH ROW EXECUTE FUNCTION contacts_take_dj_name();

-- After a DJ's name or number is saved: copy the name to a matching contact.
CREATE OR REPLACE FUNCTION dj_roster_push_name_to_contact() RETURNS trigger AS $$
BEGIN
  IF btrim(COALESCE(NEW.first_name, '')) <> '' AND btrim(COALESCE(NEW.last_name, '')) <> '' THEN
    UPDATE contacts
    SET first_name = NEW.first_name, last_name = NEW.last_name
    WHERE phone_number = NEW.phone_number
      AND (first_name IS DISTINCT FROM NEW.first_name OR last_name IS DISTINCT FROM NEW.last_name);
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS dj_roster_push_name_to_contact ON dj_roster;
CREATE TRIGGER dj_roster_push_name_to_contact
  AFTER INSERT OR UPDATE OF phone_number, first_name, last_name ON dj_roster
  FOR EACH ROW EXECUTE FUNCTION dj_roster_push_name_to_contact();

-- Backfill contacts that already match a named DJ.
UPDATE contacts c
SET first_name = d.first_name, last_name = d.last_name
FROM dj_roster d
WHERE d.phone_number = c.phone_number
  AND btrim(COALESCE(d.first_name, '')) <> ''
  AND btrim(COALESCE(d.last_name, '')) <> ''
  AND (c.first_name IS DISTINCT FROM d.first_name OR c.last_name IS DISTINCT FROM d.last_name);
