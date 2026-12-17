-- Vendors and part-vendor pack economics (#1103, Parts 6, 13, Sites 10).
-- A vendor is either shared across the organisation (site_id IS NULL) or local to one site.
-- A part_vendor link is scoped to one site so prices stay in that site's currency and
-- each site can choose its own preferred vendor, pack size, last price and usual lead time.

CREATE TABLE vendor (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  -- NULL = shared across the organisation; non-null = local to that site (Sites 10).
  site_id uuid REFERENCES site (id),
  name text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 200),
  contact_name text CHECK (
    contact_name IS NULL
    OR (contact_name = btrim(contact_name) AND length(contact_name) BETWEEN 1 AND 200)
  ),
  contact_email text CHECK (
    contact_email IS NULL
    OR (contact_email = btrim(contact_email) AND length(contact_email) BETWEEN 1 AND 254)
  ),
  contact_phone text CHECK (
    contact_phone IS NULL
    OR (contact_phone = btrim(contact_phone) AND length(contact_phone) BETWEEN 1 AND 60)
  ),
  website text CHECK (
    website IS NULL
    OR (website = btrim(website) AND length(website) BETWEEN 1 AND 500)
  ),
  notes text CHECK (
    notes IS NULL
    OR (notes = btrim(notes) AND length(notes) BETWEEN 1 AND 2000)
  ),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);

CREATE INDEX vendor_org_sync_idx ON vendor (organisation_id, sync_seq);
CREATE INDEX vendor_site_sync_idx ON vendor (site_id, sync_seq) WHERE site_id IS NOT NULL;
CREATE UNIQUE INDEX vendor_shared_name_idx
  ON vendor (organisation_id, lower(name))
  WHERE site_id IS NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX vendor_local_name_idx
  ON vendor (site_id, lower(name))
  WHERE site_id IS NOT NULL AND deleted_at IS NULL;

CREATE FUNCTION hum_vendor_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  site_org uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.organisation_id IS DISTINCT FROM OLD.organisation_id
       OR NEW.site_id IS DISTINCT FROM OLD.site_id THEN
      RAISE EXCEPTION 'vendor_scope_fixed';
    END IF;
  END IF;

  IF NEW.site_id IS NOT NULL THEN
    SELECT s.organisation_id INTO site_org
      FROM site s
      WHERE s.id = NEW.site_id AND s.deleted_at IS NULL;
    IF NOT FOUND OR site_org IS DISTINCT FROM NEW.organisation_id THEN
      RAISE EXCEPTION 'vendor_site_other_organisation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_vendor_rules BEFORE INSERT OR UPDATE ON vendor
  FOR EACH ROW EXECUTE FUNCTION hum_vendor_rules();
SELECT hum_attach_record_table('vendor');

CREATE TABLE part_vendor (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  part_id uuid NOT NULL REFERENCES part (id),
  vendor_id uuid NOT NULL REFERENCES vendor (id),
  vendor_part_number text CHECK (
    vendor_part_number IS NULL
    OR (vendor_part_number = btrim(vendor_part_number) AND length(vendor_part_number) BETWEEN 1 AND 120)
  ),
  is_preferred boolean NOT NULL DEFAULT false,
  -- Number of stock units in one vendor pack (e.g. 12 for a box of 12).
  pack_size integer NOT NULL DEFAULT 1 CHECK (pack_size >= 1),
  pack_unit text CHECK (
    pack_unit IS NULL
    OR (pack_unit = btrim(pack_unit) AND length(pack_unit) BETWEEN 1 AND 60)
  ),
  -- When true, orders must be whole packs (Parts rule 6).
  whole_pack_only boolean NOT NULL DEFAULT false,
  -- Last price per vendor pack, in the site's currency.
  last_price numeric(12, 2) CHECK (last_price IS NULL OR last_price >= 0),
  -- Usual lead time in calendar days (Parts rule 13).
  lead_time_days integer CHECK (
    lead_time_days IS NULL
    OR (lead_time_days >= 0 AND lead_time_days <= 3650)
  ),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);

CREATE INDEX part_vendor_site_sync_idx ON part_vendor (site_id, sync_seq);
CREATE INDEX part_vendor_part_site_idx ON part_vendor (part_id, site_id);
CREATE INDEX part_vendor_vendor_site_idx ON part_vendor (vendor_id, site_id);
CREATE UNIQUE INDEX part_vendor_unique_active_idx
  ON part_vendor (site_id, part_id, vendor_id)
  WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX part_vendor_preferred_idx
  ON part_vendor (site_id, part_id)
  WHERE is_preferred AND deleted_at IS NULL;

CREATE FUNCTION hum_part_vendor_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  site_org uuid;
  p part%ROWTYPE;
  v vendor%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id IS DISTINCT FROM OLD.site_id
                           OR NEW.part_id IS DISTINCT FROM OLD.part_id
                           OR NEW.vendor_id IS DISTINCT FROM OLD.vendor_id) THEN
    RAISE EXCEPTION 'part_vendor_scope_fixed';
  END IF;

  SELECT s.organisation_id INTO site_org
    FROM site s
    WHERE s.id = NEW.site_id AND s.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'site_missing';
  END IF;

  SELECT * INTO p FROM part WHERE id = NEW.part_id FOR SHARE;
  IF NOT FOUND OR (TG_OP = 'INSERT' AND p.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'part_missing';
  END IF;
  IF p.organisation_id IS DISTINCT FROM site_org THEN
    RAISE EXCEPTION 'part_other_organisation';
  END IF;
  IF p.site_id IS NOT NULL AND p.site_id IS DISTINCT FROM NEW.site_id THEN
    RAISE EXCEPTION 'part_other_site';
  END IF;

  SELECT * INTO v FROM vendor WHERE id = NEW.vendor_id FOR SHARE;
  IF NOT FOUND OR (TG_OP = 'INSERT' AND v.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'vendor_missing';
  END IF;
  IF v.organisation_id IS DISTINCT FROM site_org THEN
    RAISE EXCEPTION 'vendor_other_organisation';
  END IF;
  IF v.site_id IS NOT NULL AND v.site_id IS DISTINCT FROM NEW.site_id THEN
    RAISE EXCEPTION 'vendor_other_site';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_part_vendor_rules BEFORE INSERT OR UPDATE ON part_vendor
  FOR EACH ROW EXECUTE FUNCTION hum_part_vendor_rules();
SELECT hum_attach_record_table('part_vendor');
