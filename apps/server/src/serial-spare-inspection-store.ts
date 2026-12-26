import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import type { SerialRepairOrder } from "@hum/session";
import {
  isLocked,
  mayAddOtherCostOn,
  otherCostLines,
  workOrderPlanOf,
} from "@hum/session";
import type { Pool } from "pg";
import { actAs, type HeldRoles, heldList, mayDo, rolesAt } from "./access.ts";
import { lockOrder } from "./checklists.ts";
import { emitEvent } from "./events.ts";
import { otherCostRows } from "./other-cost.ts";
import { partMovementId } from "./part-movement-input.ts";
import {
  lockPartReservations,
  readSitePartKitting,
  reconcilePartBinReservations,
} from "./part-reservation-store.ts";
import { crewsOf } from "./schedule.ts";
import {
  decideSerialInspection,
  type SerialInspectionAction,
  type SerialInspectionState,
} from "./serial-spare-inspection.ts";
import { stockLedger } from "./stock-ledger.ts";

type Cycle = {
  id: string;
  site_id: string;
  part_id: string;
  part_bin_id: string;
  repair_work_order_id: string;
  repair_cost_id: string | null;
  original_issue_id: string;
  serial_number: string;
  superseded_at: Date | null;
};

type ActionRow = {
  id: string;
  kind: "inspect" | "release";
  outcome: "pass" | "fail" | null;
  created_by: string;
};

type Command = SerialInspectionAction extends infer Action
  ? Action extends SerialInspectionAction
    ? Omit<Action, "actorId">
    : never
  : never;

class StockReleaseRejected extends Error {
  constructor(reason: string) {
    super(reason);
  }
}

export async function submitSerialInspection(
  pool: Pool,
  actor: string,
  siteId: string,
  command: Command,
) {
  try {
    return await withActor(pool, actor, (tx) =>
      writeSerialInspection(tx, siteId, command),
    );
  } catch (error) {
    if (!(error instanceof StockReleaseRejected)) throw error;
    return { kind: "deny", reason: error.message } as const;
  }
}

function readState(rows: ActionRow[]): SerialInspectionState {
  const inspection = rows.find((row) => row.kind === "inspect");
  const release = rows.find((row) => row.kind === "release");
  if (!inspection) return { kind: "awaiting_inspection" };
  const author = { id: inspection.id, actorId: inspection.created_by };
  if (inspection.outcome === "fail") {
    return { kind: "failed", inspection: { ...author, outcome: "fail" } };
  }
  const pass = {
    ...author,
    outcome: "pass",
  } as const;
  return release
    ? {
        kind: "released",
        inspection: pass,
        release: { id: release.id, actorId: release.created_by },
      }
    : { kind: "passed", inspection: pass };
}

function inspectionAccess(held: HeldRoles, siteHasStorekeeper: boolean) {
  return {
    canInspect: mayDo(held, "inspectSerialSpare"),
    canRelease: mayDo(held, "releaseSerialSpare"),
    isStorekeeper: heldList(held).includes("Storekeeper"),
    siteHasStorekeeper,
  };
}

async function readSerialSpares(
  pool: Pool,
  actor: string,
  siteId: string,
  id: string,
  byPart: boolean,
) {
  const site = await readSitePartKitting(pool, actor, siteId);
  if ("error" in site) return null;
  const access = inspectionAccess(
    await rolesAt(pool, actor, siteId),
    site.has_storekeeper,
  );
  const tracking = byPart
    ? (
        await pool.query<{ tracks_serial_spares: boolean }>(
          `SELECT p.tracks_serial_spares FROM part p JOIN site s ON p.organisation_id = s.organisation_id
         WHERE s.id = $1 AND p.id = $2 AND p.deleted_at IS NULL AND (p.site_id IS NULL OR p.site_id = s.id)`,
          [siteId, id],
        )
      ).rows[0]
    : null;
  if (byPart && !tracking) return null;
  const { rows } = await pool.query<
    Cycle & {
      actions: ActionRow[];
      can_post_stock: boolean;
      inspection_pending: boolean;
      repair_code: string | null;
      inspector_name: string | null;
      inspected_at: Date | null;
      return_bin: string;
      projected_available: number;
    }
  >(
    `SELECT c.id, c.site_id, c.part_id, c.part_bin_id, c.repair_work_order_id,
                c.repair_cost_id, c.original_issue_id, c.serial_number, c.superseded_at,
                NOT i.no_cost AND NOT i.pending
                  AND placement.deleted_at IS NULL AND bin.deleted_at IS NULL AND room.deleted_at IS NULL
                  AND NOT EXISTS (SELECT 1 FROM part_movement r WHERE r.issue_id = i.id)
                  AS can_post_stock,
                EXISTS (
                  SELECT 1 FROM sync_conflict q JOIN sync_change ch ON ch.change_id = q.change_id
                  WHERE q.site_id = c.site_id AND q.route = 'review_queue'
                    AND q.table_name = 'serial_spare_action'
                    AND (q.status = 'open' OR q.undo_until IS NOT NULL)
                    AND lower(ch.payload -> 'fields' ->> 'cycle_id') = c.id::text
                ) AS inspection_pending,
                w.code AS repair_code, inspector.name AS inspector_name, inspection.created_at AS inspected_at,
                concat_ws(' / ', room.name, bin.name) AS return_bin,
                ((SELECT coalesce(sum(pb.on_hand - pb.reserved), 0)
                  FROM part_bin pb
                  JOIN storeroom_bin sb ON sb.id = pb.bin_id AND sb.deleted_at IS NULL
                  JOIN storeroom sr ON sr.id = pb.storeroom_id AND sr.deleted_at IS NULL
                  WHERE pb.site_id = c.site_id AND pb.part_id = c.part_id AND pb.deleted_at IS NULL)
                  + 1 + placement.reserved - COALESCE((
                    SELECT LEAST(GREATEST(placement.on_hand + 1, 0), sum(r.reserved + r.shortage))
                    FROM work_order_part_reservation r WHERE r.part_bin_id = placement.id
                      AND r.deleted_at IS NULL HAVING count(*) > 0
                  ), placement.reserved))::float8 AS projected_available,
                coalesce(jsonb_agg(a) FILTER (WHERE a.id IS NOT NULL), '[]') AS actions
         FROM serial_spare_repair_cycle c
         JOIN part_movement i ON i.id = c.original_issue_id
         JOIN part p ON p.id = c.part_id AND p.deleted_at IS NULL
         LEFT JOIN serial_spare_action a ON a.cycle_id = c.id
         LEFT JOIN serial_spare_action inspection ON inspection.cycle_id = c.id AND inspection.kind = 'inspect'
         LEFT JOIN person inspector ON inspector.id::text = inspection.created_by
         LEFT JOIN work_order w ON w.id = c.repair_work_order_id AND w.deleted_at IS NULL
         JOIN part_bin placement ON placement.id = c.part_bin_id
         JOIN storeroom_bin bin ON bin.id = placement.bin_id
         JOIN storeroom room ON room.id = placement.storeroom_id
         WHERE c.site_id = $1 AND ${byPart ? "c.part_id = $2 AND c.superseded_at IS NULL" : "c.id = $2"}
         GROUP BY c.id, i.id, w.code, inspector.name, inspection.created_at, placement.id, room.id, bin.id
         ORDER BY c.serial_number, c.id`,
    [siteId, id],
  );
  const spares = rows.map((row) => {
    const {
      actions,
      can_post_stock,
      inspection_pending,
      repair_code,
      inspector_name,
      inspected_at,
      return_bin,
      projected_available,
      ...cycle
    } = row;
    const state = readState(actions);
    return {
      cycle,
      state,
      inspection_pending,
      return_bin,
      projected_available,
      inspector:
        inspector_name && inspected_at
          ? { name: inspector_name, at: inspected_at.toISOString() }
          : null,
      repair_order: repair_code
        ? { id: cycle.repair_work_order_id, code: repair_code }
        : null,
      eligibility: {
        inspect:
          !cycle.superseded_at &&
          !inspection_pending &&
          state.kind === "awaiting_inspection" &&
          access.canInspect,
        release:
          !cycle.superseded_at &&
          can_post_stock &&
          state.kind === "passed" &&
          access.canRelease &&
          (!access.siteHasStorekeeper ||
            (access.isStorekeeper && state.inspection.actorId !== actor)),
      },
    };
  });
  return {
    tracked: Boolean(tracking?.tracks_serial_spares || spares.length),
    spares,
  };
}

export function parseSyncedSerialRemoval(fields: Record<string, unknown>) {
  const issueId = partMovementId(fields.original_issue_id);
  const orderId = partMovementId(fields.repair_work_order_id);
  return issueId && orderId && Object.keys(fields).length === 2
    ? { issueId, orderId }
    : null;
}

export async function recordSerialRemoval(
  tx: ActorTx,
  siteId: string,
  id: string,
  issueId: string,
  repairOrderId: string,
  late = false,
) {
  await lockPartReservations(tx, siteId);
  const locked = await lockOrder(tx, tx.actor, repairOrderId, siteId);
  if ("error" in locked) return { error: locked.error };
  const { held, order } = locked;
  if (!mayDo(held, "inspectSerialSpare")) return { error: "role_refused" };
  const previous = await tx.client.query<Cycle & { created_by: string }>(
    `SELECT * FROM serial_spare_repair_cycle WHERE id = $1 OR original_issue_id = $2`,
    [id, issueId],
  );
  if (previous.rows.length) {
    const kept = previous.rows[0];
    return previous.rows.length === 1 &&
      kept &&
      kept.id === id &&
      kept.site_id === siteId &&
      kept.original_issue_id === issueId &&
      kept.repair_work_order_id === repairOrderId &&
      kept.created_by === tx.actor
      ? { id }
      : { error: "repair_cycle_changed" };
  }
  if (!order.asset_id || (!late && isLocked(order.status)))
    return { error: "repair_order_ineligible" };
  const {
    rows: [issue],
  } = await tx.client.query<{
    part_id: string;
    part_bin_id: string;
    serial_number: string;
  }>(
    `SELECT m.part_id, m.part_bin_id, m.serial_number
     FROM part_movement m WHERE m.id = $1 AND m.site_id = $2
       AND m.asset_id = $3 AND m.issue_id IS NULL AND m.serial_number IS NOT NULL
       AND NOT m.pending AND NOT EXISTS (SELECT 1 FROM part_movement r WHERE r.issue_id = m.id)`,
    [issueId, siteId, order.asset_id],
  );
  if (!issue) return { error: "not_found" };
  await actAs(tx, held, "inspectSerialSpare");
  await tx.client.query(
    `UPDATE serial_spare_repair_cycle c SET superseded_at = now()
     WHERE c.site_id = $1 AND c.part_id = $2 AND c.serial_number = $3 AND c.superseded_at IS NULL
       AND EXISTS (SELECT 1 FROM serial_spare_action a WHERE a.cycle_id = c.id AND a.kind = 'release')`,
    [siteId, issue.part_id, issue.serial_number],
  );
  await createRecord(tx, "serial_spare_repair_cycle", {
    id,
    site_id: siteId,
    part_id: issue.part_id,
    part_bin_id: issue.part_bin_id,
    repair_work_order_id: repairOrderId,
    original_issue_id: issueId,
    serial_number: issue.serial_number,
  });
  return { id };
}

async function linkSerialRepairCost(
  tx: ActorTx,
  siteId: string,
  cycleId: string,
  costId: string,
) {
  await lockPartReservations(tx, siteId);
  const cycle = (
    await tx.client.query<Cycle>(
      "SELECT * FROM serial_spare_repair_cycle WHERE id = $1 AND site_id = $2 FOR UPDATE",
      [cycleId, siteId],
    )
  ).rows[0];
  if (!cycle) return { error: "not_found" };
  const locked = await lockOrder(
    tx,
    tx.actor,
    cycle.repair_work_order_id,
    siteId,
  );
  if ("error" in locked) return { error: locked.error };
  const { held, order } = locked;
  if (
    !mayAddOtherCostOn(
      workOrderPlanOf(order),
      tx.actor,
      await crewsOf(tx.client, siteId),
      heldList(held),
    )
  )
    return { error: "role_refused" };
  if (cycle.repair_cost_id === costId) return { id: cycle.id };
  if (isLocked(order.status) || cycle.repair_cost_id || cycle.superseded_at)
    return { error: "repair_cycle_changed" };
  const eligible = await tx.client.query(
    `SELECT 1 FROM work_order_other_cost cost
     WHERE cost.id = $1 AND cost.site_id = $2 AND cost.work_order_id = $3 AND cost.kind = 'added'
       AND NOT EXISTS (SELECT 1 FROM serial_spare_repair_cycle c WHERE c.repair_cost_id = cost.id)`,
    [costId, siteId, cycle.repair_work_order_id],
  );
  if (!eligible.rowCount) return { error: "repair_cost_ineligible" };
  await actAs(tx, held, "addOtherCost");
  await updateRecord(tx, "serial_spare_repair_cycle", cycle.id, {
    repair_cost_id: costId,
  });
  return { id: cycle.id };
}

async function readSerialRepairOrder(
  tx: ActorTx,
  siteId: string,
  orderId: string,
): Promise<SerialRepairOrder | null> {
  const locked = await lockOrder(tx, tx.actor, orderId, siteId);
  if ("error" in locked) return null;
  const { held, order } = locked;
  if (!order.asset_id)
    return { asset: "", installed: [], removed: [], expenses: [] };
  const asset = await tx.client.query<{ name: string }>(
    "SELECT name FROM asset WHERE id = $1 AND deleted_at IS NULL",
    [order.asset_id],
  );
  const installed =
    !isLocked(order.status) && mayDo(held, "inspectSerialSpare")
      ? (
          await tx.client.query<SerialRepairOrder["installed"][number]>(
            `SELECT m.id, m.serial_number AS serial, p.name AS part
         FROM part_movement m JOIN part p ON p.id = m.part_id
         WHERE m.site_id = $1 AND m.asset_id = $2 AND m.issue_id IS NULL
           AND m.serial_number IS NOT NULL AND NOT m.pending
           AND NOT EXISTS (SELECT 1 FROM part_movement r WHERE r.issue_id = m.id)
           AND NOT EXISTS (SELECT 1 FROM serial_spare_repair_cycle c WHERE c.original_issue_id = m.id)
         ORDER BY p.name, m.serial_number`,
            [siteId, order.asset_id],
          )
        ).rows
      : [];
  const cycles = (
    await tx.client.query<{
      id: string;
      serial: string;
      part: string;
      repair_cost_id: string | null;
      can_link: boolean;
    }>(
      `SELECT c.id, c.serial_number AS serial, p.name AS part, c.repair_cost_id,
       (c.repair_cost_id IS NULL AND c.superseded_at IS NULL) AS can_link
     FROM serial_spare_repair_cycle c
     JOIN part p ON p.id = c.part_id
     WHERE c.site_id = $1 AND c.repair_work_order_id = $2
     ORDER BY p.name, c.serial_number, c.id`,
      [siteId, orderId],
    )
  ).rows;
  const mayLink =
    !isLocked(order.status) &&
    mayAddOtherCostOn(
      workOrderPlanOf(order),
      tx.actor,
      await crewsOf(tx.client, siteId),
      heldList(held),
    );
  const costs = cycles.length
    ? otherCostLines(await otherCostRows(tx.client, [orderId]))
    : [];
  const byCost = new Map(costs.map((cost) => [cost.id, cost.description]));
  const expenses =
    mayLink && cycles.some((row) => row.can_link)
      ? costs
          .filter(
            (cost) => !cycles.some((row) => row.repair_cost_id === cost.id),
          )
          .map(({ id, description }) => ({ id, description }))
      : [];
  return {
    asset: asset.rows[0]?.name ?? "",
    installed,
    removed: cycles.map(({ repair_cost_id, can_link, ...row }) => ({
      ...row,
      expense: repair_cost_id ? (byCost.get(repair_cost_id) ?? null) : null,
      can_link: can_link && mayLink,
    })),
    expenses,
  };
}

export function createSerialSpareInspectionService(pool: Pool) {
  return {
    repairOrder: (actor: string, siteId: string, orderId: string) =>
      withActor(pool, actor, (tx) =>
        readSerialRepairOrder(tx, siteId, orderId),
      ),
    async available(actor: string, siteId: string, binId: string) {
      const site = await readSitePartKitting(pool, actor, siteId);
      if (
        "error" in site ||
        !mayDo(await rolesAt(pool, actor, siteId), "issueParts")
      )
        return null;
      const { rows } = await pool.query<{ serial_number: string }>(
        `SELECT a.serial_number FROM available_part_serial a JOIN part_bin b ON b.id = a.part_bin_id
         JOIN part p ON p.id = b.part_id JOIN storeroom_bin sb ON sb.id = b.bin_id
         JOIN storeroom sr ON sr.id = b.storeroom_id
         WHERE a.site_id = $1 AND a.part_bin_id = $2 AND b.on_hand >= 1
           AND b.deleted_at IS NULL AND p.deleted_at IS NULL AND p.tracks_serial_spares
           AND sb.deleted_at IS NULL AND sr.deleted_at IS NULL
         ORDER BY a.serial_number`,
        [siteId, binId],
      );
      return { serials: rows.map((row) => row.serial_number) };
    },
    remove: (
      actor: string,
      siteId: string,
      id: string,
      issueId: string,
      repairOrderId: string,
    ) =>
      withActor(pool, actor, (tx) =>
        recordSerialRemoval(tx, siteId, id, issueId, repairOrderId),
      ),
    linkCost: (
      actor: string,
      siteId: string,
      cycleId: string,
      costId: string,
    ) =>
      withActor(pool, actor, (tx) =>
        linkSerialRepairCost(tx, siteId, cycleId, costId),
      ),
    submit: (actor: string, siteId: string, command: Command) =>
      submitSerialInspection(pool, actor, siteId, command),
    async list(actor: string, siteId: string, partId: string) {
      const answer = await readSerialSpares(pool, actor, siteId, partId, true);
      return (
        answer && {
          tracked: answer.tracked,
          spares: answer.spares.map(({ cycle, ...spare }) => ({
            ...spare,
            cycle: { id: cycle.id, serial_number: cycle.serial_number },
          })),
        }
      );
    },
    async read(actor: string, siteId: string, cycleId: string) {
      return (
        (await readSerialSpares(pool, actor, siteId, cycleId, false))
          ?.spares[0] ?? null
      );
    },
  };
}

export type SerialSpareInspectionService = ReturnType<
  typeof createSerialSpareInspectionService
>;

export function parseSyncedSerialInspection(
  id: string,
  fields: Record<string, unknown>,
) {
  const actionId = partMovementId(id);
  const cycleId = partMovementId(fields.cycle_id);
  const outcome = fields.outcome;
  return actionId && cycleId && (outcome === "pass" || outcome === "fail")
    ? ({ kind: "inspect", id: actionId, cycleId, outcome } as const)
    : null;
}

export async function repairOrderForInspection(
  tx: ActorTx,
  siteId: string,
  cycleId: string,
) {
  const { rows } = await tx.client.query<{ repair_work_order_id: string }>(
    `SELECT c.repair_work_order_id FROM serial_spare_repair_cycle c
     JOIN work_order w ON w.id = c.repair_work_order_id
     WHERE c.site_id = $1 AND c.id = $2 AND c.superseded_at IS NULL
       AND w.deleted_at IS NULL FOR UPDATE OF c`,
    [siteId, cycleId],
  );
  return rows[0]?.repair_work_order_id ?? null;
}

export async function writeSerialInspection(
  tx: ActorTx,
  siteId: string,
  command: Command,
) {
  const site = await readSitePartKitting(tx.client, tx.actor, siteId);
  if ("error" in site) return { kind: "deny", reason: "not_found" } as const;

  await lockPartReservations(tx, siteId);
  const held = await rolesAt(tx.client, tx.actor, siteId);
  const access = inspectionAccess(held, site.has_storekeeper);
  const cycle = (
    await tx.client.query<Cycle>(
      `SELECT id, site_id, part_id, part_bin_id, repair_work_order_id, repair_cost_id, original_issue_id, serial_number, superseded_at
       FROM serial_spare_repair_cycle WHERE site_id = $1 AND id = $2 FOR UPDATE`,
      [siteId, command.cycleId],
    )
  ).rows[0];
  if (!cycle) return { kind: "deny", reason: "not_found" } as const;

  const { rows } = await tx.client.query<ActionRow>(
    `SELECT id, kind, outcome, created_by FROM serial_spare_action WHERE cycle_id = $1`,
    [cycle.id],
  );
  const decision = decideSerialInspection({
    cycle: { id: cycle.id, state: readState(rows) },
    action: { ...command, actorId: tx.actor },
    access,
  });
  if (decision.kind !== "record") return decision;
  if (cycle.superseded_at) {
    return { kind: "deny", reason: "repair_cycle_changed" } as const;
  }

  if (command.kind === "inspect") {
    const pending = await tx.client.query(
      `SELECT 1 FROM sync_conflict q JOIN sync_change ch ON ch.change_id = q.change_id
       WHERE q.site_id = $1 AND q.table_name = 'serial_spare_action'
         AND q.route = 'review_queue'
         AND q.id::text IS DISTINCT FROM current_setting('hum.review_accept', true)
         AND (q.record_id = $2 OR (
           (q.status = 'open' OR q.undo_until IS NOT NULL)
           AND lower(ch.payload -> 'fields' ->> 'cycle_id') = $3
         ))
       LIMIT 1`,
      [siteId, command.id, cycle.id],
    );
    if (pending.rowCount)
      return { kind: "deny", reason: "inspection_under_review" } as const;
  }

  if (command.kind === "release" && site.has_storekeeper) {
    await actAs(
      tx,
      {
        site: held.site.filter((role) => role === "Storekeeper"),
        company: held.company === "Storekeeper" ? held.company : null,
      },
      "releaseSerialSpare",
    );
  } else {
    await actAs(
      tx,
      held,
      command.kind === "inspect" ? "inspectSerialSpare" : "releaseSerialSpare",
    );
  }
  const inserted = await tx.client.query(
    `INSERT INTO serial_spare_action (id, site_id, cycle_id, kind, outcome, passing_inspection_id)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO NOTHING`,
    [
      command.id,
      siteId,
      cycle.id,
      command.kind,
      command.kind === "inspect" ? command.outcome : null,
      command.kind === "release" ? command.inspectionId : null,
    ],
  );
  if (inserted.rowCount === 0) {
    return { kind: "deny", reason: "action_id_taken" } as const;
  }

  if (decision.state.kind === "failed")
    await reconcileFailure(tx, cycle, command.id);
  if (command.kind === "release") {
    const result = await stockLedger(tx).releaseSerialSpare(siteId, {
      id: command.id,
      issue: cycle.original_issue_id,
    });
    if ("error" in result) throw new StockReleaseRejected(result.error);
  }
  return decision;
}

async function reconcileFailure(
  tx: ActorTx,
  cycle: Cycle,
  actionId: string,
): Promise<void> {
  await reconcilePartBinReservations(
    tx,
    cycle.site_id,
    cycle.part_bin_id,
    false,
  );
  const { rows } = await tx.client.query<{
    id: string;
    lead_id: string | null;
  }>(
    `SELECT DISTINCT w.id, w.lead_id
     FROM work_order_part_reservation r JOIN work_order w ON w.id = r.work_order_id
     WHERE r.site_id = $1 AND r.part_bin_id = $2 AND r.deleted_at IS NULL
       AND r.shortage > 0 AND w.deleted_at IS NULL AND w.status NOT IN ('closed', 'cancelled')
     ORDER BY w.id`,
    [cycle.site_id, cycle.part_bin_id],
  );
  for (const order of rows) {
    if (order.lead_id) {
      await emitEvent(tx, {
        kind: "serial_spare_inspection_failed",
        siteId: cycle.site_id,
        recordId: order.id,
        payload: { lead_id: order.lead_id },
        changed: [{ table: "serial_spare_action", id: actionId }],
      });
    }
  }
}
