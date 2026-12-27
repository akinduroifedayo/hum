import {
  createRecord,
  type RecordFields,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  computePackOrderPreview,
  computeUnitPrice,
  dayIn,
  expectedArrivalDate,
  isIsoDate,
  normalizePrice,
  type PartVendorSummary,
  type VendorScope,
  type VendorSummary,
  type VendorsError,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { emitEvent } from "./events.ts";

/**
 * Vendors and part-vendor pack economics (#1103, Parts 6, 13, Sites 10).
 *
 * - A vendor is either shared across the organisation (`site_id IS NULL`) or local to one site.
 * - Part-vendor links are site-scoped so prices stay in the site's currency and each site
 *   can maintain its own preferred vendor, pack size, last price and usual lead time.
 * - Unit-equivalent cost and whole-pack order previews use exact BigInt arithmetic.
 */

export interface NewVendorInput {
  scope: VendorScope;
  name: string;
  contact_name?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  website?: string | null;
  notes?: string | null;
}

export interface UpdateVendorInput {
  name?: string;
  contact_name?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  website?: string | null;
  notes?: string | null;
}

export interface LinkPartVendorInput {
  vendor_id: string;
  vendor_part_number?: string | null;
  is_preferred?: boolean;
  pack_size?: number;
  pack_unit?: string | null;
  whole_pack_only?: boolean;
  last_price?: string | null;
  lead_time_days?: number | null;
}

export interface UpdatePartVendorInput {
  vendor_part_number?: string | null;
  is_preferred?: boolean;
  pack_size?: number;
  pack_unit?: string | null;
  whole_pack_only?: boolean;
  last_price?: string | null;
  lead_time_days?: number | null;
}

export interface ListPartVendorsOptions {
  order_date?: string;
  needed?: number;
  available?: number;
  maximum?: number;
}

export interface VendorsService {
  listVendors(
    personId: string,
    siteId: string,
    query?: string,
  ): Promise<{ vendors: readonly VendorSummary[] } | VendorsError>;
  detailVendor(
    personId: string,
    siteId: string,
    vendorId: string,
  ): Promise<{ vendor: VendorSummary } | VendorsError>;
  createVendor(
    personId: string,
    siteId: string,
    input: NewVendorInput,
  ): Promise<{ vendor: VendorSummary } | VendorsError>;
  updateVendor(
    personId: string,
    siteId: string,
    vendorId: string,
    input: UpdateVendorInput,
  ): Promise<{ vendor: VendorSummary } | VendorsError>;
  listPartVendors(
    personId: string,
    siteId: string,
    partId: string,
    options?: ListPartVendorsOptions,
  ): Promise<
    { order_date: string; vendors: readonly PartVendorSummary[] } | VendorsError
  >;
  linkPartVendor(
    personId: string,
    siteId: string,
    partId: string,
    input: LinkPartVendorInput,
  ): Promise<{ part_vendor: PartVendorSummary } | VendorsError>;
  updatePartVendor(
    personId: string,
    siteId: string,
    partId: string,
    linkId: string,
    input: UpdatePartVendorInput,
  ): Promise<{ part_vendor: PartVendorSummary } | VendorsError>;
  removePartVendor(
    personId: string,
    siteId: string,
    partId: string,
    linkId: string,
  ): Promise<{ removed: true } | VendorsError>;
}

interface SiteContext {
  organisation_id: string;
  currency: string;
  time_zone: string;
}

interface VendorRow {
  id: string;
  organisation_id: string;
  site_id: string | null;
  name: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  website: string | null;
  notes: string | null;
}

interface PartVendorRow {
  id: string;
  site_id: string;
  part_id: string;
  vendor_id: string;
  vendor_name: string;
  vendor_site_id: string | null;
  vendor_part_number: string | null;
  is_preferred: boolean;
  pack_size: number;
  pack_unit: string | null;
  whole_pack_only: boolean;
  last_price: string | null;
  lead_time_days: number | null;
}

async function visibleSiteContext(
  db: Pool | PoolClient,
  personId: string,
  siteId: string,
): Promise<SiteContext | null> {
  const res = await db.query<SiteContext>(
    `SELECT s.organisation_id::text, s.currency, s.time_zone
     FROM site s
     WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  return res.rows[0] ?? null;
}

function toVendorSummary(row: VendorRow): VendorSummary {
  return {
    id: row.id,
    scope: row.site_id === null ? "shared" : "local",
    site_id: row.site_id,
    name: row.name,
    contact_name: row.contact_name,
    contact_email: row.contact_email,
    contact_phone: row.contact_phone,
    website: row.website,
    notes: row.notes,
  };
}

function toPartVendorSummary(
  row: PartVendorRow,
  currency: string,
  orderDate: string,
  options?: ListPartVendorsOptions,
): PartVendorSummary {
  const { unit_price, unit_price_exact } = computeUnitPrice(
    row.last_price,
    row.pack_size,
  );
  const arrival = expectedArrivalDate(orderDate, row.lead_time_days);
  const summary: PartVendorSummary = {
    id: row.id,
    site_id: row.site_id,
    part_id: row.part_id,
    vendor_id: row.vendor_id,
    vendor_name: row.vendor_name,
    vendor_scope: row.vendor_site_id === null ? "shared" : "local",
    vendor_site_id: row.vendor_site_id,
    vendor_part_number: row.vendor_part_number,
    is_preferred: row.is_preferred,
    pack_size: row.pack_size,
    pack_unit: row.pack_unit,
    whole_pack_only: row.whole_pack_only,
    currency,
    last_price: row.last_price,
    unit_price,
    unit_price_exact,
    lead_time_days: row.lead_time_days,
    expected_arrival_date: arrival,
  };

  if (options?.needed !== undefined) {
    summary.order_preview = computePackOrderPreview({
      neededStockUnits: options.needed,
      packSize: row.pack_size,
      wholePackOnly: row.whole_pack_only,
      lastPrice: row.last_price,
      leadTimeDays: row.lead_time_days,
      orderDate,
      ...(options.available !== undefined
        ? { currentAvailable: options.available }
        : {}),
      ...(options.maximum !== undefined ? { maximum: options.maximum } : {}),
    });
  }

  return summary;
}

function pgCode(err: unknown): string | undefined {
  return typeof err === "object" && err !== null && "code" in err
    ? String((err as { code?: unknown }).code)
    : undefined;
}

const pgMessage = (err: unknown) => (err instanceof Error ? err.message : "");

function pgConstraint(err: unknown): string | undefined {
  return typeof err === "object" && err !== null && "constraint" in err
    ? String((err as { constraint?: unknown }).constraint)
    : undefined;
}

function cleanOptionalText(
  value: string | null | undefined,
  maxLen: number,
  field: string,
): { ok: true; value: string | null } | VendorsError {
  if (value === undefined || value === null) return { ok: true, value: null };
  const trimmed = value.trim();
  if (trimmed.length === 0) return { ok: true, value: null };
  if (trimmed.length > maxLen)
    return { error: "bad_request", field, problem: "too_long" };
  return { ok: true, value: trimmed };
}

function validateLinkFields(input: {
  vendor_part_number?: string | null;
  pack_size?: number;
  pack_unit?: string | null;
  last_price?: string | null;
  lead_time_days?: number | null;
}):
  | {
      ok: true;
      vendor_part_number?: string | null;
      pack_size?: number;
      pack_unit?: string | null;
      last_price?: string | null;
      lead_time_days?: number | null;
    }
  | VendorsError {
  const out: {
    ok: true;
    vendor_part_number?: string | null;
    pack_size?: number;
    pack_unit?: string | null;
    last_price?: string | null;
    lead_time_days?: number | null;
  } = { ok: true };

  if (input.vendor_part_number !== undefined) {
    const vpn = cleanOptionalText(
      input.vendor_part_number,
      120,
      "vendor_part_number",
    );
    if ("error" in vpn) return vpn;
    out.vendor_part_number = vpn.value;
  }

  if (input.pack_size !== undefined) {
    if (
      !Number.isInteger(input.pack_size) ||
      input.pack_size < 1 ||
      input.pack_size > 2147483647
    ) {
      return { error: "bad_request", field: "pack_size", problem: "invalid" };
    }
    out.pack_size = input.pack_size;
  }

  if (input.pack_unit !== undefined) {
    const pu = cleanOptionalText(input.pack_unit, 60, "pack_unit");
    if ("error" in pu) return pu;
    out.pack_unit = pu.value;
  }

  if (input.last_price !== undefined) {
    if (input.last_price === null) {
      out.last_price = null;
    } else {
      const normalized = normalizePrice(input.last_price);
      if (normalized === null) {
        return {
          error: "bad_request",
          field: "last_price",
          problem: "invalid",
        };
      }
      out.last_price = normalized;
    }
  }

  if (input.lead_time_days !== undefined) {
    if (input.lead_time_days === null) {
      out.lead_time_days = null;
    } else if (
      !Number.isInteger(input.lead_time_days) ||
      input.lead_time_days < 0 ||
      input.lead_time_days > 3650
    ) {
      return {
        error: "bad_request",
        field: "lead_time_days",
        problem: "invalid",
      };
    } else {
      out.lead_time_days = input.lead_time_days;
    }
  }

  return out;
}

async function loadPartVendorById(
  db: Pool | PoolClient,
  siteId: string,
  partId: string,
  linkId: string,
): Promise<PartVendorRow | null> {
  const res = await db.query<PartVendorRow>(
    `SELECT pv.id::text, pv.site_id::text, pv.part_id::text, pv.vendor_id::text,
            v.name AS vendor_name, v.site_id::text AS vendor_site_id,
            pv.vendor_part_number, pv.is_preferred, pv.pack_size, pv.pack_unit,
            pv.whole_pack_only, pv.last_price::text, pv.lead_time_days
     FROM part_vendor pv
     JOIN vendor v ON v.id = pv.vendor_id AND v.deleted_at IS NULL
     WHERE pv.id = $1::uuid AND pv.site_id = $2::uuid AND pv.part_id = $3::uuid
       AND pv.deleted_at IS NULL`,
    [linkId, siteId, partId],
  );
  return res.rows[0] ?? null;
}

async function lockPartVendors(db: PoolClient, siteId: string, partId: string) {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('part-vendors:' || $1 || ':' || $2, 0))",
    [siteId, partId],
  );
}

export function createVendorsService({
  pool,
  now = () => new Date(),
}: {
  pool: Pool;
  now?: () => Date;
}): VendorsService {
  return {
    async listVendors(personId, siteId, query) {
      const ctx = await visibleSiteContext(pool, personId, siteId);
      if (!ctx) return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };

      const q = query?.trim() ?? "";
      const params: unknown[] = [ctx.organisation_id, siteId];
      let filterSql = "";
      if (q.length > 0) {
        params.push(`%${q}%`);
        filterSql = `AND (v.name ILIKE $3 OR coalesce(v.contact_name, '') ILIKE $3 OR coalesce(v.contact_email, '') ILIKE $3)`;
      }

      const res = await pool.query<VendorRow>(
        `SELECT v.id::text, v.organisation_id::text, v.site_id::text, v.name,
                v.contact_name, v.contact_email, v.contact_phone, v.website, v.notes
         FROM vendor v
         WHERE v.organisation_id = $1::uuid
           AND (v.site_id IS NULL OR v.site_id = $2::uuid)
           AND v.deleted_at IS NULL
           ${filterSql}
         ORDER BY lower(v.name), v.id`,
        params,
      );
      return { vendors: res.rows.map(toVendorSummary) };
    },

    async detailVendor(personId, siteId, vendorId) {
      const ctx = await visibleSiteContext(pool, personId, siteId);
      if (!ctx) return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };

      const res = await pool.query<VendorRow>(
        `SELECT v.id::text, v.organisation_id::text, v.site_id::text, v.name,
                v.contact_name, v.contact_email, v.contact_phone, v.website, v.notes
         FROM vendor v
         WHERE v.id = $1::uuid
           AND v.organisation_id = $2::uuid
           AND (v.site_id IS NULL OR v.site_id = $3::uuid)
           AND v.deleted_at IS NULL`,
        [vendorId, ctx.organisation_id, siteId],
      );
      const row = res.rows[0];
      if (!row) return { error: "not_found" };
      return { vendor: toVendorSummary(row) };
    },

    async createVendor(personId, siteId, input) {
      const name = input.name.trim();
      if (name.length < 1 || name.length > 200)
        return { error: "bad_request", field: "name", problem: "invalid" };
      const contactName = cleanOptionalText(
        input.contact_name,
        200,
        "contact_name",
      );
      if ("error" in contactName) return contactName;
      const contactEmail = cleanOptionalText(
        input.contact_email,
        254,
        "contact_email",
      );
      if ("error" in contactEmail) return contactEmail;
      const contactPhone = cleanOptionalText(
        input.contact_phone,
        60,
        "contact_phone",
      );
      if ("error" in contactPhone) return contactPhone;
      const website = cleanOptionalText(input.website, 500, "website");
      if ("error" in website) return website;
      const notes = cleanOptionalText(input.notes, 2000, "notes");
      if ("error" in notes) return notes;

      const requiredAction =
        input.scope === "shared" ? "editSharedVendors" : "editVendors";

      return withActor(pool, personId, async (tx) => {
        const ctx = await visibleSiteContext(tx.client, personId, siteId);
        if (!ctx) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;
        if (!mayDo(held, requiredAction))
          return { error: "role_refused" } as const;

        await actAs(tx, held, requiredAction);
        try {
          const row = await createRecord<RecordFields & VendorRow>(
            tx,
            "vendor",
            {
              organisation_id: ctx.organisation_id,
              site_id: input.scope === "shared" ? null : siteId,
              name,
              contact_name: contactName.value,
              contact_email: contactEmail.value,
              contact_phone: contactPhone.value,
              website: website.value,
              notes: notes.value,
            },
          );
          await emitEvent(
            tx,
            row.site_id === null
              ? {
                  kind: "vendor_created",
                  siteId: null,
                  organisationId: ctx.organisation_id,
                  recordId: row.id,
                  payload: { scope: "shared" },
                }
              : {
                  kind: "vendor_created",
                  siteId: row.site_id,
                  recordId: row.id,
                  payload: { scope: "local" },
                },
          );
          return { vendor: toVendorSummary(row) };
        } catch (err) {
          if (pgCode(err) === "23505")
            return { error: "duplicate_name" } as const;
          throw err;
        }
      });
    },

    async updateVendor(personId, siteId, vendorId, input) {
      const fields: Record<string, unknown> = {};
      if (input.name !== undefined) {
        const name = input.name.trim();
        if (name.length < 1 || name.length > 200)
          return { error: "bad_request", field: "name", problem: "invalid" };
        fields.name = name;
      }
      if (input.contact_name !== undefined) {
        const r = cleanOptionalText(input.contact_name, 200, "contact_name");
        if ("error" in r) return r;
        fields.contact_name = r.value;
      }
      if (input.contact_email !== undefined) {
        const r = cleanOptionalText(input.contact_email, 254, "contact_email");
        if ("error" in r) return r;
        fields.contact_email = r.value;
      }
      if (input.contact_phone !== undefined) {
        const r = cleanOptionalText(input.contact_phone, 60, "contact_phone");
        if ("error" in r) return r;
        fields.contact_phone = r.value;
      }
      if (input.website !== undefined) {
        const r = cleanOptionalText(input.website, 500, "website");
        if ("error" in r) return r;
        fields.website = r.value;
      }
      if (input.notes !== undefined) {
        const r = cleanOptionalText(input.notes, 2000, "notes");
        if ("error" in r) return r;
        fields.notes = r.value;
      }

      return withActor(pool, personId, async (tx) => {
        const ctx = await visibleSiteContext(tx.client, personId, siteId);
        if (!ctx) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;

        const existingRes = await tx.client.query<VendorRow>(
          `SELECT id::text, organisation_id::text, site_id::text, name,
                  contact_name, contact_email, contact_phone, website, notes
           FROM vendor
           WHERE id = $1::uuid
             AND organisation_id = $2::uuid
             AND (site_id IS NULL OR site_id = $3::uuid)
             AND deleted_at IS NULL`,
          [vendorId, ctx.organisation_id, siteId],
        );
        const existing = existingRes.rows[0];
        if (!existing) return { error: "not_found" } as const;

        const requiredAction =
          existing.site_id === null ? "editSharedVendors" : "editVendors";
        if (!mayDo(held, requiredAction))
          return { error: "role_refused" } as const;

        if (Object.keys(fields).length === 0) {
          return { vendor: toVendorSummary(existing) };
        }

        await actAs(tx, held, requiredAction);
        try {
          const updated = await updateRecord<RecordFields & VendorRow>(
            tx,
            "vendor",
            vendorId,
            fields,
          );
          return { vendor: toVendorSummary(updated) };
        } catch (err) {
          if (pgCode(err) === "23505")
            return { error: "duplicate_name" } as const;
          throw err;
        }
      });
    },

    async listPartVendors(personId, siteId, partId, options) {
      const ctx = await visibleSiteContext(pool, personId, siteId);
      if (!ctx) return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };

      if (options?.order_date !== undefined && !isIsoDate(options.order_date)) {
        return {
          error: "bad_request",
          field: "order_date",
          problem: "invalid",
        };
      }
      if (
        options?.needed !== undefined &&
        (!Number.isSafeInteger(options.needed) ||
          options.needed < 0 ||
          options.needed > 2147483647)
      ) {
        return { error: "bad_request", field: "needed", problem: "invalid" };
      }
      if (
        options?.available !== undefined &&
        !Number.isFinite(options.available)
      ) {
        return { error: "bad_request", field: "available", problem: "invalid" };
      }
      if (
        options?.maximum !== undefined &&
        (!Number.isFinite(options.maximum) || options.maximum < 0)
      ) {
        return { error: "bad_request", field: "maximum", problem: "invalid" };
      }

      const partRes = await pool.query(
        `SELECT 1 FROM part
         WHERE id = $1::uuid AND organisation_id = $2::uuid
           AND (site_id IS NULL OR site_id = $3::uuid)
           AND deleted_at IS NULL`,
        [partId, ctx.organisation_id, siteId],
      );
      if (partRes.rows.length === 0) return { error: "not_found" };

      const orderDate = options?.order_date ?? dayIn(ctx.time_zone, now());
      const res = await pool.query<PartVendorRow>(
        `SELECT pv.id::text, pv.site_id::text, pv.part_id::text, pv.vendor_id::text,
                v.name AS vendor_name, v.site_id::text AS vendor_site_id,
                pv.vendor_part_number, pv.is_preferred, pv.pack_size, pv.pack_unit,
                pv.whole_pack_only, pv.last_price::text, pv.lead_time_days
         FROM part_vendor pv
         JOIN vendor v ON v.id = pv.vendor_id AND v.deleted_at IS NULL
         WHERE pv.site_id = $1::uuid AND pv.part_id = $2::uuid AND pv.deleted_at IS NULL
         ORDER BY pv.is_preferred DESC, lower(v.name), pv.id`,
        [siteId, partId],
      );

      return {
        order_date: orderDate,
        vendors: res.rows.map((r) =>
          toPartVendorSummary(r, ctx.currency, orderDate, options),
        ),
      };
    },

    async linkPartVendor(personId, siteId, partId, input) {
      const checked = validateLinkFields(input);
      if ("error" in checked) return checked;

      const packSize = checked.pack_size ?? 1;
      const wholePackOnly =
        input.whole_pack_only !== undefined
          ? input.whole_pack_only
          : packSize > 1;
      const isPreferred = input.is_preferred ?? false;

      return withActor(pool, personId, async (tx) => {
        const ctx = await visibleSiteContext(tx.client, personId, siteId);
        if (!ctx) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;
        if (!mayDo(held, "editVendors"))
          return { error: "role_refused" } as const;

        const partRes = await tx.client.query(
          `SELECT 1 FROM part
           WHERE id = $1::uuid AND organisation_id = $2::uuid
             AND (site_id IS NULL OR site_id = $3::uuid)
             AND deleted_at IS NULL`,
          [partId, ctx.organisation_id, siteId],
        );
        if (partRes.rows.length === 0) return { error: "not_found" } as const;

        const vendorRes = await tx.client.query(
          `SELECT 1 FROM vendor
           WHERE id = $1::uuid AND organisation_id = $2::uuid
             AND (site_id IS NULL OR site_id = $3::uuid)
             AND deleted_at IS NULL`,
          [input.vendor_id, ctx.organisation_id, siteId],
        );
        if (vendorRes.rows.length === 0) return { error: "not_found" } as const;

        await actAs(tx, held, "editVendors");

        await lockPartVendors(tx.client, siteId, partId);
        const duplicate = await tx.client.query(
          `SELECT 1 FROM part_vendor
           WHERE site_id = $1 AND part_id = $2 AND vendor_id = $3 AND deleted_at IS NULL`,
          [siteId, partId, input.vendor_id],
        );
        if (duplicate.rows.length > 0)
          return { error: "already_linked" } as const;

        const unpreferred: string[] = [];
        if (isPreferred) {
          const prev = await tx.client.query<{ id: string }>(
            `SELECT id::text FROM part_vendor
             WHERE site_id = $1::uuid AND part_id = $2::uuid
               AND is_preferred AND deleted_at IS NULL
             FOR UPDATE`,
            [siteId, partId],
          );
          for (const row of prev.rows) {
            await updateRecord(tx, "part_vendor", row.id, {
              is_preferred: false,
            });
            unpreferred.push(row.id);
          }
        }

        try {
          const created = await createRecord<RecordFields & { id: string }>(
            tx,
            "part_vendor",
            {
              site_id: siteId,
              part_id: partId,
              vendor_id: input.vendor_id,
              vendor_part_number: checked.vendor_part_number ?? null,
              is_preferred: isPreferred,
              pack_size: packSize,
              pack_unit: checked.pack_unit ?? null,
              whole_pack_only: wholePackOnly,
              last_price: checked.last_price ?? null,
              lead_time_days: checked.lead_time_days ?? null,
            },
          );
          await emitEvent(tx, {
            kind: "part_vendor_updated",
            siteId,
            recordId: partId,
            payload: {
              action: "linked",
              part_vendor_id: created.id,
              vendor_id: input.vendor_id,
              is_preferred: isPreferred,
              pack_size: packSize,
              lead_time_days: checked.lead_time_days ?? null,
            },
            changed: [
              { table: "part_vendor", id: created.id },
              ...unpreferred.map((id) => ({ table: "part_vendor", id })),
            ],
          });
          const row = await loadPartVendorById(
            tx.client,
            siteId,
            partId,
            created.id,
          );
          if (!row) return { error: "not_found" } as const;
          const orderDate = dayIn(ctx.time_zone, now());
          return {
            part_vendor: toPartVendorSummary(row, ctx.currency, orderDate),
          };
        } catch (err) {
          if (
            pgCode(err) === "23505" &&
            pgConstraint(err) === "part_vendor_unique_active_idx"
          ) {
            return { error: "already_linked" } as const;
          }
          if (pgMessage(err) === "part_missing")
            return { error: "not_found" } as const;
          throw err;
        }
      });
    },

    async updatePartVendor(personId, siteId, partId, linkId, input) {
      const checked = validateLinkFields(input);
      if ("error" in checked) return checked;

      const fields: Record<string, unknown> = {};
      if (checked.vendor_part_number !== undefined)
        fields.vendor_part_number = checked.vendor_part_number;
      if (input.is_preferred !== undefined)
        fields.is_preferred = input.is_preferred;
      if (checked.pack_size !== undefined) fields.pack_size = checked.pack_size;
      if (checked.pack_unit !== undefined) fields.pack_unit = checked.pack_unit;
      if (input.whole_pack_only !== undefined)
        fields.whole_pack_only = input.whole_pack_only;
      if (checked.last_price !== undefined)
        fields.last_price = checked.last_price;
      if (checked.lead_time_days !== undefined)
        fields.lead_time_days = checked.lead_time_days;

      return withActor(pool, personId, async (tx) => {
        const ctx = await visibleSiteContext(tx.client, personId, siteId);
        if (!ctx) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;
        if (!mayDo(held, "editVendors"))
          return { error: "role_refused" } as const;

        await lockPartVendors(tx.client, siteId, partId);
        const existing = await loadPartVendorById(
          tx.client,
          siteId,
          partId,
          linkId,
        );
        if (!existing) return { error: "not_found" } as const;

        if (Object.keys(fields).length === 0) {
          const orderDate = dayIn(ctx.time_zone, now());
          return {
            part_vendor: toPartVendorSummary(existing, ctx.currency, orderDate),
          };
        }

        await actAs(tx, held, "editVendors");

        const unpreferred: string[] = [];
        if (input.is_preferred === true && !existing.is_preferred) {
          const prev = await tx.client.query<{ id: string }>(
            `SELECT id::text FROM part_vendor
             WHERE site_id = $1::uuid AND part_id = $2::uuid
               AND id <> $3::uuid AND is_preferred AND deleted_at IS NULL
             FOR UPDATE`,
            [siteId, partId, linkId],
          );
          for (const row of prev.rows) {
            await updateRecord(tx, "part_vendor", row.id, {
              is_preferred: false,
            });
            unpreferred.push(row.id);
          }
        }

        await updateRecord(tx, "part_vendor", linkId, fields);
        const updated = await loadPartVendorById(
          tx.client,
          siteId,
          partId,
          linkId,
        );
        if (!updated) return { error: "not_found" } as const;

        await emitEvent(tx, {
          kind: "part_vendor_updated",
          siteId,
          recordId: partId,
          payload: {
            action: "updated",
            part_vendor_id: updated.id,
            vendor_id: updated.vendor_id,
            is_preferred: updated.is_preferred,
            pack_size: updated.pack_size,
            lead_time_days: updated.lead_time_days,
          },
          changed: [linkId, ...unpreferred].map((id) => ({
            table: "part_vendor",
            id,
          })),
        });

        const orderDate = dayIn(ctx.time_zone, now());
        return {
          part_vendor: toPartVendorSummary(updated, ctx.currency, orderDate),
        };
      });
    },

    async removePartVendor(personId, siteId, partId, linkId) {
      return withActor(pool, personId, async (tx) => {
        const ctx = await visibleSiteContext(tx.client, personId, siteId);
        if (!ctx) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;
        if (!mayDo(held, "editVendors"))
          return { error: "role_refused" } as const;

        await lockPartVendors(tx.client, siteId, partId);
        const existing = await loadPartVendorById(
          tx.client,
          siteId,
          partId,
          linkId,
        );
        if (!existing) return { error: "not_found" } as const;

        await actAs(tx, held, "editVendors");
        await removeRecord(tx, "part_vendor", linkId);
        await emitEvent(tx, {
          kind: "part_vendor_updated",
          siteId,
          recordId: partId,
          payload: {
            action: "removed",
            part_vendor_id: existing.id,
            vendor_id: existing.vendor_id,
            is_preferred: false,
            pack_size: existing.pack_size,
            lead_time_days: existing.lead_time_days,
          },
          changed: [{ table: "part_vendor", id: linkId }],
        });
        return { removed: true };
      });
    },
  };
}
