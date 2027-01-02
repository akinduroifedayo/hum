import { randomUUID } from "node:crypto";
import { type ActorTx, createRecord, updateRecord } from "@hum/db";
import { currentLocale } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import { englishRecordText } from "@hum/i18n/session";
import {
  type CloseOut,
  type CloseOutChanges,
  type CloseOutCommand,
  type CloseOutSetting,
  type CloseOutSettingError,
  type CloseOutSettingInput,
  type CloseOutState,
  type CloseOutValues,
  checklistGate,
  closeOutChangesProblem,
  closeOutCommandAction,
  closeOutMissing,
  closeOutOf,
  closeOutRuleFor,
  closeOutValuesOf,
  confirmProblem,
  defaultCloseOutSetting,
  draftConfirmation,
  draftPendingFor,
  isConfirmFor,
  isLocked,
  madeFromPm,
  mayWorkOn,
  normaliseCloseOutChanges,
  parseCloseOutSetting,
  partSuggestions,
  pickLists,
  savedCloseOutSetting,
  seenMatches,
  timeSheet,
  type WorkOrder,
  type WorkOrderError,
  workOrderPlanOf,
  workTypes,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  heldList,
  mayDo,
  rolesOnWorkOrder,
  workOrderVisibleTo,
} from "./access.ts";
import { holdAiSettings } from "./ai.ts";
import { checklistStateOf } from "./checklists.ts";
import { draftHidden, readDraft, shownDraft } from "./close-out-draft.ts";
import { checkpointAssetsOf } from "./route-checkpoints.ts";
import { crewsOf } from "./schedule.ts";
import {
  holdsOf,
  restoreUneditedNames,
  setEditedStarterNames,
  timeOf,
} from "./work-order-time.ts";
import { insertWorkOrder } from "./work-orders.ts";

// Close-out by hand (#162; WO rules 10, 11 and 23). One authority each for
// the API and sync, under the work order's row lock: `checkCloseOutEdit`
// for typed fields and `applyCloseOutCommand` for confirming. The database
// keeps the shape of every value, clears a confirm when a field changes and
// gates Complete and Close (`0035_close_out.sql`).

type Db = Pool | PoolClient;

export type CloseOutError = WorkOrderError | { error: "wrong_site" };

type Locked = Pick<
  WorkOrder,
  | "site_id"
  | "status"
  | "work_type"
  | "lead_id"
  | "assignee_ids"
  | "crew_id"
  | "asset_id"
  | "location_id"
>;

async function lockOrder(
  tx: ActorTx,
  personId: string,
  id: string,
  siteId: string | undefined,
): Promise<{ order: Locked; held: HeldRoles } | CloseOutError> {
  const found = await tx.client.query<Locked>(
    `SELECT w.site_id, w.status, w.work_type, w.lead_id, w.assignee_ids, w.crew_id,
            w.asset_id, w.location_id
     FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2::uuid AND ${workOrderVisibleTo("$1")}
     FOR NO KEY UPDATE OF w`,
    [personId, id],
  );
  const order = found.rows[0];
  if (!order) return { error: "not_found" };
  if (siteId !== undefined && siteId !== order.site_id)
    return { error: "wrong_site" };
  // A guest types, confirms and decides the drafted close-out of work
  // assigned to them; confirming for someone else stays a staff row (#176).
  const held = await rolesOnWorkOrder(tx.client, personId, {
    id,
    site_id: order.site_id,
  });
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  return { order, held };
}

/** The site's setting, or WO rule 11's fields and the starter lists. */
export async function readCloseOutSetting(
  db: Db,
  siteId: string,
): Promise<CloseOutSetting> {
  const res = await db.query(
    `SELECT rules, lists, components, name_keys, version FROM site_closeout_setting
     WHERE site_id = $1 AND deleted_at IS NULL`,
    [siteId],
  );
  if (!res.rows[0]) return { ...defaultCloseOutSetting };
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
  if (currentLocale() !== "en") {
    await forReader("en", async () => {
      const canonical = await readCloseOutSetting(tx.client, siteId);
      const edited: string[] = [];
      for (const type of workTypes) {
        for (const field of pickLists) {
          const keys = restoreUneditedNames(
            saved.lists[type][field],
            before.lists[type][field],
            canonical.lists[type][field],
          );
          edited.push(...keys.map((key) => `${type}.${field}.${key}`));
        }
      }
      await setEditedStarterNames(tx, edited);
    });
  }
  await actAs(tx, held, "editSites");
  const values = {
    rules: JSON.stringify(saved.rules),
    lists: JSON.stringify(saved.lists),
    components: JSON.stringify(saved.components),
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

/** The close-out's typed values now, all null before anyone typed one. */
export async function closeOutValuesFor(
  db: Db,
  workOrderId: string,
): Promise<CloseOutValues> {
  return (
    closeOutValuesOf(await readCloseOut(db, workOrderId)) ?? {
      problem: null,
      cause: null,
      remedy: null,
      parts_used: null,
      note: null,
    }
  );
}

/**
 * Whether the site drafts close-outs from a recording now (#165): AI ready
 * and Structured close-out on (`gateway.ready`). The Complete gate and pull
 * ask it, and where it is false an undecided draft is hidden (`draftHidden`);
 * without a gateway no site drafts.
 */
export type CloseOutDrafting = (siteId: string, db?: Db) => Promise<boolean>;
export const NO_DRAFTING: CloseOutDrafting = () => Promise.resolve(false);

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
 * work type's list at the site, or Other with words. A failed component
 * (#1725) is inside the work order's machine or on the site's list; a guest
 * reads no asset but the job's own, so names only the list.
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
  const setting = await forReader("en", () =>
    readCloseOutSetting(tx.client, order.site_id),
  );
  const typeLists = setting.lists[order.work_type];
  const components = {
    workType: order.work_type,
    assetId: order.asset_id,
    assets:
      changes.component?.kind === "asset" && !held.guest
        ? await assetsUnder(tx, order)
        : [],
    entries: setting.components,
  };
  const problem = closeOutChangesProblem(changes, typeLists, components);
  if (problem)
    return problem.problem === "entry_unknown" || problem.field === "component"
      ? { error: "work_order_closeout_entry_invalid" }
      : { error: "invalid", field: problem.field, problem: problem.problem };
  const partAssets = (changes.parts_used ?? []).flatMap((p) =>
    p.asset_id ? [p.asset_id] : [],
  );
  if (partAssets.length > 0) {
    const stops = await checkpointAssetsOf(tx, workOrderId);
    if (partAssets.some((asset) => !stops.includes(asset)))
      return { error: "work_order_closeout_invalid" };
  }
  return {
    held,
    values: normaliseCloseOutChanges(changes, typeLists, components),
  };
}

/** A machine and everything inside it now (#1725). */
export async function assetsUnder(
  tx: ActorTx,
  order: Pick<Locked, "asset_id" | "site_id">,
) {
  const res = await tx.client.query<{
    id: string;
    parent_id: string | null;
    name: string;
    code: string | null;
    state: string;
  }>(
    `WITH RECURSIVE inside AS (
       SELECT id, parent_id, name, code, state FROM asset
       WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL AND undone_at IS NULL
       UNION
       SELECT a.id, a.parent_id, a.name, a.code, a.state
       FROM asset a JOIN inside i ON a.parent_id = i.id
       WHERE a.site_id = $2 AND a.deleted_at IS NULL AND a.undone_at IS NULL)
     SELECT * FROM inside`,
    [order.asset_id, order.site_id],
  );
  return res.rows;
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
 * Who may act on a work order's AI draft (#165, AI rule 2): the technician
 * who works on it (the Start/Complete row with WO rule 8), or a Planner,
 * Supervisor, Manager or Admin who may confirm in their place (Q8). The
 * work order is locked and not Closed or Cancelled.
 */
export async function lockForDraft(
  tx: ActorTx,
  personId: string,
  workOrderId: string,
  siteId?: string,
): Promise<
  { order: Locked; held: HeldRoles; technician: boolean } | CloseOutError
> {
  const locked = await lockOrder(tx, personId, workOrderId, siteId);
  if ("error" in locked) return locked;
  const { order, held } = locked;
  const technician = await worksOn(tx, order, held, personId);
  if (!technician && !mayDo(held, "confirmCloseOutForTechnician"))
    return {
      error: mayDo(held, "startAndCompleteWork")
        ? "work_order_not_assigned"
        : "role_refused",
    };
  if (isLocked(order.status)) return { error: "work_order_locked" };
  return { order, held, technician };
}

/** Whether a command takes on what Hum drafted. Dismissing a draft doesn't. */
export const acceptsDraft = (kind: string) =>
  kind === "confirm_draft" || kind === "confirm_draft_for";

/**
 * Holds the AI settings of the work order's site, before its row is locked as
 * every writer of a draft does, so a switch-off is saved before or after the
 * whole confirm (#1800).
 */
async function holdAiFor(tx: ActorTx, workOrderId: string): Promise<void> {
  const site = await siteOf(tx.client, workOrderId);
  if (site) await holdAiSettings(tx.client, site);
}

/**
 * Confirming a close-out (WO rule 11): by the technician (the Start/Complete
 * row with WO rule 8), or in their place by a Planner, Supervisor, Manager
 * or Admin with why (Q8). It confirms only the close-out the person saw; a
 * stale one is refused, never merged. Confirming Hum's draft (#165) also
 * writes each offered value, or the person's edit, into fields still empty
 * (typed values win) in the same entry as the confirm, keeps a ledger row
 * per drafted field (AI rule 6), and makes a kept follow-up. Dismissing it
 * leaves the close-out as it is.
 */
export async function applyCloseOutCommand(
  tx: ActorTx,
  personId: string,
  workOrderId: string,
  command: CloseOutCommand,
  drafting: CloseOutDrafting,
  siteId?: string,
  madeAt: Date | null = null,
): Promise<{ closeout: CloseOut } | CloseOutError> {
  if (acceptsDraft(command.kind)) await holdAiFor(tx, workOrderId);
  const locked = await lockOrder(tx, personId, workOrderId, siteId);
  if ("error" in locked) return locked;
  const { order, held } = locked;
  const action = closeOutCommandAction[command.kind];
  if (!mayDo(held, action)) return { error: "role_refused" };
  const problem = confirmProblem(command);
  if (problem) return { error: "invalid", field: "note", problem };
  if (isLocked(order.status)) return { error: "work_order_locked" };
  if (command.kind === "dismiss_draft")
    return dismissDraft(tx, personId, workOrderId, locked, drafting, madeAt);
  if (command.kind === "confirm" || command.kind === "confirm_draft") {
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

  const drafted =
    command.kind === "confirm_draft" || command.kind === "confirm_draft_for"
      ? await draftDecision(
          tx,
          personId,
          workOrderId,
          order,
          held,
          command,
          drafting,
        )
      : null;
  if (drafted && "error" in drafted) return drafted;
  if (drafted && "repeat" in drafted) return { closeout: current as CloseOut };

  await actAs(tx, held, action, { siteId: order.site_id, madeAt });
  const standIn = isConfirmFor(command)
    ? {
        confirmed_for: command.for,
        confirm_reason: command.reason,
        confirm_note: command.note?.trim() ? command.note.trim() : null,
      }
    : { confirmed_for: null, confirm_reason: null, confirm_note: null };
  const confirm = {
    ...(drafted ? forDb(drafted.values) : {}),
    confirmed_at: new Date(),
    ...standIn,
  };
  if (current)
    await updateRecord(tx, "work_order_closeout", workOrderId, confirm);
  else
    await createRecord(tx, "work_order_closeout", {
      id: workOrderId,
      site_id: order.site_id,
      ...confirm,
    });
  if (drafted) {
    await updateRecord(tx, "closeout_draft", workOrderId, {
      state: "confirmed",
    });
    const followUp = drafted.followUp
      ? await insertWorkOrder(
          tx,
          personId,
          order.site_id,
          {
            asset_id: order.asset_id,
            location_id: order.location_id,
            follow_up_of: workOrderId,
            title: drafted.followUp.title,
            work_type: "corrective",
            sub_type_id: null,
            description: null,
            estimated_hours: null,
            urgency: "normal",
          },
          madeAt,
        )
      : null;
    for (const entry of drafted.ledger)
      await tx.client.query(
        `INSERT INTO closeout_ai_field (site_id, work_order_id, field, decision, ai_value,
           saved_value, decided_for, confirm_reason, confirm_note, follow_up_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          order.site_id,
          workOrderId,
          entry.field,
          entry.decision,
          JSON.stringify(entry.ai_value),
          entry.saved_value === null ? null : JSON.stringify(entry.saved_value),
          standIn.confirmed_for,
          standIn.confirm_reason,
          standIn.confirm_note,
          entry.field === "follow_up" && entry.decision !== "dismissed"
            ? (followUp?.id ?? null)
            : null,
        ],
      );
  }
  await closeIfAutomatic(tx, workOrderId, drafting);
  return { closeout: (await readCloseOut(tx.client, workOrderId)) as CloseOut };
}

const sameJson = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * What confirming the work order's draft writes, judged on the draft as it
 * is now, locked: it must be ready and the one the person saw. A repeat by
 * the person who confirmed it answers the current state. A kept follow-up
 * needs someone who could raise it by hand (AI rule 2): the technician on
 * the work, or a stand-in who plans work.
 */
async function draftDecision(
  tx: ActorTx,
  personId: string,
  workOrderId: string,
  order: Locked,
  held: HeldRoles,
  command: Extract<
    CloseOutCommand,
    { kind: "confirm_draft" | "confirm_draft_for" }
  >,
  drafting: CloseOutDrafting,
): Promise<
  | { repeat: true }
  | Exclude<ReturnType<typeof draftConfirmation>, { problem: unknown }>
  | CloseOutError
> {
  await tx.client.query(
    "SELECT 1 FROM closeout_draft WHERE id = $1 FOR UPDATE",
    [workOrderId],
  );
  const draft = await readDraft(tx.client, workOrderId);
  if (!draft) return { error: "work_order_closeout_draft_missing" };
  if (draft.state === "confirmed" && draft.decided_by === personId)
    return { repeat: true };
  if (draft.state === "confirmed" || draft.state === "dismissed")
    return { error: "work_order_closeout_draft_decided" };
  const hidden = await draftHidden(tx.client, draft, drafting);
  if (hidden)
    return {
      error:
        hidden === "ai_off"
          ? "work_order_closeout_draft_ai_off"
          : "work_order_closeout_draft_missing",
    };
  if (draft.state !== "ready" || !draft.proposal)
    return { error: "work_order_closeout_draft_not_ready" };
  if (!sameJson(command.proposal, draft.proposal))
    return { error: "work_order_closeout_draft_changed" };
  const proposal = draft.proposal;
  const decided = await forReader("en", async () => {
    const { lists } = await readCloseOutSetting(tx.client, order.site_id);
    return draftConfirmation(
      proposal,
      closeOutValuesOf(await readCloseOut(tx.client, workOrderId)),
      command.edits,
      lists[order.work_type],
    );
  });
  if ("problem" in decided)
    return decided.problem === "entry_unknown"
      ? { error: "work_order_closeout_entry_invalid" }
      : { error: "invalid", field: decided.field, problem: decided.problem };
  if (
    decided.followUp &&
    command.kind === "confirm_draft_for" &&
    !mayDo(held, "planWorkOrders")
  )
    return { error: "role_refused" };
  return decided;
}

/** "Dismiss and type instead" (#165): the draft is set aside; the close-out, the recording and photos stay. */
async function dismissDraft(
  tx: ActorTx,
  personId: string,
  workOrderId: string,
  { order, held }: { order: Locked; held: HeldRoles },
  drafting: CloseOutDrafting,
  madeAt: Date | null,
): Promise<{ closeout: CloseOut } | CloseOutError> {
  const technician = await worksOn(tx, order, held, personId);
  if (!technician && !mayDo(held, "confirmCloseOutForTechnician"))
    return { error: "work_order_not_assigned" };
  await tx.client.query(
    "SELECT 1 FROM closeout_draft WHERE id = $1 FOR UPDATE",
    [workOrderId],
  );
  const draft = await readDraft(tx.client, workOrderId);
  const closeout = (await readCloseOut(tx.client, workOrderId)) as CloseOut;
  if (!draft) return { error: "work_order_closeout_draft_missing" };
  if (draft.state === "dismissed" && draft.decided_by === personId)
    return { closeout };
  if (draft.state === "dismissed" || draft.state === "confirmed")
    return { error: "work_order_closeout_draft_decided" };
  await actAs(
    tx,
    held,
    technician ? "startAndCompleteWork" : "confirmCloseOutForTechnician",
    { siteId: order.site_id, madeAt },
  );
  await updateRecord(tx, "closeout_draft", workOrderId, { state: "dismissed" });
  // The draft no longer holds Close (WO rule 10).
  await closeIfAutomatic(tx, workOrderId, drafting);
  return { closeout };
}

type CloseOutOrder = Pick<WorkOrder, "site_id" | "work_type"> & {
  pm_id: string | null;
};

/**
 * What a work order still needs before Complete or Close, judged on
 * everything Hum holds now (WO rules 10, 11 and 22), its AI draft included:
 * while that is drafting or ready, and not hidden, Close waits (#165).
 */
export async function closeOutStateOf(
  db: Db,
  workOrderId: string,
  order: CloseOutOrder,
  drafting: CloseOutDrafting,
  draftPending = false,
): Promise<CloseOutState> {
  const setting = await readCloseOutSetting(db, order.site_id);
  const sheet = timeSheet(
    await timeOf(db, workOrderId),
    await holdsOf(db, workOrderId),
    new Date().toISOString(),
  );
  const typed = await readCloseOut(db, workOrderId);
  const catalogue =
    typed?.parts_used == null &&
    (
      await db.query<{ present: boolean }>(
        "SELECT hum_has_catalogue_parts($1) AS present",
        [workOrderId],
      )
    ).rows[0]?.present;
  return closeOutMissing({
    closeOut: typed,
    catalogueParts: catalogue === true,
    rule: closeOutRuleFor(setting, order.work_type),
    workedMs: sheet.worked_ms,
    checklist: checklistGate(await checklistStateOf(db, workOrderId)),
    fromPm: madeFromPm(order),
    draftPending,
    draftState: (await shownDraft(db, workOrderId, drafting))?.state ?? null,
  });
}

/**
 * Whether an AI draft is pending on the work order (#165): a live
 * recording on it, the site drafting close-outs now and no dismissed or
 * hidden draft.
 * While it is, Complete waits for no typed field (`closeOutMissing`).
 */
export async function draftPendingOn(
  db: Db,
  workOrderId: string,
  siteId: string,
  drafting: CloseOutDrafting,
): Promise<boolean> {
  const recording = await db.query(
    `SELECT 1 FROM media WHERE work_order_id = $1 AND kind = 'recording'
       AND deleted_at IS NULL AND purged_at IS NULL AND missing_at IS NULL LIMIT 1`,
    [workOrderId],
  );
  const draft = await readDraft(db, workOrderId);
  if (await draftHidden(db, draft, drafting)) return false;
  return (
    draftPendingFor({
      recording: (recording.rowCount ?? 0) > 0,
      draft,
      drafting: (recording.rowCount ?? 0) > 0 && (await drafting(siteId, db)),
    }) === true
  );
}

/** Whether its AI draft is hidden, and so lets go of Close (#1800). */
export const draftLetsGo = async (
  tx: ActorTx,
  workOrderId: string,
  drafting: CloseOutDrafting,
): Promise<boolean> =>
  (await draftHidden(
    tx.client,
    await readDraft(tx.client, workOrderId),
    drafting,
  )) !== null;

/**
 * Tells the database's Close gate that this work order's draft is hidden
 * (0268), for the write that closes it; "" right after. It lasts no longer
 * than the transaction, and a rollback to a savepoint from before takes it
 * back, so a refused write leaves nothing for later work to inherit.
 */
export async function setDraftHidden(tx: ActorTx, id: string): Promise<void> {
  await tx.client.query(
    "SELECT set_config('hum.closeout_draft_hidden', $1, true)",
    [id],
  );
}

/** The actor that closes work of a type set to close automatically (WO rule 10). */
export const AUTO_CLOSE_ACTOR = "system:auto-close";
/** The reason its Closed event keeps. */
export const AUTO_CLOSE_REASON = englishRecordText(
  "session.records.automaticClose",
);

/** WO rule 20: a live photo or recording on it that Hum hasn't verified and no one marked Missing. */
export async function mediaUploading(db: Db, id: string): Promise<boolean> {
  const res = await db.query(
    `SELECT 1 FROM media WHERE work_order_id = $1 AND comment_id IS NULL AND deleted_at IS NULL
       AND purged_at IS NULL AND verified_at IS NULL AND missing_at IS NULL LIMIT 1`,
    [id],
  );
  return (res.rowCount ?? 0) > 0;
}

/** Everything a write's audit entries and events take from the transaction. */
const CONTEXT = [
  "hum.actor",
  "hum.actor_role",
  "hum.actor_company_role",
  "hum.source",
  "hum.device_id",
  "hum.change_id",
  "hum.made_at",
  "hum.made_offline",
  "hum.reason",
  "hum.source_named",
] as const;

async function setContext(tx: ActorTx, values: readonly string[]) {
  await tx.client.query(
    `SELECT ${CONTEXT.map((_, i) => `set_config($${2 * i + 1}, $${2 * i + 2}, true)`).join(", ")}`,
    CONTEXT.flatMap((key, i) => [key, values[i] ?? ""]),
  );
}

/**
 * Runs `fn` inside the caller's transaction as a named system actor, with
 * `context` in `CONTEXT`'s order (the actor first, the rest empty when left
 * out), in the savepoint `name`, and puts the caller's actor and audit
 * context back after. A refusal from the database rolls back to the
 * savepoint, which also puts the caller's settings back, and is thrown.
 */
export async function asSystem<T>(
  tx: ActorTx,
  name: string,
  context: readonly [string, ...string[]],
  fn: (system: ActorTx) => Promise<T>,
): Promise<T> {
  const saved = await tx.client.query<{ values: string[] }>(
    `SELECT ARRAY[${CONTEXT.map((_, i) => `coalesce(current_setting($${i + 1}, true), '')`).join(", ")}] AS values`,
    [...CONTEXT],
  );
  const system: ActorTx = { actor: context[0], client: tx.client };
  await tx.client.query(`SAVEPOINT ${name}`);
  try {
    await setContext(system, context);
    const result = await fn(system);
    await setContext(tx, saved.rows[0]?.values ?? []);
    await tx.client.query(`RELEASE SAVEPOINT ${name}`);
    return result;
  } catch (err) {
    if (err instanceof pg.DatabaseError && err.code === "P0001")
      await tx.client.query(`ROLLBACK TO SAVEPOINT ${name}`);
    throw err;
  }
}

/**
 * Closes a Complete work order whose type closes automatically at its site
 * (WO rule 10) once nothing else holds Close: the close-out gate (every
 * required field, the confirm when a typed one is required, and no AI draft
 * drafting or ready) and no file still on its way (WO rule 20). Every write
 * that can make Complete work closable calls it in the same transaction: the
 * move to Complete, a close-out confirm, a draft confirmed, dismissed or
 * failed, a file verified, marked Missing or deleted. It locks
 * the work order, then closes it as `system:auto-close` with the reason
 * "Closed automatically" through the normal record path, so every trigger,
 * gate and audit entry applies, and puts the caller's actor and audit
 * context back after. A repeat, or work that isn't Complete, does nothing;
 * a refusal from the database leaves it Complete and the caller's write
 * stands. True when it closed.
 */
export async function closeIfAutomatic(
  tx: ActorTx,
  workOrderId: string,
  drafting: CloseOutDrafting,
): Promise<boolean> {
  const found = await tx.client.query<
    CloseOutOrder & Pick<WorkOrder, "status">
  >(
    `SELECT site_id, status, work_type, pm_id FROM work_order
     WHERE id = $1 FOR NO KEY UPDATE`,
    [workOrderId],
  );
  const order = found.rows[0];
  if (order?.status !== "complete") return false;
  const setting = await readCloseOutSetting(tx.client, order.site_id);
  if (!closeOutRuleFor(setting, order.work_type).close_automatically)
    return false;
  const state = await closeOutStateOf(tx.client, workOrderId, order, drafting);
  if (!state.ready) return false;
  if (await mediaUploading(tx.client, workOrderId)) return false;

  try {
    await asSystem(
      tx,
      "auto_close",
      [AUTO_CLOSE_ACTOR, "", "", "hum", "", "", "", "", AUTO_CLOSE_REASON],
      async (system) => {
        const hidden = await draftLetsGo(system, workOrderId, drafting);
        if (hidden) await setDraftHidden(system, workOrderId);
        await updateRecord(system, "work_order", workOrderId, {
          status: "closed",
        });
        if (hidden) await setDraftHidden(system, "");
      },
    );
    return true;
  } catch (err) {
    if (!(err instanceof pg.DatabaseError) || err.code !== "P0001") throw err;
    console.error(
      `could not close work order ${workOrderId} automatically:`,
      err.message,
    );
    return false;
  }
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
