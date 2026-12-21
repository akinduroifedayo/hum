import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
} from "@hum/db";
import { planBinCount } from "./part-count-reconciliation.ts";
import {
  costPartIssue,
  costPartReceipt,
  costPartReturn,
  decimalText,
  decimalUnits,
  extendedCost,
  type PartCostBook,
  type PartHole,
} from "./part-movement-ledger.ts";
import {
  consumePartReservations,
  lockPartReservations,
  reconcilePartBinReservations,
} from "./part-reservation-store.ts";
import { planPurchaseReceipt } from "./purchase-receipt-stock.ts";

/**
 * The stock ledger is the one place that changes on hand and a site's cost
 * book. Callers authorize and record intent; every posting verb here takes the
 * site locks, locks the bin, cost book and issue holes, keeps the books inside
 * their stored limits, and re-runs reservation cover for each bin it touched.
 */

export { decimalText, decimalUnits };

declare const unit: unique symbol;
/** Stock in thousandths of a stock unit. */
export type QtyMillis = bigint & { readonly [unit]: "qty" };
/** Money in ten-thousandths of the site currency. */
export type MoneyMicros = bigint & { readonly [unit]: "money" };

export const qtyMillis = (value: bigint | string) =>
  (typeof value === "string" ? decimalUnits(value, 3) : value) as QtyMillis;
export const moneyMicros = (value: bigint | string) =>
  (typeof value === "string" ? decimalUnits(value, 4) : value) as MoneyMicros;

const qtyText = (value: bigint) => decimalText(value, 3);
const moneyText = (value: bigint) => decimalText(value, 4);

// Stored limits: numeric(14,3) quantities, numeric(16,4) money, numeric(14,4) prices.
const QTY_LIMIT = 10n ** 14n;
const MONEY_LIMIT = 10n ** 16n;
const PRICE_LIMIT = 10n ** 14n;
const fits = (limit: bigint, ...values: bigint[]) =>
  values.every((value) => value > -limit && value < limit);

export interface LockedBin {
  id: string;
  site: string;
  part: string;
  storeroom: string;
  bin: string;
  onHand: QtyMillis;
  onOrder: QtyMillis;
  picked: QtyMillis;
  balanceVersion: number;
  tracksSerialSpares: boolean;
  lastCountedAt: Date | null;
}

/** A storeroom bin that may not hold the part yet. */
export interface Placement {
  site: string;
  part: string;
  storeroom: string;
  bin: string;
  partBin: string | null;
  onHand: QtyMillis;
}

export interface MovementTarget {
  work_order_id: string | null;
  checkpoint_id: string | null;
  asset_id: string | null;
  location_id: string | null;
  cost_centre: string | null;
  reason: string | null;
}

export interface MovementPosting {
  id: string;
  currency: string;
  quantity: QtyMillis;
  target: MovementTarget;
  serialNumber?: string | null | undefined;
  pending: boolean;
  madeAt: Date;
  /** A posted count already moved this bin; only the charge or credit posts. */
  countedIn?: string | null | undefined;
}

export interface IssuedStock {
  id: string;
  quantity: QtyMillis;
  returned: QtyMillis;
  unitCost: MoneyMicros;
  noCost: boolean;
  recharged_asset_id: string | null;
  recharged_location_id: string | null;
  recharged_cost_centre: string | null;
}

type MovementError = {
  error: "bad_request" | "return_quantity";
};

export interface CountAdjustment {
  id: string;
  countedAt: Date;
  balanceVersion: number;
  quantity: QtyMillis;
  reason: string;
  currency: string;
  approvalThreshold: MoneyMicros | null;
  /** Bin movements posted after the balance the counter saw. */
  movements: readonly { madeAt: Date; delta: QtyMillis }[];
}

type CountPlan = Extract<
  ReturnType<typeof planBinCount>,
  { outcome: "adjust" }
>;

export type CountPreview =
  | Exclude<ReturnType<typeof planBinCount>, CountPlan>
  | { outcome: "out_of_range" }
  | (CountPlan & { average: MoneyMicros | null; currency: string | null });

/** What a replayed count changed, so a reviewer can put it back. */
export interface CountReversal {
  postedBalanceVersion: number;
  previousCountAt: string | null;
  cost: {
    id: string;
    version: number;
    previous: Record<string, string | boolean>;
  } | null;
  holes: { issue: string; remaining: string }[];
}

export type CountPosting<T> =
  | { outcome: "recount" }
  | { error: "bad_request" }
  | { outcome: "posted"; count: T; reversal: CountReversal };

export interface PurchaseReceiptInput {
  bin: string;
  currency: string;
  terms: Parameters<typeof planPurchaseReceipt>[1];
  delivery: Parameters<typeof planPurchaseReceipt>[0];
  fromHeld?: boolean | undefined;
}

export interface OpeningStockRow {
  part: string;
  bin: string;
  storeroom: string;
  quantity: QtyMillis;
  unitCost: MoneyMicros;
}

export type OpeningStockPost = (
  row: OpeningStockRow,
) => Promise<
  { partBin: string; value: MoneyMicros } | { error: "balance_out_of_range" }
>;

export interface StockLedger {
  /** Take each site's stock lock once, in a fixed order, before any row lock. */
  lockSites(sites: readonly string[]): Promise<void>;
  /** Lock a live part bin for a posting. */
  lockBin(site: string, partBin: string): Promise<LockedBin | undefined>;
  /** Lock a live storeroom bin, and the part's bin there if it exists. */
  lockPlacement(
    site: string,
    bin: string,
    part: string,
  ): Promise<Placement | undefined>;
  issue<T extends RecordFields>(
    bin: LockedBin,
    posting: MovementPosting,
  ): Promise<{ movement: T } | MovementError>;
  returnStock<T extends RecordFields>(
    bin: LockedBin,
    posting: MovementPosting & { issue: IssuedStock },
  ): Promise<{ movement: T } | MovementError>;
  /** Accept a purchase delivery into a bin at its order price. */
  receive(
    site: string,
    input: PurchaseReceiptInput,
  ): ReturnType<typeof receivePurchase>;
  dispatchTransfer(
    source: LockedBin,
    input: {
      quantity: QtyMillis;
      destination: { site: string; partBin: string | null };
    },
  ): Promise<
    | { value: MoneyMicros; hasCostBasis: boolean }
    | { error: "balance_out_of_range" }
  >;
  receiveTransfer(
    destination: Placement,
    input: {
      quantity: QtyMillis;
      value: MoneyMicros;
      hasCostBasis: boolean;
      currency: string;
      source: { site: string; partBin: string };
    },
  ): Promise<{ partBin: string } | { error: "balance_out_of_range" }>;
  /** Plan a count against the locked books; with `dryRun` nothing is written. */
  adjustFromCount(
    bin: LockedBin,
    count: CountAdjustment,
    options: { dryRun: true },
  ): Promise<CountPreview>;
  adjustFromCount<T extends RecordFields>(
    bin: LockedBin,
    count: CountAdjustment,
  ): Promise<CountPosting<T>>;
  /** Compensate a replayed count without undoing movements already in its book. */
  reverseCountAdjustment(
    site: string,
    count: string,
    changeId: string,
    reason: string,
  ): Promise<boolean>;
  /** Post opening rows; each changed bin's cover is reconciled once at the end. */
  postOpeningStock<T>(
    site: string,
    currency: string,
    batch: (post: OpeningStockPost) => Promise<T>,
  ): Promise<T>;
  /** Return a passed serial spare to its bin at the original issue cost. */
  releaseSerialSpare(
    site: string,
    release: { id: string; issue: string },
  ): Promise<
    | { movement: RecordFields }
    | {
        error:
          | MovementError["error"]
          | "not_found"
          | "id_taken"
          | "serial_spare_requires_release"
          | "serial_spare_issue_cost_missing"
          | "part_balance_changed";
      }
  >;
}

export function stockLedger(tx: ActorTx): StockLedger {
  function adjustFromCount(
    bin: LockedBin,
    count: CountAdjustment,
    options: { dryRun: true },
  ): Promise<CountPreview>;
  function adjustFromCount<T extends RecordFields>(
    bin: LockedBin,
    count: CountAdjustment,
  ): Promise<CountPosting<T>>;
  function adjustFromCount(
    bin: LockedBin,
    count: CountAdjustment,
    options?: { dryRun: true },
  ) {
    return options?.dryRun
      ? previewCount(tx, bin, count)
      : postCount(tx, bin, count);
  }
  return {
    lockSites: (sites) => lockSites(tx, sites),
    lockBin: (site, partBin) => lockBin(tx, site, partBin),
    lockPlacement: (site, bin, part) => lockPlacement(tx, site, bin, part),
    issue: (bin, posting) => postMovement(tx, bin, posting, null),
    returnStock: (bin, posting) =>
      postMovement(tx, bin, posting, posting.issue),
    receive: (site, input) => receivePurchase(tx, site, input),
    dispatchTransfer: (source, input) => dispatchTransfer(tx, source, input),
    receiveTransfer: (destination, input) =>
      receiveTransfer(tx, destination, input),
    adjustFromCount,
    reverseCountAdjustment: (site, count, changeId, reason) =>
      reverseCountAdjustment(tx, site, count, changeId, reason),
    postOpeningStock: (site, currency, batch) =>
      postOpeningStock(tx, site, currency, batch),
    releaseSerialSpare: (site, release) =>
      releaseSerialSpare(tx, site, release),
  };
}

async function lockSites(tx: ActorTx, sites: readonly string[]) {
  for (const site of [...new Set(sites)].sort())
    await lockPartReservations(tx, site);
}

async function lockBin(tx: ActorTx, site: string, id: string) {
  const row = (
    await tx.client.query<{
      id: string;
      site_id: string;
      part_id: string;
      storeroom_id: string;
      bin_id: string;
      on_hand: string;
      on_order: string;
      picked: string;
      balance_version: number;
      tracks_serial_spares: boolean;
      last_completed_count_at: Date | null;
    }>(
      `SELECT pb.id, pb.site_id, pb.part_id, pb.storeroom_id, pb.bin_id,
         pb.on_hand::text, pb.on_order::text, p.tracks_serial_spares,
         coalesce((pb.field_versions ->> 'on_hand')::int, 0) AS balance_version,
         pb.last_completed_count_at,
         coalesce((SELECT sum(r.picked) FROM work_order_part_reservation r
           WHERE r.part_bin_id = pb.id AND r.deleted_at IS NULL), 0)::text AS picked
       FROM part_bin pb JOIN part p ON p.id = pb.part_id AND p.deleted_at IS NULL
       JOIN storeroom_bin sb ON sb.id = pb.bin_id AND sb.deleted_at IS NULL
       JOIN storeroom sr ON sr.id = pb.storeroom_id AND sr.deleted_at IS NULL
       WHERE pb.id = $1 AND pb.site_id = $2 AND pb.deleted_at IS NULL
       FOR NO KEY UPDATE OF pb FOR SHARE OF p, sb, sr`,
      [id, site],
    )
  ).rows[0];
  if (!row) return undefined;
  return {
    id: row.id,
    site: row.site_id,
    part: row.part_id,
    storeroom: row.storeroom_id,
    bin: row.bin_id,
    onHand: qtyMillis(row.on_hand),
    onOrder: qtyMillis(row.on_order),
    picked: qtyMillis(row.picked),
    balanceVersion: row.balance_version,
    tracksSerialSpares: row.tracks_serial_spares,
    lastCountedAt: row.last_completed_count_at,
  } satisfies LockedBin;
}

async function lockPlacement(
  tx: ActorTx,
  site: string,
  bin: string,
  part: string,
): Promise<Placement | undefined> {
  const row = (
    await tx.client.query<{ storeroom_id: string; part_bin_id: string | null }>(
      `SELECT b.storeroom_id, pb.id AS part_bin_id
       FROM storeroom_bin b
       JOIN storeroom sr ON sr.id = b.storeroom_id AND sr.deleted_at IS NULL
       JOIN site s ON s.id = b.site_id AND s.deleted_at IS NULL
       JOIN part p ON p.id = $3 AND p.deleted_at IS NULL AND p.organisation_id = s.organisation_id
         AND (p.site_id IS NULL OR p.site_id = s.id)
       LEFT JOIN part_bin pb ON pb.bin_id = b.id AND pb.part_id = p.id AND pb.deleted_at IS NULL
       WHERE b.id = $1 AND b.site_id = $2 AND b.deleted_at IS NULL
       FOR SHARE OF b, sr, s, p`,
      [bin, site, part],
    )
  ).rows[0];
  if (!row) return undefined;
  const placed = await lockPlacedBin(tx, part, bin);
  return {
    site,
    part,
    storeroom: row.storeroom_id,
    bin,
    partBin: placed?.id ?? null,
    onHand: placed?.onHand ?? qtyMillis(0n),
  };
}

async function lockPlacedBin(tx: ActorTx, part: string, bin: string) {
  const row = (
    await tx.client.query<{ id: string; on_hand: string }>(
      `SELECT id, on_hand::text FROM part_bin
       WHERE part_id = $1 AND bin_id = $2 AND deleted_at IS NULL FOR NO KEY UPDATE`,
      [part, bin],
    )
  ).rows[0];
  return row && { id: row.id, onHand: qtyMillis(row.on_hand) };
}

/** Add stock to a part's bin, creating the bin record on its first stock. */
async function addToPlacement(
  tx: ActorTx,
  placement: Omit<Placement, "partBin" | "onHand">,
  quantity: QtyMillis,
) {
  const row = (
    await tx.client.query<{ id: string }>(
      `INSERT INTO part_bin (site_id, storeroom_id, bin_id, part_id, on_hand)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (part_id, bin_id) WHERE deleted_at IS NULL
       DO UPDATE SET on_hand = part_bin.on_hand + EXCLUDED.on_hand
       RETURNING id`,
      [
        placement.site,
        placement.storeroom,
        placement.bin,
        placement.part,
        qtyText(quantity),
      ],
    )
  ).rows[0];
  if (!row) throw new Error("part bin missing");
  return row.id;
}

interface Book {
  id: string;
  version: number;
  currency: string;
  onHand: QtyMillis;
  value: MoneyMicros;
  average: MoneyMicros;
  variance: MoneyMicros;
  openingValue: MoneyMicros;
  hasCostBasis: boolean;
}

async function readBook(
  tx: ActorTx,
  site: string,
  part: string,
): Promise<Book | undefined> {
  const row = (
    await tx.client.query<{
      id: string;
      version: number;
      currency: string;
      on_hand: string;
      stock_value: string;
      average_cost: string;
      variance: string;
      opening_value: string;
      has_cost_basis: boolean;
    }>(
      `SELECT id, version, currency, on_hand::text, stock_value::text, average_cost::text,
         variance::text, opening_value::text, has_cost_basis
       FROM part_site_cost WHERE site_id = $1 AND part_id = $2 AND deleted_at IS NULL
       FOR NO KEY UPDATE`,
      [site, part],
    )
  ).rows[0];
  return (
    row && {
      id: row.id,
      version: row.version,
      currency: row.currency,
      onHand: qtyMillis(row.on_hand),
      value: moneyMicros(row.stock_value),
      average: moneyMicros(row.average_cost),
      variance: moneyMicros(row.variance),
      openingValue: moneyMicros(row.opening_value),
      hasCostBasis: row.has_cost_basis,
    }
  );
}

/** The moving-average view of a book; a book with no cost basis has no price. */
function costBook(book: Book | undefined, onHand?: bigint): PartCostBook {
  return {
    onHand: onHand ?? book?.onHand ?? 0n,
    value: book?.value ?? 0n,
    average: book?.hasCostBasis ? book.average : null,
  };
}

async function writeBook(
  tx: ActorTx,
  site: string,
  part: string,
  currency: string,
  previous: Book | undefined,
  next: {
    onHand: bigint;
    value: bigint;
    average: bigint;
    hasCostBasis: boolean;
    variance?: bigint;
    openingValue?: bigint;
  },
) {
  const fields = {
    on_hand: qtyText(next.onHand),
    stock_value: moneyText(next.value),
    average_cost: moneyText(next.average),
    has_cost_basis: next.hasCostBasis,
    ...(next.variance !== undefined && {
      variance: moneyText(next.variance),
    }),
    ...(next.openingValue !== undefined && {
      opening_value: moneyText(next.openingValue),
    }),
  };
  return previous
    ? updateRecord(tx, "part_site_cost", previous.id, fields)
    : createRecord(tx, "part_site_cost", {
        ...fields,
        site_id: site,
        part_id: part,
        currency,
      });
}

/** Negative layers left by issues below zero, oldest first. */
async function lockHoles(
  tx: ActorTx,
  site: string,
  part: string,
): Promise<PartHole[]> {
  const { rows } = await tx.client.query<{
    issue_id: string;
    remaining: string;
    unit_cost: string;
  }>(
    `SELECT h.id AS issue_id, h.remaining::text, i.unit_cost::text FROM part_issue_hole h
     JOIN part_movement i ON i.id = h.id
     WHERE h.site_id = $1 AND h.part_id = $2 AND h.remaining > 0
     ORDER BY h.position FOR UPDATE OF h`,
    [site, part],
  );
  return rows.map((row) => ({
    issue: row.issue_id,
    remaining: qtyMillis(row.remaining),
    unitCost: moneyMicros(row.unit_cost),
  }));
}

/** A receipt may only fill holes that account for the whole negative book. */
function holesMatchBook(book: PartCostBook, holes: readonly PartHole[]) {
  const units = holes.reduce((sum, hole) => sum + hole.remaining, 0n);
  const value = holes.reduce(
    (sum, hole) => sum + extendedCost(hole.remaining, hole.unitCost),
    0n,
  );
  return book.onHand < 0n
    ? units === -book.onHand && value === -book.value
    : units === 0n;
}

async function saveHoles(
  tx: ActorTx,
  holes: readonly { issue: string; remaining: bigint }[],
) {
  for (const hole of holes)
    await tx.client.query(
      "UPDATE part_issue_hole SET remaining = $2 WHERE id = $1",
      [hole.issue, qtyText(hole.remaining)],
    );
}

async function postMovement<T extends RecordFields>(
  tx: ActorTx,
  bin: LockedBin,
  posting: MovementPosting,
  issue: IssuedStock | null,
): Promise<{ movement: T } | MovementError> {
  const { site } = bin;
  await lockSites(tx, [site]);
  const { quantity } = posting;
  if (issue && quantity > issue.quantity - issue.returned)
    return { error: "return_quantity" };
  const counted = Boolean(posting.countedIn);
  const previous = await readBook(tx, site, bin.part);
  const book = costBook(previous);
  const preferred =
    !issue && book.average === null
      ? (
          await tx.client.query<{ price: string | null }>(
            `SELECT round(pv.last_price / pv.pack_size, 4)::text AS price
             FROM part_vendor pv JOIN vendor v ON v.id = pv.vendor_id
             WHERE pv.site_id = $1 AND pv.part_id = $2 AND pv.is_preferred
               AND pv.deleted_at IS NULL AND v.deleted_at IS NULL`,
            [site, bin.part],
          )
        ).rows[0]?.price
      : null;
  const posted = issue
    ? costPartReturn(
        book,
        {
          unitCost: issue.unitCost,
          noCost: issue.noCost,
          issuedMillis: issue.quantity,
          returnedMillis: issue.returned,
        },
        quantity,
        await lockHoles(tx, site, bin.part),
      )
    : costPartIssue(
        book,
        quantity,
        preferred == null ? null : moneyMicros(preferred),
      );
  // The count already moved physical stock and its value. Keep the issue
  // charge or return credit, and balance it against variance exactly once.
  const movementVariance = counted
    ? issue
      ? posted.amount
      : -posted.amount
    : posted.variance;
  const variance = (previous?.variance ?? 0n) + movementVariance;
  const bookOnHand = counted ? book.onHand : posted.onHand;
  const bookValue = counted ? book.value : posted.value;
  const unitCost = "unitCost" in posted ? posted.unitCost : issue?.unitCost;
  const noCost = "noCost" in posted ? posted.noCost : issue?.noCost === true;
  // Validate before writing allocations.
  if (
    !fits(QTY_LIMIT, bookOnHand) ||
    (!counted &&
      !fits(QTY_LIMIT, bin.onHand + (issue ? quantity : -quantity))) ||
    !fits(MONEY_LIMIT, bookValue, posted.amount, movementVariance, variance)
  )
    return { error: "bad_request" };

  const { target } = posting;
  const staged =
    !issue && target.work_order_id
      ? await consumePartReservations(
          tx,
          target.work_order_id,
          bin.id,
          Number(quantity),
        )
      : 0;
  const onHand =
    bin.onHand + (counted ? 0n : issue ? quantity : BigInt(staged) - quantity);
  const movement = await createRecord<T>(tx, "part_movement", {
    ...target,
    id: posting.id,
    site_id: site,
    part_id: bin.part,
    part_bin_id: bin.id,
    issue_id: issue?.id ?? null,
    ...(posting.serialNumber && { serial_number: posting.serialNumber }),
    quantity: qtyText(quantity),
    unit_cost: moneyText(unitCost ?? 0n),
    amount: moneyText(posted.amount),
    variance: moneyText(movementVariance),
    counted_in_id: posting.countedIn ?? null,
    receipt_unit_cost:
      "receiptUnitCost" in posted ? moneyText(posted.receiptUnitCost) : null,
    currency: posting.currency,
    no_cost: noCost,
    pending: posting.pending,
    made_at: posting.madeAt,
    recharged_asset_id: issue?.recharged_asset_id ?? null,
    recharged_location_id: issue?.recharged_location_id ?? null,
    recharged_cost_centre: issue?.recharged_cost_centre ?? null,
  });
  if (!counted && "hole" in posted && posted.hole > 0n)
    await tx.client.query(
      "INSERT INTO part_issue_hole (id, site_id, part_id, remaining) VALUES ($1, $2, $3, $4)",
      [movement.id, site, bin.part, qtyText(posted.hole)],
    );
  if (!counted && "filled" in posted) await saveHoles(tx, posted.filled);

  await writeBook(tx, site, bin.part, posting.currency, previous, {
    onHand: bookOnHand,
    value: bookValue,
    variance,
    average:
      !counted && "average" in posted ? posted.average : (book.average ?? 0n),
    hasCostBasis:
      counted || !("average" in posted)
        ? (previous?.hasCostBasis ?? false)
        : !noCost || book.average !== null,
  });
  if (onHand !== bin.onHand) {
    const updated = await updateRecord(tx, "part_bin", bin.id, {
      on_hand: qtyText(onHand),
    });
    await tx.client.query(
      `INSERT INTO part_bin_count_movement
       (movement_id, site_id, part_bin_id, previous_version, balance_version, delta)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        movement.id,
        site,
        bin.id,
        bin.balanceVersion,
        updated.field_versions.on_hand,
        qtyText(onHand - bin.onHand),
      ],
    );
  }
  await reconcilePartBinReservations(tx, site, bin.id);
  return { movement };
}

async function releaseSerialSpare(
  tx: ActorTx,
  site: string,
  release: { id: string; issue: string },
) {
  await lockSites(tx, [site]);
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('part-movement:' || $1::uuid::text, 0))",
    [release.id],
  );
  const cycle = await tx.client.query(
    `SELECT 1 FROM serial_spare_repair_cycle c
     JOIN serial_spare_action a ON a.cycle_id = c.id AND a.kind = 'release'
       AND a.id = $3 AND a.created_by = $4
     WHERE c.site_id = $1 AND c.original_issue_id = $2 AND c.superseded_at IS NULL`,
    [site, release.issue, release.id, tx.actor],
  );
  if (!cycle.rowCount)
    return { error: "serial_spare_requires_release" } as const;
  const taken = await tx.client.query(
    "SELECT 1 FROM part_movement WHERE id = $1",
    [release.id],
  );
  if (taken.rowCount) return { error: "id_taken" } as const;
  const issue = (
    await tx.client.query<
      MovementTarget & {
        part_bin_id: string;
        serial_number: string | null;
        quantity: string;
        returned: string;
        unit_cost: string;
        no_cost: boolean;
        recharged_asset_id: string | null;
        recharged_location_id: string | null;
        recharged_cost_centre: string | null;
        currency: string;
      }
    >(
      `SELECT i.work_order_id, i.checkpoint_id, i.asset_id, i.location_id, i.cost_centre,
         i.reason, i.part_bin_id, i.serial_number, i.quantity::text, i.unit_cost::text,
         i.no_cost, i.recharged_asset_id, i.recharged_location_id, i.recharged_cost_centre,
         s.currency, coalesce((
           SELECT sum(r.quantity) FROM part_movement r WHERE r.issue_id = i.id
         ), 0)::text AS returned
       FROM part_movement i JOIN site s ON s.id = i.site_id AND s.deleted_at IS NULL
       WHERE i.site_id = $1 AND i.id = $2 AND i.issue_id IS NULL`,
      [site, release.issue],
    )
  ).rows[0];
  if (!issue) return { error: "not_found" } as const;
  if (issue.no_cost)
    return { error: "serial_spare_issue_cost_missing" } as const;
  if (qtyMillis(issue.returned) !== 0n)
    return { error: "part_balance_changed" } as const;
  const bin = await lockBin(tx, site, issue.part_bin_id);
  if (!bin) return { error: "not_found" } as const;
  const { work_order_id, checkpoint_id, asset_id, location_id } = issue;
  return postMovement(
    tx,
    bin,
    {
      id: release.id,
      currency: issue.currency,
      quantity: qtyMillis(1000n),
      target: {
        work_order_id,
        checkpoint_id,
        asset_id,
        location_id,
        cost_centre: issue.cost_centre,
        reason: issue.reason,
      },
      serialNumber: issue.serial_number,
      pending: false,
      madeAt: new Date(),
    },
    {
      id: release.issue,
      quantity: qtyMillis(issue.quantity),
      returned: qtyMillis(issue.returned),
      unitCost: moneyMicros(issue.unit_cost),
      noCost: issue.no_cost,
      recharged_asset_id: issue.recharged_asset_id,
      recharged_location_id: issue.recharged_location_id,
      recharged_cost_centre: issue.recharged_cost_centre,
    },
  );
}

async function receivePurchase(
  tx: ActorTx,
  site: string,
  input: PurchaseReceiptInput,
) {
  await lockSites(tx, [site]);
  const bin = await lockBin(tx, site, input.bin);
  if (!bin) return { error: "not_found" } as const;
  if (bin.tracksSerialSpares) return { error: "serialized_stock" } as const;

  const previous = await readBook(tx, site, bin.part);
  const book = costBook(previous);
  const holes = await lockHoles(tx, site, bin.part);
  const receipt = planPurchaseReceipt(input.delivery, input.terms, book, holes);
  if (!receipt) return { error: "invalid_receipt" } as const;
  const { posting } = receipt;
  if (!posting) return { receipt };
  if (!holesMatchBook(book, holes))
    return { error: "invalid_receipt" } as const;

  const accepted = BigInt(receipt.accepted) * 1000n;
  const onHand = bin.onHand + accepted;
  const onOrder = bin.onOrder - (input.fromHeld ? 0n : accepted);
  const next = {
    onHand: qtyMillis(posting.onHand),
    value: moneyMicros(posting.value),
    average: moneyMicros(posting.average),
    variance: (previous?.variance ?? 0n) + moneyMicros(posting.variance),
  };
  if (
    onOrder < 0n ||
    !fits(QTY_LIMIT, onHand, next.onHand) ||
    !fits(PRICE_LIMIT, next.average) ||
    !fits(
      MONEY_LIMIT,
      next.value,
      moneyMicros(posting.receiptValue),
      next.variance,
    )
  )
    return { error: "stock_capacity" } as const;

  await writeBook(tx, site, bin.part, input.currency, previous, {
    ...next,
    hasCostBasis: true,
  });
  await saveHoles(tx, posting.filled);
  await updateRecord(tx, "part_bin", bin.id, {
    on_hand: qtyText(onHand),
    on_order: qtyText(onOrder),
  });
  await reconcilePartBinReservations(tx, site, bin.id);
  return { receipt };
}

async function dispatchTransfer(
  tx: ActorTx,
  source: LockedBin,
  input: Parameters<StockLedger["dispatchTransfer"]>[1],
) {
  const { quantity, destination } = input;
  await lockSites(tx, [source.site, destination.site]);
  const book = await readBook(tx, source.site, source.part);
  if (book && book.onHand < quantity)
    return { error: "balance_out_of_range" } as const;
  // The last units carry whatever value is left, so the book never strands value.
  const share = book ? extendedCost(quantity, book.average) : 0n;
  const value = !book
    ? 0n
    : book.onHand === quantity || book.value < share
      ? book.value
      : share;
  if (value < 0n || !fits(MONEY_LIMIT, value))
    return { error: "balance_out_of_range" } as const;

  await updateRecord(tx, "part_bin", source.id, {
    on_hand: qtyText(source.onHand - quantity),
  });
  if (book)
    await writeBook(tx, source.site, source.part, book.currency, book, {
      onHand: book.onHand - quantity,
      value: book.value - value,
      average: book.average,
      hasCostBasis: book.hasCostBasis,
    });
  await reconcilePartBinReservations(tx, source.site, source.id);
  if (destination.partBin)
    await reconcilePartBinReservations(
      tx,
      destination.site,
      destination.partBin,
    );
  return {
    value: moneyMicros(value),
    hasCostBasis: book?.hasCostBasis ?? false,
  };
}

async function receiveTransfer(
  tx: ActorTx,
  destination: Placement,
  input: Parameters<StockLedger["receiveTransfer"]>[1],
) {
  const { site, part } = destination;
  const { quantity, value } = input;
  await lockSites(tx, [site, input.source.site]);
  if (!fits(QTY_LIMIT, destination.onHand + quantity) || quantity <= 0n)
    return { error: "balance_out_of_range" } as const;
  const previous = await readBook(tx, site, part);
  const book = costBook(previous);
  const holes = await lockHoles(tx, site, part);
  if (!holesMatchBook(book, holes))
    return { error: "balance_out_of_range" } as const;
  // Apportion the shipment total once, including its FX rounding remainder.
  const next = costPartReceipt(
    book,
    quantity,
    {
      receiptUnitCost: (value * 1000n + quantity / 2n) / quantity,
      receiptValue: value,
    },
    holes,
    {
      valueOfRemaining: (units) => (units * value + quantity / 2n) / quantity,
    },
  );
  const variance = (previous?.variance ?? 0n) + value + book.value - next.value;
  if (
    !fits(QTY_LIMIT, next.onHand) ||
    !fits(PRICE_LIMIT, next.average) ||
    !fits(MONEY_LIMIT, next.value, variance)
  )
    return { error: "balance_out_of_range" } as const;

  await writeBook(tx, site, part, input.currency, previous, {
    ...next,
    variance,
    hasCostBasis: input.hasCostBasis || (previous?.hasCostBasis ?? false),
  });
  await saveHoles(tx, next.filled);
  const partBin = await addToPlacement(tx, destination, quantity);
  await reconcilePartBinReservations(tx, site, partBin);
  await reconcilePartBinReservations(
    tx,
    input.source.site,
    input.source.partBin,
  );
  return { partBin };
}

async function previewCount(
  tx: ActorTx,
  bin: LockedBin,
  count: CountAdjustment,
): Promise<CountPreview> {
  await lockSites(tx, [bin.site]);
  const book = await readBook(tx, bin.site, bin.part);
  const average = costBook(book).average as MoneyMicros | null;
  const plan = planBinCount(
    { bin: bin.id, madeAt: count.countedAt, quantity: count.quantity },
    bin.onHand,
    count.movements.map((movement) => ({
      bin: bin.id,
      madeAt: movement.madeAt,
      quantityDelta: movement.delta,
    })),
    { averageCost: average, approvalThreshold: count.approvalThreshold },
  );
  if (plan.outcome === "recount") return plan;
  const counted = bin.onHand + plan.adjustment;
  if (counted < 0n || counted >= QTY_LIMIT) return { outcome: "out_of_range" };
  return { ...plan, average, currency: book?.currency ?? null };
}

async function postCount<T extends RecordFields>(
  tx: ActorTx,
  bin: LockedBin,
  count: CountAdjustment,
): Promise<CountPosting<T>> {
  const plan = await previewCount(tx, bin, count);
  if (plan.outcome !== "adjust") return { outcome: "recount" };
  const { site, part } = bin;
  const { adjustment, average } = plan;
  const previous = await readBook(tx, site, part);
  const bookOnHand =
    previous?.onHand ??
    qtyMillis(
      (
        await tx.client.query<{ total: string }>(
          "SELECT coalesce(sum(on_hand), 0)::text AS total FROM part_bin WHERE site_id = $1 AND part_id = $2 AND deleted_at IS NULL",
          [site, part],
        )
      ).rows[0]?.total ?? "0",
    );
  const book = costBook(previous, bookOnHand);
  const holes = adjustment > 0n ? await lockHoles(tx, site, part) : [];
  const receipt =
    adjustment > 0n
      ? costPartReceipt(
          book,
          adjustment,
          {
            receiptUnitCost: average ?? 0n,
            receiptValue: plan.adjustmentValue,
          },
          holes,
        )
      : null;
  const posted =
    receipt ??
    (adjustment < 0n ? costPartIssue(book, -adjustment, null) : book);
  // A count cannot invent a negative issue layer without an actual issue.
  if ("hole" in posted && posted.hole > 0n) return { outcome: "recount" };
  const nextAverage = receipt?.average ?? average ?? 0n;
  const variance = book.value - posted.value;
  const totalVariance = (previous?.variance ?? 0n) + variance;
  if (
    !fits(QTY_LIMIT, posted.onHand) ||
    !fits(PRICE_LIMIT, nextAverage) ||
    !fits(MONEY_LIMIT, posted.value, variance, totalVariance)
  )
    return { error: "bad_request" };

  const created = await createRecord<T>(tx, "part_bin_count", {
    id: count.id,
    site_id: site,
    part_bin_id: bin.id,
    counted_at: count.countedAt,
    observed_balance_version: count.balanceVersion,
    previous_on_hand: qtyText(bin.onHand),
    counted_on_hand: qtyText(count.quantity),
    unit_cost: moneyText(average ?? 0n),
    variance: moneyText(variance),
    reason: count.reason,
  });
  if (receipt) await saveHoles(tx, receipt.filled);
  let cost: CountReversal["cost"] = null;
  if (adjustment !== 0n) {
    const written = await writeBook(tx, site, part, count.currency, previous, {
      onHand: posted.onHand,
      value: posted.value,
      variance: totalVariance,
      average: nextAverage,
      hasCostBasis: average !== null,
    });
    cost = {
      id: written.id,
      version: written.version,
      previous: {
        on_hand: qtyText(bookOnHand),
        stock_value: moneyText(book.value),
        variance: moneyText(previous?.variance ?? 0n),
        average_cost: moneyText(previous?.average ?? 0n),
        has_cost_basis: previous?.hasCostBasis ?? false,
      },
    };
  }
  const updated = await updateRecord(tx, "part_bin", bin.id, {
    on_hand: qtyText(bin.onHand + adjustment),
    last_completed_count_at: count.countedAt,
    needs_count: false,
  });
  await reconcilePartBinReservations(tx, site, bin.id);
  return {
    outcome: "posted",
    count: created,
    reversal: {
      postedBalanceVersion:
        updated.field_versions.on_hand ?? bin.balanceVersion,
      previousCountAt: bin.lastCountedAt?.toISOString() ?? null,
      cost,
      holes: (receipt?.filled ?? []).map((fill, index) => ({
        issue: fill.issue,
        remaining: qtyText(holes[index]?.remaining ?? fill.remaining),
      })),
    },
  };
}

async function reverseCountAdjustment(
  tx: ActorTx,
  site: string,
  id: string,
  changeId: string,
  reason: string,
) {
  await lockSites(tx, [site]);
  const row = (
    await tx.client.query<{
      part_bin_id: string;
      part_id: string;
      counted_at: Date;
      last_completed_count_at: Date | null;
      balance_version: number;
      previous_on_hand: string;
      on_hand: string;
      variance: string;
      snapshot: CountReversal;
    }>(
      `SELECT c.part_bin_id, b.part_id, c.counted_at, b.last_completed_count_at,
      coalesce((b.field_versions ->> 'on_hand')::int, 0) AS balance_version,
      c.previous_on_hand::text, b.on_hand::text, c.variance::text, ch.response AS snapshot
    FROM part_bin_count c
    JOIN part_bin b ON b.id = c.part_bin_id AND b.site_id = c.site_id
    JOIN sync_change ch ON ch.change_id = $3 AND ch.site_id = c.site_id
      AND ch.record_id = c.id AND ch.table_name = 'part_bin_count'
    WHERE c.id = $1 AND c.site_id = $2 AND b.deleted_at IS NULL
    FOR NO KEY UPDATE OF b`,
      [id, site, changeId],
    )
  ).rows[0];
  if (!row) return false;
  const { snapshot } = row;
  const cost = snapshot.cost ? await readBook(tx, site, row.part_id) : null;
  if (
    row.balance_version !== snapshot.postedBalanceVersion ||
    row.counted_at.getTime() !== row.last_completed_count_at?.getTime() ||
    (snapshot.cost &&
      (cost?.id !== snapshot.cost.id || cost.version !== snapshot.cost.version))
  ) {
    await updateRecord(tx, "part_bin", row.part_bin_id, { needs_count: true });
    return false;
  }

  const adjustment = qtyMillis(row.previous_on_hand) - qtyMillis(row.on_hand);
  await tx.client.query(
    `INSERT INTO part_bin_count_reversal
      (count_id, site_id, part_bin_id, adjustment, variance, reason, reviewer_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      id,
      site,
      row.part_bin_id,
      qtyText(adjustment),
      moneyText(-moneyMicros(row.variance)),
      reason,
      tx.actor,
    ],
  );
  if (snapshot.cost)
    await updateRecord(
      tx,
      "part_site_cost",
      snapshot.cost.id,
      snapshot.cost.previous,
    );
  await saveHoles(
    tx,
    snapshot.holes.map(({ issue, remaining }) => ({
      issue,
      remaining: qtyMillis(remaining),
    })),
  );
  await updateRecord(tx, "part_bin", row.part_bin_id, {
    on_hand: row.previous_on_hand,
    last_completed_count_at: snapshot.previousCountAt,
    needs_count: true,
  });
  await reconcilePartBinReservations(tx, site, row.part_bin_id);
  return true;
}

async function postOpeningStock<T>(
  tx: ActorTx,
  site: string,
  currency: string,
  batch: (post: OpeningStockPost) => Promise<T>,
) {
  await lockSites(tx, [site]);
  const changed = new Set<string>();
  const result = await batch(async (row) => {
    const { part, quantity, unitCost } = row;
    const placed = await lockPlacedBin(tx, part, row.bin);
    const previous = await readBook(tx, site, part);
    const book = costBook(previous);
    const value = extendedCost(quantity, unitCost);
    const next = costPartReceipt(
      book,
      quantity,
      { receiptUnitCost: unitCost, receiptValue: value },
      await lockHoles(tx, site, part),
    );
    const openingValue = (previous?.openingValue ?? 0n) + value;
    const variance =
      (previous?.variance ?? 0n) + value + book.value - next.value;
    if (
      !fits(QTY_LIMIT, (placed?.onHand ?? 0n) + quantity, next.onHand) ||
      !fits(PRICE_LIMIT, next.average) ||
      !fits(MONEY_LIMIT, next.value, openingValue, variance)
    )
      return { error: "balance_out_of_range" } as const;

    await saveHoles(tx, next.filled);
    const partBin = await addToPlacement(tx, { ...row, site }, quantity);
    changed.add(partBin);
    await writeBook(tx, site, part, currency, previous, {
      ...next,
      openingValue,
      variance,
      hasCostBasis: true,
    });
    return { partBin, value: moneyMicros(value) };
  });
  for (const partBin of changed)
    await reconcilePartBinReservations(tx, site, partBin);
  return result;
}
