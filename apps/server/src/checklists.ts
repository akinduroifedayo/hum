import { isDeepStrictEqual } from "node:util";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  updateRecord,
  wholeTimeIn,
  wholeTimeOf,
  withActor,
} from "@hum/db";
import {
  type Action,
  type ChecklistFinding,
  type ChecklistResult,
  type ChecklistResultInput,
  type ChecklistSignoff,
  type ChecklistState,
  type ChecklistStep,
  type ChecklistStepFields,
  type ChecklistTemplate,
  type CheckpointResult,
  type CheckpointResultInput,
  checklistResultOf,
  checklistSignoffOf,
  checklistState,
  checklistStepOf,
  checklistStepProblem,
  checklistTemplateOf,
  type FindingRecheckInput,
  type FindingResponseInput,
  isAssignedTo,
  isLocked,
  isWorkOrderRefusal,
  type LabourPlanField,
  type LateChecklistResult,
  labourPlanFields,
  lateChecklistResultOf,
  MAX_TEMPLATE_STEPS,
  mayBuildChecklist,
  mayRecordChecklist,
  maySignOff,
  mayWaiveRecheck,
  normaliseStepFields,
  resultValueFor,
  stepsHoldingComplete,
  templateNameProblem,
  templateStepsFrom,
  templateStepsOf,
  trimmed,
  type WorkOrder,
  type WorkOrderCheckpoint,
  type WorkOrderError,
  workOrderPlanOf,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  heldList,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import {
  applyFindingRecheck,
  applyFindingResponse,
  findingsOf,
  stepFollowUpRefusal,
} from "./findings.ts";
import {
  applyCheckpointResult,
  checkpointResultsOf,
  checkpointsOf,
  type LateCheckpointResult,
  lateCheckpointResultsOf,
} from "./route-checkpoints.ts";
import { crewsOf } from "./schedule.ts";
import { wholeTime } from "./whole-time.ts";

// Checklists on work orders (#171; WO rule 22, PM rule 11). The Planner
// builds steps and templates here, online. Results and the sign-off come
// from phones through sync and from the API alike, each through one
// authority under the work order's row lock (`applyChecklistResult`,
// `applyChecklistSignoff`). The database keeps every rule too: steps freeze
// at the first result, results and sign-offs are add-only
// (`0041_checklists.sql`).

type Db = Pool | PoolClient;

export type ChecklistError = WorkOrderError | { error: "wrong_site" };

/** Everything a screen needs to show and run a work order's checklist. */
export interface ChecklistView {
  work_order_id: string;
  steps: ChecklistStep[];
  /** Every result, in the order they reached Hum. */
  results: ChecklistResult[];
  signoff: ChecklistSignoff | null;
  /** Results waiting in, or decided by, the review queue (WO rule 18). */
  late_results: LateChecklistResult[];
  state: ChecklistState;
  /** A route's stops, in walking order, and every result for them (#522); empty otherwise. */
  checkpoints: WorkOrderCheckpoint[];
  checkpoint_results: CheckpointResult[];
  late_checkpoint_results: LateCheckpointResult[];
  /**
   * Its failed steps and out-of-range readings, who has each and what was
   * decided (#1701). They stay after the work order is finished.
   */
  findings: ChecklistFinding[];
  /** What the person asking may do here now. */
  may: {
    build: boolean;
    record: boolean;
    sign: boolean;
    /** Record another reading for an abnormal one, or waive that (#1703), also once it is finished. */
    recheck: boolean;
    waive: boolean;
  };
}

type Locked = Pick<
  WorkOrder,
  | "site_id"
  | "status"
  | "code"
  | "asset_id"
  | "location_id"
  | "lead_id"
  | "assignee_ids"
  | "crew_id"
>;

/** The work order, locked, as the person may see it; or why not. */
export async function lockOrder(
  tx: ActorTx,
  personId: string,
  id: string,
  siteId?: string,
): Promise<
  | { order: Locked; held: HeldRoles }
  | { error: "wrong_site" }
  | { error: "not_found" }
> {
  const found = await tx.client.query<Locked>(
    `SELECT w.site_id, w.status, w.code, w.asset_id, w.location_id, w.lead_id,
            w.assignee_ids, w.crew_id
     FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2::uuid AND w.undone_at IS NULL AND ${siteVisibleTo("$1")}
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

async function records(
  tx: ActorTx,
  order: Locked,
  held: HeldRoles,
  personId: string,
): Promise<boolean> {
  return mayRecordChecklist(
    workOrderPlanOf(order),
    personId,
    await crewsOf(tx.client, order.site_id),
    heldList(held),
  );
}

export async function stepsOf(
  db: Db,
  workOrderId: string,
): Promise<ChecklistStep[]> {
  const res = await db.query(
    `SELECT * FROM checklist_step WHERE work_order_id = $1 AND deleted_at IS NULL
     ORDER BY position, id`,
    [workOrderId],
  );
  return res.rows
    .map(checklistStepOf)
    .filter((s): s is ChecklistStep => s !== null);
}

// When it was read is compared with later readings and repairs (#1703).
// i18n-ignore: SQL, never shown
const RESULT = `r.*, ${wholeTime("r.recorded_at")} AS recorded_at`;

export async function resultsOf(
  db: Db,
  workOrderId: string,
): Promise<ChecklistResult[]> {
  const res = await db.query(
    `SELECT ${RESULT} FROM checklist_result r WHERE r.work_order_id = $1 ORDER BY r.sync_seq`,
    [workOrderId],
  );
  return res.rows
    .map(checklistResultOf)
    .filter((r): r is ChecklistResult => r !== null);
}

export async function signoffOf(
  db: Db,
  workOrderId: string,
): Promise<ChecklistSignoff | null> {
  const res = await db.query(
    "SELECT * FROM checklist_signoff WHERE work_order_id = $1",
    [workOrderId],
  );
  return checklistSignoffOf(res.rows[0]);
}

/** Its late results, open or decided, oldest first (WO rules 18 and 22). */
export async function lateResultsOf(
  db: Db,
  workOrderId: string,
): Promise<LateChecklistResult[]> {
  const late = await db.query(
    `SELECT c.id AS review_id, c.client_person_id AS person_id,
            ch.payload -> 'fields' ->> 'step_id' AS step_id,
            ch.payload -> 'fields' AS value,
            c.late_reason, c.late_at, c.status, c.resolution
     FROM sync_conflict c
     JOIN sync_change ch ON ch.change_id = c.change_id
     WHERE c.route = 'review_queue' AND c.table_name = 'checklist_result'
       AND ch.payload -> 'fields' ->> 'work_order_id' = $1::text
     ORDER BY c.created_at, c.id`,
    [workOrderId],
  );
  return late.rows
    .map(lateChecklistResultOf)
    .filter((l): l is LateChecklistResult => l !== null);
}

/** The checklist's state as Hum holds it now. A skipped or left-out stop's steps hold nothing. */
export async function checklistStateOf(
  db: Db,
  workOrderId: string,
): Promise<ChecklistState> {
  const steps = await stepsOf(db, workOrderId);
  return checklistState({
    attached: steps.length > 0,
    steps: stepsHoldingComplete(
      steps,
      await checkpointsOf(db, workOrderId),
      await checkpointResultsOf(db, workOrderId),
    ),
    results: await resultsOf(db, workOrderId),
    signoff: await signoffOf(db, workOrderId),
    late: await lateResultsOf(db, workOrderId),
  });
}

async function view(
  tx: ActorTx,
  order: Locked,
  held: HeldRoles,
  personId: string,
  id: string,
): Promise<ChecklistView> {
  const steps = await stepsOf(tx.client, id);
  const results = await resultsOf(tx.client, id);
  const signoff = await signoffOf(tx.client, id);
  const late = await lateResultsOf(tx.client, id);
  const checkpoints = await checkpointsOf(tx.client, id);
  const checkpointResults = await checkpointResultsOf(tx.client, id);
  const state = checklistState({
    attached: steps.length > 0,
    steps: stepsHoldingComplete(steps, checkpoints, checkpointResults),
    results,
    signoff,
    late,
  });
  const plan = workOrderPlanOf(order);
  const crews = await crewsOf(tx.client, order.site_id);
  const roles = heldList(held);
  const assigned = mayRecordChecklist(plan, personId, crews, roles);
  const mayRecord = !isLocked(order.status) && assigned;
  return {
    work_order_id: id,
    steps,
    results,
    signoff,
    late_results: late,
    state,
    checkpoints,
    checkpoint_results: checkpointResults,
    late_checkpoint_results: await lateCheckpointResultsOf(tx.client, id),
    findings: await findingsOf(tx.client, id, { steps, results }),
    may: {
      build: mayBuildChecklist(roles) && !isLocked(order.status),
      record: mayRecord,
      sign:
        mayRecord &&
        maySignOff(state, personId) &&
        isAssignedTo(plan, personId, crews),
      recheck: assigned,
      waive: mayWaiveRecheck(roles),
    },
  };
}

// Building (the Planner, role table "Build checklists and save checklist templates").

/** The work order locked for a Planner's change to its steps, or why not. */
async function forBuilding(
  tx: ActorTx,
  personId: string,
  id: string,
): Promise<{ order: Locked; held: HeldRoles } | ChecklistError> {
  const locked = await lockOrder(tx, personId, id);
  if ("error" in locked) return locked;
  if (!mayDo(locked.held, "buildChecklists")) return { error: "role_refused" };
  if (isLocked(locked.order.status)) return { error: "work_order_locked" };
  if (await signoffOf(tx.client, id)) return { error: "checklist_signed_off" };
  await actAs(tx, locked.held, "buildChecklists", {
    siteId: locked.order.site_id,
    madeAt: null,
  });
  return locked;
}

function stepProblem(fields: ChecklistStepFields): ChecklistError | null {
  const problem = checklistStepProblem(fields);
  return problem && { error: "invalid", ...problem };
}

function stored(fields: ChecklistStepFields): Record<string, unknown> {
  return { ...normaliseStepFields(fields) };
}

async function nextPosition(tx: ActorTx, id: string): Promise<number> {
  const res = await tx.client.query<{ next: number }>(
    "SELECT coalesce(max(position), 0) + 1 AS next FROM checklist_step WHERE work_order_id = $1",
    [id],
  );
  return res.rows[0]?.next ?? 1;
}

/** A new step at the end: before or after the first result (WO rule 22 adds only). */
export async function addStep(
  tx: ActorTx,
  personId: string,
  id: string,
  fields: ChecklistStepFields,
): Promise<{ step: ChecklistStep } | ChecklistError> {
  const problem = stepProblem(fields);
  if (problem) return problem;
  const locked = await forBuilding(tx, personId, id);
  if ("error" in locked) return locked;
  const made = await createRecord(tx, "checklist_step", {
    site_id: locked.order.site_id,
    work_order_id: id,
    position: await nextPosition(tx, id),
    ...stored(fields),
  });
  return { step: checklistStepOf(made) as ChecklistStep };
}

async function stepOn(
  tx: ActorTx,
  id: string,
  stepId: string,
): Promise<ChecklistStep | null> {
  const res = await tx.client.query(
    "SELECT * FROM checklist_step WHERE id = $1 AND work_order_id = $2 AND deleted_at IS NULL",
    [stepId, id],
  );
  return checklistStepOf(res.rows[0]);
}

/** Before the first result only: existing steps never change after it. */
export async function editStep(
  tx: ActorTx,
  personId: string,
  id: string,
  stepId: string,
  changes: Partial<ChecklistStepFields>,
): Promise<{ step: ChecklistStep } | ChecklistError> {
  const locked = await forBuilding(tx, personId, id);
  if ("error" in locked) return locked;
  const step = await stepOn(tx, id, stepId);
  if (!step) return { error: "not_found" };
  const fields: ChecklistStepFields = {
    section: step.section,
    kind: step.kind,
    title: step.title,
    required: step.required,
    reading_min: step.reading_min,
    reading_max: step.reading_max,
    reading_unit: step.reading_unit,
    ...changes,
  };
  // Another kind drops limits the step no longer takes.
  if (fields.kind !== "reading" && changes.kind !== undefined)
    Object.assign(fields, {
      reading_min: changes.reading_min ?? null,
      reading_max: changes.reading_max ?? null,
      reading_unit: changes.reading_unit ?? null,
    });
  const problem = stepProblem(fields);
  if (problem) return problem;
  if (await started(tx, id)) return { error: "checklist_frozen" };
  const next = stored(fields);
  const changed = Object.fromEntries(
    Object.entries(next).filter(
      ([k, v]) => !isDeepStrictEqual(v, step[k as keyof ChecklistStep]),
    ),
  );
  if (Object.keys(changed).length > 0)
    await updateRecord(tx, "checklist_step", stepId, changed);
  return { step: (await stepOn(tx, id, stepId)) as ChecklistStep };
}

async function started(tx: ActorTx, id: string): Promise<boolean> {
  const res = await tx.client.query(
    "SELECT 1 FROM checklist_result WHERE work_order_id = $1 LIMIT 1",
    [id],
  );
  return (res.rowCount ?? 0) > 0;
}

export async function removeStep(
  tx: ActorTx,
  personId: string,
  id: string,
  stepId: string,
): Promise<{ done: true } | ChecklistError> {
  const locked = await forBuilding(tx, personId, id);
  if ("error" in locked) return locked;
  if (!(await stepOn(tx, id, stepId))) return { error: "not_found" };
  if (await started(tx, id)) return { error: "checklist_frozen" };
  await removeRecord(tx, "checklist_step", stepId);
  return { done: true };
}

/** A new order for every live step, as the Planner saw them, before the first result. */
export async function reorderSteps(
  tx: ActorTx,
  personId: string,
  id: string,
  order: readonly string[],
): Promise<{ done: true } | ChecklistError> {
  const locked = await forBuilding(tx, personId, id);
  if ("error" in locked) return locked;
  const steps = await stepsOf(tx.client, id);
  const ids = steps.map((s) => s.id);
  if (
    order.length !== ids.length ||
    new Set(order).size !== order.length ||
    order.some((s) => !ids.includes(s))
  )
    return { error: "checklist_order_changed" };
  if (await started(tx, id)) return { error: "checklist_frozen" };
  for (const [i, stepId] of order.entries()) {
    const step = steps.find((s) => s.id === stepId) as ChecklistStep;
    if (step.position !== i + 1)
      await updateRecord(tx, "checklist_step", stepId, { position: i + 1 });
  }
  return { done: true };
}

// Templates.

export async function templateRow(
  db: Db,
  id: string,
): Promise<ChecklistTemplate | null> {
  const res = await db.query("SELECT * FROM checklist_template WHERE id = $1", [
    id,
  ]);
  return checklistTemplateOf(res.rows[0]);
}

export async function nameTaken(
  tx: ActorTx,
  siteId: string,
  name: string,
  except: string | null,
): Promise<boolean> {
  const res = await tx.client.query(
    `SELECT 1 FROM checklist_template
     WHERE site_id = $1 AND lower(name) = lower($2) AND retired_at IS NULL
       AND id IS DISTINCT FROM $3::uuid`,
    [siteId, name, except],
  );
  return (res.rowCount ?? 0) > 0;
}

/** Saves the work order's live steps, in order, as a site template. */
export async function saveTemplate(
  tx: ActorTx,
  personId: string,
  id: string,
  name: string,
): Promise<{ template: ChecklistTemplate } | ChecklistError> {
  const problem = templateNameProblem(name);
  if (problem) return { error: "invalid", field: "name", problem };
  const locked = await lockOrder(tx, personId, id);
  if ("error" in locked) return locked;
  if (!mayDo(locked.held, "buildChecklists")) return { error: "role_refused" };
  const steps = templateStepsFrom(await stepsOf(tx.client, id));
  if (steps.length === 0) return { error: "checklist_empty" };
  if (steps.length > MAX_TEMPLATE_STEPS)
    return { error: "checklist_step_invalid" };
  if (await nameTaken(tx, locked.order.site_id, trimmed(name), null))
    return { error: "checklist_template_name_taken" };
  await actAs(tx, locked.held, "buildChecklists", {
    siteId: locked.order.site_id,
    madeAt: null,
  });
  const made = await createRecord(tx, "checklist_template", {
    site_id: locked.order.site_id,
    name: trimmed(name),
    steps: JSON.stringify(steps),
    source_work_order_id: id,
  });
  return {
    template: (await templateRow(tx.client, made.id)) as ChecklistTemplate,
  };
}

/**
 * Copies a template's steps onto the end of the work order's (WO rule 22):
 * the copy is the work order's own, so a later edit of the template never
 * reaches it. Applying only adds steps, so it is allowed after the first
 * result too.
 */
export async function applyTemplate(
  tx: ActorTx,
  personId: string,
  id: string,
  templateId: string,
): Promise<{ steps: ChecklistStep[] } | ChecklistError> {
  const locked = await forBuilding(tx, personId, id);
  if ("error" in locked) return locked;
  const template = await templateRow(tx.client, templateId);
  if (!template || template.site_id !== locked.order.site_id)
    return { error: "not_found" };
  if (template.retired_at !== null)
    return { error: "checklist_template_retired" };
  let position = await nextPosition(tx, id);
  for (const fields of template.steps)
    await createRecord(tx, "checklist_step", {
      site_id: locked.order.site_id,
      work_order_id: id,
      position: position++,
      from_template_id: templateId,
      ...stored(fields),
    });
  return { steps: await stepsOf(tx.client, id) };
}

export interface TemplateChanges {
  name?: string;
  steps?: ChecklistStepFields[];
  retired?: boolean;
}

/** A template PATCH body, by shape only, or null. */
export function readTemplateChanges(body: unknown): TemplateChanges | null {
  if (body === null || typeof body !== "object" || Array.isArray(body))
    return null;
  const b = body as Record<string, unknown>;
  const keys = Object.keys(b);
  if (
    keys.length === 0 ||
    keys.some((k) => k !== "name" && k !== "steps" && k !== "retired")
  )
    return null;
  const out: TemplateChanges = {};
  if ("name" in b) {
    if (typeof b.name !== "string") return null;
    out.name = b.name;
  }
  if ("retired" in b) {
    if (typeof b.retired !== "boolean") return null;
    out.retired = b.retired;
  }
  if ("steps" in b) {
    const steps = templateStepsOf(b.steps);
    if (!steps) return null;
    out.steps = steps;
  }
  return out;
}

/** Renames, replaces the steps of, retires or brings back a template. */
export async function changeTemplate(
  tx: ActorTx,
  personId: string,
  templateId: string,
  changes: TemplateChanges,
): Promise<{ template: ChecklistTemplate } | ChecklistError> {
  const found = await tx.client.query<{ site_id: string }>(
    `SELECT t.site_id FROM checklist_template t JOIN site s ON s.id = t.site_id
     WHERE t.id = $2 AND ${siteVisibleTo("$1")} FOR NO KEY UPDATE OF t`,
    [personId, templateId],
  );
  const siteId = found.rows[0]?.site_id;
  if (!siteId) return { error: "not_found" };
  const held = await rolesAt(tx.client, personId, siteId);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  if (!mayDo(held, "buildChecklists")) return { error: "role_refused" };
  const now = (await templateRow(tx.client, templateId)) as ChecklistTemplate;
  if (changes.name !== undefined) {
    const problem = templateNameProblem(changes.name);
    if (problem) return { error: "invalid", field: "name", problem };
  }
  if (changes.steps !== undefined) {
    if (changes.steps.length === 0) return { error: "checklist_empty" };
    if (changes.steps.length > MAX_TEMPLATE_STEPS)
      return { error: "checklist_step_invalid" };
    for (const step of changes.steps) {
      const problem = stepProblem(step);
      if (problem) return problem;
    }
  }
  const name = changes.name === undefined ? now.name : trimmed(changes.name);
  const live =
    changes.retired === undefined ? now.retired_at === null : !changes.retired;
  if (live && (await nameTaken(tx, siteId, name, templateId)))
    return { error: "checklist_template_name_taken" };
  const write: Record<string, unknown> = {};
  if (name !== now.name) write.name = name;
  if (changes.steps !== undefined)
    write.steps = JSON.stringify(changes.steps.map(normaliseStepFields));
  if (
    changes.retired !== undefined &&
    changes.retired !== (now.retired_at !== null)
  )
    write.retired_at = changes.retired ? new Date() : null;
  if (Object.keys(write).length > 0) {
    await actAs(tx, held, "buildChecklists", { siteId, madeAt: null });
    await updateRecord(tx, "checklist_template", templateId, write);
  }
  return {
    template: (await templateRow(tx.client, templateId)) as ChecklistTemplate,
  };
}

// Running (results and the sign-off, from a phone or the API).

export interface RecordOptions {
  siteId?: string;
  /** When the device made it. */
  madeAt?: Date | null;
  offline?: boolean;
  /**
   * An accepted late entry (WO rules 18 and 22): filed even after the
   * sign-off, and on a work order its review reopened.
   */
  late?: boolean;
}

/**
 * One result on a step (WO rule 22). It must fit the step's kind; a valid
 * reading outside the limits is a result. Two results for one step are both
 * kept and never clash: the first to reach Hum counts. One that arrives
 * after the sign-off is refused here; sync sends it to the review queue
 * before it gets here, and an accepted one comes back with `late`. A repeat
 * of the same result answers it again.
 */
export async function applyChecklistResult(
  tx: ActorTx,
  personId: string,
  input: ChecklistResultInput & { id: string; work_order_id: string },
  options: RecordOptions = {},
): Promise<{ result: ChecklistResult } | ChecklistError> {
  const locked = await lockOrder(
    tx,
    personId,
    input.work_order_id,
    options.siteId,
  );
  if ("error" in locked) return locked;
  const { order, held } = locked;
  if (!mayDo(held, "startAndCompleteWork")) return { error: "role_refused" };
  const earlier = await tx.client.query(
    `SELECT ${RESULT} FROM checklist_result r WHERE r.id = $1`,
    [input.id],
  );
  if (earlier.rows[0]) {
    const was = checklistResultOf(earlier.rows[0]);
    return was &&
      was.recorded_by === personId &&
      was.work_order_id === input.work_order_id &&
      was.step_id === input.step_id
      ? { result: was }
      : { error: "id_taken" };
  }
  if (isLocked(order.status)) return { error: "work_order_locked" };
  if (!(await records(tx, order, held, personId)))
    return { error: "work_order_not_assigned" };
  const found = await tx.client.query(
    "SELECT * FROM checklist_step WHERE id = $1 AND work_order_id = $2",
    [input.step_id, input.work_order_id],
  );
  if (!found.rows[0]) return { error: "checklist_result_invalid" };
  const step = checklistStepOf(found.rows[0]);
  if (!step) return { error: "checklist_step_removed" };
  const value = resultValueFor(step, input);
  if (!value) return { error: "checklist_result_invalid" };
  if (!options.late && (await signoffOf(tx.client, input.work_order_id)))
    return { error: "checklist_signed_off" };
  await actAs(tx, held, "startAndCompleteWork", {
    siteId: order.site_id,
    madeAt: options.madeAt ?? null,
  });
  const made = await tx.client.query(
    `INSERT INTO checklist_result AS r (id, site_id, work_order_id, step_id, outcome,
       reading, note, recorded_at, made_offline)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${RESULT}`,
    [
      input.id,
      order.site_id,
      input.work_order_id,
      input.step_id,
      value.kind === "pass_fail" ? value.outcome : null,
      value.kind === "reading" ? value.reading : null,
      value.kind === "note" ? value.note : null,
      input.recorded_at
        ? wholeTimeIn(input.recorded_at)
        : wholeTimeOf(options.madeAt ?? new Date()),
      options.offline === true,
    ],
  );
  return { result: checklistResultOf(made.rows[0]) as ChecklistResult };
}

/**
 * The checklist's one sign-off, by the person who completed it (WO rule
 * 22): Hum stamps who and their name then; the time is when they signed on
 * their device. It needs steps and every required step recorded. A repeat by
 * the same person answers it again; anyone else's is refused, signed off.
 */
export async function applyChecklistSignoff(
  tx: ActorTx,
  personId: string,
  input: { id: string; work_order_id: string; signed_at?: string },
  options: RecordOptions = {},
): Promise<{ signoff: ChecklistSignoff } | ChecklistError> {
  const locked = await lockOrder(
    tx,
    personId,
    input.work_order_id,
    options.siteId,
  );
  if ("error" in locked) return locked;
  const { order, held } = locked;
  if (!mayDo(held, "startAndCompleteWork")) return { error: "role_refused" };
  const signed = await signoffOf(tx.client, input.work_order_id);
  if (signed)
    return signed.id === input.id && signed.signed_by === personId
      ? { signoff: signed }
      : { error: "checklist_signed_off" };
  if (isLocked(order.status)) return { error: "work_order_locked" };
  if (
    !isAssignedTo(
      workOrderPlanOf(order),
      personId,
      await crewsOf(tx.client, order.site_id),
    )
  )
    return { error: "work_order_not_assigned" };
  const state = await checklistStateOf(tx.client, input.work_order_id);
  if (state.total === 0) return { error: "checklist_empty" };
  if (state.required_left > 0 || state.signer_id === null)
    return { error: "checklist_incomplete" };
  if (!maySignOff(state, personId))
    return { error: "checklist_signer_required" };
  await actAs(tx, held, "startAndCompleteWork", {
    siteId: order.site_id,
    madeAt: options.madeAt ?? null,
  });
  const made = await tx.client.query(
    `INSERT INTO checklist_signoff (id, site_id, work_order_id, signed_at, made_offline)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [
      input.id,
      order.site_id,
      input.work_order_id,
      input.signed_at ?? (options.madeAt ?? new Date()).toISOString(),
      options.offline === true,
    ],
  );
  return { signoff: checklistSignoffOf(made.rows[0]) as ChecklistSignoff };
}

/**
 * Who may make this work order and in which role: a Planner always; a
 * person on the work only a follow-up raised from one of its checklist
 * steps, with no priority override (WO rule 22, "raise a follow-up") and no
 * planned labour, which is a Planner's (#1251).
 */
export async function workOrderCreateAction(
  tx: ActorTx,
  held: HeldRoles,
  personId: string,
  siteId: string,
  input: {
    follow_up_of?: string;
    follow_up_step_id?: string;
    override?: unknown;
  } & { [field in LabourPlanField]?: unknown },
  /** When and how a device made it; nothing for one made online. */
  sent: Pick<RecordOptions, "madeAt" | "offline"> = {},
): Promise<{ action: Action } | WorkOrderError> {
  if (mayDo(held, "planWorkOrders"))
    return (
      (await claimStep(tx, siteId, input, sent)) ?? { action: "planWorkOrders" }
    );
  if (
    !input.follow_up_of ||
    !input.follow_up_step_id ||
    input.override !== undefined ||
    labourPlanFields.some((field) => (input[field] ?? null) !== null) ||
    !mayDo(held, "startAndCompleteWork")
  )
    return { error: "role_refused" };
  const source = await tx.client.query<Locked>(
    `SELECT w.site_id, w.status, w.code, w.asset_id, w.location_id, w.lead_id,
            w.assignee_ids, w.crew_id
     FROM work_order w
     WHERE w.id = $1 AND w.site_id = $2 AND w.undone_at IS NULL
       AND EXISTS (SELECT 1 FROM checklist_step s
                   WHERE s.id = $3 AND s.work_order_id = w.id AND s.deleted_at IS NULL)`,
    [input.follow_up_of, siteId, input.follow_up_step_id],
  );
  const order = source.rows[0];
  if (!order) return { error: "work_order_follow_up_missing" };
  if (!(await records(tx, order, held, personId)))
    return { error: "work_order_not_assigned" };
  return (
    (await claimStep(tx, siteId, input, sent)) ?? {
      action: "startAndCompleteWork",
    }
  );
}

/**
 * Holds the source work order while a follow-up is raised from its step, so
 * the step gets one answer (#1701): two people raising at once, or one raising
 * while another links or gives a reason, wait for each other here.
 */
async function claimStep(
  tx: ActorTx,
  siteId: string,
  input: { follow_up_of?: string; follow_up_step_id?: string },
  sent: Pick<RecordOptions, "madeAt" | "offline">,
): Promise<WorkOrderError | null> {
  if (!input.follow_up_of || !input.follow_up_step_id) return null;
  const source = await tx.client.query(
    "SELECT 1 FROM work_order WHERE id = $1 AND site_id = $2 FOR NO KEY UPDATE",
    [input.follow_up_of, siteId],
  );
  // The create itself says a source that isn't at this site is missing.
  if (source.rowCount === 0) return null;
  return stepFollowUpRefusal(
    tx,
    input.follow_up_of,
    input.follow_up_step_id,
    sent,
  );
}

function refusal(err: unknown): ChecklistError | null {
  if (!(err instanceof pg.DatabaseError)) return null;
  if (err.code === "P0001" && isWorkOrderRefusal(err.message))
    return { error: err.message };
  if (err.constraint === "checklist_template_name_once")
    return { error: "checklist_template_name_taken" };
  if (
    err.constraint === "checklist_result_pkey" ||
    err.constraint === "checkpoint_result_pkey" ||
    err.constraint === "checklist_finding_response_pkey" ||
    err.constraint === "checklist_finding_recheck_pkey"
  )
    return { error: "id_taken" };
  return null;
}

export interface ChecklistsService {
  read(personId: string, id: string): Promise<ChecklistView | ChecklistError>;
  addStep(
    personId: string,
    id: string,
    fields: ChecklistStepFields,
  ): Promise<ChecklistView | ChecklistError>;
  editStep(
    personId: string,
    id: string,
    stepId: string,
    changes: Partial<ChecklistStepFields>,
  ): Promise<ChecklistView | ChecklistError>;
  removeStep(
    personId: string,
    id: string,
    stepId: string,
  ): Promise<ChecklistView | ChecklistError>;
  reorder(
    personId: string,
    id: string,
    order: readonly string[],
  ): Promise<ChecklistView | ChecklistError>;
  saveTemplate(
    personId: string,
    id: string,
    name: string,
  ): Promise<{ template: ChecklistTemplate } | ChecklistError>;
  applyTemplate(
    personId: string,
    id: string,
    templateId: string,
  ): Promise<ChecklistView | ChecklistError>;
  templates(
    personId: string,
    siteId: string,
  ): Promise<{ templates: ChecklistTemplate[] } | ChecklistError>;
  changeTemplate(
    personId: string,
    templateId: string,
    changes: TemplateChanges,
  ): Promise<{ template: ChecklistTemplate } | ChecklistError>;
  record(
    personId: string,
    id: string,
    input: ChecklistResultInput & { id: string },
  ): Promise<ChecklistView | ChecklistError>;
  signOff(
    personId: string,
    id: string,
    input: { id: string; signed_at?: string },
  ): Promise<ChecklistView | ChecklistError>;
  /** Links work to a finding, or documents why it needs none (#1701). */
  answerFinding(
    personId: string,
    id: string,
    input: FindingResponseInput & { id: string; result_id: string },
  ): Promise<ChecklistView | ChecklistError>;
  /** Records another reading for an abnormal one, or waives that with a reason (#1703). */
  recheckFinding(
    personId: string,
    id: string,
    input: FindingRecheckInput & {
      ifOpen?: boolean;
      id: string;
      result_id: string;
    },
  ): Promise<ChecklistView | ChecklistError>;
  /** A route stop done or skipped with a reason (#522). */
  recordCheckpoint(
    personId: string,
    id: string,
    input: CheckpointResultInput & { id: string },
  ): Promise<{ result: CheckpointResult } | ChecklistError>;
}

export function createChecklistsService({
  pool,
}: {
  pool: Pool;
}): ChecklistsService {
  async function write<T>(
    personId: string,
    fn: (tx: ActorTx) => Promise<T | ChecklistError>,
  ): Promise<T | ChecklistError> {
    try {
      return await withActor(pool, personId, async (tx) => {
        const result = await fn(tx);
        // A refusal writes nothing.
        if (result && typeof result === "object" && "error" in result)
          throw new Refused(result);
        return result;
      });
    } catch (err) {
      if (err instanceof Refused) return err.refusal;
      const refused = refusal(err);
      if (refused) return refused;
      throw err;
    }
  }

  /** Writes, then answers the checklist as the person now sees it. */
  async function thenView(
    personId: string,
    id: string,
    fn: (tx: ActorTx) => Promise<unknown>,
  ): Promise<ChecklistView | ChecklistError> {
    return write(personId, async (tx) => {
      const done = await fn(tx);
      if (done && typeof done === "object" && "error" in done)
        return done as ChecklistError;
      const locked = await lockOrder(tx, personId, id);
      if ("error" in locked) return locked;
      return view(tx, locked.order, locked.held, personId, id);
    });
  }

  return {
    read: (personId, id) =>
      withActor(pool, personId, async (tx) => {
        const locked = await lockOrder(tx, personId, id);
        if ("error" in locked) return locked;
        return view(tx, locked.order, locked.held, personId, id);
      }),
    addStep: (personId, id, fields) =>
      thenView(personId, id, (tx) => addStep(tx, personId, id, fields)),
    editStep: (personId, id, stepId, changes) =>
      thenView(personId, id, (tx) =>
        editStep(tx, personId, id, stepId, changes),
      ),
    removeStep: (personId, id, stepId) =>
      thenView(personId, id, (tx) => removeStep(tx, personId, id, stepId)),
    reorder: (personId, id, order) =>
      thenView(personId, id, (tx) => reorderSteps(tx, personId, id, order)),
    saveTemplate: (personId, id, name) =>
      write(personId, (tx) => saveTemplate(tx, personId, id, name)),
    applyTemplate: (personId, id, templateId) =>
      thenView(personId, id, (tx) =>
        applyTemplate(tx, personId, id, templateId),
      ),
    async templates(personId, siteId) {
      const visible = await pool.query(
        `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
        [personId, siteId],
      );
      if ((visible.rowCount ?? 0) === 0) return { error: "not_found" };
      const held = await rolesAt(pool, personId, siteId);
      if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
      const res = await pool.query(
        `SELECT * FROM checklist_template WHERE site_id = $1
         ORDER BY retired_at IS NOT NULL, lower(name), id`,
        [siteId],
      );
      return {
        templates: res.rows
          .map(checklistTemplateOf)
          .filter((t): t is ChecklistTemplate => t !== null),
      };
    },
    changeTemplate: (personId, templateId, changes) =>
      write(personId, (tx) =>
        changeTemplate(tx, personId, templateId, changes),
      ),
    record: (personId, id, input) =>
      thenView(personId, id, (tx) =>
        applyChecklistResult(tx, personId, { ...input, work_order_id: id }),
      ),
    signOff: (personId, id, input) =>
      thenView(personId, id, (tx) =>
        applyChecklistSignoff(tx, personId, { ...input, work_order_id: id }),
      ),
    answerFinding: (personId, id, input) =>
      thenView(personId, id, (tx) =>
        applyFindingResponse(
          tx,
          personId,
          { ...input, work_order_id: id },
          { reuse: true },
        ),
      ),
    recheckFinding: (personId, id, input) =>
      thenView(personId, id, (tx) =>
        applyFindingRecheck(tx, personId, { ...input, work_order_id: id }),
      ),
    recordCheckpoint: (personId, id, input) =>
      write(personId, (tx) =>
        applyCheckpointResult(tx, personId, { ...input, work_order_id: id }),
      ),
  };
}

class Refused extends Error {
  readonly refusal: ChecklistError;
  constructor(refusal: ChecklistError) {
    super(refusal.error);
    this.refusal = refusal;
  }
}
