import { randomUUID } from "node:crypto";
import { type ActorTx, createRecord, updateRecord } from "@hum/db";
import {
  type CloseOut,
  type CloseOutChanges,
  type CloseOutCommand,
  type CloseOutSetting,
  type CloseOutSettingError,
  type CloseOutSettingInput,
  type CloseOutState,
  closeOutChangesProblem,
  closeOutCommandAction,
  closeOutMissing,
  closeOutOf,
  closeOutRuleFor,
  confirmProblem,
  defaultCloseOutSetting,
  isLocked,
  mayWorkOn,
  normaliseCloseOutChanges,
  parseCloseOutSetting,
  partSuggestions,
  savedCloseOutSetting,
  seenMatches,
  timeSheet,
  type WorkOrder,
  type WorkOrderError,
  workOrderPlanOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  heldList,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { crewsOf } from "./schedule.ts";
import { holdsOf, timeOf } from "./work-order-time.ts";

// Close-out by hand (#162; WO rules 10, 11 and 23). One authority each for
// the API and sync, under the work order's row lock: `checkCloseOutEdit`
// for typed fields and `applyCloseOutCommand` for confirming. The database
// keeps the shape of every value, clears a confirm when a field changes and
// gates Complete and Close (`0029_close_out.sql`).

type Db = Pool | PoolClient;

export type CloseOutError = WorkOrderError | { error: "wrong_site" };

type Locked = Pick<
  WorkOrder,
  "site_id" | "status" | "work_type" | "lead_id" | "assignee_ids" | "crew_id"
>;

async function lockOrder(
  tx: ActorTx,
  personId: string,
  id: string,
  siteId: string | undefined,
): Promise<{ order: Locked; held: HeldRoles } | CloseOutError> {
  const found = await tx.client.query<Locked>(
    `SELECT w.site_id, w.status, w.work_type, w.lead_id, w.assignee_ids, w.crew_id
     FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2::uuid AND ${siteVisibleTo("$1")}
     FOR NO KEY UPDATE OF w`,
    [personId, id],
  );
  const order = found.rows[0];
  if (!order) return { error: "not_found" };
  if (siteId !== undefined && siteId !== order.site_id)
    return { error: "wrong_site" };
  const held = await rolesAt(tx.client, personId, order.site_id);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  return { order, held };
}

/** The site's setting, or WO rule 11's fields and the starter lists. */
export async function readCloseOutSetting(
  db: Db,
  siteId: string,
): Promise<CloseOutSetting> {
  const res = await db.query(
    `SELECT rules, lists, version FROM site_closeout_setting
     WHERE site_id = $1 AND deleted_at IS NULL`,
    [siteId],
  );
  if (!res.rows[0]) return defaultCloseOutSetting;
  const setting = parseCloseOutSetting(res.rows[0]);
  if (!setting) throw new Error("site_closeout_setting row does not read");
  return setting;
}

export async function saveCloseOutSetting(
  tx: ActorTx,
  held: HeldRoles,
  siteId: string,
  input: CloseOutSettingInput,
): Promise<
  CloseOutSetting | CloseOutSettingError | { error: "closeout_setting_changed" }
> {
  const found = await tx.client.query<{ id: string; version: number }>(
    `SELECT id, version FROM site_closeout_setting
     WHERE site_id = $1 AND deleted_at IS NULL FOR UPDATE`,
    [siteId],
  );
  const row = found.rows[0];
  if ((row?.version ?? 0) !== input.version)
    return { error: "closeout_setting_changed" };
  const before = await readCloseOutSetting(tx.client, siteId);
  const saved = savedCloseOutSetting(before, input, {
    by: tx.actor,
    at: new Date().toISOString(),
    newKey: () => `e-${randomUUID().slice(0, 8)}`,
  });
  if ("error" in saved) return saved;
  await actAs(tx, held, "editSites");
  const values = {
    rules: JSON.stringify(saved.rules),
    lists: JSON.stringify(saved.lists),
  };
  if (row) await updateRecord(tx, "site_closeout_setting", row.id, values);
  else
    await createRecord(tx, "site_closeout_setting", {
      site_id: siteId,
      ...values,
    });
  return readCloseOutSetting(tx.client, siteId);
}

export async function readCloseOut(
  db: Db,
  workOrderId: string,
): Promise<CloseOut | null> {
  const res = await db.query(
    "SELECT * FROM work_order_closeout WHERE id = $1",
    [workOrderId],
  );
  return res.rows[0] ? closeOutOf(res.rows[0]) : null;
}

/** Whether the person may type the close-out: the Start/Complete row with WO rule 8. */
async function worksOn(
  tx: ActorTx,
  order: Locked,
  held: HeldRoles,
  personId: string,
): Promise<boolean> {
  return (
    mayDo(held, "startAndCompleteWork") &&
    mayWorkOn(
      workOrderPlanOf(order),
      personId,
      await crewsOf(tx.client, order.site_id),
      heldList(held),
    )
  );
}

/**
 * Checks close-out fields typed by hand for one writer and gives them as
 * Hum stores them, the work order locked: the person works on it (WO rule
 * 8), it isn't Closed or Cancelled, and each pick names an entry on the
 * work type's list at the site, or Other with words.
 */
export async function checkCloseOutEdit(
  tx: ActorTx,
  personId: string,
  workOrderId: string,
  changes: CloseOutChanges,
  siteId?: string,
): Promise<{ held: HeldRoles; values: CloseOutChanges } | CloseOutError> {
  const locked = await lockOrder(tx, personId, workOrderId, siteId);
  if ("error" in locked) return locked;
  const { order, held } = locked;
  if (!mayDo(held, "startAndCompleteWork")) return { error: "role_refused" };
  if (isLocked(order.status)) return { error: "work_order_locked" };
  if (!(await worksOn(tx, order, held, personId)))
    return { error: "work_order_not_assigned" };
  const { lists } = await readCloseOutSetting(tx.client, order.site_id);
  const typeLists = lists[order.work_type];
  const problem = closeOutChangesProblem(changes, typeLists);
  if (problem)
    return problem.problem === "entry_unknown"
      ? { error: "work_order_closeout_entry_invalid" }
      : { error: "invalid", field: problem.field, problem: problem.problem };
  return { held, values: normaliseCloseOutChanges(changes, typeLists) };
}

const forDb = (values: CloseOutChanges): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(values).map(([k, v]) => [
      k,
      v === null || typeof v === "string" ? v : JSON.stringify(v),
    ]),
  );

/** Typed close-out fields from the API: checked, then written as the person. */
export async function applyCloseOutEdit(
  tx: ActorTx,
  personId: string,
  workOrderId: string,
  changes: CloseOutChanges,
): Promise<{ closeout: CloseOut } | CloseOutError> {
  const checked = await checkCloseOutEdit(tx, personId, workOrderId, changes);
  if ("error" in checked) return checked;
  const current = await readCloseOut(tx.client, workOrderId);
  const next = Object.fromEntries(
    Object.entries(checked.values).filter(
      ([field, value]) =>
        JSON.stringify(current?.[field as keyof CloseOut] ?? null) !==
        JSON.stringify(value ?? null),
    ),
  ) as CloseOutChanges;
  if (Object.keys(next).length > 0) {
    await actAs(tx, checked.held, "startAndCompleteWork");
    if (current)
      await updateRecord(tx, "work_order_closeout", workOrderId, forDb(next));
    else
      await createRecord(tx, "work_order_closeout", {
        id: workOrderId,
        site_id: (await siteOf(tx.client, workOrderId)) as string,
        ...forDb(next),
      });
  }
  return { closeout: (await readCloseOut(tx.client, workOrderId)) as CloseOut };
}

async function siteOf(db: Db, workOrderId: string): Promise<string | null> {
  const res = await db.query<{ site_id: string }>(
    "SELECT site_id FROM work_order WHERE id = $1",
    [workOrderId],
  );
  return res.rows[0]?.site_id ?? null;
}

/**
 * Whether the person confirmed for is one who could have confirmed: the
 * work order's lead, another technician, a crew member, or someone who
 * logged time on it. Never the person confirming.
 */
async function onTheWork(
  tx: ActorTx,
  order: Locked,
  workOrderId: string,
  personId: string,
): Promise<boolean> {
  if (
    order.lead_id === personId ||
    order.assignee_ids.includes(personId) ||
    (order.crew_id !== null &&
      (await crewsOf(tx.client, order.site_id)).some(
        (c) => c.id === order.crew_id && c.member_ids.includes(personId),
      ))
  )
    return true;
  const logged = await tx.client.query(
    "SELECT 1 FROM work_order_time WHERE work_order_id = $1 AND person_id = $2 LIMIT 1",
    [workOrderId, personId],
  );
  return (logged.rowCount ?? 0) > 0;
}

/**
 * Confirming a close-out (WO rule 11): by the technician (the Start/Complete
 * row with WO rule 8), or in their place by a Planner, Supervisor, Manager
 * or Admin with why (Q8). It confirms only the close-out the person saw; a
 * stale one is refused, never merged.
 */
export async function applyCloseOutCommand(
  tx: ActorTx,
  personId: string,
  workOrderId: string,
  command: CloseOutCommand,
  siteId?: string,
  madeAt: Date | null = null,
): Promise<{ closeout: CloseOut } | CloseOutError> {
  const locked = await lockOrder(tx, personId, workOrderId, siteId);
  if ("error" in locked) return locked;
  const { order, held } = locked;
  const action = closeOutCommandAction[command.kind];
  if (!mayDo(held, action)) return { error: "role_refused" };
  const problem = confirmProblem(command);
  if (problem) return { error: "invalid", field: "note", problem };
  if (isLocked(order.status)) return { error: "work_order_locked" };
  if (command.kind === "confirm") {
    if (!(await worksOn(tx, order, held, personId)))
      return { error: "work_order_not_assigned" };
  } else if (
    command.for === personId ||
    !(await onTheWork(tx, order, workOrderId, command.for))
  )
    return { error: "work_order_closeout_confirm_for_invalid" };
  const current = await readCloseOut(tx.client, workOrderId);
  if (!seenMatches(command.seen, current))
    return { error: "work_order_closeout_changed" };

  await actAs(tx, held, action, { siteId: order.site_id, madeAt });
  const confirm = {
    confirmed_at: new Date(),
    ...(command.kind === "confirm_for"
      ? {
          confirmed_for: command.for,
          confirm_reason: command.reason,
          confirm_note: command.note?.trim() ? command.note.trim() : null,
        }
      : { confirmed_for: null, confirm_reason: null, confirm_note: null }),
  };
  if (current)
    await updateRecord(tx, "work_order_closeout", workOrderId, confirm);
  else
    await createRecord(tx, "work_order_closeout", {
      id: workOrderId,
      site_id: order.site_id,
      ...confirm,
    });
  return { closeout: (await readCloseOut(tx.client, workOrderId)) as CloseOut };
}

/**
 * What a work order still needs before Complete or Close, judged on
 * everything Hum holds now (WO rules 10 and 11).
 */
export async function closeOutStateOf(
  db: Db,
  workOrderId: string,
  order: Pick<WorkOrder, "site_id" | "work_type">,
): Promise<CloseOutState> {
  const setting = await readCloseOutSetting(db, order.site_id);
  const sheet = timeSheet(
    await timeOf(db, workOrderId),
    await holdsOf(db, workOrderId),
    new Date().toISOString(),
  );
  return closeOutMissing({
    closeOut: await readCloseOut(db, workOrderId),
    rule: closeOutRuleFor(setting, order.work_type),
    workedMs: sheet.worked_ms,
  });
}

/** Part names typed earlier at the site, for the one being typed (Q11). */
export async function partSuggestionsAt(
  db: Db,
  siteId: string,
  typed: string,
): Promise<string[]> {
  const res = await db.query<{ parts_used: CloseOut["parts_used"] }>(
    `SELECT parts_used FROM work_order_closeout
     WHERE site_id = $1 AND deleted_at IS NULL AND jsonb_array_length(parts_used) > 0`,
    [siteId],
  );
  return partSuggestions(res.rows, typed);
}
