import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
} from "@hum/db";
import { actAs, mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { emitEvent } from "./events.ts";
import {
  planBinCount,
  reconcileWithPostedCount,
} from "./part-count-reconciliation.ts";
import { queueCountTimingReview } from "./part-count-timing-review.ts";
import {
  costPartIssue,
  costPartReceipt,
  decimalText,
  decimalUnits,
} from "./part-movement-ledger.ts";
import {
  readCostBook,
  readHoleLayers,
  saveFilledHoles,
} from "./part-movements.ts";
import {
  lockPartReservations,
  reconcilePartBinReservations,
} from "./part-reservation-store.ts";

interface LiveCount {
  id: string;
  bin: string;
  countedAt: Date;
  balanceVersion: number;
  quantity: bigint;
  reason: string;
}

interface PostedCount extends RecordFields {
  site_id: string;
  part_bin_id: string;
  counted_at: Date;
  observed_balance_version: number;
  counted_on_hand: string;
  reason: string;
  created_by: string;
}

type CountReview = {
  request: {
    bin: string;
    counted_at: string;
    quantity: string;
    balance_version: number;
    reason: string;
  };
  stockVersion: number;
  average: string | null;
};

type CountReversalSnapshot = {
  postedBalanceVersion: number;
  previousCountAt: string | null;
  cost: {
    id: string;
    version: number;
    previous: Record<string, string | boolean>;
  } | null;
  holes: { issue: string; remaining: string }[];
};

const quantity = (value: string) => decimalUnits(value, 3);
const money = (value: string) => decimalUnits(value, 4);
const quantityText = (value: bigint) => decimalText(value, 3);
const moneyText = (value: bigint) => decimalText(value, 4);

/** An assignment ID is also the unique ID of the one count it authorizes. */
export async function assignedGuestCount(
  tx: ActorTx,
  site: string,
  input: { id: string; bin: string; countedAt: Date },
  activeOnly = false,
) {
  const found = await tx.client.query(
    `SELECT 1 FROM work_order_bin_count_assignment a
     JOIN work_order w ON w.id = a.work_order_id AND w.site_id = a.site_id
     JOIN part_bin b ON b.id = a.part_bin_id AND b.site_id = a.site_id
     WHERE a.id = $1 AND a.site_id = $2 AND a.part_bin_id = $3 AND a.guest_id = $4
       AND a.deleted_at IS NULL AND w.deleted_at IS NULL AND b.deleted_at IS NULL
       AND w.assignee_ids ? a.guest_id::text
       AND (NOT $6::boolean OR hum_site_guest(a.site_id, a.guest_id::text))
       AND a.created_at <= $5::timestamptz + interval '5 minutes'
     FOR NO KEY UPDATE OF a`,
    [input.id, site, input.bin, tx.actor, input.countedAt, activeOnly],
  );
  return Boolean(found.rowCount);
}

export async function postLiveBinCount(
  tx: ActorTx,
  site: string,
  input: LiveCount,
  review?:
    | { deviceId: string; currentGuestAccess?: boolean }
    | { approved: CountReview }
    | { approvedGuest: true },
) {
  const { id, bin, countedAt, balanceVersion, reason } = input;
  if (
    !Number.isFinite(countedAt.getTime()) ||
    !Number.isSafeInteger(balanceVersion) ||
    balanceVersion < 0 ||
    input.quantity < 0n ||
    input.quantity >= 10n ** 14n ||
    reason !== reason.trim() ||
    !reason ||
    reason.includes("\0") ||
    reason.length > 500
  )
    return { error: "bad_request" } as const;
  const guestApproved = review !== undefined && "approvedGuest" in review;
  const held = await rolesAt(tx.client, tx.actor, site);
  const staffMayCount = mayDo(held, "recordBinCount");
  const checkingGuestApproval =
    guestApproved ||
    (!staffMayCount && review !== undefined && "approved" in review);
  const checkingActiveGuest =
    !staffMayCount &&
    review !== undefined &&
    "deviceId" in review &&
    review.currentGuestAccess === true;
  const assignedGuest =
    (checkingGuestApproval || checkingActiveGuest) &&
    (await assignedGuestCount(tx, site, input, checkingActiveGuest));
  if (checkingGuestApproval && !assignedGuest)
    return { error: "not_found" } as const;
  if (!staffMayCount && !assignedGuest)
    return { error: "role_refused" } as const;
  const siteRow = (
    await tx.client.query<{
      currency: string;
      count_approval_threshold: string | null;
    }>(
      `SELECT s.currency, s.count_approval_threshold FROM site s
       WHERE s.id = $2 AND s.deleted_at IS NULL
         AND ($3::boolean OR (${siteVisibleTo("$1")})) FOR SHARE OF s`,
      [tx.actor, site, assignedGuest],
    )
  ).rows[0];
  if (!siteRow) return { error: "not_found" } as const;
  await lockPartReservations(tx, site);
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('part-bin-count:' || $1::uuid::text, 0))",
    [id],
  );

  const stock = (
    await tx.client.query<{
      part_id: string;
      on_hand: string;
      balance_version: number;
      serialized: boolean;
      last_completed_count_at: Date | null;
    }>(
      `SELECT b.part_id, b.on_hand, coalesce((b.field_versions ->> 'on_hand')::int, 0) AS balance_version,
              b.last_completed_count_at, coalesce((to_jsonb(p) ->> 'tracks_serial_spares')::boolean, false) AS serialized
       FROM part_bin b JOIN part p ON p.id = b.part_id
       JOIN storeroom_bin sb ON sb.id = b.bin_id JOIN storeroom sr ON sr.id = b.storeroom_id
       WHERE b.id = $1 AND b.site_id = $2 AND b.deleted_at IS NULL AND p.deleted_at IS NULL
         AND sb.deleted_at IS NULL AND sr.deleted_at IS NULL
       FOR NO KEY UPDATE OF b`,
      [bin, site],
    )
  ).rows[0];
  if (!stock) return { error: "not_found" } as const;
  const previous = (
    await tx.client.query<PostedCount>(
      "SELECT * FROM part_bin_count WHERE id = $1",
      [id],
    )
  ).rows[0];
  if (previous) {
    if (
      previous.site_id !== site ||
      previous.part_bin_id !== bin ||
      previous.created_by !== tx.actor ||
      previous.counted_at.getTime() !== countedAt.getTime() ||
      previous.observed_balance_version !== balanceVersion ||
      quantity(previous.counted_on_hand) !== input.quantity ||
      previous.reason !== reason
    )
      return { error: "id_taken" } as const;
    const reversed = await tx.client.query(
      "SELECT 1 FROM part_bin_count_reversal WHERE count_id = $1 AND site_id = $2",
      [id, site],
    );
    if (reversed.rowCount) return { outcome: "rejected" } as const;
    return { outcome: "posted", count: previous } as const;
  }
  const approval = review && "approved" in review ? review.approved : null;
  const intent = {
    bin,
    counted_at: countedAt.toISOString(),
    quantity: quantityText(input.quantity),
    balance_version: balanceVersion,
    reason,
  };
  const waiting = (
    await tx.client.query<{
      id: string;
      actor: string;
      resolution: string | null;
      undo_until: Date | null;
      fields: CountReview["request"];
    }>(
      `SELECT c.id, c.client_person_id AS actor, c.resolution, c.undo_until, ch.payload -> 'fields' AS fields
       FROM sync_conflict c JOIN sync_change ch ON ch.change_id = c.change_id
       WHERE c.table_name = 'part_bin_count' AND c.late_reason = 'count_discrepancy'
         AND c.site_id = $1 AND c.record_id = $2`,
      [site, id],
    )
  ).rows[0];
  if (waiting && !approval) {
    if (
      waiting.actor !== tx.actor ||
      waiting.fields.bin !== bin ||
      waiting.fields.counted_at !== intent.counted_at ||
      waiting.fields.quantity !== intent.quantity ||
      waiting.fields.balance_version !== balanceVersion ||
      waiting.fields.reason !== reason
    )
      return { error: "id_taken" } as const;
    if (waiting.resolution === "rejected" && waiting.undo_until === null)
      return { outcome: "rejected" } as const;
    return { outcome: "awaiting_approval", id, reviewId: waiting.id } as const;
  }
  if (stock.serialized) return { error: "serial_count_required" } as const;
  if (
    stock.balance_version < balanceVersion ||
    (stock.last_completed_count_at !== null &&
      stock.last_completed_count_at > countedAt)
  )
    return { outcome: "recount" } as const;

  const movements =
    stock.balance_version === balanceVersion
      ? []
      : (
          await tx.client.query<{
            id: string;
            made_at: Date;
            quantity: string;
            previous_version: number;
            balance_version: number;
            delta: string;
          }>(
            `SELECT m.id, m.made_at, m.quantity, a.previous_version, a.balance_version, a.delta::text
           FROM part_bin_count_movement a
           JOIN part_movement m ON m.id = a.movement_id
           WHERE a.part_bin_id = $1 AND a.balance_version > $2
           AND m.site_id = $3 AND m.deleted_at IS NULL
           ORDER BY a.balance_version`,
            [bin, balanceVersion, site],
          )
        ).rows;
  let replayedVersion = balanceVersion;
  for (const movement of movements) {
    if (movement.previous_version !== replayedVersion)
      return { outcome: "recount" } as const;
    replayedVersion = movement.balance_version;
  }
  if (replayedVersion !== stock.balance_version)
    return { outcome: "recount" } as const;

  const ledger = await readCostBook(tx, site, stock.part_id);
  const onHand = quantity(stock.on_hand);
  const average = ledger?.has_cost_basis ? money(ledger.average_cost) : null;
  const plan = planBinCount(
    { bin, madeAt: countedAt, quantity: input.quantity },
    onHand,
    movements.map((movement) => ({
      bin,
      madeAt: movement.made_at,
      quantityDelta: quantity(movement.delta),
    })),
    {
      averageCost: average,
      approvalThreshold:
        siteRow.count_approval_threshold === null
          ? null
          : money(siteRow.count_approval_threshold),
    },
  );
  if (plan.outcome === "recount") {
    if (review && "deviceId" in review) {
      await actAs(tx, held, "recordBinCount", {
        siteId: site,
        madeAt: countedAt,
      });
      await updateRecord(tx, "part_bin", bin, { needs_count: true });
      const observation = { bin, madeAt: countedAt, quantity: input.quantity };
      for (const movement of movements) {
        const timing = reconcileWithPostedCount(observation, {
          bin,
          madeAt: movement.made_at,
          quantityDelta: quantity(movement.delta),
        });
        if (timing.outcome === "recount")
          await queueCountTimingReview(
            tx,
            site,
            review.deviceId,
            { id, bin, quantity: intent.quantity, madeAt: countedAt },
            {
              id: movement.id,
              quantity: movement.quantity,
              madeAt: movement.made_at,
            },
          );
      }
    }
    return plan;
  }
  const countedBalance = onHand + plan.adjustment;
  if (countedBalance < 0n || countedBalance >= 10n ** 14n)
    return { outcome: "recount" } as const;
  if (
    approval &&
    (stock.balance_version !== approval.stockVersion ||
      (average === null ? null : moneyText(average)) !== approval.average)
  )
    return { outcome: "recount" } as const;
  if (plan.requiresApproval && !approval && !guestApproved) {
    if (!review || !("deviceId" in review))
      return { ...plan, outcome: "approval_required" } as const;
    await actAs(tx, held, "recordBinCount", {
      siteId: site,
      madeAt: countedAt,
    });
    const changeId = `count:${id}`;
    const queued = await createRecord(tx, "sync_conflict", {
      site_id: site,
      table_name: "part_bin_count",
      record_id: id,
      client_person_id: tx.actor,
      client_device_id: review.deviceId,
      change_id: changeId,
      route: "review_queue",
      late_reason: "count_discrepancy",
      late_at: new Date(),
      late_was: JSON.stringify({ expected_quantity: stock.on_hand }),
    });
    await tx.client.query(
      `INSERT INTO sync_change (change_id, site_id, device_id, person_id,
        table_name, record_id, outcome, response, payload)
       VALUES ($1, $2, $3, $4, 'part_bin_count', $5, 'late', $6::jsonb, $7::jsonb)`,
      [
        changeId,
        site,
        review.deviceId,
        tx.actor,
        id,
        JSON.stringify({
          stockVersion: stock.balance_version,
          average: average === null ? null : moneyText(average),
          currency: average === null ? null : ledger?.currency,
        }),
        JSON.stringify({
          change_id: changeId,
          table: "part_bin_count",
          op: "create",
          record_id: id,
          site_id: site,
          made_at: intent.counted_at,
          made_offline: false,
          fields: {
            ...intent,
            expected_quantity: stock.on_hand,
            proposed_adjustment: quantityText(plan.adjustment),
          },
        }),
      ],
    );
    await emitEvent(tx, {
      kind: "review_entry_waiting",
      siteId: site,
      recordId: queued.id,
    });
    return { outcome: "awaiting_approval", id, reviewId: queued.id } as const;
  }

  const bookOnHand =
    ledger?.on_hand ??
    (
      await tx.client.query<{ total: string }>(
        "SELECT coalesce(sum(on_hand), 0)::text AS total FROM part_bin WHERE site_id = $1 AND part_id = $2 AND deleted_at IS NULL",
        [site, stock.part_id],
      )
    ).rows[0]?.total ??
    "0";
  const book = {
    onHand: quantity(bookOnHand),
    value: money(ledger?.stock_value ?? "0"),
    average,
  };
  const holes =
    plan.adjustment > 0n ? await readHoleLayers(tx, site, stock.part_id) : [];
  const receipt =
    plan.adjustment > 0n
      ? costPartReceipt(
          book,
          plan.adjustment,
          {
            receiptUnitCost: average ?? 0n,
            receiptValue: plan.adjustmentValue,
          },
          holes,
        )
      : null;
  const posted =
    receipt ??
    (plan.adjustment < 0n ? costPartIssue(book, -plan.adjustment, null) : book);
  // A count cannot invent a negative issue layer without an actual issue.
  if ("hole" in posted && posted.hole > 0n)
    return { outcome: "recount" } as const;
  const nextAverage = receipt?.average ?? average ?? 0n;
  const variance = book.value - posted.value;
  const totalVariance = money(ledger?.variance ?? "0") + variance;
  const fits = (value: bigint, limit: bigint) =>
    value > -limit && value < limit;
  if (
    !fits(posted.onHand, 10n ** 14n) ||
    !fits(nextAverage, 10n ** 14n) ||
    ![posted.value, variance, totalVariance].every((value) =>
      fits(value, 10n ** 16n),
    )
  )
    return { error: "bad_request" } as const;

  if (assignedGuest)
    await tx.client.query(
      "SELECT set_config('hum.actor_role', '', true), set_config('hum.actor_company_role', '', true)",
    );
  else
    await actAs(tx, held, "recordBinCount", {
      siteId: site,
      madeAt: countedAt,
    });
  const count = await createRecord<PostedCount>(tx, "part_bin_count", {
    id,
    site_id: site,
    part_bin_id: bin,
    counted_at: countedAt,
    observed_balance_version: balanceVersion,
    previous_on_hand: stock.on_hand,
    counted_on_hand: quantityText(input.quantity),
    unit_cost: moneyText(average ?? 0n),
    variance: moneyText(variance),
    reason,
  });
  if (receipt) await saveFilledHoles(tx, receipt.filled);
  let cost: CountReversalSnapshot["cost"] = null;
  if (plan.adjustment !== 0n) {
    const values = {
      on_hand: quantityText(posted.onHand),
      stock_value: moneyText(posted.value),
      variance: moneyText(totalVariance),
      average_cost: moneyText(nextAverage),
      has_cost_basis: average !== null,
    };
    const written = ledger
      ? await updateRecord(tx, "part_site_cost", ledger.id, values)
      : await createRecord(tx, "part_site_cost", {
          ...values,
          site_id: site,
          part_id: stock.part_id,
          currency: siteRow.currency,
        });
    cost = {
      id: written.id,
      version: written.version,
      previous: {
        on_hand: bookOnHand,
        stock_value: moneyText(book.value),
        variance: ledger?.variance ?? "0.0000",
        average_cost: ledger?.average_cost ?? "0.0000",
        has_cost_basis: ledger?.has_cost_basis ?? false,
      },
    };
  }
  const updated = await updateRecord(tx, "part_bin", bin, {
    on_hand: quantityText(countedBalance),
    last_completed_count_at: countedAt,
    needs_count: false,
  });
  await reconcilePartBinReservations(tx, site, bin);
  if (
    review &&
    "deviceId" in review &&
    movements.some((movement) => movement.made_at > countedAt)
  ) {
    const snapshot: CountReversalSnapshot = {
      postedBalanceVersion:
        updated.field_versions.on_hand ?? stock.balance_version,
      previousCountAt: stock.last_completed_count_at?.toISOString() ?? null,
      cost,
      holes: (receipt?.filled ?? []).map((fill, index) => ({
        issue: fill.issue,
        remaining: quantityText(holes[index]?.remaining ?? fill.remaining),
      })),
    };
    const changeId = `count-replayed:${id}`;
    const queued = await createRecord(tx, "sync_conflict", {
      site_id: site,
      table_name: "part_bin_count",
      record_id: id,
      client_person_id: tx.actor,
      client_device_id: review.deviceId,
      change_id: changeId,
      route: "review_queue",
      late_reason: "count_replayed",
      late_at: new Date(),
      late_was: JSON.stringify({ expected_quantity: stock.on_hand }),
    });
    await tx.client.query(
      `INSERT INTO sync_change (change_id, site_id, device_id, person_id,
         table_name, record_id, outcome, response, payload)
       VALUES ($1, $2, $3, $4, 'part_bin_count', $5, 'late', $6::jsonb, $7::jsonb)`,
      [
        changeId,
        site,
        review.deviceId,
        tx.actor,
        id,
        JSON.stringify(snapshot),
        JSON.stringify({
          change_id: changeId,
          table: "part_bin_count",
          op: "create",
          record_id: id,
          site_id: site,
          made_at: intent.counted_at,
          made_offline: false,
          fields: {
            ...intent,
            expected_quantity: stock.on_hand,
            proposed_adjustment: quantityText(plan.adjustment),
          },
        }),
      ],
    );
    await emitEvent(tx, {
      kind: "review_entry_waiting",
      siteId: site,
      recordId: queued.id,
    });
  }
  return { outcome: "posted", count } as const;
}

export async function approveBinCount(
  tx: ActorTx,
  site: string,
  id: string,
  changeId: string,
) {
  const row = (
    await tx.client.query<CountReview>(
      `SELECT payload -> 'fields' AS request,
              (response ->> 'stockVersion')::int AS "stockVersion",
              response ->> 'average' AS average
       FROM sync_change WHERE change_id = $1 AND site_id = $2 AND record_id = $3
         AND table_name = 'part_bin_count' AND person_id = $4 AND outcome = 'late'`,
      [changeId, site, id, tx.actor],
    )
  ).rows[0];
  if (!row) return false;
  const count = row.request;
  const result = await postLiveBinCount(
    tx,
    site,
    {
      id,
      bin: count.bin,
      countedAt: new Date(count.counted_at),
      balanceVersion: count.balance_version,
      quantity: quantity(count.quantity),
      reason: count.reason,
    },
    { approved: row },
  );
  return "outcome" in result && result.outcome === "posted";
}

/** Compensate a replayed count without undoing the movements already in its book. */
export async function reverseReplayedCount(
  tx: ActorTx,
  site: string,
  id: string,
  changeId: string,
  reason: string,
) {
  await lockPartReservations(tx, site);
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
      snapshot: CountReversalSnapshot;
    }>(
      `SELECT c.part_bin_id, b.part_id, c.counted_at, b.last_completed_count_at,
      coalesce((b.field_versions ->> 'on_hand')::int, 0) AS balance_version,
      c.previous_on_hand, b.on_hand, c.variance, ch.response AS snapshot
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
  const cost = snapshot.cost ? await readCostBook(tx, site, row.part_id) : null;
  if (
    row.balance_version !== snapshot.postedBalanceVersion ||
    row.counted_at.getTime() !== row.last_completed_count_at?.getTime() ||
    (snapshot.cost &&
      (cost?.id !== snapshot.cost.id || cost.version !== snapshot.cost.version))
  ) {
    await updateRecord(tx, "part_bin", row.part_bin_id, { needs_count: true });
    return false;
  }

  const adjustment = quantity(row.previous_on_hand) - quantity(row.on_hand);
  await tx.client.query(
    `INSERT INTO part_bin_count_reversal
      (count_id, site_id, part_bin_id, adjustment, variance, reason, reviewer_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      id,
      site,
      row.part_bin_id,
      quantityText(adjustment),
      moneyText(-money(row.variance)),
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
  if (snapshot.holes.length)
    await saveFilledHoles(
      tx,
      snapshot.holes.map(({ issue, remaining }) => ({
        issue,
        remaining: quantity(remaining),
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
