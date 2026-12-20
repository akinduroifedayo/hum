import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import type { Pool, PoolClient } from "pg";
import { actAs, heldList, mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { emitEvent } from "./events.ts";
import { readPartCloseOut } from "./part-close-out.ts";
import { reconcileWithPostedCount } from "./part-count-reconciliation.ts";
import { queueCountTimingReview } from "./part-count-timing-review.ts";
import type { PartMovementInput } from "./part-movement-input.ts";
import {
  costPartIssue,
  costPartReturn,
  decimalText,
  decimalUnits,
  type PartHole,
} from "./part-movement-ledger.ts";
import {
  consumePartReservations,
  lockPartReservations,
  reconcilePartBinReservations,
} from "./part-reservation-store.ts";
import { type PartUsageScope, readPartUsage } from "./part-usage.ts";
import { readStockTargetSuggestion } from "./stock-target-suggestion.ts";

type Db = Pool | PoolClient;

interface Target {
  work_order_id: string | null;
  checkpoint_id: string | null;
  asset_id: string | null;
  location_id: string | null;
  cost_centre: string | null;
  reason: string | null;
}

interface Movement extends RecordFields, Target {
  site_id: string;
  part_id: string;
  part_bin_id: string;
  issue_id: string | null;
  serial_number: string | null;
  quantity: string;
  unit_cost: string;
  amount: string;
  variance: string;
  receipt_unit_cost: string | null;
  counted_in_id: string | null;
  currency: string;
  no_cost: boolean;
  pending: boolean;
  made_at: Date;
  created_at: Date;
  created_by: string;
  recharged_asset_id: string | null;
  recharged_location_id: string | null;
  recharged_cost_centre: string | null;
}

interface Issue extends Movement {
  returned: string;
}

type MovementError = {
  error:
    | "bad_request"
    | "not_found"
    | "role_refused"
    | "work_order_locked"
    | "asset_retired"
    | "id_taken"
    | "serial_spare_requires_release"
    | "serial_spare_issue_cost_missing"
    | "return_quantity"
    | "part_balance_changed";
};

type LateMovement = {
  reason: "access_ended" | "closed" | "cancelled" | "completed" | "retired";
  at: Date;
};
interface Options {
  madeAt?: Date | null;
  offline?: boolean;
  deviceId?: string;
  seenStatus?: number | undefined;
  accessEndedAt?: Date;
}

const qty = (value: string) => decimalUnits(value, 3);
const money = (value: string) => decimalUnits(value, 4);
const quantityText = (value: bigint) => decimalText(value, 3);
const moneyText = (value: bigint) => decimalText(value, 4);
const movementView = (row: Movement) => ({
  id: row.id,
  site_id: row.site_id,
  part_id: row.part_id,
  part_bin_id: row.part_bin_id,
  issue_id: row.issue_id,
  ...(row.serial_number && { serial_number: row.serial_number }),
  work_order_id: row.work_order_id,
  checkpoint_id: row.checkpoint_id,
  asset_id: row.asset_id,
  location_id: row.location_id,
  cost_centre: row.cost_centre,
  reason: row.reason,
  quantity: Number(row.quantity),
  unit_cost: row.unit_cost,
  amount: row.amount,
  variance: row.variance,
  ...(row.counted_in_id ? { counted_in_id: row.counted_in_id } : {}),
  receipt_unit_cost: row.receipt_unit_cost,
  currency: row.currency,
  no_cost: row.no_cost,
  pending: row.pending,
  made_at: row.made_at,
  created_at: row.created_at,
  created_by: row.created_by,
  recharged_asset_id: row.recharged_asset_id,
  recharged_location_id: row.recharged_location_id,
  recharged_cost_centre: row.recharged_cost_centre,
});

function issueView(row: Issue) {
  return {
    ...movementView(row),
    returned_quantity: Number(row.returned),
    remaining_quantity: Number(qty(row.quantity) - qty(row.returned)) / 1000,
  };
}

const issueColumns = `i.*, coalesce((
  SELECT sum(r.quantity) FROM part_movement r WHERE r.issue_id = i.id
), 0)::text AS returned`;

async function readIssue(db: Db, site: string, id: string) {
  return (
    await db.query<Issue>(
      `SELECT ${issueColumns} FROM part_movement i
       WHERE i.site_id = $1 AND i.id = $2 AND i.issue_id IS NULL`,
      [site, id],
    )
  ).rows[0];
}

async function access(db: Db, person: string, site: string) {
  const found = await db.query<{ currency: string }>(
    `SELECT s.currency FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
    [person, site],
  );
  const siteRow = found.rows[0];
  if (!siteRow) return null;
  const roles = await rolesAt(db, person, site);
  return mayDo(roles, "readSiteRecords") ? { ...siteRow, roles } : null;
}

function targetOf(row: Target): Target {
  const {
    work_order_id,
    checkpoint_id,
    asset_id,
    location_id,
    cost_centre,
    reason,
  } = row;
  return {
    work_order_id,
    checkpoint_id,
    asset_id,
    location_id,
    cost_centre,
    reason,
  };
}

async function resolveTarget(
  tx: ActorTx,
  site: string,
  input: PartMovementInput,
  issue: Issue | undefined,
  options: Options,
): Promise<{ target: Target; late: LateMovement | null } | MovementError> {
  let target = issue ? targetOf(issue) : null;
  const orderId =
    target?.work_order_id ?? (input.kind === "issue" ? input.order : null);
  const checkpointId =
    target?.checkpoint_id ?? (input.kind === "issue" ? input.checkpoint : null);
  const order = orderId
    ? (
        await tx.client.query<{
          status: string;
          status_since: Date;
          status_version: number;
          asset_id: string | null;
          location_id: string | null;
          route: boolean;
          completed_by: string | null;
        }>(
          `SELECT w.status, w.status_since, coalesce((w.field_versions->>'status')::int, 1) AS status_version,
       w.asset_id, w.location_id, EXISTS (SELECT 1 FROM pm p WHERE p.id = w.pm_id AND p.kind = 'route') AS route,
       (SELECT e.created_by FROM work_order_event e WHERE e.work_order_id = w.id AND e.to_status = 'complete'
        ORDER BY e.sync_seq DESC LIMIT 1) AS completed_by
     FROM work_order w WHERE w.site_id = $1 AND w.id = $2 AND w.deleted_at IS NULL FOR NO KEY UPDATE`,
          [site, orderId],
        )
      ).rows[0]
    : undefined;
  if (orderId && !order) return { error: "not_found" };
  if (!target && Boolean(checkpointId) !== Boolean(order?.route))
    return { error: "bad_request" };
  const stop =
    checkpointId && !target
      ? (
          await tx.client.query<{ asset_id: string }>(
            `SELECT asset_id FROM work_order_checkpoint
     WHERE id = $1 AND work_order_id = $2 AND site_id = $3 AND deleted_at IS NULL
       AND (state = 'active' OR $4::boolean) FOR SHARE`,
            [checkpointId, orderId, site, options.offline === true],
          )
        ).rows[0]
      : undefined;
  if (checkpointId && !stop && !target) return { error: "not_found" };

  const assetId =
    target?.asset_id ??
    stop?.asset_id ??
    order?.asset_id ??
    (input.kind === "issue" ? input.asset : null);
  const asset = assetId
    ? (
        await tx.client.query<{
          state: string;
          location_id: string;
          updated_at: Date;
        }>(
          `SELECT state, location_id, updated_at FROM asset
     WHERE site_id = $1 AND id = $2 AND deleted_at IS NULL FOR SHARE`,
          [site, assetId],
        )
      ).rows[0]
    : undefined;
  if (assetId && !asset) return { error: "not_found" };
  let late: LateMovement | null = null;
  if (asset?.state === "retired") {
    if (!options.offline && input.kind === "issue")
      return { error: "asset_retired" };
    if (options.offline) late = { reason: "retired", at: asset.updated_at };
  }
  if (!late && (order?.status === "closed" || order?.status === "cancelled")) {
    if (!options.offline && input.kind === "issue")
      return { error: "work_order_locked" };
    if (options.offline)
      late = { reason: order.status, at: order.status_since };
  }
  if (
    !late &&
    options.offline &&
    order?.status === "complete" &&
    options.seenStatus !== undefined &&
    options.seenStatus < order.status_version &&
    order.completed_by !== null &&
    order.completed_by !== tx.actor
  )
    late = { reason: "completed", at: order.status_since };
  if (!late && options.accessEndedAt)
    late = { reason: "access_ended", at: options.accessEndedAt };
  if (!target && input.kind === "issue") {
    target = {
      work_order_id: orderId,
      checkpoint_id: checkpointId,
      asset_id: assetId,
      location_id: asset?.location_id ?? order?.location_id ?? null,
      cost_centre: input.centre,
      reason: input.reason,
    };
  }
  return target ? { target, late } : { error: "not_found" };
}

function sameIntent(kept: Movement, input: PartMovementInput) {
  if (qty(kept.quantity) !== BigInt(input.quantity)) return false;
  if (input.kind === "return") return kept.issue_id === input.issue;
  return (
    kept.issue_id === null &&
    kept.part_bin_id === input.bin &&
    kept.serial_number === (input.serialNumber ?? null) &&
    kept.work_order_id === input.order &&
    kept.checkpoint_id === input.checkpoint &&
    (input.order !== null || kept.asset_id === input.asset) &&
    kept.cost_centre === input.centre &&
    kept.reason === input.reason
  );
}

async function movementResult(db: Db, row: Movement) {
  const issue = await readIssue(db, row.site_id, row.issue_id ?? row.id);
  const bin = (
    await db.query<{ on_hand: string; needs_count: boolean }>(
      "SELECT on_hand, needs_count FROM part_bin WHERE id = $1",
      [row.part_bin_id],
    )
  ).rows[0];
  if (!issue || !bin) throw new Error("part movement missing its issue or bin");
  return {
    issue: issueView(issue),
    movement: movementView(row),
    on_hand: Number(bin.on_hand),
    needs_count: bin.needs_count,
  };
}

export async function readCostBook(tx: ActorTx, site: string, part: string) {
  return (
    await tx.client.query<{
      id: string;
      version: number;
      currency: string;
      on_hand: string;
      stock_value: string;
      average_cost: string;
      variance: string;
      has_cost_basis: boolean;
    }>(
      `SELECT id, version, currency, on_hand, stock_value, average_cost, variance, has_cost_basis
     FROM part_site_cost WHERE site_id = $1 AND part_id = $2 AND deleted_at IS NULL FOR NO KEY UPDATE`,
      [site, part],
    )
  ).rows[0];
}

export async function readHoleLayers(
  tx: ActorTx,
  site: string,
  part: string,
): Promise<PartHole[]> {
  const { rows } = await tx.client.query<{
    issue_id: string;
    remaining: string;
    unit_cost: string;
  }>(
    `SELECT h.id AS issue_id, h.remaining, i.unit_cost FROM part_issue_hole h
     JOIN part_movement i ON i.id = h.id
     WHERE h.site_id = $1 AND h.part_id = $2 AND h.remaining > 0 ORDER BY h.position`,
    [site, part],
  );
  return rows.map((row) => ({
    issue: row.issue_id,
    remaining: qty(row.remaining),
    unitCost: money(row.unit_cost),
  }));
}

export async function applyPartMovement(
  tx: ActorTx,
  site: string,
  input: PartMovementInput,
  options: Options = {},
) {
  return postPartMovement(tx, site, input, options);
}

export async function postSerialSpareRelease(
  tx: ActorTx,
  site: string,
  releaseId: string,
  issueId: string,
) {
  return postPartMovement(
    tx,
    site,
    { kind: "return", id: releaseId, issue: issueId, quantity: 1000, seen: 0 },
    {},
    true,
  );
}

async function postPartMovement(
  tx: ActorTx,
  site: string,
  input: PartMovementInput,
  options: Options,
  serialRelease = false,
) {
  const allowed = await access(tx.client, tx.actor, site);
  if (!allowed) return { error: "not_found" } as const;
  const action = input.kind === "return" ? "returnParts" : "issueParts";
  if (!serialRelease && !mayDo(allowed.roles, action))
    return { error: "role_refused" } as const;
  await lockPartReservations(tx, site);
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('part-movement:' || $1::uuid::text, 0))",
    [input.id],
  );
  const repairCycle =
    input.kind === "return"
      ? (
          await tx.client.query<{ release_id: string | null }>(
            `SELECT a.id AS release_id FROM serial_spare_repair_cycle c
             LEFT JOIN serial_spare_action a ON a.cycle_id = c.id AND a.kind = 'release'
               AND a.id = $3 AND a.created_by = $4 AND c.superseded_at IS NULL
             WHERE c.site_id = $1 AND c.original_issue_id = $2`,
            [site, input.issue, input.id, tx.actor],
          )
        ).rows[0]
      : undefined;
  if (serialRelease ? !repairCycle?.release_id : repairCycle)
    return { error: "serial_spare_requires_release" } as const;
  const kept = (
    await tx.client.query<Movement>(
      "SELECT * FROM part_movement WHERE id = $1",
      [input.id],
    )
  ).rows[0];
  if (kept) {
    if (
      serialRelease ||
      kept.site_id !== site ||
      kept.created_by !== tx.actor ||
      !sameIntent(kept, input)
    )
      return { error: "id_taken" } as const;
    return {
      ...(await movementResult(tx.client, kept)),
      late: null,
      fresh: false,
    };
  }
  const issue =
    input.kind === "return"
      ? await readIssue(tx.client, site, input.issue)
      : undefined;
  if (input.kind === "return" && !issue) return { error: "not_found" } as const;
  if (!serialRelease && issue?.serial_number)
    return { error: "serial_spare_requires_release" } as const;
  if (serialRelease && issue?.no_cost)
    return { error: "serial_spare_issue_cost_missing" } as const;
  const resolved =
    serialRelease && issue
      ? { target: targetOf(issue), late: null }
      : await resolveTarget(tx, site, input, issue, options);
  if ("error" in resolved) return resolved;

  const bin = (
    await tx.client.query<{
      id: string;
      part_id: string;
      on_hand: string;
      tracks_serial_spares: boolean;
      balance_version: number;
    }>(
      `SELECT b.id, b.part_id, b.on_hand, p.tracks_serial_spares,
              coalesce((b.field_versions ->> 'on_hand')::int, 0) AS balance_version
       FROM part_bin b JOIN part p ON p.id = b.part_id
     JOIN storeroom_bin sb ON sb.id = b.bin_id JOIN storeroom sr ON sr.id = b.storeroom_id
     WHERE b.site_id = $1 AND b.id = $2 AND b.deleted_at IS NULL AND p.deleted_at IS NULL
       AND sb.deleted_at IS NULL AND sr.deleted_at IS NULL FOR NO KEY UPDATE OF b`,
      [site, issue?.part_bin_id ?? (input.kind === "issue" ? input.bin : null)],
    )
  ).rows[0];
  if (!bin) return { error: "not_found" } as const;
  const serialNumber =
    input.kind === "issue" ? input.serialNumber : issue?.serial_number;
  if (input.kind === "issue" && (bin.tracks_serial_spares || serialNumber)) {
    if (
      !bin.tracks_serial_spares ||
      !serialNumber ||
      input.quantity !== 1000 ||
      !resolved.target.asset_id ||
      qty(bin.on_hand) < 1000n
    )
      return { error: "bad_request" } as const;
    const available = await tx.client.query(
      `SELECT 1 FROM available_part_serial
       WHERE site_id = $1 AND part_bin_id = $2 AND serial_number = $3`,
      [site, bin.id, serialNumber],
    );
    if (!available.rowCount) return { error: "part_balance_changed" } as const;
  }
  const quantity = BigInt(input.quantity);
  const returned = issue ? qty(issue.returned) : 0n;
  if (
    input.seen !== null &&
    (!options.offline || (issue && !resolved.late)) &&
    BigInt(input.seen) !== (issue ? returned : qty(bin.on_hand))
  )
    return { error: "part_balance_changed" } as const;
  if (issue && quantity > qty(issue.quantity) - returned)
    return { error: "return_quantity" } as const;

  const counted =
    options.offline && options.madeAt
      ? (
          await tx.client.query<{
            id: string;
            counted_at: Date;
            counted_on_hand: string;
          }>(
            `SELECT c.id, c.counted_at, c.counted_on_hand FROM part_bin_count c
           WHERE c.site_id = $1 AND c.part_bin_id = $2
             AND NOT EXISTS (SELECT 1 FROM part_bin_count_reversal r WHERE r.count_id = c.id)
           ORDER BY counted_at DESC, created_at DESC, id DESC LIMIT 1`,
            [site, bin.id],
          )
        ).rows[0]
      : undefined;
  const timing =
    counted && options.madeAt
      ? reconcileWithPostedCount(
          { bin: bin.id, madeAt: counted.counted_at, quantity: 0n },
          {
            bin: bin.id,
            madeAt: options.madeAt,
            quantityDelta: issue ? quantity : -quantity,
          },
        )
      : undefined;
  const countedIn = timing?.outcome === "offset" ? counted?.id : undefined;

  const previous = await readCostBook(tx, site, bin.part_id);
  const book = {
    onHand: qty(previous?.on_hand ?? "0"),
    value: money(previous?.stock_value ?? "0"),
    average: previous?.has_cost_basis ? money(previous.average_cost) : null,
  };
  const preferred =
    !issue && book.average === null
      ? (
          await tx.client.query<{ price: string | null }>(
            `SELECT round(pv.last_price / pv.pack_size, 4)::text AS price
     FROM part_vendor pv JOIN vendor v ON v.id = pv.vendor_id
     WHERE pv.site_id = $1 AND pv.part_id = $2 AND pv.is_preferred
       AND pv.deleted_at IS NULL AND v.deleted_at IS NULL`,
            [site, bin.part_id],
          )
        ).rows[0]?.price
      : null;
  const posted = issue
    ? costPartReturn(
        book,
        {
          unitCost: money(issue.unit_cost),
          noCost: issue.no_cost,
          issuedMillis: qty(issue.quantity),
          returnedMillis: returned,
        },
        quantity,
        await readHoleLayers(tx, site, bin.part_id),
      )
    : costPartIssue(
        book,
        quantity,
        preferred == null ? null : money(preferred),
      );
  // The count already moved physical stock and its value. Keep the issue
  // charge or return credit, and balance it against variance exactly once.
  const movementVariance = countedIn
    ? issue
      ? posted.amount
      : -posted.amount
    : posted.variance;
  const variance = money(previous?.variance ?? "0") + movementVariance;
  const bookOnHand = countedIn ? book.onHand : posted.onHand;
  const bookValue = countedIn ? book.value : posted.value;
  const unitCost =
    "unitCost" in posted ? posted.unitCost : money(issue?.unit_cost ?? "0");
  const noCost = "noCost" in posted ? posted.noCost : issue?.no_cost === true;
  // The database stores bounded numeric values. Validate before writing allocations.
  const fits = (value: bigint, limit: bigint) =>
    value > -limit && value < limit;
  if (
    !fits(bookOnHand, 10n ** 14n) ||
    (!countedIn &&
      !fits(qty(bin.on_hand) + (issue ? quantity : -quantity), 10n ** 14n)) ||
    ![bookValue, posted.amount, movementVariance, variance].every((value) =>
      fits(value, 10n ** 16n),
    )
  )
    return { error: "bad_request" } as const;

  if (!serialRelease)
    await actAs(tx, allowed.roles, action, {
      siteId: site,
      madeAt: options.madeAt ?? null,
    });
  const staged =
    !issue && resolved.target.work_order_id
      ? await consumePartReservations(
          tx,
          resolved.target.work_order_id,
          bin.id,
          input.quantity,
        )
      : 0;
  const onHand =
    qty(bin.on_hand) +
    (countedIn ? 0n : issue ? quantity : BigInt(staged) - quantity);
  const row = await createRecord<Movement>(tx, "part_movement", {
    ...resolved.target,
    id: input.id,
    site_id: site,
    part_id: bin.part_id,
    part_bin_id: bin.id,
    issue_id: issue?.id ?? null,
    ...(serialNumber && { serial_number: serialNumber }),
    quantity: quantityText(quantity),
    unit_cost: moneyText(unitCost),
    amount: moneyText(posted.amount),
    variance: moneyText(movementVariance),
    counted_in_id: countedIn ?? null,
    receipt_unit_cost:
      "receiptUnitCost" in posted ? moneyText(posted.receiptUnitCost) : null,
    currency: allowed.currency,
    no_cost: noCost,
    pending: resolved.late !== null,
    made_at: options.madeAt ?? new Date(),
    recharged_asset_id: issue?.recharged_asset_id ?? null,
    recharged_location_id: issue?.recharged_location_id ?? null,
    recharged_cost_centre: issue?.recharged_cost_centre ?? null,
  });
  if (!countedIn && "hole" in posted && posted.hole > 0n)
    await tx.client.query(
      "INSERT INTO part_issue_hole (id, site_id, part_id, remaining) VALUES ($1, $2, $3, $4)",
      [row.id, site, bin.part_id, quantityText(posted.hole)],
    );
  if (!countedIn && "filled" in posted)
    await saveFilledHoles(tx, posted.filled);

  const costFields = {
    on_hand: quantityText(bookOnHand),
    stock_value: moneyText(bookValue),
    variance: moneyText(variance),
    average_cost: moneyText(
      !countedIn && "average" in posted ? posted.average : (book.average ?? 0n),
    ),
    has_cost_basis:
      countedIn || !("average" in posted)
        ? (previous?.has_cost_basis ?? false)
        : !noCost || book.average !== null,
  };
  if (previous)
    await updateRecord(tx, "part_site_cost", previous.id, costFields);
  else
    await createRecord(tx, "part_site_cost", {
      ...costFields,
      site_id: site,
      part_id: bin.part_id,
      currency: allowed.currency,
    });
  if (onHand !== qty(bin.on_hand)) {
    const updated = await updateRecord(tx, "part_bin", bin.id, {
      on_hand: quantityText(onHand),
    });
    await tx.client.query(
      `INSERT INTO part_bin_count_movement
       (movement_id, site_id, part_bin_id, previous_version, balance_version, delta)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        row.id,
        site,
        bin.id,
        bin.balance_version,
        updated.field_versions.on_hand,
        quantityText(onHand - qty(bin.on_hand)),
      ],
    );
  }
  if (timing?.outcome === "recount" && counted) {
    await updateRecord(tx, "part_bin", bin.id, { needs_count: true });
    if (options.deviceId)
      await queueCountTimingReview(
        tx,
        site,
        options.deviceId,
        {
          id: counted.id,
          bin: bin.id,
          quantity: counted.counted_on_hand,
          madeAt: counted.counted_at,
        },
        { id: row.id, quantity: row.quantity, madeAt: row.made_at },
      );
  }
  await reconcilePartBinReservations(tx, site, bin.id);
  if (!serialRelease && row.work_order_id)
    await emitEvent(tx, {
      kind: issue ? "work_parts_returned" : "work_parts_issued",
      siteId: site,
      recordId: row.work_order_id,
      payload: { movement_id: row.id },
    });
  else if (!serialRelease)
    await emitEvent(tx, {
      kind: issue ? "part_returned" : "part_issued",
      siteId: site,
      recordId: row.part_id,
      payload: { movement_id: row.id },
    });
  return {
    ...(await movementResult(tx.client, row)),
    late: resolved.late,
    fresh: true,
  };
}

export function createPartMovementsService(pool: Pool) {
  return {
    async write(person: string, site: string, input: PartMovementInput) {
      return withActor(pool, person, async (tx) => {
        const active = await tx.client.query(
          "SELECT id FROM person WHERE id = $1 AND access_ended_at IS NULL AND deleted_at IS NULL FOR SHARE",
          [person],
        );
        if (!active.rows.length) return { error: "role_refused" } as const;
        const result = await applyPartMovement(tx, site, input);
        if ("error" in result) return result;
        const { issue, movement, on_hand, needs_count } = result;
        return { issue, movement, on_hand, needs_count };
      });
    },
    async list(
      person: string,
      site: string,
      order: string | null,
      part: string | null,
    ) {
      if (!(await access(pool, person, site)))
        return { error: "not_found" } as const;
      const { rows } = await pool.query<
        Issue & { awaiting_first_receipt: boolean }
      >(
        `SELECT ${issueColumns},
          (i.no_cost AND NOT COALESCE(c.has_cost_basis, false)) AS awaiting_first_receipt
        FROM part_movement i
        LEFT JOIN part_site_cost c
          ON c.site_id = i.site_id AND c.part_id = i.part_id AND c.deleted_at IS NULL
        WHERE i.site_id = $1 AND i.issue_id IS NULL
          AND ($2::uuid IS NULL OR i.work_order_id = $2)
          AND ($3::uuid IS NULL OR i.part_id = $3)
        ORDER BY i.created_at DESC, i.id`,
        [site, order, part],
      );
      const closeout = order
        ? await pool.query(
            "SELECT 1 FROM work_order WHERE site_id = $1 AND id = $2 AND deleted_at IS NULL",
            [site, order],
          )
        : null;
      return {
        issues: rows.map((row) => ({
          ...issueView(row),
          awaiting_first_receipt: row.awaiting_first_receipt,
        })),
        ...(order &&
          closeout?.rows.length && {
            closeout_parts: await readPartCloseOut(pool, order),
          }),
      };
    },
    async stockTargetSuggestion(
      person: string,
      site: string,
      part: string,
      room: string,
    ) {
      const allowed = await access(pool, person, site);
      if (!allowed) return { error: "not_found" } as const;
      if (!heldList(allowed.roles).includes("Manager"))
        return { error: "role_refused" } as const;
      return readStockTargetSuggestion(pool, site, part, room, new Date());
    },
    async usage(
      person: string,
      site: string,
      part: string,
      scope: PartUsageScope,
    ) {
      const allowed = await access(pool, person, site);
      if (!allowed) return { error: "not_found" } as const;
      return readPartUsage(pool, site, part, scope, {
        receipt: mayDo(allowed.roles, "readPurchases"),
        transferCost: mayDo(allowed.roles, "bookOpeningBalances"),
      });
    },
    async detail(person: string, site: string, id: string) {
      if (!(await access(pool, person, site)))
        return { error: "not_found" } as const;
      const issue = await readIssue(pool, site, id);
      if (!issue) return { error: "not_found" } as const;
      const { rows } = await pool.query<Movement>(
        "SELECT * FROM part_movement WHERE issue_id = $1 ORDER BY created_at, id",
        [id],
      );
      return { issue: issueView(issue), returns: rows.map(movementView) };
    },
    async cost(
      person: string,
      site: string,
      kind: "work_order" | "asset" | "location",
      id: string,
    ) {
      const allowed = await access(pool, person, site);
      if (!allowed) return { error: "not_found" } as const;
      const parent = kind === "work_order" ? "follow_up_of" : "parent_id";
      const column =
        kind === "work_order"
          ? "m.work_order_id"
          : kind === "asset"
            ? "coalesce(m.recharged_asset_id, i.recharged_asset_id, m.asset_id)"
            : "coalesce(m.recharged_location_id, i.recharged_location_id, m.location_id)";
      const centre = `CASE WHEN m.recharged_asset_id IS NOT NULL THEN NULL
        ELSE coalesce(m.recharged_cost_centre, i.recharged_cost_centre) END`;
      const amount =
        "CASE WHEN m.issue_id IS NULL THEN m.amount ELSE -m.amount END";
      const pending = `(m.pending OR (
        m.recharged_asset_id IS NULL AND m.recharged_cost_centre IS NULL
        AND coalesce(i.pending, false)
      ))`;
      const { rows } = await pool.query<{
        parts_cost: string;
        pending_parts_cost: string;
      }>(
        `WITH RECURSIVE tree(id) AS (
          SELECT id FROM ${kind} WHERE site_id = $1 AND id = $2 AND deleted_at IS NULL
          UNION SELECT r.id FROM ${kind} r JOIN tree ON tree.id = r.${parent}
          WHERE r.site_id = $1 AND r.deleted_at IS NULL
        )
        SELECT coalesce(sum(${amount}) FILTER (WHERE NOT ${pending}), 0)::numeric(20, 4)::text AS parts_cost,
               coalesce(sum(${amount}) FILTER (WHERE ${pending}), 0)::numeric(20, 4)::text AS pending_parts_cost
        FROM part_movement m LEFT JOIN part_movement i ON i.id = m.issue_id
        WHERE m.site_id = $1 AND ${column} IN (SELECT id FROM tree)
          AND (${centre}) IS NULL
          AND ($3 <> 'work_order' OR coalesce(m.recharged_asset_id, i.recharged_asset_id) IS NULL)
        HAVING EXISTS (SELECT 1 FROM tree)`,
        [site, id, kind],
      );
      return rows[0]
        ? { currency: allowed.currency, ...rows[0] }
        : ({ error: "not_found" } as const);
    },
  };
}

export type PartMovementsService = ReturnType<
  typeof createPartMovementsService
>;

/** The review finalizer moves only the charge, after the normal Undo period. */
export async function pendingPartMovement(
  tx: ActorTx,
  site: string,
  id: string,
) {
  await lockPartReservations(tx, site);
  return (
    await tx.client.query<Movement>(
      "SELECT * FROM part_movement WHERE id = $1 AND site_id = $2 AND pending FOR NO KEY UPDATE",
      [id, site],
    )
  ).rows[0];
}

export async function partRechargeTarget(
  db: Db,
  site: string,
  target: { asset: string | null; centre: string | null },
) {
  const asset = target.asset
    ? (
        await db.query<{ location_id: string }>(
          "SELECT location_id FROM asset WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL AND state <> 'retired' FOR SHARE",
          [target.asset, site],
        )
      ).rows[0]
    : null;
  if (target.asset && !asset) return null;
  return {
    recharged_asset_id: target.asset,
    recharged_location_id: asset?.location_id ?? null,
    recharged_cost_centre: target.centre,
  };
}

export async function saveFilledHoles(
  tx: ActorTx,
  filled: readonly { issue: string; remaining: bigint }[],
) {
  for (const fill of filled)
    await tx.client.query(
      "UPDATE part_issue_hole SET remaining = $2 WHERE id = $1",
      [fill.issue, quantityText(fill.remaining)],
    );
}
