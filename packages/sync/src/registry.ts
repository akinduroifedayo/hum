import {
  type Action,
  ATTACH_MEDIA_ACTIONS,
  assetCommandAction,
  closeOutCommandAction,
  conflictCommandAction,
  downtimeCommandAction,
  flagCommandAction,
  labourPlanFields,
  planFields,
  requestCommandAction,
  workOrderCommandAction,
} from "@hum/session";
import type { Op } from "./protocol.ts";

interface TableBase {
  table: string;
  /** "self": the row is a site (its id is the site). "site_id": a site table. */
  scope: "self" | "site_id";
  /** Columns pull never sends: secrets, and values not every reader may see. */
  hidden?: readonly string[];
}

interface ReadOnlyTable extends Omit<TableBase, "scope"> {
  scope: TableBase["scope"] | "organisation";
  ops: readonly [];
  writable: readonly [];
  addOnly?: true;
}

interface WritableTable extends TableBase {
  /** The operations a device may send. */
  ops: readonly [Op, ...Op[]];
  /** The fields a device may set on create or update. */
  writable: readonly string[];
  /** Fields a device may set on create only; an update sending one is refused. */
  createOnly?: readonly string[];
  updateOnly?: readonly string[];
  /**
   * What one of the person's roles at the site must allow, checked when the
   * change arrives: a row, or a list of rows any one of which is enough.
   * "membership": any member may write (test registries).
   */
  needs: Needs;
  /** Who may create, when not `needs`: a row, or a list any one of which is enough. */
  creates?: Action | readonly [Action, ...Action[]];
  /**
   * An add-only table (#171): rows are only ever inserted, with no version
   * columns, so pull gives each `version` 1 and a receipt names version 1.
   */
  addOnly?: true;
  /**
   * With op `command`: each command kind a device may send, and the role
   * table row it needs (instead of `needs`).
   */
  commands?: Readonly<Record<string, Action | readonly [Action, ...Action[]]>>;
}

export type Needs = Action | readonly [Action, ...Action[]] | "membership";

export type SyncedTable = ReadOnlyTable | WritableTable;

const REGISTRY = [
  // Sites change online only, through the sites API (Foundation rule 6).
  // The cost target shows only to people who may see labour cost.
  {
    table: "site",
    scope: "self",
    ops: [],
    writable: [],
    hidden: ["cost_target_monthly"],
  },
  // A choice on a conflict comes only as a whole command (#76). Pull shows
  // each person the rows Foundation rule 14 lets them see.
  {
    table: "sync_conflict",
    scope: "site_id",
    ops: ["command"],
    writable: [],
    needs: "settleOwnConflict",
    commands: conflictCommandAction,
  },
  // No remove: nothing deletes a location yet, so none is deleted with
  // locations inside.
  {
    table: "location",
    scope: "site_id",
    ops: ["create", "update"],
    writable: ["name", "parent_id"],
    updateOnly: ["code"],
    needs: "editAssetsAndLocations",
  },
  {
    table: "asset",
    scope: "site_id",
    ops: ["create", "update", "command"],
    writable: [
      "name",
      "make",
      "model",
      "serial_number",
      "installed_on",
      "asset_type_id",
      "field_values",
    ],
    createOnly: ["location_id", "parent_id", "state"],
    // The main photo (#298) names a photo Hum already holds for the asset,
    // so only an existing asset takes one; the database judges it.
    updateOnly: ["code", "main_photo"],
    needs: "editAssetsAndLocations",
    // State, move, retire and restore come only as whole commands (#71).
    commands: assetCommandAction,
  },
  // Each label PDF a phone handed off, recorded once it uploads (#73). Add
  // only: printing is its own role table row and writes no record.
  {
    table: "label_print",
    scope: "site_id",
    ops: ["create"],
    writable: [
      "handoff",
      "size",
      "stock",
      "cut_guides",
      "label_count",
      "entries",
    ],
    needs: "printQrLabels",
  },
  // A flag's photo, made before the flag that names it (#98). Never changes.
  // Pull shows it, like its flag, to its taker and to handlers.
  {
    table: "equipment_flag_photo",
    scope: "site_id",
    ops: ["create"],
    writable: ["data"],
    needs: "flagEquipment",
  },
  // Equipment flags (#98, Foundation rule 9): raised as a create; edit,
  // withdraw, add, attach and dismiss come only as whole commands. Pull shows
  // each flag to its raiser and to anyone who may handle flags at the site.
  {
    table: "equipment_flag",
    scope: "site_id",
    ops: ["create", "command"],
    writable: ["name", "location_id", "near_asset_id", "note", "photo_id"],
    needs: "flagEquipment",
    commands: flagCommandAction,
  },
  // What each command did to each asset, for Activity and Moved out (#71).
  {
    table: "asset_event",
    scope: "site_id",
    ops: [],
    writable: [],
    addOnly: true,
  },
  {
    table: "asset_downtime",
    scope: "site_id",
    ops: ["create", "command"],
    // A phone from before #1734 always names a work order and sends neither
    // `planned` nor `start_uncertain`.
    writable: [
      "asset_id",
      "work_order_id",
      "stopped_at",
      "restarted_at",
      "planned",
      "start_uncertain",
    ],
    needs: ["recordAssetDowntime", "recordStopWithoutWorkOrder"],
    commands: downtimeCommandAction,
  },
  {
    table: "work_sub_type",
    scope: "organisation",
    ops: [],
    writable: [],
  },
  {
    table: "work_order",
    scope: "site_id",
    ops: ["create", "update", "command"],
    writable: [
      "title",
      "work_type",
      "sub_type_id",
      "description",
      "estimated_hours",
      ...labourPlanFields,
      // Assignment and scheduling (#157, WO rules 7 and 8): by field, so two
      // Planners' schedule edits clash in the Conflict Inbox (WO rule 19).
      ...planFields,
    ],
    // Hum gives the priority on create from the urgency (WO rule 6); a
    // Planner's override comes only as a whole command.
    createOnly: [
      "asset_id",
      "location_id",
      "status",
      "urgency",
      "follow_up_of",
      // A follow-up raised from a checklist step (#171), which a person on
      // the work may raise too; `checkWorkOrderCreate` judges which.
      "follow_up_step_id",
    ],
    updateOnly: ["estimated_cost"],
    needs: "editWorkOrders",
    creates: ["planWorkOrders", "startAndCompleteWork"],
    commands: workOrderCommandAction,
  },
  {
    table: "work_order_part_reservation",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  {
    table: "work_order_part_pick",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  {
    table: "part_movement",
    scope: "site_id",
    ops: ["create"],
    needs: ["issueParts", "returnParts"],
    writable: [
      "part_bin_id",
      "quantity",
      "work_order_id",
      "checkpoint_id",
      "asset_id",
      "cost_centre",
      "reason",
      "seen_on_hand",
      "issue_id",
      "seen_returned",
      "serial_number",
    ],
  },
  {
    table: "part_bin_count",
    scope: "site_id",
    ops: ["create"],
    needs: "recordBinCount",
    writable: ["part_bin_id", "quantity", "balance_version", "reason"],
    hidden: ["unit_cost", "variance"],
  },
  {
    table: "serial_spare_repair_cycle",
    scope: "site_id",
    ops: ["create"],
    writable: ["original_issue_id", "repair_work_order_id"],
    needs: "inspectSerialSpare",
  },
  {
    table: "serial_spare_action",
    scope: "site_id",
    ops: ["create"],
    writable: ["cycle_id", "outcome"],
    needs: "inspectSerialSpare",
    hidden: ["passing_kind", "passing_outcome"],
  },
  {
    table: "part_site_cost",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  {
    table: "part_bin",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  {
    table: "part_transfer_site",
    scope: "site_id",
    ops: ["command"],
    writable: [],
    needs: "dispatchPartTransfers",
    commands: {
      dispatch_part_transfer: "dispatchPartTransfers",
      receive_part_transfer: "receivePartTransfers",
    },
  },
  // A site's priority table and targets, so a phone's preview matches Hum's.
  // Admins change them on the web only.
  {
    table: "site_priority_setting",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  // A site's hold reasons (#158), so a phone offers the list offline.
  // Admins change them on the web only.
  {
    table: "site_hold_reasons",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  // Each hold (#158): made, ended and undone only by work order commands.
  {
    table: "work_order_hold",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  {
    table: "work_order_time",
    scope: "site_id",
    ops: ["create"],
    writable: [
      "work_order_id",
      "person_id",
      "kind",
      "started_at",
      "ended_at",
      "stop_reason",
      "category",
    ],
    needs: "startAndCompleteWork",
  },
  // A work order's close-out (#162, WO rule 11): typed by field, so two
  // people's edits clash in the Conflict Inbox (WO rule 19). Its id is the
  // work order's: the first phone to send it makes it, later ones edit it.
  // Confirming comes only as a whole command naming what the person saw.
  {
    table: "work_order_closeout",
    scope: "site_id",
    ops: ["create", "update", "command"],
    writable: ["problem", "cause", "remedy", "parts_used", "note", "component"],
    needs: "startAndCompleteWork",
    commands: closeOutCommandAction,
  },
  // Hum's AI draft of a close-out (#165) and every decision on its fields
  // (AI rule 6): drafted on the server, pulled so the phone shows the
  // proposal and who decided offline. Confirming and dismissing come as
  // close-out commands.
  {
    table: "closeout_draft",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  {
    table: "closeout_ai_field",
    scope: "site_id",
    ops: [],
    writable: [],
    addOnly: true,
  },
  // A route work order's stops (#522), in walking order: only the PM code
  // writes them, while the cycle is open.
  {
    table: "work_order_checkpoint",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  // A work order's checklist steps (#171): built by a Planner on the web,
  // pulled so a phone runs the checklist with no signal.
  {
    table: "checklist_step",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  // Each result on a step (#171, WO rule 22): only ever added, never a clash;
  // the first to reach Hum counts and both stay. Judged by
  // `applyChecklistResult`; one after the sign-off waits in the review queue.
  {
    table: "checklist_result",
    scope: "site_id",
    ops: ["create"],
    writable: [
      "work_order_id",
      "step_id",
      "outcome",
      "reading",
      "note",
      "recorded_at",
    ],
    needs: "startAndCompleteWork",
    addOnly: true,
  },
  // A route stop done or skipped with a reason (#522): only ever added, the
  // first to reach Hum counts. Judged by `applyCheckpointResult`; one after
  // Close or Cancel waits in the review queue.
  {
    table: "checkpoint_result",
    scope: "site_id",
    ops: ["create"],
    writable: [
      "work_order_id",
      "checkpoint_id",
      "status",
      "reason",
      "recorded_at",
    ],
    needs: "startAndCompleteWork",
    addOnly: true,
  },
  // The checklist's one sign-off (#171), by the person who completed it.
  {
    table: "checklist_signoff",
    scope: "site_id",
    ops: ["create"],
    writable: ["work_order_id", "signed_at"],
    needs: "startAndCompleteWork",
    addOnly: true,
  },
  // What people decided about a failed step or an out-of-range reading
  // (#1701): only ever added. Judged by `applyFindingResponse`.
  {
    table: "checklist_finding_response",
    scope: "site_id",
    ops: ["create"],
    writable: [
      "work_order_id",
      "result_id",
      "kind",
      "linked_work_order_id",
      "reason",
      "decided_at",
    ],
    needs: ["startAndCompleteWork", "planWorkOrders"],
    addOnly: true,
  },
  // Another reading for an abnormal one, or the waiver of that (#1703): only
  // ever added. Judged by `applyFindingRecheck`: a waiver takes the right to
  // Close. A phone from before it keeps the rows unread and shows the finding
  // still open.
  {
    table: "checklist_finding_recheck",
    scope: "site_id",
    ops: ["create"],
    writable: [
      "work_order_id",
      "result_id",
      "kind",
      "reading",
      "reason",
      "recorded_at",
    ],
    needs: ["startAndCompleteWork", "closeWorkOrders"],
    addOnly: true,
  },
  // What people said about temporary fixes (#1726): only ever added, judged by
  // `applyTemporaryFix`, which asks for each kind's own row. `seen_status` is
  // of the work order the statement is judged by: the repair, for a link or an
  // answer. Queue a mark or an answer before the Complete it belongs with.
  {
    table: "temporary_fix_record",
    scope: "site_id",
    ops: ["create"],
    writable: [
      "work_order_id",
      "round",
      "kind",
      "repair_id",
      "repair_round",
      "answer",
      "replaces",
      "reason",
      "decided_at",
    ],
    needs: ["startAndCompleteWork", "planWorkOrders", "closeWorkOrders"],
    addOnly: true,
  },
  // An other cost on a work order (#416, rule 5): only ever added, from a
  // phone with no signal too, judged by `applyOtherCost`. One after Close or
  // Cancel waits in the review queue. A Supervisor's correction is online only.
  {
    table: "work_order_other_cost",
    scope: "site_id",
    ops: ["create"],
    writable: [
      "work_order_id",
      "description",
      "amount",
      "category_key",
      "receipt_media_id",
      "recorded_at",
    ],
    needs: "addOtherCost",
    addOnly: true,
  },
  // A site's other-cost categories (#416), so a phone offers them offline.
  // Admins change them on the web only.
  {
    table: "site_other_cost_setting",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  {
    table: "site_labour_setting",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  // A site's close-out fields per work type and its lists (#162), so a
  // phone checks and offers them offline. Admins change them on the web only.
  {
    table: "site_closeout_setting",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  {
    table: "site_shift",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  {
    table: "site_crew",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  // The site's contractor guests (#176), to assign as another person on the
  // work: pull adds `person_name` and `active`, never an email. A guest
  // pulls only their own row.
  { table: "site_guest", scope: "site_id", ops: [], writable: [] },
  // Who belongs to the site, with their name and roles only (pull adds
  // `person_name` and `active`; never an email), to pick a lead and others.
  {
    table: "site_member",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  {
    table: "work_order_event",
    scope: "site_id",
    ops: [],
    writable: [],
    addOnly: true,
  },
  // Locked weeks (#175): locked and unlocked online only, by the Planner.
  // Phones read the lock, its baselines, the changes recorded against them
  // and every lock and unlock to show the week and its report offline.
  {
    table: "planner_week",
    scope: "site_id",
    ops: [],
    writable: [],
  },
  {
    table: "planner_week_baseline",
    scope: "site_id",
    ops: [],
    writable: [],
    addOnly: true,
  },
  {
    table: "planner_week_change",
    scope: "site_id",
    ops: [],
    writable: [],
    addOnly: true,
  },
  {
    table: "planner_week_event",
    scope: "site_id",
    ops: [],
    writable: [],
    addOnly: true,
  },
  // A comment on a work order, request or asset (#415, Comments rules 1 to
  // 11): posted as one create that carries its first words. Only ever
  // added, so it never clashes (rule 5); judged by `applyComment`. Pull
  // sends a Requester only the messages to them on their own request.
  {
    table: "comment",
    scope: "site_id",
    ops: ["create"],
    writable: [
      "work_order_id",
      "request_id",
      "asset_id",
      "purchase_order_id",
      "to_requester",
      "body",
      "mentions",
    ],
    createOnly: ["photos"],
    needs: "commentOnRecords",
    addOnly: true,
  },
  // Each later version of a comment: an edit within 15 minutes of the
  // comment reaching Hum, or a withdrawal at any time (rule 6). Judged by
  // `applyCommentVersion`; pull sends earlier versions only to Supervisors,
  // Managers and Admins.
  {
    table: "comment_version",
    scope: "site_id",
    ops: ["create"],
    writable: ["comment_id", "kind", "body", "mentions"],
    needs: "commentOnRecords",
    addOnly: true,
  },
  // A photo or recording on a work order (#160): its details only, made once
  // on the phone. Its bytes go up over the media parts route and never sync;
  // Hum stamps it verified there.
  {
    table: "media",
    scope: "site_id",
    ops: ["create"],
    writable: [
      "work_order_id",
      "request_id",
      "kind",
      "mime_type",
      "byte_size",
      "part_size",
      "part_count",
      "duration_ms",
      "digest",
      // A comment's photo (#415, Comments rule 4): on the comment's work
      // order, judged by the comment's author and `commentOnRecords`.
      "comment_id",
      // A recording's waveform (#282): 48 amplitudes, sent up once. Pull
      // never sends them back (AI rule 9); `/api/media/:id/peaks` answers
      // them to the people who may play the recording.
      "peaks",
    ],
    hidden: ["peaks"],
    needs: ATTACH_MEDIA_ACTIONS,
  },
  // A request from a label (#167, #287). Sync creates are only for an offline
  // report from someone who may send from the app (Roles rule 7, #905). Link
  // and sender hashes stay on the server, and so does `from_staff`, which only
  // keeps staff off the open link limits.
  // A Planner's approve, merge or reject is a whole command (#168).
  {
    table: "request",
    scope: "site_id",
    // A signed-in sender edits their own request's text while it is Sent
    // (#304): `decide` checks the sender and their current role.
    ops: ["create", "command", "update"],
    writable: ["description"],
    createOnly: ["label_token"],
    needs: "triageRequests",
    commands: requestCommandAction,
    hidden: ["token_hash", "device_hash", "ip_hash", "from_staff"],
  },
  {
    table: "pm",
    scope: "site_id",
    hidden: [
      "schedule",
      "next_check_on",
      "meter_adjustment",
      "last_completed_at",
    ],
    ops: ["command"],
    writable: [],
    needs: "skipPmCycle",
    commands: { skip: "skipPmCycle" },
  },
  {
    table: "pm_cycle_outcome",
    scope: "site_id",
    ops: [],
    writable: [],
    addOnly: true,
  },
  { table: "meter", scope: "site_id", ops: [], writable: [] },
  {
    table: "meter_reading",
    scope: "site_id",
    ops: ["create"],
    writable: ["meter_id", "work_order_id", "value", "source", "recorded_at"],
    // Hum's own note of an event still to tell (#1502).
    hidden: ["recorded_owed"],
    needs: "recordMeterReading",
    addOnly: true,
  },
  {
    table: "meter_decision",
    scope: "site_id",
    ops: [],
    writable: [],
    addOnly: true,
  },
] as const satisfies readonly SyncedTable[];

/** Every table Hum syncs. */
export type SyncedTableName = (typeof REGISTRY)[number]["table"];

export const SYNC_REGISTRY: readonly (SyncedTable & {
  table: SyncedTableName;
})[] = REGISTRY;

export function needsFor(
  entry: Extract<SyncedTable, { needs: unknown }>,
  op: Op,
): Needs {
  return op === "create" && entry.creates ? entry.creates : entry.needs;
}
