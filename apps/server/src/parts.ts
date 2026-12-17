import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type CodeProblem,
  codeProblem,
  labelToken,
  normaliseCode,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { emitEvent } from "./events.ts";

/**
 * Parts catalogue, storerooms, bins and placements (#1102, Parts 1–2, Sites 10).
 *
 * - A part is either shared across the organisation (`site_id IS NULL`) or local to one site.
 * - A new bin starts empty.
 * - Stock counts (`on_hand`, `reserved`, `available = on_hand - reserved`, `on_order`)
 *   are summed from unique `(part_id, bin_id)` rows per bin, per storeroom, and per site
 *   with no double counting. Live stock mutations belong to later movement tickets.
 */

export type PartScope = "local" | "shared";

export interface StockCounts {
  on_hand: number;
  reserved: number;
  available: number;
  on_order: number;
}

export interface PartBinView extends StockCounts {
  id: string;
  bin_id: string;
  bin_name: string;
  storeroom_id: string;
  storeroom_name: string;
  opening_quantity: number;
  opening_value: number;
}

export interface PartSiteValuation {
  currency: string;
  stock_value: number;
  average_cost: number;
  opening_value: number;
  has_cost_basis: boolean;
}

export interface PartStoreroomView {
  id: string;
  name: string;
  totals: StockCounts;
  bins: readonly PartBinView[];
}

export interface PartSummary {
  id: string;
  scope: PartScope;
  site_id: string | null;
  code: string;
  qr_token: string;
  name: string;
  description: string | null;
  manufacturer: string | null;
  manufacturer_part_number: string | null;
  stock_unit: string;
  totals: StockCounts;
  valuation: PartSiteValuation;
  storerooms: readonly PartStoreroomView[];
}

export interface StoreroomBinSummary {
  id: string;
  storeroom_id: string;
  name: string;
  part_count: number;
}

export interface StoreroomSummary {
  id: string;
  site_id: string;
  name: string;
  description: string | null;
  bins: readonly StoreroomBinSummary[];
}

export interface NewStoreroomInput {
  name: string;
  description?: string | null;
}

export interface NewBinInput {
  name: string;
}

export interface NewPartInput {
  scope: PartScope;
  name: string;
  stock_unit: string;
  description?: string | null;
  manufacturer?: string | null;
  manufacturer_part_number?: string | null;
}

export interface UpdatePartInput {
  name?: string;
  stock_unit?: string;
  description?: string | null;
  manufacturer?: string | null;
  manufacturer_part_number?: string | null;
  code?: string;
}

export type PartsError =
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "bad_request"; field?: string; problem?: string }
  | { error: "code_invalid"; problem: CodeProblem }
  | { error: "code_taken" }
  | { error: "duplicate_name" }
  | { error: "already_placed" };

export interface PartsService {
  listStorerooms(
    personId: string,
    siteId: string,
  ): Promise<{ storerooms: readonly StoreroomSummary[] } | PartsError>;
  createStoreroom(
    personId: string,
    siteId: string,
    input: NewStoreroomInput,
  ): Promise<{ storeroom: StoreroomSummary } | PartsError>;
  createBin(
    personId: string,
    siteId: string,
    storeroomId: string,
    input: NewBinInput,
  ): Promise<{ bin: StoreroomBinSummary } | PartsError>;
  listParts(
    personId: string,
    siteId: string,
    query?: string,
  ): Promise<{ parts: readonly PartSummary[] } | PartsError>;
  detail(
    personId: string,
    siteId: string,
    partId: string,
  ): Promise<{ part: PartSummary } | PartsError>;
  createPart(
    personId: string,
    siteId: string,
    input: NewPartInput,
  ): Promise<{ part: PartSummary } | PartsError>;
  updatePart(
    personId: string,
    siteId: string,
    partId: string,
    input: UpdatePartInput,
  ): Promise<{ part: PartSummary } | PartsError>;
  placePartInBin(
    personId: string,
    siteId: string,
    partId: string,
    binId: string,
  ): Promise<{ part: PartSummary; placement: PartBinView } | PartsError>;
}

function roundQty(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function countsFrom(
  onHand: number,
  reserved: number,
  onOrder: number,
): StockCounts {
  const oh = roundQty(onHand);
  const res = roundQty(reserved);
  const oo = roundQty(onOrder);
  return {
    on_hand: oh,
    reserved: res,
    available: roundQty(oh - res),
    on_order: oo,
  };
}

function zeroCounts(): StockCounts {
  return { on_hand: 0, reserved: 0, available: 0, on_order: 0 };
}

function addCounts(a: StockCounts, b: StockCounts): StockCounts {
  return countsFrom(
    a.on_hand + b.on_hand,
    a.reserved + b.reserved,
    a.on_order + b.on_order,
  );
}

function roundMoney(value: number): number {
  return Math.round(value * 10000) / 10000;
}

interface PartRow {
  id: string;
  organisation_id: string;
  site_id: string | null;
  code: string;
  name: string;
  description: string | null;
  manufacturer: string | null;
  manufacturer_part_number: string | null;
  stock_unit: string;
}

interface PlacementRow {
  id: string;
  part_id: string;
  bin_id: string;
  bin_name: string;
  storeroom_id: string;
  storeroom_name: string;
  on_hand: string;
  reserved: string;
  on_order: string;
  opening_quantity: string;
  opening_value: string;
}

interface SiteCostRow {
  part_id: string;
  currency: string;
  stock_value: string;
  average_cost: string;
  opening_value: string;
  has_cost_basis: boolean;
}

async function visibleSiteOrg(
  db: Pool | PoolClient,
  personId: string,
  siteId: string,
): Promise<string | null> {
  const res = await db.query<{ organisation_id: string }>(
    `SELECT s.organisation_id::text FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  return res.rows[0]?.organisation_id ?? null;
}

function buildPartSummaries(
  parts: readonly PartRow[],
  placements: readonly PlacementRow[],
  costs: ReadonlyMap<string, SiteCostRow>,
  siteCurrency: string,
): PartSummary[] {
  const byPart = new Map<string, PlacementRow[]>();
  for (const row of placements) {
    const list = byPart.get(row.part_id);
    if (list) list.push(row);
    else byPart.set(row.part_id, [row]);
  }

  return parts.map((p) => {
    const rows = byPart.get(p.id) ?? [];
    const storeroomMap = new Map<
      string,
      { id: string; name: string; bins: PartBinView[] }
    >();
    const seenBins = new Set<string>();
    let total = zeroCounts();

    for (const r of rows) {
      // Defensive guard against double counting the same bin.
      if (seenBins.has(r.bin_id)) continue;
      seenBins.add(r.bin_id);

      const c = countsFrom(
        Number(r.on_hand),
        Number(r.reserved),
        Number(r.on_order),
      );
      const binView: PartBinView = {
        id: r.id,
        bin_id: r.bin_id,
        bin_name: r.bin_name,
        storeroom_id: r.storeroom_id,
        storeroom_name: r.storeroom_name,
        ...c,
        opening_quantity: roundQty(Number(r.opening_quantity)),
        opening_value: roundMoney(Number(r.opening_value)),
      };
      total = addCounts(total, c);

      let sr = storeroomMap.get(r.storeroom_id);
      if (!sr) {
        sr = { id: r.storeroom_id, name: r.storeroom_name, bins: [] };
        storeroomMap.set(r.storeroom_id, sr);
      }
      sr.bins.push(binView);
    }

    const storerooms: PartStoreroomView[] = [...storeroomMap.values()].map(
      (sr) => {
        let srTotals = zeroCounts();
        for (const b of sr.bins) srTotals = addCounts(srTotals, b);
        return {
          id: sr.id,
          name: sr.name,
          totals: srTotals,
          bins: sr.bins,
        };
      },
    );

    const cost = costs.get(p.id);
    const valuation: PartSiteValuation = cost
      ? {
          currency: cost.currency,
          stock_value: roundMoney(Number(cost.stock_value)),
          average_cost: roundMoney(Number(cost.average_cost)),
          opening_value: roundMoney(Number(cost.opening_value)),
          has_cost_basis: cost.has_cost_basis,
        }
      : {
          currency: siteCurrency,
          stock_value: 0,
          average_cost: 0,
          opening_value: 0,
          has_cost_basis: false,
        };

    return {
      id: p.id,
      scope: p.site_id === null ? "shared" : "local",
      site_id: p.site_id,
      code: p.code,
      qr_token: labelToken({ kind: "part", id: p.id }),
      name: p.name,
      description: p.description,
      manufacturer: p.manufacturer,
      manufacturer_part_number: p.manufacturer_part_number,
      stock_unit: p.stock_unit,
      totals: total,
      valuation,
      storerooms,
    };
  });
}

async function loadPartsForSite(
  db: Pool | PoolClient,
  orgId: string,
  siteId: string,
  opts: { partId?: string; query?: string } = {},
): Promise<PartSummary[]> {
  const params: unknown[] = [orgId, siteId];
  const where: string[] = [
    "p.deleted_at IS NULL",
    "p.organisation_id = $1::uuid",
    "(p.site_id IS NULL OR p.site_id = $2::uuid)",
  ];
  if (opts.partId) {
    params.push(opts.partId);
    where.push(`p.id = $${params.length}::uuid`);
  }
  const q = opts.query?.trim();
  if (q) {
    params.push(`%${q.replace(/[\\%_]/g, "\\$&")}%`);
    const pat = `$${params.length}`;
    where.push(`(
      p.name ILIKE ${pat} ESCAPE '\\'
      OR p.code ILIKE ${pat} ESCAPE '\\'
      OR coalesce(p.manufacturer, '') ILIKE ${pat} ESCAPE '\\'
      OR coalesce(p.manufacturer_part_number, '') ILIKE ${pat} ESCAPE '\\'
      OR EXISTS (
        SELECT 1 FROM part_bin pb
        JOIN storeroom sr ON sr.id = pb.storeroom_id AND sr.deleted_at IS NULL
        JOIN storeroom_bin sb ON sb.id = pb.bin_id AND sb.deleted_at IS NULL
        WHERE pb.part_id = p.id AND pb.site_id = $2::uuid AND pb.deleted_at IS NULL
          AND (sr.name ILIKE ${pat} ESCAPE '\\' OR sb.name ILIKE ${pat} ESCAPE '\\')
      )
    )`);
  }

  // i18n-ignore: SQL joiner
  const whereSql = where.join(" AND ");
  const partRes = await db.query<PartRow>(
    `SELECT p.id::text, p.organisation_id::text, p.site_id::text, p.code, p.name,
            p.description, p.manufacturer, p.manufacturer_part_number, p.stock_unit
     FROM part p
     WHERE ${whereSql}
     ORDER BY lower(p.name), p.code, p.id`,
    params,
  );
  if (partRes.rows.length === 0) return [];

  const partIds = partRes.rows.map((r) => r.id);
  const siteCurRes = await db.query<{ currency: string }>(
    `SELECT currency FROM site WHERE id = $1::uuid`,
    [siteId],
  );
  const siteCurrency = siteCurRes.rows[0]?.currency ?? "USD";
  const placeRes = await db.query<PlacementRow>(
    `SELECT pb.id::text, pb.part_id::text, pb.bin_id::text, sb.name AS bin_name,
            pb.storeroom_id::text, sr.name AS storeroom_name,
            pb.on_hand::text, pb.reserved::text, pb.on_order::text,
            coalesce(ob.opening_quantity, 0)::text AS opening_quantity,
            coalesce(ob.opening_value, 0)::text AS opening_value
     FROM part_bin pb
     JOIN storeroom sr ON sr.id = pb.storeroom_id AND sr.deleted_at IS NULL
     JOIN storeroom_bin sb ON sb.id = pb.bin_id AND sb.deleted_at IS NULL
     LEFT JOIN LATERAL (
       SELECT sum(o.quantity) AS opening_quantity, sum(o.total_value) AS opening_value
       FROM part_opening_balance o
       WHERE o.part_bin_id = pb.id AND o.deleted_at IS NULL
     ) ob ON true
     WHERE pb.site_id = $1::uuid AND pb.part_id = ANY($2::uuid[]) AND pb.deleted_at IS NULL
     ORDER BY lower(sr.name), sr.id, lower(sb.name), sb.id`,
    [siteId, partIds],
  );
  const costRes = await db.query<SiteCostRow>(
    `SELECT part_id::text, currency, stock_value::text, average_cost::text,
            opening_value::text, has_cost_basis
     FROM part_site_cost
     WHERE site_id = $1::uuid AND part_id = ANY($2::uuid[]) AND deleted_at IS NULL`,
    [siteId, partIds],
  );
  const costMap = new Map(costRes.rows.map((r) => [r.part_id, r]));
  return buildPartSummaries(partRes.rows, placeRes.rows, costMap, siteCurrency);
}

function pgCode(err: unknown): string | undefined {
  return typeof err === "object" && err !== null && "code" in err
    ? String((err as { code?: unknown }).code)
    : undefined;
}

function pgMessage(err: unknown): string {
  return err instanceof Error ? err.message : "";
}

export function createPartsService({ pool }: { pool: Pool }): PartsService {
  return {
    async listStorerooms(personId, siteId) {
      const orgId = await visibleSiteOrg(pool, personId, siteId);
      if (!orgId) return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };

      const srRes = await pool.query<{
        id: string;
        site_id: string;
        name: string;
        description: string | null;
      }>(
        `SELECT id::text, site_id::text, name, description
         FROM storeroom
         WHERE site_id = $1::uuid AND deleted_at IS NULL
         ORDER BY lower(name), id`,
        [siteId],
      );
      const binRes = await pool.query<{
        id: string;
        storeroom_id: string;
        name: string;
        part_count: string;
      }>(
        `SELECT sb.id::text, sb.storeroom_id::text, sb.name,
                count(pb.id)::text AS part_count
         FROM storeroom_bin sb
         LEFT JOIN part_bin pb ON pb.bin_id = sb.id AND pb.deleted_at IS NULL
         WHERE sb.site_id = $1::uuid AND sb.deleted_at IS NULL
         GROUP BY sb.id, sb.storeroom_id, sb.name
         ORDER BY lower(sb.name), sb.id`,
        [siteId],
      );

      const binsBySr = new Map<string, StoreroomBinSummary[]>();
      for (const b of binRes.rows) {
        const entry: StoreroomBinSummary = {
          id: b.id,
          storeroom_id: b.storeroom_id,
          name: b.name,
          part_count: Number(b.part_count),
        };
        const list = binsBySr.get(b.storeroom_id);
        if (list) list.push(entry);
        else binsBySr.set(b.storeroom_id, [entry]);
      }

      return {
        storerooms: srRes.rows.map((sr) => ({
          ...sr,
          bins: binsBySr.get(sr.id) ?? [],
        })),
      };
    },

    async createStoreroom(personId, siteId, input) {
      const name = input.name.trim();
      const description =
        input.description === undefined || input.description === null
          ? null
          : input.description.trim() || null;
      if (name.length < 1 || name.length > 200)
        return { error: "bad_request", field: "name", problem: "invalid" };
      if (description && description.length > 1000)
        return {
          error: "bad_request",
          field: "description",
          problem: "too_long",
        };

      return withActor(pool, personId, async (tx) => {
        const orgId = await visibleSiteOrg(tx.client, personId, siteId);
        if (!orgId) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;
        if (!mayDo(held, "editParts"))
          return { error: "role_refused" } as const;

        await actAs(tx, held, "editParts");
        try {
          const row = await createRecord<
            RecordFields & {
              site_id: string;
              name: string;
              description: string | null;
            }
          >(tx, "storeroom", {
            site_id: siteId,
            name,
            description,
          });
          return {
            storeroom: {
              id: row.id,
              site_id: row.site_id,
              name: row.name,
              description: row.description,
              bins: [],
            },
          };
        } catch (err) {
          if (pgCode(err) === "23505")
            return { error: "duplicate_name" } as const;
          throw err;
        }
      });
    },

    async createBin(personId, siteId, storeroomId, input) {
      const name = input.name.trim();
      if (name.length < 1 || name.length > 120)
        return { error: "bad_request", field: "name", problem: "invalid" };

      return withActor(pool, personId, async (tx) => {
        const orgId = await visibleSiteOrg(tx.client, personId, siteId);
        if (!orgId) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;
        if (!mayDo(held, "editParts"))
          return { error: "role_refused" } as const;

        const sr = await tx.client.query(
          `SELECT 1 FROM storeroom WHERE id = $1::uuid AND site_id = $2::uuid AND deleted_at IS NULL`,
          [storeroomId, siteId],
        );
        if (sr.rows.length === 0) return { error: "not_found" } as const;

        await actAs(tx, held, "editParts");
        try {
          const row = await createRecord<
            RecordFields & {
              storeroom_id: string;
              name: string;
            }
          >(tx, "storeroom_bin", {
            site_id: siteId,
            storeroom_id: storeroomId,
            name,
          });
          return {
            bin: {
              id: row.id,
              storeroom_id: row.storeroom_id,
              name: row.name,
              part_count: 0,
            },
          };
        } catch (err) {
          if (pgCode(err) === "23505")
            return { error: "duplicate_name" } as const;
          throw err;
        }
      });
    },

    async listParts(personId, siteId, query) {
      const orgId = await visibleSiteOrg(pool, personId, siteId);
      if (!orgId) return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };

      const parts = await loadPartsForSite(pool, orgId, siteId, { query });
      return { parts };
    },

    async detail(personId, siteId, partId) {
      const orgId = await visibleSiteOrg(pool, personId, siteId);
      if (!orgId) return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };

      const parts = await loadPartsForSite(pool, orgId, siteId, { partId });
      const part = parts[0];
      if (!part) return { error: "not_found" };
      return { part };
    },

    async createPart(personId, siteId, input) {
      const name = input.name.trim();
      const stockUnit = input.stock_unit.trim();
      const description =
        input.description === undefined || input.description === null
          ? null
          : input.description.trim() || null;
      const manufacturer =
        input.manufacturer === undefined || input.manufacturer === null
          ? null
          : input.manufacturer.trim() || null;
      const manufacturerPartNumber =
        input.manufacturer_part_number === undefined ||
        input.manufacturer_part_number === null
          ? null
          : input.manufacturer_part_number.trim() || null;

      if (name.length < 1 || name.length > 200)
        return { error: "bad_request", field: "name", problem: "invalid" };
      if (stockUnit.length < 1 || stockUnit.length > 60)
        return {
          error: "bad_request",
          field: "stock_unit",
          problem: "invalid",
        };
      if (description && description.length > 2000)
        return {
          error: "bad_request",
          field: "description",
          problem: "too_long",
        };
      if (manufacturer && manufacturer.length > 200)
        return {
          error: "bad_request",
          field: "manufacturer",
          problem: "too_long",
        };
      if (manufacturerPartNumber && manufacturerPartNumber.length > 120)
        return {
          error: "bad_request",
          field: "manufacturer_part_number",
          problem: "too_long",
        };

      return withActor(pool, personId, async (tx) => {
        const orgId = await visibleSiteOrg(tx.client, personId, siteId);
        if (!orgId) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;

        const action =
          input.scope === "shared" ? "editSharedParts" : "editParts";
        if (!mayDo(held, action)) return { error: "role_refused" } as const;

        await actAs(tx, held, action);
        const created = await createRecord<RecordFields & PartRow>(tx, "part", {
          organisation_id: orgId,
          site_id: input.scope === "shared" ? null : siteId,
          name,
          description,
          manufacturer,
          manufacturer_part_number: manufacturerPartNumber,
          stock_unit: stockUnit,
        });

        await emitEvent(tx, {
          kind: "part_created",
          recordId: created.id,
          ...(input.scope === "shared"
            ? { siteId: null, organisationId: orgId }
            : { siteId }),
          payload: { code: created.code, scope: input.scope },
        });

        const parts = await loadPartsForSite(tx.client, orgId, siteId, {
          partId: created.id,
        });
        return { part: parts[0] as PartSummary };
      });
    },

    async updatePart(personId, siteId, partId, input) {
      return withActor(pool, personId, async (tx) => {
        const orgId = await visibleSiteOrg(tx.client, personId, siteId);
        if (!orgId) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;

        const existingRes = await tx.client.query<{
          id: string;
          site_id: string | null;
        }>(
          `SELECT id::text, site_id::text FROM part
           WHERE id = $1::uuid AND organisation_id = $2::uuid
             AND (site_id IS NULL OR site_id = $3::uuid)
             AND deleted_at IS NULL`,
          [partId, orgId, siteId],
        );
        const existing = existingRes.rows[0];
        if (!existing) return { error: "not_found" } as const;

        const action =
          existing.site_id === null ? "editSharedParts" : "editParts";
        if (!mayDo(held, action)) return { error: "role_refused" } as const;

        const patch: Record<string, unknown> = {};
        if (input.name !== undefined) {
          const name = input.name.trim();
          if (name.length < 1 || name.length > 200)
            return {
              error: "bad_request",
              field: "name",
              problem: "invalid",
            } as const;
          patch.name = name;
        }
        if (input.stock_unit !== undefined) {
          const stockUnit = input.stock_unit.trim();
          if (stockUnit.length < 1 || stockUnit.length > 60)
            return {
              error: "bad_request",
              field: "stock_unit",
              problem: "invalid",
            } as const;
          patch.stock_unit = stockUnit;
        }
        if (input.description !== undefined) {
          const desc =
            input.description === null
              ? null
              : input.description.trim() || null;
          if (desc && desc.length > 2000)
            return {
              error: "bad_request",
              field: "description",
              problem: "too_long",
            } as const;
          patch.description = desc;
        }
        if (input.manufacturer !== undefined) {
          const m =
            input.manufacturer === null
              ? null
              : input.manufacturer.trim() || null;
          if (m && m.length > 200)
            return {
              error: "bad_request",
              field: "manufacturer",
              problem: "too_long",
            } as const;
          patch.manufacturer = m;
        }
        if (input.manufacturer_part_number !== undefined) {
          const mpn =
            input.manufacturer_part_number === null
              ? null
              : input.manufacturer_part_number.trim() || null;
          if (mpn && mpn.length > 120)
            return {
              error: "bad_request",
              field: "manufacturer_part_number",
              problem: "too_long",
            } as const;
          patch.manufacturer_part_number = mpn;
        }
        if (input.code !== undefined) {
          const code = normaliseCode(input.code);
          const problem = codeProblem("part", code);
          if (problem) return { error: "code_invalid", problem } as const;
          patch.code = code;
        }

        if (Object.keys(patch).length === 0) {
          const parts = await loadPartsForSite(tx.client, orgId, siteId, {
            partId,
          });
          return { part: parts[0] as PartSummary };
        }

        await actAs(tx, held, action);
        try {
          await updateRecord(tx, "part", partId, patch);
        } catch (err) {
          const msg = pgMessage(err);
          if (msg.includes("code_taken") || pgCode(err) === "23505")
            return { error: "code_taken" } as const;
          if (msg.includes("code_invalid"))
            return { error: "code_invalid", problem: "characters" } as const;
          throw err;
        }

        const parts = await loadPartsForSite(tx.client, orgId, siteId, {
          partId,
        });
        return { part: parts[0] as PartSummary };
      });
    },

    async placePartInBin(personId, siteId, partId, binId) {
      return withActor(pool, personId, async (tx) => {
        const orgId = await visibleSiteOrg(tx.client, personId, siteId);
        if (!orgId) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;
        if (!mayDo(held, "editParts"))
          return { error: "role_refused" } as const;

        const partRes = await tx.client.query<{ id: string; code: string }>(
          `SELECT id::text, code FROM part
           WHERE id = $1::uuid AND organisation_id = $2::uuid
             AND (site_id IS NULL OR site_id = $3::uuid)
             AND deleted_at IS NULL`,
          [partId, orgId, siteId],
        );
        const partRow = partRes.rows[0];
        if (!partRow) return { error: "not_found" } as const;

        const binRes = await tx.client.query<{
          id: string;
          storeroom_id: string;
          name: string;
          storeroom_name: string;
        }>(
          `SELECT sb.id::text, sb.storeroom_id::text, sb.name, sr.name AS storeroom_name
           FROM storeroom_bin sb
           JOIN storeroom sr ON sr.id = sb.storeroom_id AND sr.deleted_at IS NULL
           WHERE sb.id = $1::uuid AND sb.site_id = $2::uuid AND sb.deleted_at IS NULL`,
          [binId, siteId],
        );
        const binRow = binRes.rows[0];
        if (!binRow) return { error: "not_found" } as const;

        await actAs(tx, held, "editParts");
        let createdId: string;
        try {
          const row = await createRecord<RecordFields>(tx, "part_bin", {
            site_id: siteId,
            storeroom_id: binRow.storeroom_id,
            bin_id: binRow.id,
            part_id: partRow.id,
          });
          createdId = row.id;
        } catch (err) {
          if (pgCode(err) === "23505")
            return { error: "already_placed" } as const;
          throw err;
        }

        await emitEvent(tx, {
          kind: "part_placed",
          recordId: partRow.id,
          siteId,
          payload: {
            code: partRow.code,
            storeroom_id: binRow.storeroom_id,
            bin_id: binRow.id,
          },
        });

        const parts = await loadPartsForSite(tx.client, orgId, siteId, {
          partId: partRow.id,
        });
        const part = parts[0] as PartSummary;
        const placement: PartBinView = {
          id: createdId,
          bin_id: binRow.id,
          bin_name: binRow.name,
          storeroom_id: binRow.storeroom_id,
          storeroom_name: binRow.storeroom_name,
          ...zeroCounts(),
          opening_quantity: 0,
          opening_value: 0,
        };
        return { part, placement };
      });
    },
  };
}
