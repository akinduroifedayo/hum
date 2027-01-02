import { type ActorTx, wholeTimeIn, wholeTimeOf } from "@hum/db";
import {
  type ChecklistFinding,
  type ChecklistFindingWork,
  type ChecklistResult,
  type ChecklistStep,
  checklistFindings,
  type FindingRecheck,
  type FindingRecheckInput,
  type FindingResponse,
  type FindingResponseInput,
  findingIn,
  findingRecheckOf,
  findingResponseOf,
  mayRecheckFinding,
  mayRecordChecklist,
  workOrderPlanOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  heldList,
  mayDo,
  rolesOnWorkOrder,
  workOrderVisibleTo,
} from "./access.ts";
import {
  type ChecklistError,
  lockOrder,
  type RecordOptions,
  resultsOf,
  stepsOf,
} from "./checklists.ts";
import { crewsOf } from "./schedule.ts";
import { wholeTime } from "./whole-time.ts";

// Findings on an inspection (#1701, Hum M6.5): the failed steps and
// out-of-range readings of its checklist, and what people decided about them.
// Every answer goes through `applyFindingResponse` under the inspection's row
// lock, from the API and from a phone alike, and a follow-up raised from a
// step asks `stepFollowUpRefusal` under the same lock, so one finding never
// gets two answers. None of it writes the result, the sign-off or the
// inspection's status. The database keeps the rules too (`0257`,
// `0260`). A recheck of an abnormal reading, or its waiver (#1703), goes
// through `applyFindingRecheck` under the same lock (`0264`, `0266`, `0276`).

type Db = Pool | PoolClient;

// i18n-ignore: SQL, never shown
const RESPONSE = `r.*, ${wholeTime("r.decided_at")} AS decided_at, ${wholeTime("r.created_at")} AS created_at`;

async function responsesOf(
  db: Db,
  workOrderId: string,
): Promise<FindingResponse[]> {
  const { rows } = await db.query(
    `SELECT ${RESPONSE},(SELECT ${wholeTime("sc.resolved_at")} FROM sync_conflict sc
       WHERE sc.table_name='checklist_finding_response' AND sc.record_id=r.id AND sc.resolution='accepted' AND sc.undo_until IS NULL LIMIT 1) AS accepted_at FROM checklist_finding_response r
     WHERE r.work_order_id = $1 ORDER BY r.sync_seq`,
    [workOrderId],
  );
  return rows
    .map(findingResponseOf)
    .filter((r): r is FindingResponse => r !== null);
}

// i18n-ignore: SQL, never shown
const MOVED_AT = "least(e.made_at, e.created_at)";
// i18n-ignore: SQL, never shown
const RECHECK = `c.*, ${wholeTime("c.recorded_at")} AS recorded_at, ${wholeTime("c.created_at")} AS created_at`;

async function rechecksOf(
  db: Db,
  workOrderId: string,
): Promise<FindingRecheck[]> {
  const { rows } = await db.query(
    `SELECT ${RECHECK} FROM checklist_finding_recheck c
     WHERE c.work_order_id = $1 ORDER BY c.sync_seq`,
    [workOrderId],
  );
  return rows
    .map(findingRecheckOf)
    .filter((r): r is FindingRecheck => r !== null);
}

/** The findings on a work order's checklist, with the work that answers each. */
export async function findingsOf(
  db: Db,
  workOrderId: string,
  checklist?: {
    steps: readonly ChecklistStep[];
    results: readonly ChecklistResult[];
  },
): Promise<ChecklistFinding[]> {
  const steps = checklist?.steps ?? (await stepsOf(db, workOrderId));
  const results = checklist?.results ?? (await resultsOf(db, workOrderId));
  const stepById = new Map(steps.map((s) => [s.id, s]));
  // Most checklists find nothing, so a save there reads nothing more.
  const found = results.some((r) => {
    const step = stepById.get(r.step_id);
    return step !== undefined && findingIn(step, r) !== null;
  });
  if (!found) return [];
  const responses = await responsesOf(db, workOrderId);
  const rechecks = await rechecksOf(db, workOrderId);
  // Work that was removed answers nothing, like cancelled work, but it was
  // linked all the same. No finding names it.
  const orders = await db.query<ChecklistFindingWork>(
    `SELECT w.id, CASE WHEN w.undone_at IS NULL AND w.deleted_at IS NULL
              THEN w.status ELSE 'cancelled' END AS status,
            w.undone_at IS NOT NULL OR w.deleted_at IS NOT NULL AS removed, w.lead_id, w.follow_up_step_id,
            ${wholeTime("w.created_at")} AS created_at,
            coalesce((
              SELECT json_agg(json_build_object('to', e.to_status,
                       'at', ${wholeTime(MOVED_AT)}) ORDER BY e.sync_seq)
              FROM work_order_event e
              WHERE e.work_order_id = w.id AND e.to_status IS NOT NULL), '[]') AS moves
     FROM work_order w
     WHERE w.id = ANY ($2::uuid[])
       OR (w.follow_up_of = $1 AND w.follow_up_step_id IS NOT NULL)
     ORDER BY w.created_at, w.id`,
    [workOrderId, responses.flatMap((r) => r.linked_work_order_id ?? [])],
  );
  return checklistFindings({
    steps,
    results,
    responses,
    rechecks,
    orders: orders.rows,
    noRepair: "known",
  });
}

type FindingRefusal = "checklist_finding_linked" | "checklist_finding_decided";

/**
 * The work that answers a step's finding, and why it takes no more now. An
 * answer from a device is judged by when it was made there; one made online has
 * no such time, whatever its sender says.
 */
async function answerNow(
  tx: ActorTx,
  stepId: string,
  sent: { madeAt?: Date | null; offline?: boolean },
  given?: string,
): Promise<{ work: string | null; refusal: FindingRefusal | null }> {
  const { rows } = await tx.client.query<{
    work: string | null;
    refusal: FindingRefusal | null;
  }>(
    `SELECT hum_checklist_finding_work($1) AS work,
            hum_checklist_finding_refusal($1, $2, $3) AS refusal`,
    [
      stepId,
      sent.madeAt ? (given ?? wholeTimeOf(sent.madeAt)) : null,
      sent.offline === true,
    ],
  );
  return rows[0] as (typeof rows)[number];
}

/**
 * Whether a finding is answered already, by work or by a decision, so another
 * follow-up may not be raised from its step. Call with the source work order
 * locked; a step of any other work order answers nothing here.
 */
export async function stepFollowUpRefusal(
  tx: ActorTx,
  orderId: string,
  stepId: string,
  sent: { madeAt?: Date | null; offline?: boolean } = {},
): Promise<{ error: FindingRefusal } | null> {
  const { rows } = await tx.client.query(
    `SELECT 1 FROM checklist_step s
     WHERE s.id = $1 AND s.work_order_id = $2 AND EXISTS (
       SELECT 1 FROM checklist_result r WHERE r.step_id = s.id
         AND (r.outcome = 'fail' OR r.reading > s.reading_max OR r.reading < s.reading_min))`,
    [stepId, orderId],
  );
  if (!rows[0]) return null;
  const { refusal } = await answerNow(tx, stepId, sent);
  return refusal && { error: refusal };
}

/**
 * The work Hum kept for a step that refused another follow-up, or null when
 * this person may not read it now. Work still open comes first; once all of
 * it is cancelled, the latest, so what was recorded on the refused one can
 * still be filed there.
 */
export async function keptWorkOf(
  tx: ActorTx,
  personId: string,
  stepId: string,
): Promise<string | null> {
  const { rows } = await tx.client.query<{ id: string; site_id: string }>(
    `SELECT w.id, w.site_id FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = coalesce(hum_checklist_finding_work($2::uuid), (
         SELECT c.id FROM work_order c
         WHERE c.deleted_at IS NULL AND c.undone_at IS NULL
           AND (c.follow_up_step_id = $2::uuid OR c.id IN (
             SELECT r.linked_work_order_id FROM checklist_finding_response r
             WHERE r.step_id = $2::uuid))
         ORDER BY c.created_at DESC, c.id LIMIT 1))
       AND ${workOrderVisibleTo("$1")}`,
    [personId, stepId],
  );
  const work = rows[0];
  if (!work) return null;
  const held = await rolesOnWorkOrder(tx.client, personId, work);
  return held.guest || mayDo(held, "readSiteRecords") ? work.id : null;
}

/**
 * One answer to a finding: the work that fixes it, or for a failed step why
 * none is needed. The people who may raise a follow-up from the step may
 * answer it (WO rule 22): a Planner, or a person who may record on the
 * inspection. It works after the inspection is finished, and changes nothing
 * on it. A repeat of the same answer returns it again, and online another
 * link to the same work reuses the one there is.
 */
export async function applyFindingResponse(
  tx: ActorTx,
  personId: string,
  input: FindingResponseInput & {
    id: string;
    work_order_id: string;
    result_id: string;
  },
  options: RecordOptions & { reuse?: boolean } = {},
): Promise<{ response: FindingResponse } | ChecklistError> {
  const locked = await lockOrder(
    tx,
    personId,
    input.work_order_id,
    options.siteId,
  );
  if ("error" in locked) return locked;
  const { order, held } = locked;
  const plans = mayDo(held, "planWorkOrders");
  if (!plans && !mayDo(held, "startAndCompleteWork"))
    return { error: "role_refused" };
  if (
    !plans &&
    !mayRecordChecklist(
      workOrderPlanOf(order),
      personId,
      await crewsOf(tx.client, order.site_id),
      heldList(held),
    )
  )
    return { error: "work_order_not_assigned" };

  const linked = input.kind === "link" ? input.linked_work_order_id : null;
  const reason = input.kind === "no_action" ? input.reason : null;
  const earlier = await tx.client.query(
    `SELECT ${RESPONSE} FROM checklist_finding_response r WHERE r.id = $1`,
    [input.id],
  );
  if (earlier.rows[0]) {
    const was = findingResponseOf(earlier.rows[0]);
    return was &&
      was.decided_by === personId &&
      was.work_order_id === input.work_order_id &&
      was.result_id === input.result_id &&
      was.linked_work_order_id === linked &&
      was.reason === reason
      ? { response: was }
      : { error: "id_taken" };
  }

  const steps = await stepsOf(tx.client, input.work_order_id);
  const results = await resultsOf(tx.client, input.work_order_id);
  const result = results.find((r) => r.id === input.result_id);
  const step = steps.find((s) => s.id === result?.step_id);
  if (!result || !step || !findingIn(step, result))
    return { error: "checklist_finding_invalid" };
  const decidedAt = input.decided_at && wholeTimeIn(input.decided_at);
  const { work, refusal } = await answerNow(tx, step.id, options, decidedAt);
  // A failed reading permits a different job. Picking one already on
  // this step must not move its link time or consume that opportunity.
  if (work && linked && !refusal) {
    const prior = await tx.client.query(
      "SELECT 1 FROM hum_checklist_finding_links($1) WHERE id = $2",
      [step.id, linked],
    );
    if (prior.rows.length) {
      const same =
        options.reuse &&
        (await responsesOf(tx.client, input.work_order_id)).findLast(
          (r) => r.result_id === result.id && r.linked_work_order_id === linked,
        );
      return same ? { response: same } : { error: "checklist_finding_linked" };
    }
  }
  if (refusal === "checklist_finding_linked") {
    if (options.reuse && work === linked) {
      const same = (await responsesOf(tx.client, input.work_order_id)).findLast(
        (r) => r.linked_work_order_id === linked,
      );
      if (same) return { response: same };
    }
    return { error: refusal };
  }
  if (linked === null && findingIn(step, result)?.kind === "reading")
    return { error: "checklist_finding_needs_recheck" };
  if (refusal) return { error: refusal };
  await actAs(tx, held, plans ? "planWorkOrders" : "startAndCompleteWork", {
    siteId: order.site_id,
    madeAt: options.madeAt ?? null,
  });
  const made = await tx.client.query(
    `INSERT INTO checklist_finding_response AS r (id, site_id, work_order_id, result_id,
       step_id, kind, linked_work_order_id, reason, decided_at, made_offline)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING ${RESPONSE}`,
    [
      input.id,
      order.site_id,
      input.work_order_id,
      input.result_id,
      step.id,
      input.kind,
      linked,
      reason,
      decidedAt ?? wholeTimeOf(options.madeAt ?? new Date()),
      options.offline === true,
    ],
  );
  return { response: findingResponseOf(made.rows[0]) as FindingResponse };
}

/**
 * A recheck of an abnormal reading (#1703): another reading, by a person who
 * may record on the inspection, or a waiver with its reason, by a person who
 * may Close. Only a person makes one. Each is kept beside the finding, also
 * after the inspection is finished, and changes nothing on it. Whether it
 * settles the finding follows from when it was made (`checklistFindings`), so
 * a reading is never refused for coming too early or too late. A repeat of the
 * same one returns it again.
 */
export async function applyFindingRecheck(
  tx: ActorTx,
  personId: string,
  input: FindingRecheckInput & {
    ifOpen?: boolean;
    id: string;
    work_order_id: string;
    result_id: string;
  },
  options: RecordOptions = {},
): Promise<{ recheck: FindingRecheck } | ChecklistError> {
  const locked = await lockOrder(
    tx,
    personId,
    input.work_order_id,
    options.siteId,
  );
  if ("error" in locked) return locked;
  const { order, held } = locked;
  const needs =
    input.kind === "waiver" ? "closeWorkOrders" : "startAndCompleteWork";
  if (!mayDo(held, needs)) return { error: "role_refused" };
  if (
    input.kind === "reading" &&
    !mayRecheckFinding(
      workOrderPlanOf(order),
      personId,
      await crewsOf(tx.client, order.site_id),
      heldList(held),
    )
  )
    return { error: "work_order_not_assigned" };
  const acting = await tx.client.query<{ person: boolean }>(
    "SELECT hum_acts_as_person() AS person",
  );
  if (!acting.rows[0]?.person)
    return { error: "checklist_finding_person_required" };

  const reading = input.kind === "reading" ? input.reading : null;
  const reason = input.kind === "waiver" ? input.reason : null;
  const recordedAt = input.recorded_at ? wholeTimeIn(input.recorded_at) : null;
  // Hum keeps a time ahead of its clock as its own, so a repeat gives that again.
  const earlier = await tx.client.query(
    `SELECT ${RECHECK}, coalesce(
       least($2::timestamptz, c.created_at) = c.recorded_at, true) AS same_time
     FROM checklist_finding_recheck c WHERE c.id = $1`,
    [input.id, recordedAt],
  );
  if (earlier.rows[0]) {
    const was = findingRecheckOf(earlier.rows[0]);
    return was &&
      was.recorded_by === personId &&
      was.work_order_id === input.work_order_id &&
      was.result_id === input.result_id &&
      was.reading === reading &&
      was.reason === reason &&
      earlier.rows[0].same_time
      ? { recheck: was }
      : { error: "id_taken" };
  }

  const steps = await stepsOf(tx.client, input.work_order_id);
  const results = await resultsOf(tx.client, input.work_order_id);
  const result = results.find((r) => r.id === input.result_id);
  const step = steps.find((s) => s.id === result?.step_id);
  // Browser precondition under the same inspection lock, after idempotent replay.
  if (input.ifOpen) {
    const current = (
      await findingsOf(tx.client, input.work_order_id, { steps, results })
    ).find((f) => f.id === input.result_id);
    if (
      !current?.open ||
      (input.kind === "reading" &&
        (current.status === "linked" ||
          (!current.work_order_id && current.repairs?.length)))
    )
      return { error: "checklist_finding_decided" };
  }
  if (!result || !step || findingIn(step, result)?.kind !== "reading")
    return { error: "checklist_finding_invalid" };
  await actAs(tx, held, needs, {
    siteId: order.site_id,
    madeAt: options.madeAt ?? null,
  });
  const made = await tx.client.query(
    `INSERT INTO checklist_finding_recheck AS c (id, site_id, work_order_id, result_id,
       step_id, kind, reading, reason, recorded_at, made_offline)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING ${RECHECK}`,
    [
      input.id,
      order.site_id,
      input.work_order_id,
      input.result_id,
      step.id,
      input.kind,
      reading,
      reason,
      recordedAt ?? (options.madeAt ? wholeTimeOf(options.madeAt) : null),
      options.offline === true,
    ],
  );
  return { recheck: findingRecheckOf(made.rows[0]) as FindingRecheck };
}
