import { randomUUID } from "node:crypto";
import {
  createRecord,
  type RecordFields,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import type { Pool, PoolClient } from "pg";
import { actAs, mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { emitEvent } from "./events.ts";
import {
  costPartReceipt,
  decimalText,
  decimalUnits,
} from "./part-movement-ledger.ts";
import { readHoleLayers, saveFilledHoles } from "./part-movements.ts";
import {
  lockPartReservations,
  reconcilePartBinReservations,
} from "./part-reservation-store.ts";
import { roundQty } from "./stock-quantity.ts";

export { roundQty } from "./stock-quantity.ts";

/**
 * Opening stock balances and per-site moving-average cost books (#1105,
 * Parts rule 9, Import rules 1 & 7, Notifications rule 12).
 *
 * - Mixed batches post valid rows once, withhold rows with missing or invalid
 *   costs without inventing a cost, accept explicit 0 cost, and reconcile
 *   posted + skipped + withheld rows back to the source batch.
 * - Each site keeps its own cost book (`part_site_cost`) and currency.
 * - Imported opening entries run with `hum.source = 'import'`, keeping them
 *   silent under Notifications rule 12 while recording audit history.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAX_QTY = 999_999_999.999;
const MAX_UNIT_COST = 9_999_999_999.9999;
const MAX_BATCH_ROWS = 1000;

export type OpeningBalanceSource = "import" | "person";

export interface OpeningBalanceRowInput {
  source_ref?: string | null;
  serial_number?: string;
  part_id: string;
  bin_id: string;
  quantity: number | string;
  unit_cost?: number | string | null;
  note?: string | null;
}

export interface OpeningBalanceBatchInput {
  source?: OpeningBalanceSource;
  rows: readonly OpeningBalanceRowInput[];
}

export type OpeningBalanceWithholdReason =
  | "missing_cost"
  | "invalid_cost"
  | "invalid_quantity"
  | "invalid_serial_number"
  | "balance_out_of_range"
  | "invalid_source_ref"
  | "note_too_long"
  | "part_not_found"
  | "bin_not_found";

export interface OpeningBalanceRowOutcome {
  row_index: number;
  source_ref: string | null;
  part_id: string | null;
  bin_id: string | null;
  status: "posted" | "skipped" | "withheld";
  reason: OpeningBalanceWithholdReason | "already_posted" | null;
  entry_id: string | null;
  quantity: number | null;
  unit_cost: number | null;
  total_value: number | null;
  currency: string;
}

export interface OpeningBalanceReconciliation {
  source_rows: number;
  posted_count: number;
  skipped_count: number;
  withheld_count: number;
  reconciled: boolean;
  posted_quantity: number;
  posted_value: number;
  skipped_quantity: number;
  skipped_value: number;
  withheld_quantity: number;
}

export interface OpeningBalanceBatchResult {
  batch_id: string;
  site_id: string;
  currency: string;
  source: OpeningBalanceSource;
  reconciliation: OpeningBalanceReconciliation;
  rows: readonly OpeningBalanceRowOutcome[];
}

export interface OpeningBalanceEntrySummary {
  id: string;
  batch_id: string;
  source_ref: string | null;
  part_id: string;
  part_code: string;
  part_name: string;
  storeroom_id: string;
  storeroom_name: string;
  bin_id: string;
  bin_name: string;
  quantity: number;
  unit_cost: number;
  total_value: number;
  currency: string;
  note: string | null;
  created_at: string;
  created_by: string;
}

export interface OpeningBalanceBinContribution {
  bin_id: string;
  bin_name: string;
  storeroom_id: string;
  storeroom_name: string;
  opening_quantity: number;
  opening_value: number;
}

export interface OpeningBalancePartBook {
  part_id: string;
  part_code: string;
  part_name: string;
  currency: string;
  on_hand: number;
  stock_value: number;
  average_cost: number;
  opening_value: number;
  has_cost_basis: boolean;
  bins: readonly OpeningBalanceBinContribution[];
}

export interface OpeningBalanceListResult {
  site_id: string;
  currency: string;
  site_summary: {
    entry_count: number;
    total_opening_quantity: number;
    total_opening_value: number;
  };
  parts: readonly OpeningBalancePartBook[];
  entries: readonly OpeningBalanceEntrySummary[];
}

export type OpeningBalanceError =
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "bad_request"; field?: string; problem?: string };

export interface OpeningBalancesService {
  postBatch(
    personId: string,
    siteId: string,
    input: OpeningBalanceBatchInput,
  ): Promise<OpeningBalanceBatchResult | OpeningBalanceError>;
  list(
    personId: string,
    siteId: string,
    opts?: { partId?: string },
  ): Promise<OpeningBalanceListResult | OpeningBalanceError>;
}

export function roundMoney(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function parseOpeningQuantity(
  raw: unknown,
): { ok: true; value: number } | { ok: false; reason: "invalid_quantity" } {
  let n: number;
  if (typeof raw === "number") {
    n = raw;
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") return { ok: false, reason: "invalid_quantity" };
    n = Number(trimmed);
  } else {
    return { ok: false, reason: "invalid_quantity" };
  }
  if (!Number.isFinite(n) || n <= 0 || n > MAX_QTY)
    return { ok: false, reason: "invalid_quantity" };
  const rounded = roundQty(n);
  if (rounded <= 0) return { ok: false, reason: "invalid_quantity" };
  return { ok: true, value: rounded };
}

export function parseOpeningUnitCost(
  raw: unknown,
):
  | { ok: true; value: number }
  | { ok: false; reason: "missing_cost" | "invalid_cost" } {
  if (raw === undefined || raw === null) {
    return { ok: false, reason: "missing_cost" };
  }
  let n: number;
  if (typeof raw === "number") {
    n = raw;
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") return { ok: false, reason: "missing_cost" };
    n = Number(trimmed);
  } else {
    return { ok: false, reason: "invalid_cost" };
  }
  if (!Number.isFinite(n) || n < 0 || n > MAX_UNIT_COST) {
    return { ok: false, reason: "invalid_cost" };
  }
  return { ok: true, value: roundMoney(n) };
}

async function visibleSite(
  db: Pool | PoolClient,
  personId: string,
  siteId: string,
): Promise<{ organisation_id: string; currency: string } | null> {
  const res = await db.query<{ organisation_id: string; currency: string }>(
    `SELECT s.organisation_id::text, s.currency
     FROM site s
     WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  return res.rows[0] ?? null;
}

export function createOpeningBalancesService({
  pool,
}: {
  pool: Pool;
}): OpeningBalancesService {
  return {
    async postBatch(personId, siteId, input) {
      if (!Array.isArray(input.rows) || input.rows.length === 0) {
        return { error: "bad_request", field: "rows", problem: "required" };
      }
      if (input.rows.length > MAX_BATCH_ROWS) {
        return { error: "bad_request", field: "rows", problem: "too_many" };
      }
      const source: OpeningBalanceSource = input.source ?? "import";
      if (source !== "import" && source !== "person") {
        return { error: "bad_request", field: "source", problem: "invalid" };
      }

      return withActor(pool, personId, async (tx) => {
        const site = await visibleSite(tx.client, personId, siteId);
        if (!site) return { error: "not_found" } as const;
        const held = await rolesAt(tx.client, personId, siteId);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" } as const;
        if (!mayDo(held, "bookOpeningBalances"))
          return { error: "role_refused" } as const;

        await actAs(tx, held, "bookOpeningBalances");
        if (source === "import") {
          await setAuditContext(tx, { source: "import" });
        }

        // Serialize opening batches and reservation changes before locking bins.
        await lockPartReservations(tx, siteId);

        const batchId = randomUUID();
        const outcomes: OpeningBalanceRowOutcome[] = [];
        const changedBins = new Set<string>();
        let postedCount = 0;
        let skippedCount = 0;
        let withheldCount = 0;
        let postedQty = 0;
        let postedValue = 0;
        let skippedQty = 0;
        let skippedValue = 0;
        let withheldQty = 0;

        for (let i = 0; i < input.rows.length; i++) {
          const raw = input.rows[i] as OpeningBalanceRowInput | undefined;
          const rawSourceRef =
            typeof raw?.source_ref === "string"
              ? raw.source_ref.trim() || null
              : null;
          const rawPartId =
            typeof raw?.part_id === "string" ? raw.part_id.trim() : null;
          const rawBinId =
            typeof raw?.bin_id === "string" ? raw.bin_id.trim() : null;
          const parsedQty = parseOpeningQuantity(raw?.quantity);
          const parsedCost = parseOpeningUnitCost(raw?.unit_cost);
          const rawNote =
            raw?.note === undefined || raw?.note === null
              ? null
              : typeof raw.note === "string"
                ? raw.note.trim() || null
                : null;

          const withhold = (
            reason: OpeningBalanceWithholdReason,
          ): OpeningBalanceRowOutcome => {
            withheldCount += 1;
            if (parsedQty.ok)
              withheldQty = roundQty(withheldQty + parsedQty.value);
            return {
              row_index: i,
              source_ref: rawSourceRef,
              part_id: rawPartId,
              bin_id: rawBinId,
              status: "withheld",
              reason,
              entry_id: null,
              quantity: parsedQty.ok ? parsedQty.value : null,
              unit_cost: parsedCost.ok ? parsedCost.value : null,
              total_value: null,
              currency: site.currency,
            };
          };

          if (
            (rawSourceRef === null &&
              (source === "import" || raw?.source_ref != null)) ||
            (rawSourceRef !== null && rawSourceRef.length > 200)
          ) {
            outcomes.push(withhold("invalid_source_ref"));
            continue;
          }
          if (rawNote !== null && rawNote.length > 500) {
            outcomes.push(withhold("note_too_long"));
            continue;
          }

          // Idempotency check (Import rule 3): skip already-posted source_ref without updating or duplicating.
          if (rawSourceRef !== null) {
            const existingRef = await tx.client.query<{
              id: string;
              part_id: string;
              bin_id: string;
              quantity: string;
              unit_cost: string;
              total_value: string;
              currency: string;
            }>(
              `SELECT id::text, part_id::text, bin_id::text,
                      quantity::text, unit_cost::text, total_value::text, currency
               FROM part_opening_balance
               WHERE site_id = $1::uuid AND source_ref = $2 AND deleted_at IS NULL`,
              [siteId, rawSourceRef],
            );
            const dup = existingRef.rows[0];
            if (dup) {
              const dupQty = roundQty(Number(dup.quantity));
              const dupCost = roundMoney(Number(dup.unit_cost));
              const dupVal = roundMoney(Number(dup.total_value));
              skippedCount += 1;
              skippedQty = roundQty(skippedQty + dupQty);
              skippedValue = roundMoney(skippedValue + dupVal);
              outcomes.push({
                row_index: i,
                source_ref: rawSourceRef,
                part_id: dup.part_id,
                bin_id: dup.bin_id,
                status: "skipped",
                reason: "already_posted",
                entry_id: dup.id,
                quantity: dupQty,
                unit_cost: dupCost,
                total_value: dupVal,
                currency: dup.currency,
              });
              continue;
            }
          }

          // Validate quantity and cost (Import rule 7: hold missing cost, accept explicit 0).
          if (!parsedQty.ok) {
            outcomes.push(withhold(parsedQty.reason));
            continue;
          }
          if (!parsedCost.ok) {
            outcomes.push(withhold(parsedCost.reason));
            continue;
          }
          if (!rawPartId || !UUID.test(rawPartId)) {
            outcomes.push(withhold("part_not_found"));
            continue;
          }
          if (!rawBinId || !UUID.test(rawBinId)) {
            outcomes.push(withhold("bin_not_found"));
            continue;
          }

          const partRes = await tx.client.query<{
            id: string;
            code: string;
            tracks_serial_spares: boolean;
          }>(
            `SELECT id::text, code, tracks_serial_spares
             FROM part
             WHERE id = $1::uuid AND organisation_id = $2::uuid
               AND (site_id IS NULL OR site_id = $3::uuid)
               AND deleted_at IS NULL`,
            [rawPartId.toLowerCase(), site.organisation_id, siteId],
          );
          const partRow = partRes.rows[0];
          if (!partRow) {
            outcomes.push(withhold("part_not_found"));
            continue;
          }

          const binRes = await tx.client.query<{
            id: string;
            storeroom_id: string;
          }>(
            `SELECT sb.id::text, sb.storeroom_id::text
             FROM storeroom_bin sb
             JOIN storeroom sr ON sr.id = sb.storeroom_id AND sr.deleted_at IS NULL
             WHERE sb.id = $1::uuid AND sb.site_id = $2::uuid AND sb.deleted_at IS NULL`,
            [rawBinId.toLowerCase(), siteId],
          );
          const binRow = binRes.rows[0];
          if (!binRow) {
            outcomes.push(withhold("bin_not_found"));
            continue;
          }

          const serial =
            typeof raw?.serial_number === "string"
              ? raw.serial_number.trim()
              : "";
          if (
            raw?.serial_number !== undefined ||
            partRow.tracks_serial_spares
          ) {
            if (
              !partRow.tracks_serial_spares ||
              !serial ||
              serial.length > 120 ||
              parsedQty.value !== 1
            ) {
              outcomes.push(withhold("invalid_serial_number"));
              continue;
            }
            await tx.client.query(
              "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
              [`serial-spare:${partRow.id}:${serial}`],
            );
            const duplicate = await tx.client.query(
              `SELECT 1 FROM part_opening_balance WHERE part_id = $1 AND serial_number = $2
               UNION ALL SELECT 1 FROM part_movement WHERE part_id = $1 AND serial_number = $2 LIMIT 1`,
              [partRow.id, serial],
            );
            if (duplicate.rowCount) {
              outcomes.push(withhold("invalid_serial_number"));
              continue;
            }
          }

          const qty = parsedQty.value;
          const unitCost = parsedCost.value;

          // Upsert part_bin so stock quantities are immediately visible in part/bin queries.
          const existingBin = await tx.client.query<{
            id: string;
            on_hand: string;
          }>(
            `SELECT id::text, on_hand::text
             FROM part_bin
             WHERE part_id = $1::uuid AND bin_id = $2::uuid AND deleted_at IS NULL
             FOR UPDATE`,
            [partRow.id, binRow.id],
          );
          // Upsert site-level moving-average cost book (part_site_cost).
          const existingCost = await tx.client.query<{
            id: string;
            on_hand: string;
            stock_value: string;
            opening_value: string;
            variance: string;
          }>(
            `SELECT id::text, on_hand::text, stock_value::text, opening_value::text, variance::text
             FROM part_site_cost
             WHERE site_id = $1::uuid AND part_id = $2::uuid AND deleted_at IS NULL
             FOR UPDATE`,
            [siteId, partRow.id],
          );

          const previous = existingCost.rows[0];
          const units = decimalUnits(qty.toFixed(3), 3);
          const price = decimalUnits(unitCost.toFixed(4), 4);
          const receiptValue = (units * price + 500n) / 1000n;
          const binOnHand =
            decimalUnits(existingBin.rows[0]?.on_hand ?? "0", 3) + units;
          const priorValue = decimalUnits(previous?.stock_value ?? "0", 4);
          const next = costPartReceipt(
            {
              onHand: decimalUnits(previous?.on_hand ?? "0", 3),
              value: priorValue,
              average: null,
            },
            units,
            { receiptUnitCost: price, receiptValue },
            await readHoleLayers(tx, siteId, partRow.id),
          );
          const openingValue =
            decimalUnits(previous?.opening_value ?? "0", 4) + receiptValue;
          const variance =
            decimalUnits(previous?.variance ?? "0", 4) +
            receiptValue +
            priorValue -
            next.value;
          const within = (value: bigint, limit: bigint) =>
            value > -limit && value < limit;
          if (
            !within(binOnHand, 10n ** 14n) ||
            !within(next.onHand, 10n ** 14n) ||
            !within(next.average, 10n ** 14n) ||
            ![next.value, openingValue, variance].every((amount) =>
              within(amount, 10n ** 16n),
            )
          ) {
            outcomes.push(withhold("balance_out_of_range"));
            continue;
          }
          const rowMoney = decimalText(receiptValue, 4);
          const rowValue = Number(rowMoney);
          const costFields = {
            on_hand: decimalText(next.onHand, 3),
            stock_value: decimalText(next.value, 4),
            average_cost: decimalText(next.average, 4),
            opening_value: decimalText(openingValue, 4),
            variance: decimalText(variance, 4),
            has_cost_basis: true,
          };
          await saveFilledHoles(tx, next.filled);

          let partBinId: string;
          if (existingBin.rows[0]) {
            partBinId = existingBin.rows[0].id;
            await updateRecord(tx, "part_bin", partBinId, {
              on_hand: decimalText(binOnHand, 3),
            });
          } else {
            const createdBin = await createRecord<RecordFields>(
              tx,
              "part_bin",
              {
                site_id: siteId,
                storeroom_id: binRow.storeroom_id,
                bin_id: binRow.id,
                part_id: partRow.id,
                on_hand: qty,
              },
            );
            partBinId = createdBin.id;
          }
          changedBins.add(partBinId);

          if (previous) {
            await updateRecord(tx, "part_site_cost", previous.id, costFields);
          } else {
            await createRecord<RecordFields>(tx, "part_site_cost", {
              site_id: siteId,
              part_id: partRow.id,
              currency: site.currency,
              ...costFields,
            });
          }

          const entry = await createRecord<RecordFields>(
            tx,
            "part_opening_balance",
            {
              site_id: siteId,
              storeroom_id: binRow.storeroom_id,
              bin_id: binRow.id,
              part_id: partRow.id,
              part_bin_id: partBinId,
              batch_id: batchId,
              source_ref: rawSourceRef,
              quantity: qty,
              unit_cost: unitCost,
              total_value: rowMoney,
              currency: site.currency,
              note: rawNote,
              ...(serial && { serial_number: serial }),
            },
          );

          // Notifications rule 12: emitEvent is a no-op when hum.source = 'import'.
          // Even for direct 'person' posts, part_opening_balance_posted tells nobody
          // and carries no cost figures (Notifications rule 8).
          await emitEvent(tx, {
            kind: "part_opening_balance_posted",
            recordId: partRow.id,
            siteId,
            payload: {
              code: partRow.code,
              storeroom_id: binRow.storeroom_id,
              bin_id: binRow.id,
              batch_id: batchId,
            },
          });

          postedCount += 1;
          postedQty = roundQty(postedQty + qty);
          postedValue = roundMoney(postedValue + rowValue);
          outcomes.push({
            row_index: i,
            source_ref: rawSourceRef,
            part_id: partRow.id,
            bin_id: binRow.id,
            status: "posted",
            reason: null,
            entry_id: entry.id,
            quantity: qty,
            unit_cost: unitCost,
            total_value: rowValue,
            currency: site.currency,
          });
        }

        for (const id of changedBins)
          await reconcilePartBinReservations(tx, siteId, id);
        const sourceRows = input.rows.length;
        return {
          batch_id: batchId,
          site_id: siteId,
          currency: site.currency,
          source,
          reconciliation: {
            source_rows: sourceRows,
            posted_count: postedCount,
            skipped_count: skippedCount,
            withheld_count: withheldCount,
            reconciled:
              sourceRows === postedCount + skippedCount + withheldCount,
            posted_quantity: postedQty,
            posted_value: postedValue,
            skipped_quantity: skippedQty,
            skipped_value: skippedValue,
            withheld_quantity: withheldQty,
          },
          rows: outcomes,
        };
      });
    },

    async list(personId, siteId, opts = {}) {
      const site = await visibleSite(pool, personId, siteId);
      if (!site) return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };

      const partFilter = opts.partId?.trim();
      if (partFilter && !UUID.test(partFilter)) return { error: "not_found" };

      const params: unknown[] = [siteId];
      const partClause = partFilter
        ? (() => {
            params.push(partFilter.toLowerCase());
            return ` AND ob.part_id = $${params.length}::uuid`;
          })()
        : "";

      const entriesRes = await pool.query<{
        id: string;
        batch_id: string;
        source_ref: string | null;
        part_id: string;
        part_code: string;
        part_name: string;
        storeroom_id: string;
        storeroom_name: string;
        bin_id: string;
        bin_name: string;
        quantity: string;
        unit_cost: string;
        total_value: string;
        currency: string;
        note: string | null;
        created_at: Date;
        created_by: string;
      }>(
        `SELECT ob.id::text, ob.batch_id::text, ob.source_ref,
                ob.part_id::text, p.code AS part_code, p.name AS part_name,
                ob.storeroom_id::text, sr.name AS storeroom_name,
                ob.bin_id::text, sb.name AS bin_name,
                ob.quantity::text, ob.unit_cost::text, ob.total_value::text,
                ob.currency, ob.note, ob.created_at, ob.created_by
         FROM part_opening_balance ob
         JOIN part p ON p.id = ob.part_id
         JOIN storeroom sr ON sr.id = ob.storeroom_id
         JOIN storeroom_bin sb ON sb.id = ob.bin_id
         WHERE ob.site_id = $1::uuid AND ob.deleted_at IS NULL${partClause}
         ORDER BY ob.created_at ASC, ob.id ASC`,
        params,
      );

      const costParams: unknown[] = [siteId];
      const costPartClause = partFilter
        ? (() => {
            costParams.push(partFilter.toLowerCase());
            return ` AND psc.part_id = $${costParams.length}::uuid`;
          })()
        : "";
      const costsRes = await pool.query<{
        part_id: string;
        part_code: string;
        part_name: string;
        currency: string;
        on_hand: string;
        stock_value: string;
        average_cost: string;
        opening_value: string;
        has_cost_basis: boolean;
      }>(
        `SELECT psc.part_id::text, p.code AS part_code, p.name AS part_name,
                psc.currency, psc.on_hand::text, psc.stock_value::text,
                psc.average_cost::text, psc.opening_value::text, psc.has_cost_basis
         FROM part_site_cost psc
         JOIN part p ON p.id = psc.part_id
         WHERE psc.site_id = $1::uuid AND psc.deleted_at IS NULL${costPartClause}
         ORDER BY lower(p.name), p.code, p.id`,
        costParams,
      );

      let totalQty = 0;
      let totalVal = 0;
      const binsByPart = new Map<
        string,
        Map<string, OpeningBalanceBinContribution>
      >();

      const entries: OpeningBalanceEntrySummary[] = entriesRes.rows.map((r) => {
        const q = roundQty(Number(r.quantity));
        const uc = roundMoney(Number(r.unit_cost));
        const tv = roundMoney(Number(r.total_value));
        totalQty = roundQty(totalQty + q);
        totalVal = roundMoney(totalVal + tv);

        let partBins = binsByPart.get(r.part_id);
        if (!partBins) {
          partBins = new Map();
          binsByPart.set(r.part_id, partBins);
        }
        const prevBin = partBins.get(r.bin_id);
        if (prevBin) {
          partBins.set(r.bin_id, {
            ...prevBin,
            opening_quantity: roundQty(prevBin.opening_quantity + q),
            opening_value: roundMoney(prevBin.opening_value + tv),
          });
        } else {
          partBins.set(r.bin_id, {
            bin_id: r.bin_id,
            bin_name: r.bin_name,
            storeroom_id: r.storeroom_id,
            storeroom_name: r.storeroom_name,
            opening_quantity: q,
            opening_value: tv,
          });
        }

        return {
          id: r.id,
          batch_id: r.batch_id,
          source_ref: r.source_ref,
          part_id: r.part_id,
          part_code: r.part_code,
          part_name: r.part_name,
          storeroom_id: r.storeroom_id,
          storeroom_name: r.storeroom_name,
          bin_id: r.bin_id,
          bin_name: r.bin_name,
          quantity: q,
          unit_cost: uc,
          total_value: tv,
          currency: r.currency,
          note: r.note,
          created_at: r.created_at.toISOString(),
          created_by: r.created_by,
        };
      });

      const parts: OpeningBalancePartBook[] = costsRes.rows.map((c) => ({
        part_id: c.part_id,
        part_code: c.part_code,
        part_name: c.part_name,
        currency: c.currency,
        on_hand: roundQty(Number(c.on_hand)),
        stock_value: roundMoney(Number(c.stock_value)),
        average_cost: roundMoney(Number(c.average_cost)),
        opening_value: roundMoney(Number(c.opening_value)),
        has_cost_basis: c.has_cost_basis,
        bins: [...(binsByPart.get(c.part_id)?.values() ?? [])],
      }));

      return {
        site_id: siteId,
        currency: site.currency,
        site_summary: {
          entry_count: entries.length,
          total_opening_quantity: totalQty,
          total_opening_value: totalVal,
        },
        parts,
        entries,
      };
    },
  };
}
