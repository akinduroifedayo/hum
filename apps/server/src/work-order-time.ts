import { randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
} from "@hum/db";
import { currentLocale } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import {
  approvalStartRefusal,
  checkWorkOrderStart,
  defaultHoldReasons,
  type HoldCommand,
  type HoldReason,
  type HoldReasonInput,
  type HoldReasons,
  type HoldReasonsError,
  holdNoteProblem,
  holdRule,
  isLocked,
  mayLogTime,
  openHold,
  parseHoldReasons,
  savedHoldReasons,
  type TimeEntryInput,
  timeSheet,
  type WorkOrder,
  type WorkOrderError,
  type WorkOrderHold,
  type WorkOrderTime,
  workOrderHoldOf,
  workOrderPlanOf,
  workOrderTimeOf,
} from "@hum/session";
import type { OnTheSpotStart } from "@hum/sync";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  heldList,
  mayDo,
  rolesAt,
  rolesOnWorkOrder,
  siteVisibleTo,
  workOrderVisibleTo,
} from "./access.ts";
import { emitEvent } from "./events.ts";
import { crewsOf } from "./schedule.ts";
import { REVIEW_UNDO_GRACE_MS } from "./undo-time.ts";
import { approvalAtStart } from "./work-order-approvals.ts";

// On hold with reasons, and each person's time (#158; WO rules 8, 9, 24).
// One authority each for the API and sync: `applyHoldCommand` and
// `applyTimeEntry`, both under the work order's row lock, so a hold and a
// timer never cross.

type Db = Pool | PoolClient;

export type HoldCommandError = WorkOrderError | { error: "wrong_site" };

/** A site's hold reasons now: its row, or WO rule 9's five. */
export async function readHoldReasons(
  db: Db,
  siteId: string,
): Promise<HoldReasons> {
  const res = await db.query(
    `SELECT reasons, name_keys, version FROM site_hold_reasons
     WHERE site_id = $1 AND deleted_at IS NULL`,
    [siteId],
  );
  if (!res.rows[0]) return { ...defaultHoldReasons };
  const reasons = parseHoldReasons(res.rows[0]);
  if (!reasons) throw new Error("site_hold_reasons row does not read");
  return reasons;
}

type NamedEntry = { key: string; name: string };

/** The Admin form posts the whole list, including untouched translated names. */
export function restoreUneditedNames(
  saved: NamedEntry[],
  displayed: readonly NamedEntry[],
  stored: readonly NamedEntry[],
) {
  const edited: string[] = [];
  for (const entry of saved) {
    const previous = displayed.find((item) => item.key === entry.key);
    if (!previous) continue;
    if (previous.name === entry.name) {
      entry.name =
        stored.find((item) => item.key === entry.key)?.name ?? entry.name;
    } else {
      edited.push(entry.key);
    }
  }
  return edited;
}

// A reader can replace the translated label with the original English text.
// In that case comparing the stored English before and after cannot see their edit.
export async function setEditedStarterNames(tx: ActorTx, keys: string[]) {
  if (keys.length)
    await tx.client.query(
      "SELECT set_config('hum.edited_starter_names', $1, true)",
      [JSON.stringify(keys)],
    );
}

/** How many holds gave each reason, for an Admin's list (`Used N times`). */
export async function holdReasonUses(
  db: Db,
  siteId: string,
): Promise<Record<string, number>> {
  const res = await db.query<{ reason_key: string; n: string }>(
    `SELECT reason_key, count(*) AS n FROM work_order_hold
     WHERE site_id = $1 GROUP BY reason_key`,
    [siteId],
  );
  return Object.fromEntries(res.rows.map((r) => [r.reason_key, Number(r.n)]));
}

/**
 * A reason as its row keeps it: a reason with no picked icon stores no
 * `icon_key`, the shape every reason had before #356.
 */
function storedHoldReason({ icon_key, ...rest }: HoldReason) {
  return icon_key === null ? rest : { ...rest, icon_key };
}

/** An Admin saves the whole list, from the version they saw. */
export async function saveHoldReasons(
  tx: ActorTx,
  held: HeldRoles,
  siteId: string,
  input: { version: number; reasons: HoldReasonInput[] },
): Promise<HoldReasons | HoldReasonsError | { error: "hold_reasons_changed" }> {
  const found = await tx.client.query<{ id: string; version: number }>(
    `SELECT id, version FROM site_hold_reasons
     WHERE site_id = $1 AND deleted_at IS NULL FOR UPDATE`,
    [siteId],
  );
  const row = found.rows[0];
  if ((row?.version ?? 0) !== input.version)
    return { error: "hold_reasons_changed" };
  const before = await readHoldReasons(tx.client, siteId);
  const saved = savedHoldReasons(before.reasons, input.reasons, {
    by: tx.actor,
    at: new Date().toISOString(),
    newKey: () => `r-${randomUUID().slice(0, 8)}`,
  });
  if ("error" in saved) return saved;
  if (currentLocale() !== "en") {
    await forReader("en", async () => {
      const canonical = await readHoldReasons(tx.client, siteId);
      await setEditedStarterNames(
        tx,
        restoreUneditedNames(saved, before.reasons, canonical.reasons),
      );
    });
  }
  await actAs(tx, held, "editSites");
  const reasons = JSON.stringify(saved.map(storedHoldReason));
  if (row) await updateRecord(tx, "site_hold_reasons", row.id, { reasons });
  else
    await createRecord(tx, "site_hold_reasons", { site_id: siteId, reasons });
  return readHoldReasons(tx.client, siteId);
}

export async function holdsOf(
  db: Db,
  orders: string | readonly string[],
): Promise<WorkOrderHold[]> {
  const res = await db.query(
    `SELECT * FROM work_order_hold WHERE work_order_id = ANY($1::uuid[])
     ORDER BY started_at, created_at, id`,
    [typeof orders === "string" ? [orders] : orders],
  );
  return res.rows
    .map(workOrderHoldOf)
    .filter((h): h is WorkOrderHold => h !== null);
}

export async function timeOf(
  db: Db,
  orders: string | readonly string[],
  person?: string,
): Promise<WorkOrderTime[]> {
  const ids = typeof orders === "string" ? [orders] : orders;
  const res = await db.query(
    `SELECT * FROM work_order_time WHERE work_order_id = ANY($1::uuid[])
     ${person ? "AND person_id = $2" : ""}
     ORDER BY coalesce(started_at, ended_at), created_at, id`,
    person ? [ids, person] : [ids],
  );
  return res.rows
    .map(workOrderTimeOf)
    .filter((t): t is WorkOrderTime => t !== null);
}

type Locked = Pick<
  WorkOrder,
  "site_id" | "status" | "status_since" | "lead_id" | "assignee_ids" | "crew_id"
>;

/**
 * The work order, locked, as the person may see it; or why not. With
 * `guests`, a guest assigned to it reaches it too (#176): time entries do,
 * holds don't.
 */
async function lockOrder(
  tx: ActorTx,
  personId: string,
  id: string,
  siteId: string | undefined,
  guests = false,
): Promise<{ order: Locked; held: HeldRoles } | HoldCommandError> {
  const found = await tx.client.query<Locked>(
    `SELECT w.site_id, w.status, w.status_since, w.lead_id, w.assignee_ids, w.crew_id
     FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2::uuid AND w.undone_at IS NULL
       AND ${guests ? workOrderVisibleTo("$1") : siteVisibleTo("$1")}
     FOR NO KEY UPDATE OF w`,
    [personId, id],
  );
  const order = found.rows[0];
  if (!order) return { error: "not_found" };
  if (siteId !== undefined && siteId !== order.site_id)
    return { error: "wrong_site" };
  const held = guests
    ? await rolesOnWorkOrder(tx.client, personId, {
        id,
        site_id: order.site_id,
      })
    : await rolesAt(tx.client, personId, order.site_id);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  return { order, held };
}

/** A device's time, never later than Hum's now (null: Hum's now). */
function notAfterNow(at: Date | null, now: number): Date {
  return at && at.getTime() <= now ? at : new Date(now);
}

/** Whether `personId` may log their own time here. */
async function logsTime(
  tx: ActorTx,
  order: Locked,
  held: HeldRoles,
  personId: string,
): Promise<boolean> {
  return mayLogTime(
    workOrderPlanOf(order),
    personId,
    await crewsOf(tx.client, order.site_id),
    heldList(held),
    held.guest,
  );
}

/**
 * Put on hold, resume, or undo putting on hold (#158).
 *
 * Hold: from the status the person saw, with a live reason from the site's
 * list. It stops every running timer on the work order, each with a stop
 * row naming the hold, written by the person putting it on hold.
 *
 * Resume: back to the status the hold left (WO rule 24). It starts no timer,
 * the resumer's included: each person starts their own again. Work held
 * before it ever started stays held while its approval stops the start.
 *
 * Undo: only by whoever put it on hold, within Hum's Undo time, and only if
 * nobody changed the work order or started or stopped a timer on it since;
 * the hold's stops then no longer count, so every timer runs on with no
 * gap. Otherwise it is refused and Resume is the way back.
 */
export async function applyHoldCommand(
  tx: ActorTx,
  personId: string,
  id: string,
  command: HoldCommand,
  siteId?: string,
  madeAt: Date | null = null,
  now: () => number = Date.now,
): Promise<{ done: true } | HoldCommandError> {
  const locked = await lockOrder(tx, personId, id, siteId);
  if ("error" in locked) return locked;
  const { order, held } = locked;
  const holds = await holdsOf(tx.client, id);
  const open = openHold(holds);

  if (command.kind === "hold") {
    const rule = holdRule(command.from);
    if (!rule || !mayDo(held, rule.action)) return { error: "role_refused" };
    const note = holdNoteProblem(command.note);
    if (note) return { error: "invalid", field: "note", problem: note };
    if (order.status !== command.from)
      return {
        error: isLocked(order.status)
          ? "work_order_locked"
          : "work_order_status_changed",
      };
    if (holds.some((h) => h.id === command.hold_id))
      return { error: "id_taken" };
    if (rule.assigned && !(await logsTime(tx, order, held, personId)))
      return { error: "work_order_not_assigned" };
    const reasons = await readHoldReasons(tx.client, order.site_id);
    if (
      !reasons.reasons.some(
        (r) => r.key === command.reason_key && r.retired_at === null,
      )
    )
      return { error: "work_order_hold_reason_invalid" };

    await actAs(tx, held, rule.action, { siteId: order.site_id, madeAt });
    const hold = await createRecord<RecordFields & { started_at: Date }>(
      tx,
      "work_order_hold",
      {
        id: command.hold_id,
        site_id: order.site_id,
        work_order_id: id,
        reason_key: command.reason_key,
        reason: "",
        note: command.note?.trim() ? command.note.trim() : null,
        from_status: command.from,
        started_at: notAfterNow(madeAt, now()).toISOString(),
        held_by_name: "",
      },
    );
    const startedAt = new Date(hold.started_at).toISOString();
    const sheet = timeSheet(await timeOf(tx.client, id), holds, startedAt);
    for (const person of sheet.people) {
      if (person.running === null) continue;
      await createRecord(tx, "work_order_time", {
        site_id: order.site_id,
        work_order_id: id,
        person_id: person.person_id,
        kind: "stop",
        ended_at: [person.running, startedAt].sort()[1],
        hold_id: command.hold_id,
        stop_reason: "hold",
      });
    }
    await updateRecord(tx, "work_order", id, { status: "on_hold" });
    await emitEvent(tx, {
      kind: "work_on_hold",
      siteId: order.site_id,
      recordId: id,
      payload: { hold_id: command.hold_id },
      changed: [{ table: "work_order_hold", id: command.hold_id }],
    });
    return { done: true };
  }

  if (order.status !== "on_hold" || !open || open.id !== command.hold_id)
    return {
      error: isLocked(order.status)
        ? "work_order_locked"
        : "work_order_hold_changed",
    };

  if (command.kind === "undo_hold") {
    if (open.created_by !== personId)
      return { error: "work_order_hold_not_yours" };
    if (now() - Date.parse(open.created_at) > REVIEW_UNDO_GRACE_MS)
      return { error: "work_order_undo_too_late" };
    const changed = await tx.client.query(
      `SELECT 1 FROM work_order w, work_order_hold h
       WHERE w.id = $1 AND h.id = $2
         AND ((w.sync_txid, hum_sync_era(w.sync_seq))
                <> (h.sync_txid, hum_sync_era(h.sync_seq))
              OR EXISTS (
           SELECT 1 FROM work_order_time t
           WHERE t.work_order_id = w.id AND t.kind IN ('start', 'stop')
             AND (t.sync_txid, hum_sync_era(t.sync_seq))
                   <> (h.sync_txid, hum_sync_era(h.sync_seq))
             AND t.created_at >= h.created_at))`,
      [id, open.id],
    );
    if ((changed.rowCount ?? 0) > 0)
      return { error: "work_order_changed_since_hold" };
    const start = checkWorkOrderStart({
      from: order.status,
      to: open.from_status,
      hasStarted: open.from_status === "in_progress",
      readiness: [],
    });
    if ("error" in start) return { error: start.error };
    const rule = holdRule(open.from_status);
    await actAs(tx, held, rule?.action ?? "startAndCompleteWork", {
      siteId: order.site_id,
      madeAt,
    });
    await updateRecord(tx, "work_order_hold", open.id, { end_kind: "undone" });
    await updateRecord(tx, "work_order", id, { status: open.from_status });
    return { done: true };
  }

  const rule = holdRule(open.from_status);
  if (!rule || !mayDo(held, rule.action)) return { error: "role_refused" };
  if (rule.assigned && !(await logsTime(tx, order, held, personId)))
    return { error: "work_order_not_assigned" };
  const waiting = await approvalAtStart(tx, order.site_id, id, held);
  const refused = waiting?.offline
    ? null
    : approvalStartRefusal(waiting?.approval);
  if (refused) return { error: refused.error };
  const start = checkWorkOrderStart({
    from: order.status,
    to: open.from_status,
    hasStarted: open.from_status === "in_progress",
    readiness: [],
  });
  if ("error" in start) return { error: start.error };
  await actAs(tx, held, rule.action, { siteId: order.site_id, madeAt });
  const endedAt = notAfterNow(madeAt, now()).toISOString();
  await updateRecord(tx, "work_order_hold", open.id, {
    end_kind: "resumed",
    ended_at: endedAt,
  });
  await updateRecord(tx, "work_order", id, { status: open.from_status });
  return { done: true };
}

/**
 * Complete writes stops as the completer at the move's device time. A timer
 * that reached Hum first but started after that time ends where it started.
 * Called by `applyWorkOrderCommand` under the work order's row lock, after
 * the move into Complete, so a repeat finds nothing running.
 */
export async function stopTimersForComplete(
  tx: ActorTx,
  siteId: string,
  workOrderId: string,
  madeAt: Date | null,
  now: () => number = Date.now,
): Promise<void> {
  const at = notAfterNow(madeAt, now()).toISOString();
  const sheet = timeSheet(
    await timeOf(tx.client, workOrderId),
    await holdsOf(tx.client, workOrderId),
    at,
  );
  for (const person of sheet.people) {
    const spansComplete = person.intervals.some(
      (interval) =>
        !interval.manual &&
        interval.started_at <= at &&
        (interval.ended_at === null || interval.ended_at > at),
    );
    const stops = spansComplete ? [at] : [];
    if (person.running && person.running > at) stops.push(person.running);
    for (const endedAt of stops) {
      await createRecord(tx, "work_order_time", {
        site_id: siteId,
        work_order_id: workOrderId,
        person_id: person.person_id,
        kind: "stop",
        ended_at: endedAt,
        stop_reason: "completed",
      });
    }
  }
}

/** A late start keeps time up to the next recorded start, or zero if that time is already logged. */
export async function switchTimersForStart(
  tx: ActorTx,
  site: string,
  person: string,
  at: string,
  timerSnapshot: OnTheSpotStart["timer_snapshot"],
): Promise<string | null> {
  // Two phones can start work for the same technician before either has pulled the other.
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('work-timer:' || $1::text, 0))",
    [person],
  );
  const candidates = await tx.client.query<{
    id: string;
    status: WorkOrder["status"];
  }>(
    `SELECT w.id, w.status FROM work_order w WHERE w.id IN (
       SELECT t.work_order_id FROM work_order_time t
       LEFT JOIN work_order_hold h ON h.id = t.hold_id
       WHERE t.site_id = $1 AND t.person_id = $2 AND t.kind IN ('start', 'stop')
         AND h.end_kind IS DISTINCT FROM 'undone'
       GROUP BY t.work_order_id
       HAVING min(t.started_at) <= $3 AND (
         max(t.ended_at) > $3 OR max(t.started_at) >= coalesce(max(t.ended_at), '-infinity')))
     ORDER BY w.id FOR NO KEY UPDATE`,
    [site, person, at],
  );
  const next = await tx.client.query<{ at: Date | null }>(
    "SELECT min(started_at) AS at FROM work_order_time WHERE site_id=$1 AND person_id=$2 AND kind='start' AND started_at > $3",
    [site, person, at],
  );
  let switchedAt = next.rows[0]?.at?.toISOString() ?? null;
  for (const { id: previous, status } of candidates.rows) {
    const sheet = timeSheet(
      await timeOf(tx.client, previous, person),
      await holdsOf(tx.client, previous),
      at,
    );
    const mine = sheet.people[0];
    if (
      mine?.intervals.some(
        (interval) =>
          !interval.manual &&
          interval.started_at <= at &&
          interval.ended_at !== null &&
          at < interval.ended_at,
      )
    )
      switchedAt = at;
    const since = mine?.running;
    if (!since || since > at || status === "complete" || isLocked(status))
      continue;
    const seen = timerSnapshot.find(
      (p) => p.work_order_id === previous && p.since === since,
    );
    // This person's existing interval must end even if the job has since been reassigned.
    await createRecord(tx, "work_order_time", {
      ...(seen && { id: seen.stop_id }),
      site_id: site,
      work_order_id: previous,
      person_id: person,
      kind: "stop",
      ended_at: at,
      stop_reason: "switched",
    });
  }
  return switchedAt;
}

/** When the work order last moved into Complete, by the device's clock when earlier. */
async function completedAt(db: Db, workOrderId: string): Promise<string> {
  const res = await db.query<{ at: Date }>(
    `SELECT least(coalesce(made_at, created_at), created_at) AS at
     FROM work_order_event WHERE work_order_id = $1 AND to_status = 'complete'
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    [workOrderId],
  );
  const at = res.rows[0]?.at;
  if (!at) throw new Error("complete work order has no move into Complete");
  return at.toISOString();
}

/**
 * A person's own time on a work order (WO rule 8): a timer start or stop,
 * or a stretch added by hand. Entries are add-only; late time reaches
 * this write path after review. Online, a timer can't start during a hold.
 * An offline start before a hold stops where the hold began, even if work
 * has resumed. A start during the hold and a later stop are kept as entered.
 * Complete is the same (#383): an offline start from before it stops where
 * it moved into Complete, and an offline stop of a timer Complete already
 * stopped is kept as entered and adds no time after it.
 */
export async function applyTimeEntry(
  tx: ActorTx,
  personId: string,
  workOrderId: string,
  entry: TimeEntryInput & { id?: string },
  options: {
    siteId?: string;
    madeAt?: Date | null;
    offline?: boolean;
    /** An accepted late entry (WO rule 18): filed even on locked work. */
    late?: boolean;
    now?: () => number;
  } = {},
): Promise<{ time: WorkOrderTime } | HoldCommandError> {
  const now = options.now ?? Date.now;
  const locked = await lockOrder(
    tx,
    personId,
    workOrderId,
    options.siteId,
    true,
  );
  if ("error" in locked) return locked;
  const { order, held } = locked;
  if (!mayDo(held, "startAndCompleteWork")) return { error: "role_refused" };
  if (isLocked(order.status) && !options.late)
    return { error: "work_order_locked" };
  if (!(await logsTime(tx, order, held, personId)))
    return { error: "work_order_not_assigned" };

  const holds = await holdsOf(tx.client, workOrderId);
  const open = openHold(holds);
  const at = notAfterNow(
    entry.kind === "manual"
      ? null
      : entry.at
        ? new Date(entry.at)
        : (options.madeAt ?? null),
    now(),
  ).toISOString();
  const sheet = timeSheet(await timeOf(tx.client, workOrderId), holds, at);
  const mine = sheet.people.find((p) => p.person_id === personId);
  const fields: Record<string, unknown> = {
    ...(entry.id ? { id: entry.id } : {}),
    site_id: order.site_id,
    work_order_id: workOrderId,
    person_id: personId,
    kind: entry.kind,
  };
  const category = entry.kind === "start" ? undefined : entry.category;
  if (
    category !== undefined &&
    !(await categoryLive(tx, order.site_id, category))
  )
    return { error: "work_order_time_category_invalid" };
  await actAs(tx, held, "startAndCompleteWork", {
    siteId: order.site_id,
    madeAt: options.madeAt ?? null,
  });

  if (entry.kind === "manual") {
    await pickCategory(tx, category);
    const made = await createRecord<RecordFields & Record<string, unknown>>(
      tx,
      "work_order_time",
      {
        ...fields,
        started_at: entry.started_at,
        ended_at: entry.ended_at,
      },
    );
    return { time: readTime(made) };
  }

  if (entry.kind === "start") {
    if (mine?.running) return { error: "work_order_timer_running" };
    if (open && !options.offline) return { error: "work_order_on_hold" };
    const stoppingHold = options.offline
      ? holds.find((h) => h.end_kind !== "undone" && at < h.started_at)
      : undefined;
    // An offline start from before Complete stops where Complete did (#383).
    const completed =
      options.offline && !stoppingHold && order.status === "complete"
        ? await completedAt(tx.client, workOrderId)
        : null;
    const made = await createRecord<RecordFields & Record<string, unknown>>(
      tx,
      "work_order_time",
      {
        ...fields,
        started_at: at,
      },
    );
    if (stoppingHold)
      await createRecord(tx, "work_order_time", {
        site_id: order.site_id,
        work_order_id: workOrderId,
        person_id: personId,
        kind: "stop",
        ended_at: stoppingHold.started_at,
        hold_id: stoppingHold.id,
        stop_reason: "hold",
      });
    if (completed && at < completed)
      await createRecord(tx, "work_order_time", {
        site_id: order.site_id,
        work_order_id: workOrderId,
        person_id: personId,
        kind: "stop",
        ended_at: completed,
        stop_reason: "completed",
      });
    return { time: readTime(made) };
  }

  const last = mine?.intervals.filter((i) => !i.manual).at(-1);
  const afterHoldStop =
    options.offline === true &&
    last?.stopped_by_hold != null &&
    last.ended_at !== null &&
    at > last.ended_at;
  // A phone that hadn't seen Complete stop its timer: kept as entered, and
  // it adds no time after Complete (#383).
  const afterCompleteStop =
    options.offline === true &&
    mine?.intervals.findLast(
      (interval) => !interval.manual && interval.started_at <= at,
    )?.stop_reason === "completed";
  if (!mine?.running && !afterHoldStop && !afterCompleteStop)
    return { error: "work_order_timer_not_running" };
  const ended =
    !afterCompleteStop && mine?.running && at < mine.running
      ? mine.running
      : at;
  await pickCategory(tx, category);
  const made = await createRecord<RecordFields & Record<string, unknown>>(
    tx,
    "work_order_time",
    {
      ...fields,
      ended_at: ended,
      stop_reason: entry.reason ?? "stopped_by_me",
    },
  );
  return { time: readTime(made) };
}

/** Whether a site offers a time category now (Labour and other cost rule 3). */
async function categoryLive(
  tx: ActorTx,
  siteId: string,
  key: string,
): Promise<boolean> {
  const res = await tx.client.query<{ live: boolean }>(
    "SELECT hum_time_category_live($1, $2) AS live",
    [siteId, key],
  );
  return res.rows[0]?.live === true;
}

/**
 * Hands the person's category to the cost row the next time entry's insert
 * records (0053); the trigger reads it once and clears it. None is Normal.
 */
async function pickCategory(tx: ActorTx, key: string | undefined) {
  await tx.client.query("SELECT set_config('hum.time_category', $1, true)", [
    key ?? "",
  ]);
}

function readTime(row: Record<string, unknown>): WorkOrderTime {
  const time = workOrderTimeOf(row);
  if (!time) throw new Error("work_order_time row does not read");
  return time;
}
