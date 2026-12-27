import {
  createRecord,
  type RecordFields,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type CodeProblem,
  codeProblem,
  type DocumentView,
  documentViewOf,
  labelToken,
  normaliseCode,
  type PhoneAvailability,
  phoneAvailabilityOf,
  type StockTargets,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  mayDo,
  mayEditAssetTypes,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { emitEvent } from "./events.ts";
import { postLiveBinCount } from "./part-count-posting.ts";
import { nextBinCountAt } from "./part-count-reconciliation.ts";
import { countsFrom, type StockCounts } from "./stock-counts.ts";
import { roundQty } from "./stock-quantity.ts";
import {
  readStockAlert,
  saveStockTargets,
  stockTargetsOf,
} from "./stock-replenishment.ts";

export type { StockCounts } from "./stock-counts.ts";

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

export interface PartBinView extends StockCounts {
  id: string;
  bin_id: string;
  bin_name: string;
  storeroom_id: string;
  storeroom_name: string;
  balance_version?: number;
  needs_count: boolean;
  count_schedule?: { priority: boolean; due_at: string | null; due: boolean };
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
  stock_targets: StockTargets;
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
  tracks_serial_spares?: boolean;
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

export type PartFitSource = "asset" | "asset_type";

export interface PartDocumentRef {
  id: string;
  title: string;
  newest: {
    id: string;
    number: number;
    file_name: string;
    mime_type: string;
    byte_size: number;
    view: DocumentView;
  };
  keep_on_phones: boolean;
  phone_availability: PhoneAvailability;
  open_notes: number | null;
}

export interface CompatiblePartView extends PartSummary {
  asset_specific: boolean;
  inherited_from_type: boolean;
  fit_sources: readonly PartFitSource[];
  asset_part_id: string | null;
  asset_type_part_id: string | null;
  asset_notes: string | null;
  asset_type_notes: string | null;
  document_count: number;
  documents: readonly PartDocumentRef[];
}

export interface AssetPartsView {
  asset: {
    id: string;
    code: string;
    name: string;
    asset_type: { id: string; name: string } | null;
  };
  parts: readonly CompatiblePartView[];
  can_edit_asset_parts: boolean;
  can_edit_type_parts: boolean;
}

export interface AssetTypePartView extends PartSummary {
  asset_type_part_id: string;
  notes: string | null;
  document_count: number;
  documents: readonly PartDocumentRef[];
}

export interface AssetTypePartsView {
  asset_type: { id: string; name: string };
  parts: readonly AssetTypePartView[];
  can_edit_type_parts: boolean;
}

export interface LinkPartInput {
  part_id: string;
  notes?: string | null;
}

export type PartsError =
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "version_changed" }
  | { error: "bad_request"; field?: string; problem?: string }
  | { error: "code_invalid"; problem: CodeProblem }
  | { error: "code_taken" }
  | { error: "duplicate_name" }
  | { error: "already_placed" }
  | { error: "already_linked" }
  | { error: "part_not_shared" }
  | { error: "asset_retired" };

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
  setBinCountPriority(
    personId: string,
    siteId: string,
    binId: string,
    priority: boolean,
  ): Promise<{ priority: boolean } | PartsError>;
  setCountApprovalThreshold(
    personId: string,
    siteId: string,
    threshold: string | null,
  ): Promise<{ threshold: string | null } | PartsError>;
  submitBinCount(
    personId: string,
    siteId: string,
    input: Parameters<typeof postLiveBinCount>[2],
    deviceId: string,
  ): Promise<Awaited<ReturnType<typeof postLiveBinCount>>>;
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
  updateStockTargets(
    personId: string,
    siteId: string,
    partId: string,
    storeroomId: string,
    input: StockTargets,
  ): Promise<{ targets: StockTargets } | PartsError>;
  replenishment(
    personId: string,
    siteId: string,
    alertId: string,
  ): Promise<
    | { suggestion: NonNullable<Awaited<ReturnType<typeof readStockAlert>>> }
    | PartsError
  >;
  placePartInBin(
    personId: string,
    siteId: string,
    partId: string,
    binId: string,
  ): Promise<{ part: PartSummary; placement: PartBinView } | PartsError>;
  listAssetParts(
    personId: string,
    siteId: string,
    assetId: string,
  ): Promise<AssetPartsView | PartsError>;
  addAssetPart(
    personId: string,
    siteId: string,
    assetId: string,
    input: LinkPartInput,
  ): Promise<(AssetPartsView & { asset_part_id: string }) | PartsError>;
  removeAssetPart(
    personId: string,
    siteId: string,
    assetId: string,
    partId: string,
  ): Promise<AssetPartsView | PartsError>;
  listAssetTypeParts(
    personId: string,
    siteId: string,
    assetTypeId: string,
  ): Promise<AssetTypePartsView | PartsError>;
  addAssetTypePart(
    personId: string,
    siteId: string,
    assetTypeId: string,
    input: LinkPartInput,
  ): Promise<
    (AssetTypePartsView & { asset_type_part_id: string }) | PartsError
  >;
  removeAssetTypePart(
    personId: string,
    siteId: string,
    assetTypeId: string,
    partId: string,
  ): Promise<AssetTypePartsView | PartsError>;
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
  tracks_serial_spares?: boolean;
}

interface PlacementRow {
  id: string;
  part_id: string;
  bin_id: string;
  bin_name: string;
  storeroom_id: string;
  storeroom_name: string;
  on_hand: string;
  balance_version: number;
  needs_count: boolean;
  count_priority: boolean;
  last_completed_count_at: Date | null;
  reserved: string;
  on_order: string;
  opening_quantity: string;
  opening_value: string;
  target_minimum: string | null;
  target_maximum: string | null;
  target_version: number;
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
  const now = new Date();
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
      {
        id: string;
        name: string;
        bins: PartBinView[];
        stock_targets: StockTargets;
      }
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
      const dueAt = nextBinCountAt(r.count_priority, r.last_completed_count_at);
      const binView: PartBinView = {
        id: r.id,
        bin_id: r.bin_id,
        bin_name: r.bin_name,
        storeroom_id: r.storeroom_id,
        storeroom_name: r.storeroom_name,
        ...c,
        balance_version: r.balance_version,
        needs_count: r.needs_count,
        count_schedule: {
          priority: r.count_priority,
          due_at: dueAt?.toISOString() ?? null,
          due: r.needs_count || dueAt === null || dueAt <= now,
        },
        opening_quantity: roundQty(Number(r.opening_quantity)),
        opening_value: roundMoney(Number(r.opening_value)),
      };
      total = addCounts(total, c);

      let sr = storeroomMap.get(r.storeroom_id);
      if (!sr) {
        sr = {
          id: r.storeroom_id,
          name: r.storeroom_name,
          bins: [],
          stock_targets: stockTargetsOf(
            r.target_minimum,
            r.target_maximum,
            r.target_version,
          ),
        };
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
          stock_targets: sr.stock_targets,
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
      ...(p.tracks_serial_spares && { tracks_serial_spares: true }),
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
  opts: { partId?: string; partIds?: readonly string[]; query?: string } = {},
): Promise<PartSummary[]> {
  if (opts.partIds && opts.partIds.length === 0) return [];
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
  if (opts.partIds) {
    params.push(opts.partIds);
    where.push(`p.id = ANY ($${params.length}::uuid[])`);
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
            p.description, p.manufacturer, p.manufacturer_part_number, p.stock_unit, p.tracks_serial_spares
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
            pb.on_hand::text, pb.reserved::text, pb.on_order::text, pb.needs_count,
            coalesce((pb.field_versions ->> 'on_hand')::int, 0) AS balance_version,
            sb.count_priority, pb.last_completed_count_at,
            coalesce(ob.opening_quantity, 0)::text AS opening_quantity,
            coalesce(ob.opening_value, 0)::text AS opening_value,
            st.minimum AS target_minimum, st.maximum AS target_maximum,
            coalesce(st.version, 0) AS target_version
     FROM part_bin pb
     JOIN storeroom sr ON sr.id = pb.storeroom_id AND sr.deleted_at IS NULL
     JOIN storeroom_bin sb ON sb.id = pb.bin_id AND sb.deleted_at IS NULL
     LEFT JOIN part_stock_target st ON st.site_id = pb.site_id
       AND st.part_id = pb.part_id AND st.storeroom_id = pb.storeroom_id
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

    async setBinCountPriority(personId, siteId, binId, priority) {
      return withActor(pool, personId, async (tx) => {
        if (!(await visibleSiteOrg(tx.client, personId, siteId)))
          return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "editParts"))
          return { error: "role_refused" } as const;
        const bin = await tx.client.query(
          `SELECT 1 FROM storeroom_bin b
           JOIN storeroom r ON r.id = b.storeroom_id AND r.site_id = b.site_id
           WHERE b.id = $1::uuid AND b.site_id = $2::uuid
             AND b.deleted_at IS NULL AND r.deleted_at IS NULL
           FOR UPDATE OF b`,
          [binId, siteId],
        );
        if (!bin.rowCount) return { error: "not_found" } as const;
        await actAs(tx, held, "editParts");
        await updateRecord(tx, "storeroom_bin", binId, {
          count_priority: priority,
        });
        return { priority };
      });
    },

    async setCountApprovalThreshold(personId, siteId, threshold) {
      if (
        threshold !== null &&
        !/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,4})?$/.test(threshold)
      )
        return {
          error: "bad_request",
          field: "threshold",
          problem: "invalid",
        } as const;
      return withActor(pool, personId, async (tx) => {
        if (!(await visibleSiteOrg(tx.client, personId, siteId)))
          return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "editSites"))
          return { error: "role_refused" } as const;
        await actAs(tx, held, "editSites");
        await updateRecord(tx, "site", siteId, {
          count_approval_threshold: threshold,
        });
        return { threshold };
      });
    },

    submitBinCount(personId, siteId, input, deviceId) {
      return withActor(pool, personId, async (tx) => {
        // Order a connected submission against the same access-end lock as sync.
        const person = await tx.client.query(
          "SELECT 1 FROM person WHERE id = $1 AND access_ended_at IS NULL AND deleted_at IS NULL FOR SHARE",
          [personId],
        );
        if (!person.rowCount) return { error: "role_refused" } as const;
        return postLiveBinCount(tx, siteId, input, {
          deviceId,
          currentGuestAccess: true,
        });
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
             AND deleted_at IS NULL
           FOR NO KEY UPDATE`,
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

    async replenishment(personId, siteId, alertId) {
      if (!(await visibleSiteOrg(pool, personId, siteId)))
        return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayDo(held, "readSiteRecords") || !mayDo(held, "preparePurchases"))
        return { error: "not_found" };
      const suggestion = await readStockAlert(pool, siteId, alertId, personId);
      return suggestion ? { suggestion } : { error: "not_found" };
    },

    async updateStockTargets(personId, siteId, partId, storeroomId, input) {
      return withActor(pool, personId, async (tx) => {
        if (!(await visibleSiteOrg(tx.client, personId, siteId)))
          return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;
        if (!mayDo(held, "editParts"))
          return { error: "role_refused" } as const;
        await actAs(tx, held, "editParts");
        return saveStockTargets(tx, siteId, partId, storeroomId, input);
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
          if (pgMessage(err) === "part_missing")
            return { error: "not_found" } as const;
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
          changed: [{ table: "part_bin", id: createdId }],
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
          needs_count: false,
          opening_quantity: 0,
          opening_value: 0,
        };
        return { part, placement };
      });
    },

    async listAssetParts(personId, siteId, assetId) {
      const orgId = await visibleSiteOrg(pool, personId, siteId);
      if (!orgId) return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
      return loadAssetPartsView(pool, orgId, siteId, assetId, held);
    },

    async addAssetPart(personId, siteId, assetId, input) {
      const notes = cleanNotes(input.notes);
      if (notes === "too_long")
        return { error: "bad_request", field: "notes", problem: "too_long" };
      return withActor(pool, personId, async (tx) => {
        const orgId = await visibleSiteOrg(tx.client, personId, siteId);
        if (!orgId) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;
        if (!mayDo(held, "editSparePartsList"))
          return { error: "role_refused" } as const;

        const assetRes = await tx.client.query<{ id: string; state: string }>(
          `SELECT id::text, state FROM asset
           WHERE id = $1::uuid AND site_id = $2::uuid AND deleted_at IS NULL
             AND undone_at IS NULL FOR KEY SHARE`,
          [assetId, siteId],
        );
        const asset = assetRes.rows[0];
        if (!asset) return { error: "not_found" } as const;
        if (asset.state === "retired")
          return { error: "asset_retired" } as const;

        const partRes = await tx.client.query<{ id: string }>(
          `SELECT id::text FROM part
           WHERE id = $1::uuid AND organisation_id = $2::uuid
             AND (site_id IS NULL OR site_id = $3::uuid)
             AND deleted_at IS NULL`,
          [input.part_id, orgId, siteId],
        );
        if (!partRes.rows[0]) return { error: "not_found" } as const;

        await actAs(tx, held, "editSparePartsList");
        let createdId: string;
        try {
          const row = await createRecord<RecordFields>(tx, "asset_part", {
            site_id: siteId,
            asset_id: assetId,
            part_id: input.part_id,
            notes,
          });
          createdId = row.id;
        } catch (err) {
          if (pgCode(err) === "23505")
            return { error: "already_linked" } as const;
          if (pgMessage(err) === "asset_retired")
            return { error: "asset_retired" } as const;
          if (pgMessage(err) === "part_missing")
            return { error: "not_found" } as const;
          throw err;
        }

        await emitEvent(tx, {
          kind: "part_fit_linked",
          recordTable: "asset",
          recordId: assetId,
          siteId,
          payload: { part_id: input.part_id, asset_part_id: createdId },
          changed: [{ table: "asset_part", id: createdId }],
        });

        const view = await loadAssetPartsView(
          tx.client,
          orgId,
          siteId,
          assetId,
          held,
        );
        if ("error" in view) return view;
        return { ...view, asset_part_id: createdId };
      });
    },

    async removeAssetPart(personId, siteId, assetId, partId) {
      return withActor(pool, personId, async (tx) => {
        const orgId = await visibleSiteOrg(tx.client, personId, siteId);
        if (!orgId) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;
        if (!mayDo(held, "editSparePartsList"))
          return { error: "role_refused" } as const;

        const assetRes = await tx.client.query<{ id: string; state: string }>(
          `SELECT id::text, state FROM asset
           WHERE id = $1::uuid AND site_id = $2::uuid AND deleted_at IS NULL
             AND undone_at IS NULL`,
          [assetId, siteId],
        );
        const asset = assetRes.rows[0];
        if (!asset) return { error: "not_found" } as const;
        if (asset.state === "retired")
          return { error: "asset_retired" } as const;

        const linkRes = await tx.client.query<{ id: string }>(
          `SELECT id::text FROM asset_part
           WHERE site_id = $1::uuid AND asset_id = $2::uuid AND part_id = $3::uuid
             AND deleted_at IS NULL FOR UPDATE`,
          [siteId, assetId, partId],
        );
        const link = linkRes.rows[0];
        if (!link) return { error: "not_found" } as const;

        await actAs(tx, held, "editSparePartsList");
        await removeRecord(tx, "asset_part", link.id);
        await emitEvent(tx, {
          kind: "part_fit_removed",
          recordTable: "asset",
          recordId: assetId,
          siteId,
          payload: { part_id: partId, asset_part_id: link.id },
          changed: [{ table: "asset_part", id: link.id }],
        });

        return loadAssetPartsView(tx.client, orgId, siteId, assetId, held);
      });
    },

    async listAssetTypeParts(personId, siteId, assetTypeId) {
      const orgId = await visibleSiteOrg(pool, personId, siteId);
      if (!orgId) return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
      return loadAssetTypePartsView(pool, orgId, siteId, assetTypeId, held);
    },

    async addAssetTypePart(personId, siteId, assetTypeId, input) {
      const notes = cleanNotes(input.notes);
      if (notes === "too_long")
        return { error: "bad_request", field: "notes", problem: "too_long" };
      return withActor(pool, personId, async (tx) => {
        const orgId = await visibleSiteOrg(tx.client, personId, siteId);
        if (!orgId) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;
        if (!mayEditAssetTypes(held)) return { error: "role_refused" } as const;

        const typeRes = await tx.client.query<{ id: string }>(
          `SELECT id::text FROM asset_type
           WHERE id = $1::uuid AND organisation_id = $2::uuid AND deleted_at IS NULL`,
          [assetTypeId, orgId],
        );
        if (!typeRes.rows[0]) return { error: "not_found" } as const;

        const partRes = await tx.client.query<{
          id: string;
          site_id: string | null;
        }>(
          `SELECT id::text, site_id::text FROM part
           WHERE id = $1::uuid AND organisation_id = $2::uuid AND deleted_at IS NULL`,
          [input.part_id, orgId],
        );
        const part = partRes.rows[0];
        if (!part) return { error: "not_found" } as const;
        if (part.site_id !== null) return { error: "part_not_shared" } as const;

        if (held.company) {
          await setAuditContext(tx, {
            role: { role: held.company, company: true },
          });
        } else {
          await actAs(tx, held, "editAssetTypes");
        }
        let createdId: string;
        try {
          const row = await createRecord<RecordFields>(tx, "asset_type_part", {
            organisation_id: orgId,
            asset_type_id: assetTypeId,
            part_id: input.part_id,
            notes,
          });
          createdId = row.id;
        } catch (err) {
          if (pgCode(err) === "23505")
            return { error: "already_linked" } as const;
          if (pgMessage(err) === "part_not_shared")
            return { error: "part_not_shared" } as const;
          throw err;
        }

        await emitEvent(tx, {
          kind: "part_fit_linked",
          recordTable: "part",
          recordId: input.part_id,
          siteId: null,
          organisationId: orgId,
          payload: {
            asset_type_id: assetTypeId,
            asset_type_part_id: createdId,
          },
          changed: [{ table: "asset_type_part", id: createdId }],
        });

        const view = await loadAssetTypePartsView(
          tx.client,
          orgId,
          siteId,
          assetTypeId,
          held,
        );
        if ("error" in view) return view;
        return { ...view, asset_type_part_id: createdId };
      });
    },

    async removeAssetTypePart(personId, siteId, assetTypeId, partId) {
      return withActor(pool, personId, async (tx) => {
        const orgId = await visibleSiteOrg(tx.client, personId, siteId);
        if (!orgId) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;
        if (!mayEditAssetTypes(held)) return { error: "role_refused" } as const;

        const linkRes = await tx.client.query<{ id: string }>(
          `SELECT id::text FROM asset_type_part
           WHERE organisation_id = $1::uuid AND asset_type_id = $2::uuid
             AND part_id = $3::uuid AND deleted_at IS NULL FOR UPDATE`,
          [orgId, assetTypeId, partId],
        );
        const link = linkRes.rows[0];
        if (!link) return { error: "not_found" } as const;

        if (held.company) {
          await setAuditContext(tx, {
            role: { role: held.company, company: true },
          });
        } else {
          await actAs(tx, held, "editAssetTypes");
        }
        await removeRecord(tx, "asset_type_part", link.id);
        await emitEvent(tx, {
          kind: "part_fit_removed",
          recordTable: "part",
          recordId: partId,
          siteId: null,
          organisationId: orgId,
          payload: {
            asset_type_id: assetTypeId,
            asset_type_part_id: link.id,
          },
          changed: [{ table: "asset_type_part", id: link.id }],
        });

        return loadAssetTypePartsView(
          tx.client,
          orgId,
          siteId,
          assetTypeId,
          held,
        );
      });
    },
  };
}

function cleanNotes(
  value: string | null | undefined,
): string | null | "too_long" {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > 500) return "too_long";
  return trimmed;
}

async function loadPartDocuments(
  db: Pool | PoolClient,
  partIds: readonly string[],
  held: HeldRoles,
): Promise<Map<string, PartDocumentRef[]>> {
  const byPart = new Map<string, PartDocumentRef[]>();
  if (partIds.length === 0) return byPart;
  const editsSiteDocs = mayDo(held, "editDocuments");
  const editsCompanyDocs =
    held.company !== null &&
    mayDo({ company: held.company, site: [] }, "editDocuments");

  const res = await db.query<{
    part_id: string;
    site_id: string | null;
    id: string;
    title: string;
    keep_on_phones: boolean;
    open_notes: number;
    v_id: string;
    v_number: number;
    v_file_name: string;
    v_mime_type: string;
    v_byte_size: string;
  }>(
    `SELECT d.part_id::text, d.site_id::text, d.id::text, d.title, d.keep_on_phones,
            (SELECT count(*)::int FROM document_note n
             WHERE n.document_id = d.id AND n.settled_at IS NULL) AS open_notes,
            v.id::text AS v_id, v.number AS v_number, v.file_name AS v_file_name,
            v.mime_type AS v_mime_type, v.byte_size::text AS v_byte_size
     FROM document d
     JOIN LATERAL (
       SELECT id, number, file_name, mime_type, byte_size
       FROM document_version
       WHERE document_id = d.id AND verified_at IS NOT NULL
       ORDER BY number DESC LIMIT 1
     ) v ON true
     WHERE d.part_id = ANY ($1::uuid[])
       AND d.archived_at IS NULL AND d.deleted_at IS NULL
     ORDER BY lower(d.title), d.created_at, d.id`,
    [partIds],
  );

  for (const r of res.rows) {
    const canSeeNotes = r.site_id !== null ? editsSiteDocs : editsCompanyDocs;
    const ref: PartDocumentRef = {
      id: r.id,
      title: r.title,
      newest: {
        id: r.v_id,
        number: r.v_number,
        file_name: r.v_file_name,
        mime_type: r.v_mime_type,
        byte_size: Number(r.v_byte_size),
        view: documentViewOf(r.v_mime_type),
      },
      keep_on_phones: r.keep_on_phones,
      phone_availability: phoneAvailabilityOf({
        keep_on_phones: r.keep_on_phones,
        archived_at: null,
      }),
      open_notes: canSeeNotes ? r.open_notes : null,
    };
    const list = byPart.get(r.part_id);
    if (list) list.push(ref);
    else byPart.set(r.part_id, [ref]);
  }
  return byPart;
}

async function loadAssetPartsView(
  db: Pool | PoolClient,
  orgId: string,
  siteId: string,
  assetId: string,
  held: HeldRoles,
): Promise<AssetPartsView | { error: "not_found" }> {
  const assetRes = await db.query<{
    id: string;
    code: string;
    name: string;
    asset_type_id: string | null;
    asset_type_name: string | null;
  }>(
    `SELECT a.id::text, a.code, a.name,
            t.id::text AS asset_type_id, t.name AS asset_type_name
     FROM asset a
     LEFT JOIN asset_type t ON t.id = a.asset_type_id AND t.deleted_at IS NULL
     WHERE a.id = $1::uuid AND a.site_id = $2::uuid AND a.deleted_at IS NULL
       AND a.undone_at IS NULL`,
    [assetId, siteId],
  );
  const asset = assetRes.rows[0];
  if (!asset) return { error: "not_found" };

  const directRes = await db.query<{
    id: string;
    part_id: string;
    notes: string | null;
  }>(
    `SELECT ap.id::text, ap.part_id::text, ap.notes
     FROM asset_part ap
     WHERE ap.site_id = $1::uuid AND ap.asset_id = $2::uuid AND ap.deleted_at IS NULL`,
    [siteId, assetId],
  );

  const inheritedRes = asset.asset_type_id
    ? await db.query<{ id: string; part_id: string; notes: string | null }>(
        `SELECT atp.id::text, atp.part_id::text, atp.notes
         FROM asset_type_part atp
         WHERE atp.organisation_id = $1::uuid AND atp.asset_type_id = $2::uuid
           AND atp.deleted_at IS NULL`,
        [orgId, asset.asset_type_id],
      )
    : { rows: [] };

  const directByPart = new Map(directRes.rows.map((r) => [r.part_id, r]));
  const inheritedByPart = new Map(inheritedRes.rows.map((r) => [r.part_id, r]));
  const partIds = [
    ...new Set([...directByPart.keys(), ...inheritedByPart.keys()]),
  ];

  const summaries = await loadPartsForSite(db, orgId, siteId, { partIds });
  const docsByPart = await loadPartDocuments(
    db,
    summaries.map((p) => p.id),
    held,
  );

  const parts: CompatiblePartView[] = summaries.map((p) => {
    const direct = directByPart.get(p.id) ?? null;
    const inherited = inheritedByPart.get(p.id) ?? null;
    const fitSources: PartFitSource[] = [];
    if (direct) fitSources.push("asset");
    if (inherited) fitSources.push("asset_type");
    const docs = docsByPart.get(p.id) ?? [];
    return {
      ...p,
      asset_specific: direct !== null,
      inherited_from_type: inherited !== null,
      fit_sources: fitSources,
      asset_part_id: direct?.id ?? null,
      asset_type_part_id: inherited?.id ?? null,
      asset_notes: direct?.notes ?? null,
      asset_type_notes: inherited?.notes ?? null,
      document_count: docs.length,
      documents: docs,
    };
  });

  return {
    asset: {
      id: asset.id,
      code: asset.code,
      name: asset.name,
      asset_type:
        asset.asset_type_id && asset.asset_type_name
          ? { id: asset.asset_type_id, name: asset.asset_type_name }
          : null,
    },
    parts,
    can_edit_asset_parts: mayDo(held, "editSparePartsList"),
    can_edit_type_parts: mayEditAssetTypes(held),
  };
}

async function loadAssetTypePartsView(
  db: Pool | PoolClient,
  orgId: string,
  siteId: string,
  assetTypeId: string,
  held: HeldRoles,
): Promise<AssetTypePartsView | { error: "not_found" }> {
  const typeRes = await db.query<{ id: string; name: string }>(
    `SELECT id::text, name FROM asset_type
     WHERE id = $1::uuid AND organisation_id = $2::uuid AND deleted_at IS NULL`,
    [assetTypeId, orgId],
  );
  const typeRow = typeRes.rows[0];
  if (!typeRow) return { error: "not_found" };

  const linkRes = await db.query<{
    id: string;
    part_id: string;
    notes: string | null;
  }>(
    `SELECT id::text, part_id::text, notes
     FROM asset_type_part
     WHERE organisation_id = $1::uuid AND asset_type_id = $2::uuid AND deleted_at IS NULL`,
    [orgId, assetTypeId],
  );
  const byPart = new Map(linkRes.rows.map((r) => [r.part_id, r]));
  const summaries = await loadPartsForSite(db, orgId, siteId, {
    partIds: [...byPart.keys()],
  });
  const docsByPart = await loadPartDocuments(
    db,
    summaries.map((p) => p.id),
    held,
  );

  const parts: AssetTypePartView[] = summaries.map((p) => {
    const link = byPart.get(p.id)!;
    const docs = docsByPart.get(p.id) ?? [];
    return {
      ...p,
      asset_type_part_id: link.id,
      notes: link.notes,
      document_count: docs.length,
      documents: docs,
    };
  });

  return {
    asset_type: typeRow,
    parts,
    can_edit_type_parts: mayEditAssetTypes(held),
  };
}
