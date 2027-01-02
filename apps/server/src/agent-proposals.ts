import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import { t } from "@hum/i18n/server";
import { recordText } from "@hum/i18n/session";
import {
  type Action,
  type AgentKind,
  type AgentOwnProposal,
  type AgentOwnProposals,
  type AgentProposalClosedAs,
  type AgentProposalConfirm,
  type AgentProposalDecided,
  type AgentProposalDecision,
  type AgentProposalDetail,
  type AgentProposalEarlier,
  type AgentProposalError,
  type AgentProposalField,
  type AgentProposalKind,
  type AgentProposalPlace,
  type AgentProposalQueue,
  type AgentProposalRecord,
  type AgentProposalReject,
  type AgentProposalReturnedAs,
  type AgentProposalRow,
  type AgentProposalSource,
  type AgentProposalSourceRef,
  type AgentProposalState,
  type AgentProposalUrgency,
  type AgentProposalView,
  type AgentProposeError,
  type AgentTriageProposal,
  type AgentWritten,
  type AssetChanges,
  type AssetError,
  type AssetFieldValue,
  type AssetState,
  agentHolds,
  agentProposalKinds,
  agentProposeReason,
  agentTextFields,
  COMMENT_EDIT_MS,
  type CommentRefusal,
  closedLine,
  confirmedState,
  formatAssetValue,
  GRANT_ACTIONS,
  type GrantAction,
  grantNeeds,
  isCommentProposal,
  isCreateProposal,
  isLocked,
  isPriority,
  isProposalFieldOf,
  isWorkType,
  type LaterWrite,
  type LocationChanges,
  type LocationError,
  type LocationRow,
  locationNameProblem,
  locationProposalFields,
  type MeterFlag,
  moveFrom,
  type NewAsset,
  type NewLocation,
  optionalText,
  type PlanChanges,
  type Priority,
  type PriorityChange,
  type ProposalFieldValue,
  type ProposalOutcome,
  type ProposalTarget,
  type ProposalValue,
  type ProposalValuePart,
  planFields,
  proposalActions,
  proposalNeedsUrgency,
  proposalOutcome,
  proposalTarget,
  type RecordProposals,
  type RequestState,
  type Role,
  readsGrant,
  readsProposalKind,
  requestDescriptionProblem,
  requestProposalFields,
  rolesThatConfirm,
  sameProposalValue,
  seesCommentHistory,
  sortProposalFields,
  statusActions,
  type TriageDecision,
  type TriageError,
  type Urgency,
  urgencies,
  type WordsBy,
  type WorkOrderChanges,
  type WorkOrderError,
  type WorkOrderProblem,
  type WorkOrderStatus,
  type WorkType,
  whatChanges,
  workOrderFieldsProblem,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actAs,
  actingRole,
  type HeldRoles,
  heldAt,
  heldList,
  mayDo,
  personRoles,
  rolesAt,
  rolesOf,
  siteVisibleTo,
} from "./access.ts";
import {
  type CommentNow,
  commentRefusal,
  commentValues,
  commentWordsOf,
  type ProgramComment,
  type ProgramWords,
  readCommentNow,
  readCommentVersionWords,
  tells,
  trimWords,
  writeProgramComment,
} from "./agent-comments.ts";
import {
  proposalNames,
  requestWordsOf,
  type StoredValues,
  wordsOfOrders,
} from "./agent-fields.ts";
import {
  GRANT_CHECKS,
  type GrantCheck,
  REVIEWED_CHECKS,
} from "./agent-policy.ts";
import {
  lockedReadingContext,
  type ProposedReading,
  readingContext,
  readingOf,
  readingValues,
  recordReading,
  type SavedReading,
} from "./agent-readings.ts";
import {
  type ProposedRequest,
  type RequestRaiseError,
  raiseProposed,
  raiseRequest,
} from "./agent-requests.ts";
import {
  editedMove,
  moveOptions,
  moveValues,
  runMove,
  type StatusMove,
  storedMove,
} from "./agent-status.ts";
import type { AgentCaller } from "./agents.ts";
import {
  applyAssetUpdate,
  assetCreateValues,
  assetRefusal,
  readAssetChanges,
  readNewAsset,
  writeNewAsset,
} from "./assets.ts";
import { workOrderCreateAction } from "./checklists.ts";
import { type CloseOutDrafting, NO_DRAFTING } from "./close-out.ts";
import { holdUndo, releaseUndo, undoLeft, undoWindow } from "./conflicts.ts";
import { canOpenDocument } from "./documents.ts";
import { emitEvent } from "./events.ts";
import { shapeKeyError } from "./key-errors.ts";
import { answerOnce, type SavedAnswer, savedJson } from "./key-requests.ts";
import {
  applyLocationUpdate,
  readLocationFields,
  treeRefusal,
  writeNewLocation,
} from "./locations.ts";
import { processNameplateProofs } from "./nameplate.ts";
import { canRead } from "./notifications.ts";
import { requestRefusal } from "./requests.ts";
import { applyTriageDecision, triageRefusal } from "./triage.ts";
import { REVIEW_UNDO_GRACE_MS, REVIEW_UNDO_TRIP_MS } from "./undo-time.ts";
import {
  applyPriorityChange,
  applyWorkOrderUpdate,
  givenPriority,
  insertWorkOrder,
  readWorkOrderChanges,
  refusal,
  type WorkOrderInput,
  type WorkOrderRow,
} from "./work-orders.ts";

/**
 * Outside agents' proposals (#572; AI rules 2, 3, 6 and 7). An agent's call
 * to the work order create, edit or priority route lands here, never in the
 * work orders service: it is tried as the agent in a savepoint that rolls
 * back, so it is refused exactly as a person in its role would be, then
 * kept as a proposal. A person whose role could make the same change
 * confirms, edits or rejects it. The decision is recorded first and written
 * as that person when its Undo closes (`finalizeDue`); a confirmed create is
 * written at once.
 */

type Db = Pool | PoolClient;

/** Who sends a proposal back to waiting when it can't be written as decided. */
export const AGENT_PROPOSALS_ACTOR = "system:agent-proposals";

const PAGE = 50;
const FINALIZE_BATCH = 50;
const EARLIER = 5;
const WAITS_FOR = 3;

type Status = "waiting" | "confirmed" | "rejected" | "closed";

interface Decision {
  values: StoredValues;
  outcomes: Record<string, ProposalOutcome>;
  versions: Record<string, number>;
  urgency?: Urgency;
  priority?: Priority;
  /** A reading's flag as the person confirmed it (#1472). */
  flag?: MeterFlag | null;
}

/** The record a proposal links, by its column (#575). */
type Links = Partial<
  Record<
    | "work_order_id"
    | "asset_id"
    | "location_id"
    | "request_id"
    | "meter_id"
    | "comment_id",
    string
  >
>;

const MOVE_OUTCOME_CHANGED = "move_outcome_changed";

interface ProposalRow {
  id: string;
  site_id: string;
  agent_id: string;
  agent_key_id: string;
  acting_role: Role;
  acting_company: boolean;
  kind: AgentProposalKind;
  work_order_id: string | null;
  asset_id: string | null;
  location_id: string | null;
  request_id: string | null;
  meter_id: string | null;
  comment_id: string | null;
  proposed: StoredValues;
  base: StoredValues;
  base_versions: Record<string, number>;
  reason: string;
  sources: AgentProposalSourceRef[];
  status: Status;
  pending: "confirm" | "reject" | null;
  decided_by: string | null;
  decided_at: Date | null;
  decision: Decision | null;
  decision_reason: string | null;
  closed_as: AgentProposalClosedAs | null;
  undo_until: Date | null;
  undo_held_until: Date | null;
  returned_as: AgentProposalReturnedAs | typeof MOVE_OUTCOME_CHANGED | null;
  saved_versions: Record<string, number> | null;
  field_versions: Record<string, number>;
  created_at: Date;
  agent_name: string;
  agent_kind: AgentKind;
  key_ending: string;
  key_revoked_at: Date | null;
  read_only_at: Date | null;
  read_only_by_name: string | null;
  acts_for_name: string | null;
  acts_for_ended_at: Date | null;
  live_keys: number;
  site_code: string;
  decided_name: string | null;
  wo_code: string | null;
  wo_title: string | null;
  wo_status: WorkOrderStatus | null;
  as_code: string | null;
  as_name: string | null;
  as_state: AssetState | null;
  lo_code: string | null;
  lo_name: string | null;
  lo_key: string | null;
  rq_state: RequestState | null;
  rq_decided_by: string | null;
  rq_decided_by_name: string | null;
  rq_decided_at: Date | null;
  rq_text: string | null;
  /** The program whose words the work order's title or the request are (#1475). */
  title_by?: WordsBy;
  rq_place: string | null;
  rq_asset_id: string | null;
  me_name: string | null;
}

const PROPOSAL_SQL = `SELECT p.*, a.name AS agent_name, ag.kind AS agent_kind, k.last_four AS key_ending,
    k.revoked_at AS key_revoked_at, ag.read_only_at, ro.name AS read_only_by_name,
    af.name AS acts_for_name, af.access_ended_at AS acts_for_ended_at,
    (SELECT count(*) FROM agent_key lk WHERE lk.agent_id = p.agent_id
       AND lk.revoked_at IS NULL AND lk.deleted_at IS NULL)::int AS live_keys,
    coalesce(s.code, s.name) AS site_code,
    d.name AS decided_name, w.code AS wo_code, w.title AS wo_title, w.status AS wo_status,
    sa.code AS as_code, sa.name AS as_name, sa.state AS as_state,
    sl.code AS lo_code, sl.name AS lo_name, sl.name_message_key AS lo_key,
    r.state AS rq_state, r.decided_by AS rq_decided_by,
    r.decided_by_name AS rq_decided_by_name, r.decided_at AS rq_decided_at,
    left(r.description, 120) AS rq_text, coalesce(ra.code, rl.code, rl.name) AS rq_place,
    r.asset_id AS rq_asset_id, me.name AS me_name
  FROM agent_proposal p
  JOIN person a ON a.id = p.agent_id
  JOIN agent ag ON ag.id = p.agent_id
  LEFT JOIN person ro ON ro.id = ag.read_only_by
  LEFT JOIN person af ON af.id = ag.acts_for_id
  JOIN agent_key k ON k.id = p.agent_key_id
  JOIN site s ON s.id = p.site_id
  LEFT JOIN person d ON d.id = p.decided_by
  LEFT JOIN work_order w ON w.id = p.work_order_id
  LEFT JOIN asset sa ON sa.id = p.asset_id
  LEFT JOIN location sl ON sl.id = p.location_id
  LEFT JOIN request r ON r.id = p.request_id
  LEFT JOIN asset ra ON ra.id = r.asset_id
  LEFT JOIN location rl ON rl.id = r.location_id
  LEFT JOIN meter me ON me.id = p.meter_id`;

/** The work order's values a proposal can change, and their versions. */
interface OrderRow {
  id: string;
  site_id: string;
  code: string;
  status: WorkOrderStatus;
  values: Record<string, ProposalFieldValue>;
  field_versions: Record<string, number>;
}

const ORDER_SQL = `SELECT w.id, w.site_id, w.code, w.status, w.field_versions,
    jsonb_build_object(
      'status',w.status, 'title', w.title, 'work_type', w.work_type, 'sub_type_id', w.sub_type_id,
      'description', w.description, 'estimated_hours', w.estimated_hours::float8,
      'scheduled_day', w.scheduled_day::text, 'scheduled_shift_id', w.scheduled_shift_id,
      'scheduled_start_time', w.scheduled_start_time, 'lead_id', w.lead_id,
      'assignee_ids', w.assignee_ids, 'crew_id', w.crew_id, 'priority', w.priority
    ) AS values
  FROM work_order w`;

// i18n-ignore: SQL
const SHARE_ORDER = "FOR SHARE OF w";
// i18n-ignore: SQL
const WRITE_ORDER = "FOR NO KEY UPDATE OF w";

async function readOrder(
  db: Db,
  id: string,
  lock = "",
): Promise<OrderRow | null> {
  const res = await db.query<OrderRow>(
    `${ORDER_SQL} WHERE w.id = $1 AND w.undone_at IS NULL ${lock}`,
    [id],
  );
  return res.rows[0] ?? null;
}

/** An asset's or location's values a change can propose, and their versions (#575). */
interface RecordNow {
  id: string;
  site_id: string;
  code: string | null;
  /** An asset's state; null for a location. */
  state: AssetState | null;
  values: Record<string, ProposalFieldValue>;
  field_versions: Record<string, number>;
}

const RECORD_NOW_SQL = {
  asset: `SELECT a.id, a.site_id, a.code, a.state, a.field_versions,
      jsonb_build_object(
        'name', a.name, 'code', a.code, 'asset_type_id', a.asset_type_id,
        'make', a.make, 'model', a.model, 'serial_number', a.serial_number,
        'installed_on', a.installed_on::text, 'field_values', a.field_values
      ) AS values
    FROM asset a WHERE a.id = $1 AND a.deleted_at IS NULL AND a.undone_at IS NULL`,
  location: `SELECT l.id, l.site_id, l.code, NULL AS state, l.field_versions,
      jsonb_build_object('name', l.name, 'code', l.code, 'parent_id', l.parent_id) AS values,
      l.name_message_key AS key
    FROM location l WHERE l.id = $1 AND l.deleted_at IS NULL AND l.undone_at IS NULL`,
} as const;

// i18n-ignore: SQL
const WRITE_RECORD = {
  asset: "FOR NO KEY UPDATE OF a",
  location: "FOR NO KEY UPDATE OF l",
};

/**
 * An asset or location as a change reads it, or null when gone. Locked
 * as the write itself locks it, so a confirm and a person's edit or
 * retire queue behind each other rather than upgrade a share lock.
 */
async function readRecordNow(
  db: Db,
  target: "asset" | "location",
  id: string,
  lock = false,
): Promise<RecordNow | null> {
  const res = await db.query<RecordNow & { key?: string | null }>(
    `${RECORD_NOW_SQL[target]} ${lock ? WRITE_RECORD[target] : ""}`,
    [id],
  );
  const row = res.rows[0];
  if (!row) return null;
  // A starter location's name reads in the reader's language, as its edit compares it.
  if (target === "location")
    row.values.name = recordText(row.key ?? null, String(row.values.name));
  return row;
}

/** What a change proposal is about now: a work order, asset or location; null for any other kind. */
async function currentOf(
  db: Db,
  row: Pick<ProposalRow, "kind" | "work_order_id" | "asset_id" | "location_id">,
): Promise<Pick<RecordNow, "id" | "values" | "field_versions"> | null> {
  switch (row.kind) {
    case "status_move":
    case "change":
    case "priority":
      return row.work_order_id ? readOrder(db, row.work_order_id) : null;
    case "asset_change":
      return row.asset_id ? readRecordNow(db, "asset", row.asset_id) : null;
    case "location_change":
      return row.location_id
        ? readRecordNow(db, "location", row.location_id)
        : null;
    default:
      return null;
  }
}

/** Proposals, each naming the program whose words its record is shown by. */
async function queryProposals(
  db: Db,
  sql: string,
  params: unknown[],
): Promise<{ rows: ProposalRow[] }> {
  const { rows } = await db.query<ProposalRow>(sql, params);
  const orders = await wordsOfOrders(
    db,
    rows.flatMap((row) => row.work_order_id ?? []),
  );
  const requests = await requestWordsOf(
    db,
    rows.flatMap((row) => row.request_id ?? []),
  );
  return {
    rows: rows.map((row) => {
      const by =
        proposalTarget(row.kind) === "request"
          ? row.request_id && requests.get(row.request_id)
          : row.work_order_id &&
            orders.title(row.work_order_id, row.wo_title ?? "");
      return by ? { ...row, title_by: by } : row;
    }),
  };
}

async function readProposal(db: Db, id: string): Promise<ProposalRow | null> {
  const res = await queryProposals(db, `${PROPOSAL_SQL} WHERE p.id = $1`, [id]);
  return res.rows[0] ?? null;
}

/**
 * Locks a proposal, then reads it. One locking read isn't enough: after a wait
 * Postgres re-reads the proposal but not the joined name of who decided it.
 */
async function lockProposal(
  db: PoolClient,
  id: string,
): Promise<ProposalRow | null> {
  await db.query("SELECT 1 FROM agent_proposal WHERE id = $1 FOR UPDATE", [id]);
  return readProposal(db, id);
}

/** The fields a proposal carries, in its kind's order; a create's urgency is not one. */
function fieldsOf(
  row: Pick<ProposalRow, "kind" | "proposed">,
): AgentProposalField[] {
  return sortProposalFields(
    Object.keys(row.proposed).filter((f) => isProposalFieldOf(row.kind, f)),
    row.kind,
  );
}

function leftEmpty(value: ProposalFieldValue | undefined): boolean {
  return (
    value == null ||
    (typeof value === "object" && Object.keys(value).length === 0)
  );
}

function changedSince(
  row: ProposalRow,
  current: Pick<OrderRow, "field_versions" | "values">,
  field: AgentProposalField,
): boolean {
  return (
    (current.field_versions[field] ?? 0) > (row.base_versions[field] ?? 0) &&
    !sameProposalValue(
      current.values[field] ?? null,
      row.proposed[field] ?? null,
    )
  );
}

function actionsOf(row: Pick<ProposalRow, "kind" | "proposed">): Action[] {
  return proposalActions(row.kind, fieldsOf(row), row.proposed.action);
}

function mayDoAll(held: HeldRoles, actions: readonly Action[]): boolean {
  return actions.every((a) => mayDo(held, a));
}

function versionsOf(
  fields: readonly string[],
  versions: Record<string, number>,
): Record<string, number> {
  return Object.fromEntries(fields.map((f) => [f, versions[f] ?? 0]));
}

/** A value as the work order stores it: trimmed title, blank description as none. */
function stored(
  field: AgentProposalField,
  value: ProposalFieldValue,
): ProposalFieldValue {
  if (field === "title" && typeof value === "string") return value.trim();
  if (field === "description")
    return optionalText(typeof value === "string" ? value : null);
  return value ?? null;
}

const PLAN_LIST = `ARRAY[${planFields.map((f) => `'${f}'`).join(", ")}]`;

/** Site lists, by the Role table row a person holds at each, for `confirmableSql`. */
export interface ConfirmSites {
  plan: string[];
  edit: string[];
  override: string[];
  /** Where they may add and edit assets and locations (#575). */
  assets: string[];
  /** Where they may triage requests (#575). */
  triage: string[];
  /** Where they may record meter readings (#1472). */
  readings: string[];
  moves: Record<string, string[]>;
  /** Where they may comment (#1473): new ones, and edits, as the client reads each. */
  comments: string[];
  commentEdits: string[];
  commentWithdrawals: string[];
  /** Where they may send requests (#1475). */
  requests: string[];
}

/**
 * SQL: proposal `p` is one a person could confirm at sites `$plan`,
 * `$edit`, `$override`, `$assets`, `$triage`, `$readings`, `$comments`,
 * `$commentEdits`, `$commentWithdrawals` and `$requests` (uuid arrays where they hold each row), as
 * `proposalActions` decides. A triage proposal whose request is no longer Sent
 * counts as closed from that moment (#575).
 */
export function confirmableSql(
  plan: string,
  edit: string,
  override: string,
  assets: string,
  triage: string,
  readings: string,
  comments: string,
  commentEdits: string,
  requests: string,
  moves: string,
  commentWithdrawals: string,
): string {
  return `(
    (p.kind = 'create' AND p.site_id = ANY(${plan}))
    OR (p.kind = 'priority' AND p.site_id = ANY(${override}))
    OR (p.kind = 'change'
        AND (p.site_id = ANY(${plan}) OR NOT EXISTS (
              SELECT 1 FROM jsonb_object_keys(p.proposed) k WHERE k = ANY(${PLAN_LIST})))
        AND (p.site_id = ANY(${edit}) OR NOT EXISTS (
              SELECT 1 FROM jsonb_object_keys(p.proposed) k WHERE k <> ALL(${PLAN_LIST}))))
    OR (p.kind IN ('asset_create', 'asset_change', 'location_create', 'location_change')
        AND p.site_id = ANY(${assets}))
    OR (p.kind = 'triage' AND p.site_id = ANY(${triage})
        AND EXISTS (SELECT 1 FROM request q WHERE q.id = p.request_id AND q.state = 'sent'))
    OR (p.kind='status_move' AND (${moves}::jsonb -> (p.proposed->>'action')) ? p.site_id::text)
    OR (p.kind = 'meter_reading' AND p.site_id = ANY(${readings}))
    OR (p.kind = 'comment' AND p.site_id = ANY(${comments}))
    OR (p.kind = 'comment_edit' AND p.site_id = ANY(${commentEdits}))
    OR (p.kind = 'comment_withdraw' AND p.site_id = ANY(${commentWithdrawals}))
    OR (p.kind = 'request_create' AND p.site_id = ANY(${requests})))`;
}

/**
 * The `Agent proposals` row of Waiting for you (#572): proposals with no
 * decision at the sites given, that the person could confirm. Null when
 * they could confirm none anywhere, which hides the row.
 */
export async function waitingProposals(
  db: Db,
  sites: ConfirmSites,
): Promise<{ count: number; oldest: Date | null } | null> {
  const lists = [
    sites.plan,
    sites.edit,
    sites.override,
    sites.assets,
    sites.triage,
    sites.readings,
    sites.comments,
    sites.commentEdits,
    sites.requests,
  ];
  if (
    [...lists, sites.commentWithdrawals, ...Object.values(sites.moves)].every(
      (l) => l.length === 0,
    )
  )
    return null;
  const res = await db.query<{ count: number; oldest: Date | null }>(
    `SELECT count(*)::int AS count, min(p.created_at) AS oldest
     FROM agent_proposal p
     WHERE p.status = 'waiting' AND p.pending IS NULL
       AND ${confirmableSql("$1::uuid[]", "$2::uuid[]", "$3::uuid[]", "$4::uuid[]", "$5::uuid[]", "$6::uuid[]", "$7::uuid[]", "$8::uuid[]", "$9::uuid[]", "$10", "$11::uuid[]")}`,
    [...lists, sites.moves, sites.commentWithdrawals],
  );
  return res.rows[0] ?? { count: 0, oldest: null };
}

/** A cited record the person can read, as they see it; null when they can't. */
async function sourceFor(
  db: Db,
  personId: string,
  ref: AgentProposalSourceRef,
): Promise<AgentProposalSource | null> {
  const titled = async (sql: string) => {
    const res = await db.query<{ code: string | null; title: string }>(sql, [
      ref.id,
    ]);
    const row = res.rows[0];
    if (!row) return null;
    const title_by =
      ref.kind === "work_order"
        ? (await wordsOfOrders(db, [ref.id])).title(ref.id, row.title)
        : ref.kind === "request"
          ? (await requestWordsOf(db, [ref.id])).get(ref.id)
          : undefined;
    return {
      ...ref,
      code: row.code,
      title: row.title,
      ...(title_by && { title_by }),
    };
  };
  switch (ref.kind) {
    case "work_order":
      return (await canRead(db, personId, "work_order", ref.id))
        ? titled("SELECT code, title FROM work_order WHERE id = $1")
        : null;
    case "asset":
      return (await canRead(db, personId, "asset", ref.id))
        ? titled("SELECT code, name AS title FROM asset WHERE id = $1")
        : null;
    case "request":
      return (await canRead(db, personId, "request", ref.id))
        ? titled(
            "SELECT NULL AS code, left(description, 120) AS title FROM request WHERE id = $1",
          )
        : null;
    case "document": {
      if (!(await canOpenDocument(db, personId, ref.id))) return null;
      const res = await db.query<{ title: string; key: string | null }>(
        "SELECT title, title_message_key AS key FROM document WHERE id = $1",
        [ref.id],
      );
      const row = res.rows[0];
      return row
        ? { ...ref, code: null, title: recordText(row.key, row.title) }
        : null;
    }
    case "location": {
      const res = await db.query<{
        site_id: string;
        code: string;
        name: string;
        key: string | null;
      }>(
        `SELECT l.site_id, l.code, l.name, l.name_message_key AS key
         FROM location l JOIN site s ON s.id = l.site_id
         WHERE l.id = $1 AND l.deleted_at IS NULL AND l.undone_at IS NULL AND s.deleted_at IS NULL`,
        [ref.id],
      );
      const row = res.rows[0];
      if (!row) return null;
      const held = heldAt(await personRoles(db, personId), row.site_id);
      return mayDo(held, "readSiteRecords")
        ? { ...ref, code: row.code, title: recordText(row.key, row.name) }
        : null;
    }
  }
}

/** Whether a cited record is the site's, or the whole company's, as an asset type's document is. */
async function sourceAtSite(
  db: Db,
  siteId: string,
  ref: AgentProposalSourceRef,
): Promise<boolean> {
  // Each kind is its table's name.
  const res = await db.query<{ site_id: string | null }>(
    `SELECT site_id FROM ${ref.kind} WHERE id = $1`,
    [ref.id],
  );
  const row = res.rows[0];
  return !!row && (row.site_id === null || row.site_id === siteId);
}

/** The people who could read and confirm it, never an agent, by name. */
async function confirmersAt(
  db: Db,
  siteId: string,
  actions: readonly Action[],
): Promise<string[]> {
  const res = await db.query<{ id: string; name: string }>(
    `SELECT p.id, p.name FROM person p JOIN site s ON s.organisation_id = p.organisation_id
     WHERE s.id = $1 AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM agent a WHERE a.id = p.id)
     ORDER BY p.name, p.id`,
    [siteId],
  );
  const roles = await rolesOf(
    db,
    res.rows.map((r) => r.id),
  );
  return res.rows
    .filter((r) => {
      const person = roles.get(r.id);
      if (!person) return false;
      const held = heldAt(person, siteId);
      return mayDo(held, "readSiteRecords") && mayDoAll(held, actions);
    })
    .map((r) => r.name);
}

async function value(
  db: Db,
  field: AgentProposalField,
  v: ProposalFieldValue | undefined,
  kind: AgentProposalKind,
  typeId: string | null = null,
): Promise<ProposalValue> {
  const given = v ?? null;
  const shown: ProposalValue = {
    value: given,
    names: await proposalNames(db, field, given, kind),
  };
  if (field === "field_values")
    shown.parts = await valueParts(db, typeId, given);
  return shown;
}

/**
 * An asset's extra field values as shown, one line each, as the asset page
 * shows them (#575): the type's live fields in order, then its removed ones,
 * newest removed first. A value for a field the type never had isn't shown.
 */
async function valueParts(
  db: Db,
  typeId: string | null,
  values: ProposalFieldValue,
): Promise<ProposalValuePart[]> {
  if (!values || typeof values !== "object" || Array.isArray(values)) return [];
  const res = typeId
    ? await db.query<{
        fields: Array<{
          id: string;
          name: string;
          kind: "text" | "number" | "date" | "boolean" | "choice";
          unit?: string;
          options?: Array<{
            id: string;
            label: string;
            removedAt?: string | null;
          }>;
          removedAt?: string | null;
        }>;
      }>("SELECT fields FROM asset_type WHERE id = $1", [typeId])
    : null;
  const all = res?.rows[0]?.fields ?? [];
  const fields = [
    ...all.filter((f) => !f.removedAt),
    ...all
      .filter((f) => f.removedAt)
      .sort((a, b) => (b.removedAt ?? "").localeCompare(a.removedAt ?? "")),
  ];
  const parts: ProposalValuePart[] = [];
  for (const field of fields) {
    const v = values[field.id];
    if (v === undefined) continue;
    parts.push({
      label: field.name,
      unit: field.unit ?? null,
      value: formatAssetValue(
        {
          kind: field.kind,
          unit: field.unit,
          options: field.options?.map((o) => ({
            id: o.id,
            label: o.label,
            removed: !!o.removedAt,
          })),
        },
        v as AssetFieldValue,
      ),
    });
  }
  return parts;
}

/**
 * The asset type a set of values belongs to: the type they name, else
 * `otherwise`. Each side of a proposal reads its values by its own type.
 */
function typeIn(
  values: StoredValues | undefined,
  otherwise: string | null,
): string | null {
  if (!values || !("asset_type_id" in values)) return otherwise;
  const id = values.asset_type_id;
  return typeof id === "string" ? id : null;
}

/** Location names from the top of the site down to `locationId`, with the last one. */
async function locationPath(
  db: Db,
  locationId: string,
): Promise<{
  here: { id: string; code: string; name: string } | null;
  path: string[];
}> {
  const path = await db.query<{
    id: string;
    code: string;
    name: string;
    key: string | null;
  }>(
    `WITH RECURSIVE up AS (
       SELECT id, parent_id, code, name, name_message_key, 0 AS depth FROM location WHERE id = $1
       UNION ALL
       SELECT l.id, l.parent_id, l.code, l.name, l.name_message_key, up.depth + 1
       FROM location l JOIN up ON l.id = up.parent_id)
     SELECT id, code, name, name_message_key AS key FROM up ORDER BY depth DESC`,
    [locationId],
  );
  const last = path.rows.at(-1);
  return {
    here: last
      ? { id: last.id, code: last.code, name: recordText(last.key, last.name) }
      : null,
    path: path.rows.map((l) => recordText(l.key, l.name)),
  };
}

/**
 * Where a create would put its record: a work order's asset or location,
 * an asset's location, a location's parent. Null for any other kind, and
 * for a location at the top of the site.
 */
async function placeOf(
  db: Db,
  row: ProposalRow,
): Promise<AgentProposalPlace | null> {
  if (row.kind === "asset_create" || row.kind === "location_create") {
    const at =
      row.kind === "asset_create"
        ? row.proposed.location_id
        : row.proposed.parent_id;
    if (typeof at !== "string") return null;
    const { here, path } = await locationPath(db, at);
    return here ? { asset: null, location: here, path } : null;
  }
  if (row.kind !== "create" && row.kind !== "request_create") return null;
  const assetId = row.proposed.asset_id as string | null;
  const asset = assetId
    ? ((
        await db.query<{
          id: string;
          code: string;
          name: string;
          location_id: string;
        }>("SELECT id, code, name, location_id FROM asset WHERE id = $1", [
          assetId,
        ])
      ).rows[0] ?? null)
    : null;
  const locationId = asset?.location_id ?? (row.proposed.location_id as string);
  const { here, path } = await locationPath(db, locationId);
  if (!here) return null;
  return {
    asset: asset ? { id: asset.id, code: asset.code, name: asset.name } : null,
    location: here,
    path,
  };
}

/** A work order create's or triage approve's urgency choice; null for any other kind. */
async function urgencyOf(
  db: Db,
  row: ProposalRow,
): Promise<AgentProposalUrgency | null> {
  if (!proposalNeedsUrgency(row.kind, row.proposed.decision)) return null;
  const assetId =
    row.kind === "triage"
      ? row.rq_asset_id
      : ((row.proposed.asset_id as string | null) ?? null);
  const options = [];
  for (const urgency of urgencies) {
    const given = await givenPriority(db, row.site_id, assetId, urgency, null);
    options.push({
      urgency,
      priority: given.priority,
      finish_by: given.finish_by,
    });
  }
  const rescored = assetId
    ? (
        await db.query<{ asset_code: string; at: Date }>(
          `SELECT a.code AS asset_code, e.created_at AS at
           FROM audit_entry e JOIN asset a ON a.id = e.record_id
           WHERE e.table_name = 'asset' AND e.record_id = $1 AND e.action = 'update'
             AND e.created_at > $2
             AND (e.before_value -> 'criticality') IS DISTINCT FROM (e.after_value -> 'criticality')
           ORDER BY e.created_at DESC, e.id DESC LIMIT 1`,
          [assetId, row.created_at],
        )
      ).rows[0]
    : undefined;
  return {
    suggested: suggestedUrgency(row),
    options,
    rescored: rescored
      ? { asset_code: rescored.asset_code, at: rescored.at.toISOString() }
      : null,
  };
}

function suggestedUrgency(row: Pick<ProposalRow, "proposed">): Urgency | null {
  const suggested = row.proposed.urgency;
  return urgencies.includes(suggested as Urgency)
    ? (suggested as Urgency)
    : null;
}

/** The record a proposal is about, as a person reads it; null for a create not yet confirmed. */
function recordOf(row: ProposalRow): AgentProposalRecord | null {
  switch (proposalTarget(row.kind)) {
    case "work_order":
      return row.work_order_id && row.wo_code !== null
        ? {
            id: row.work_order_id,
            code: row.wo_code,
            title: row.wo_title ?? "",
            ...(row.title_by && { title_by: row.title_by }),
            status: row.wo_status as WorkOrderStatus,
            target: "work_order",
          }
        : null;
    case "asset":
      return row.asset_id && row.as_code !== null
        ? {
            id: row.asset_id,
            code: row.as_code,
            title: row.as_name ?? "",
            status: row.as_state,
            target: "asset",
          }
        : null;
    case "location": {
      if (!row.location_id || row.lo_name === null) return null;
      const name = recordText(row.lo_key, row.lo_name);
      return {
        id: row.location_id,
        code: row.lo_code ?? name,
        title: name,
        status: null,
        target: "location",
      };
    }
    case "request":
      return row.request_id
        ? {
            id: row.request_id,
            code: row.rq_place ?? "",
            title: row.rq_text ?? "",
            ...(row.title_by && { title_by: row.title_by }),
            status: row.rq_state,
            target: "request",
          }
        : null;
  }
}

/**
 * A triage proposal still waiting (or confirmed inside its Undo) whose
 * request a person decided another way: closed from that moment, before
 * `finalizeDue` stores it (#575).
 */
function closedByRequest(row: ProposalRow): boolean {
  return (
    row.kind === "triage" &&
    row.status === "waiting" &&
    row.pending !== "reject" &&
    row.rq_state !== null &&
    row.rq_state !== "sent"
  );
}

/** A proposal as it reads: one closed by its request's decision reads closed, by who decided the request. */
function asShown(row: ProposalRow): ProposalRow {
  if (!closedByRequest(row)) return row;
  return {
    ...row,
    status: "closed",
    pending: null,
    closed_as: "request_decided",
    decided_by: row.rq_decided_by,
    decided_at: row.rq_decided_at,
    decided_name: row.rq_decided_by_name,
    decision: null,
    undo_until: null,
    undo_held_until: null,
  };
}

function stateOf(row: ProposalRow): AgentProposalState {
  if (row.status === "confirmed")
    return confirmedState(Object.values(row.decision?.outcomes ?? {}));
  return row.status;
}

/** What a person sees: a decision inside its Undo already reads as made; the agent still reads waiting. */
function shownState(row: ProposalRow): AgentProposalState {
  if (row.pending === "reject") return "rejected";
  if (row.pending === "confirm")
    return confirmedState(Object.values(row.decision?.outcomes ?? {}));
  return stateOf(row);
}

function decidedOf(row: ProposalRow): AgentProposalDecided | null {
  return row.decided_at
    ? { by_name: row.decided_name, at: row.decided_at.toISOString() }
    : null;
}

/** Who may see a proposal and decide it. */
interface Access {
  held: HeldRoles;
  agent: boolean;
  mayDecide: boolean;
}

async function isAgent(db: Db, personId: string): Promise<boolean> {
  const res = await db.query("SELECT 1 FROM agent WHERE id = $1", [personId]);
  return (res.rowCount ?? 0) > 0;
}

async function accessTo(
  db: Db,
  personId: string,
  row: ProposalRow,
): Promise<Access | null> {
  const held = heldAt(await personRoles(db, personId), row.site_id);
  if (!mayDo(held, "readSiteRecords")) return null;
  // A location is on its site (the trigger keeps it so): reading the site's records is enough.
  for (const [table, id] of [
    ["work_order", row.work_order_id],
    ["asset", row.asset_id],
    ["request", row.request_id],
  ] as const)
    if (id && !(await canRead(db, personId, table, id))) return null;
  const agent = await isAgent(db, personId);
  return { held, agent, mayDecide: !agent && mayDoAll(held, actionsOf(row)) };
}

/** A create not confirmed has no record to read: only those who could confirm it see it. */
function mayReadProposal(row: ProposalRow, access: Access): boolean {
  return (
    !isCreateProposal(row.kind) ||
    row.status === "confirmed" ||
    access.mayDecide
  );
}

/** `accessTo`, for a proposal the person may read; else why not. */
async function readerOf(
  db: Db,
  personId: string,
  row: ProposalRow,
): Promise<Access | { error: "not_found" | "role_refused" }> {
  const access = await accessTo(db, personId, row);
  if (!access) return { error: "not_found" };
  return mayReadProposal(row, access) ? access : { error: "role_refused" };
}

/** The proposal column that links each kind of record. */
const RECORD_LINK = {
  work_order: "work_order_id",
  asset: "asset_id",
  location: "location_id",
  request: "request_id",
} as const satisfies Record<ProposalTarget, string>;

/**
 * Whether the person reads the record as its own route does: a guest their
 * assigned work order only, a Requester none of these (#575).
 */
async function mayReadRecord(
  db: Db,
  personId: string,
  target: ProposalTarget,
  id: string,
): Promise<boolean> {
  if (target !== "location") return canRead(db, personId, target, id);
  const res = await db.query<{ site_id: string }>(
    `SELECT l.site_id FROM location l JOIN site s ON s.id = l.site_id
     WHERE l.id = $1 AND l.deleted_at IS NULL AND l.undone_at IS NULL AND s.deleted_at IS NULL`,
    [id],
  );
  const row = res.rows[0];
  if (!row) return false;
  const held = heldAt(await personRoles(db, personId), row.site_id);
  return mayDo(held, "readSiteRecords");
}

/** What one audit entry says of a proposal: its site, its state and the records it links. */
export type ProposalThen = Readonly<
  Pick<
    ProposalRow,
    | "site_id"
    | "kind"
    | "status"
    | "work_order_id"
    | "asset_id"
    | "location_id"
    | "request_id"
  >
>;

const STATUSES: Readonly<Record<Status, true>> = {
  waiting: true,
  confirmed: true,
  rejected: true,
  closed: true,
};
export const isProposalKind = (value: unknown): value is AgentProposalKind =>
  (agentProposalKinds as readonly unknown[]).includes(value);
export const isProposalStatus = (value: unknown): value is Status =>
  typeof value === "string" && Object.hasOwn(STATUSES, value);

/**
 * Whether the person may now read a proposal as it was `then`, by the rules
 * `detail` reads it by; `role_refused` is a create that made no record. Its one
 * word is all it gives, and it only reads: the service's own reads first make
 * decisions past their Undo final, which writes records as the person who
 * decided. A location removed since is gone to it, as to the location's readers,
 * and so is a kind or status Hum doesn't know: no rule says who reads that.
 */
export async function proposalReadable(
  db: Db,
  personId: string,
  id: string,
  then: ProposalThen,
): Promise<"readable" | "not_found" | "role_refused"> {
  const row = await readProposal(db, id);
  if (
    row?.site_id !== then.site_id ||
    !isProposalKind(then.kind) ||
    !isProposalStatus(then.status)
  )
    return "not_found";
  const { location_id } = then;
  if (
    location_id &&
    !(await mayReadRecord(db, personId, "location", location_id))
  )
    return "not_found";
  const reader = await readerOf(db, personId, { ...row, ...then });
  return "error" in reader ? reader.error : "readable";
}

/** Reviewed proposals keep their exact outcome even if the site turns review off. */
function hasExactMove(values: StoredValues): boolean {
  return (
    values.exact_move !== undefined ||
    (values.move === "complete" && values.status === "closed")
  );
}

/** One proposal as the person reads it; they may read the record (or, for a create, decide it). */
async function proposalView(
  db: Db,
  personId: string,
  stored: ProposalRow,
  access: Access,
  exactMove: boolean,
  drafting: CloseOutDrafting,
): Promise<AgentProposalView> {
  const row = asShown(stored);
  const move =
    row.kind === "status_move"
      ? await moveView(db, row, personId, access, exactMove, drafting)
      : null;
  const fields = fieldsOf(row);
  const current = await currentOf(db, row);
  const decision = row.decision;
  const nowType = typeIn(current?.values, null);
  const proposedType = typeIn(row.proposed, nowType);
  const types = {
    base: typeIn(row.base, nowType),
    now: nowType,
    proposed: proposedType,
    saved: typeIn(decision?.values, proposedType),
  };
  const mine = row.decided_by === personId;
  // Once confirmed, the record holds the proposed values: show what they replaced.
  const written = row.status === "confirmed";
  const rows: AgentProposalRow[] = [];
  for (const field of fields) {
    let changed: AgentProposalRow["changed_since"] = null;
    const version = current?.field_versions[field] ?? 0;
    if (current && !written && changedSince(row, current, field)) {
      // Later edits to other fields carry this version too: the first entry made it.
      const by = await db.query<{ by_name: string | null; at: Date }>(
        `SELECT e.actor_name AS by_name, e.created_at AS at FROM audit_entry e
         WHERE e.table_name = $4 AND e.record_id = $1
           AND (e.after_value -> 'field_versions' ->> $2::text)::int = $3
         ORDER BY e.created_at, e.id LIMIT 1`,
        [current.id, field, version, proposalTarget(row.kind)],
      );
      const found = by.rows[0];
      changed = found
        ? { by_name: found.by_name, at: found.at.toISOString() }
        : { by_name: null, at: row.created_at.toISOString() };
    }
    const shown = decision && (row.status === "confirmed" || mine);
    const show = (
      v: ProposalFieldValue | undefined,
      side: keyof typeof types,
    ) => value(db, field, v, row.kind, types[side]);
    const base = current ? await show(row.base[field], "base") : null;
    rows.push({
      field,
      base,
      now:
        current && !written ? await show(current.values[field], "now") : base,
      proposed: await show(
        field === "status"
          ? (move?.expected_status ?? row.proposed[field])
          : row.proposed[field],
        "proposed",
      ),
      changed_since: changed,
      saved: shown ? await show(decision.values[field], "saved") : null,
      outcome: shown ? (decision.outcomes[field] ?? null) : null,
    });
  }
  const sources: AgentProposalSource[] = [];
  for (const ref of row.sources) {
    const source = await sourceFor(db, personId, ref);
    if (source) sources.push(source);
  }
  const actions = actionsOf(row);
  const names = await confirmersAt(db, row.site_id, actions);
  return {
    id: row.id,
    kind: row.kind,
    site_id: row.site_id,
    agent: {
      id: row.agent_id,
      name: row.agent_name,
      kind: row.agent_kind,
      acting_role: row.acting_role,
      acting_company: row.acting_company,
      site_code: row.site_code,
      key_ending: row.key_ending,
      key_revoked_at: row.key_revoked_at?.toISOString() ?? null,
      read_only: row.read_only_at
        ? {
            at: row.read_only_at.toISOString(),
            by_name: row.read_only_by_name,
          }
        : null,
      // A revoked key's own line says more.
      key_off:
        row.acts_for_ended_at &&
        row.acts_for_name !== null &&
        !row.key_revoked_at
          ? {
              person_name: row.acts_for_name,
              ended_at: row.acts_for_ended_at.toISOString(),
              many_keys: row.live_keys > 1,
            }
          : null,
    },
    record: recordOf(row),
    place: await placeOf(db, row),
    rows,
    reason: row.reason,
    sources,
    cited: row.sources.length > 0,
    created_at: row.created_at.toISOString(),
    may_decide: access.mayDecide,
    needs: { roles: rolesThatConfirm(actions), site_code: row.site_code },
    waits_for: {
      names: names.slice(0, WAITS_FOR),
      more: Math.max(0, names.length - WAITS_FOR),
    },
    state: shownState(row),
    final: row.status !== "waiting",
    decided: decidedOf(row),
    undo_until: mine && row.undo_until ? row.undo_until.toISOString() : null,
    reject_reason:
      row.status === "rejected" || (mine && row.pending === "reject")
        ? row.decision_reason
        : null,
    closed_as: row.closed_as,
    seen: current
      ? versionsOf(
          row.kind === "status_move" ? ["status"] : fields,
          current.field_versions,
        )
      : {},
    urgency: await urgencyOf(db, row),
    ...(row.kind === "triage"
      ? { request_decision: requestDecisionOf(row) }
      : {}),
    ...(row.kind === "meter_reading" ? await readingView(db, row) : {}),
    ...(isCommentProposal(row.kind)
      ? await commentView(db, row, access, mine)
      : {}),
    ...(move
      ? { move }
      : row.returned_as && row.returned_as !== MOVE_OUTCOME_CHANGED
        ? { returned_as: row.returned_as }
        : {}),
  };
}

async function moveView(
  db: Db,
  row: ProposalRow,
  person: string,
  access: Access,
  exact: boolean,
  drafting: CloseOutDrafting,
): Promise<NonNullable<AgentProposalView["move"]>> {
  const id = row.work_order_id as string;
  const { targets, reasons, from } = await moveOptions(
    db,
    id,
    person,
    access.held,
    row.agent_id,
  );
  const message = (error: string) =>
    String(shapeKeyError(409, { error }).message);
  const preview = (move: StatusMove) => {
    const check = (tx: ActorTx) =>
      dryRun(tx, () =>
        runMove(tx, id, move, Date.now, drafting, undefined, row.agent_id),
      );
    return "release" in db
      ? check({ client: db, actor: person })
      : withActor(db, person, check);
  };
  let blockedCode: string | null = null;
  let expected: WorkOrderStatus | undefined;
  let completeTo: WorkOrderStatus | undefined;
  if (row.status === "waiting" && !row.pending && access.mayDecide) {
    const move = storedMove(row.proposed);
    const tried = await preview(move);
    if ("error" in tried) blockedCode = tried.error;
    else if (exact) expected = tried.row.status;
    // The editor lists outcomes. The command behind Closed from In progress
    // is still Complete, and therefore uses Complete's role and gates.
    if (exact && targets.includes("complete")) {
      const complete = moveFrom(from, "complete", "");
      if (complete) {
        const tested =
          move.kind === "complete" ? tried : await preview(complete);
        if (!("error" in tested)) completeTo = tested.row.status;
      }
    }
  }
  return {
    targets: targets.map((to) => (to === "complete" ? (completeTo ?? to) : to)),
    reasons: reasons.map((r) => ({
      key: r.key,
      name: r.name,
      active: !r.retired_at,
    })),
    blocked: blockedCode ? message(blockedCode) : null,
    ...(blockedCode ? { blocked_code: blockedCode } : {}),
    ...(exact ? { exact: true } : {}),
    ...(expected !== undefined ? { expected_status: expected } : {}),
    returned:
      row.returned_as === MOVE_OUTCOME_CHANGED
        ? t("server.agentProposals.moveOutcomeChanged")
        : row.returned_as
          ? message(row.returned_as)
          : null,
  };
}

/** A reading proposal's meter, last reading and what a confirm must have seen (#1472). */
async function readingView(
  db: Db,
  row: ProposalRow,
): Promise<Pick<AgentProposalView, "reading" | "seen">> {
  const now = await readingContext(db, readingOf(row.proposed));
  if (!now) throw new Error(`agent proposal ${row.id} has no meter`);
  const base = lastWhenProposed(row);
  // Once saved, the newest reading is often this one: show what it followed.
  const last = row.status === "confirmed" ? base : now.last;
  return {
    reading: {
      meter: now.meter,
      last,
      changed: !isDeepStrictEqual(last, base),
    },
    seen: now.seen,
  };
}

function lastWhenProposed(
  row: Pick<ProposalRow, "base">,
): { value: number; at: string } | null {
  const { value, recorded_at } = row.base;
  return typeof value === "number" && typeof recorded_at === "string"
    ? { value, at: recorded_at }
    : null;
}

/**
 * A comment proposal's words (#1473). Someone who doesn't see a comment's
 * earlier versions (Comments rule 6) reads only the words on the work order
 * now, never those an edit replaced or the program withdrew.
 */
async function commentView(
  db: Db,
  row: ProposalRow,
  access: Access,
  mine: boolean,
): Promise<Pick<AgentProposalView, "rows" | "comment" | "seen">> {
  const confirmed = row.status === "confirmed";
  const id = row.kind === "comment" ? row.id : row.comment_id;
  const withdrawal = row.kind === "comment_withdraw";
  const at =
    id && (row.kind !== "comment" || confirmed)
      ? await readCommentNow(db, id)
      : null;
  const history = seesCommentHistory({
    roles: heldList(access.held),
    guest: access.held.guest,
  });
  const replaced =
    at !== null && (at.withdrawn || (confirmed && at.version_id !== row.id));
  const edited = row.kind === "comment" ? null : at;
  const until = edited?.edit_until.toISOString() ?? null;
  const seen = commentSeen(row, commentVersions(edited));
  if (replaced && !history)
    return {
      rows: [],
      comment: {
        mentions: [],
        now_mentions: null,
        tells: [],
        confirm_until: until,
        decision_version: decisionVersion(row),
      },
      seen,
    };
  const { decision } = row;
  const saved =
    decision && (confirmed || mine) ? commentWordsOf(decision.values) : null;
  const proposed =
    confirmed && saved && !history ? saved : commentWordsOf(row.proposed);
  const base = edited && commentWordsOf(row.base);
  let before = edited?.words ?? null;
  if (edited && (confirmed || edited.withdrawn)) {
    before = history ? base : null;
    if (
      history &&
      withdrawal &&
      confirmed &&
      decision?.versions.comment !== undefined
    )
      before = await readCommentVersionWords(
        db,
        edited.id,
        decision.versions.comment,
      );
  }
  const show = (words: ProgramWords | null) =>
    words && { value: words.body, names: [] };
  const words = saved ?? proposed;
  const shownState = row.status === "waiting" || confirmed;
  return {
    rows: [
      {
        field: "comment",
        base: show(before),
        now: show(before),
        proposed: {
          value: withdrawal ? whatChanges([], row.kind) : proposed.body,
          names: [],
        },
        changed_since: null,
        saved:
          withdrawal && saved
            ? { value: whatChanges([], row.kind), names: [] }
            : show(saved),
        outcome: saved ? (decision?.outcomes.comment ?? null) : null,
      },
    ],
    comment: {
      mentions: words.mentions,
      now_mentions: before?.mentions ?? null,
      tells: shownState ? tells(words, confirmed ? base : before) : [],
      confirm_until: until,
      decision_version: decisionVersion(row),
    },
    seen,
  };
}

/** The proposal's version when a decision was last made, taken back or returned; 0 before any. */
const decisionVersion = (row: Pick<ProposalRow, "field_versions">): number =>
  row.field_versions.pending ?? 0;

const commentVersions = (edited: CommentNow | null): Record<string, number> =>
  edited ? { comment: edited.version } : {};

/**
 * What a confirm of a comment proposal must have seen (#1525). An Undo leaves
 * the comment's version as it was, so `decision` is there too once a decision
 * was made: the proposal's version when one was last made or taken back. A
 * confirm sent before an Undo has an older one, or none.
 */
function commentSeen(
  row: Pick<ProposalRow, "field_versions">,
  versions: Record<string, number>,
): Record<string, number> {
  const decision = row.field_versions.pending;
  return decision === undefined ? versions : { ...versions, decision };
}

type LapsedAs = "comment_withdrawn" | "comment_edit_window";

/** What can stop the save of an edit a person confirmed in time. */
const STOPPED = [
  "comment_changed",
  "role_refused",
  "mention_refused",
  "not_saved",
] as const satisfies readonly AgentProposalClosedAs[];

function lapsedAs(comment: CommentNow, now: number): LapsedAs | null {
  if (comment.withdrawn) return "comment_withdrawn";
  return now > comment.edit_until.getTime() ? "comment_edit_window" : null;
}

/** How a person decided the request while its triage proposal waited; null otherwise. */
function requestDecisionOf(
  row: ProposalRow,
): AgentProposalView["request_decision"] {
  if (
    row.closed_as !== "request_decided" ||
    !row.rq_state ||
    row.rq_state === "sent"
  )
    return null;
  return {
    state: row.rq_state,
    by_name: row.rq_decided_by_name,
    at: (row.rq_decided_at ?? row.created_at).toISOString(),
  };
}

/** The record an agent's proposal is about, once it exists, as the agent reads it. */
function ownRecordOf(row: ProposalRow): AgentOwnProposal["record"] {
  switch (proposalTarget(row.kind)) {
    case "work_order":
      return row.work_order_id && row.wo_code !== null
        ? { id: row.work_order_id, code: row.wo_code }
        : null;
    case "asset":
      return row.asset_id ? { id: row.asset_id, code: row.as_code } : null;
    case "location":
      return row.location_id
        ? { id: row.location_id, code: row.lo_code }
        : null;
    case "request":
      return row.request_id ? { id: row.request_id, code: null } : null;
  }
}

/** What the agent reads back of its own proposal. */
function ownOf(stored: ProposalRow): AgentOwnProposal {
  const row = asShown(stored);
  const confirmed = row.status === "confirmed" ? row.decision : null;
  const record = ownRecordOf(row);
  const external = (field: string, value: ProposalFieldValue | undefined) =>
    field === "status" && value === "approved" ? "to_plan" : (value ?? null);
  return {
    id: row.id,
    kind: row.kind,
    site_id: row.site_id,
    target: proposalTarget(row.kind),
    record,
    work_order_id: row.work_order_id,
    work_order_code: row.wo_code,
    ...(isCommentProposal(row.kind)
      ? { comment_id: row.comment_id ?? (confirmed ? row.id : null) }
      : {}),
    state: stateOf(row),
    created_at: row.created_at.toISOString(),
    reason: row.reason,
    sources: row.sources,
    fields: fieldsOf(row).map((field) => ({
      field,
      proposed: external(field, row.proposed[field]),
      saved: confirmed ? external(field, confirmed.values[field]) : null,
      outcome: confirmed ? (confirmed.outcomes[field] ?? null) : null,
    })),
    urgency: proposalNeedsUrgency(row.kind, row.proposed.decision)
      ? { suggested: suggestedUrgency(row), picked: confirmed?.urgency ?? null }
      : null,
    decided: row.status === "waiting" ? null : decidedOf(row),
    reject_reason: row.status === "rejected" ? row.decision_reason : null,
    closed_reason:
      row.status === "closed" && row.closed_as
        ? closedLine(
            row.wo_code ?? record?.code ?? "",
            row.closed_as,
            row.rq_decided_by_name,
          )
        : null,
  };
}

/** The records a proposal links, for its events' payload. */
function linksOf(row: ProposalRow): Links {
  const links: Links = {};
  for (const column of [
    "work_order_id",
    "asset_id",
    "location_id",
    "request_id",
    "meter_id",
    "comment_id",
  ] as const) {
    const id = row[column];
    if (id) links[column] = id;
  }
  return links;
}

/** A proposing call, split from the person's body at the route. */
export type ProposeCall = {
  reason: string;
  sources: AgentProposalSourceRef[];
  acceptsProposal?: boolean;
} & (
  | { kind: "create"; siteId: string; input: WorkOrderInput }
  | {
      kind: "change";
      workOrderId: string;
      changes: WorkOrderChanges & PlanChanges;
    }
  | { kind: "priority"; workOrderId: string; change: PriorityChange }
  | { kind: "asset_create"; siteId: string; input: NewAsset }
  | { kind: "asset_change"; assetId: string; changes: AssetChanges }
  | { kind: "location_create"; siteId: string; input: NewLocation }
  | { kind: "location_change"; locationId: string; changes: LocationChanges }
  | { kind: "triage"; requestId: string; triage: AgentTriageProposal }
  | { kind: "status_move"; workOrderId: string; move: StatusMove }
  | { kind: "meter_reading"; siteId: string; reading: ProposedReading }
  | { kind: "comment"; workOrderId: string; words: ProgramWords }
  | {
      kind: "comment_edit";
      workOrderId: string;
      commentId: string;
      words: ProgramWords;
    }
  | { kind: "request_create"; siteId: string; request: ProposedRequest }
);

/** What a reading's own rules refuse. */
export type ReadingError =
  | { error: "meter_input_invalid" }
  | { error: "asset_retired" };

/** What the record's own rules refuse, for any kind of proposal. */
export type TargetError =
  | WorkOrderError
  | AssetError
  | LocationError
  | TriageError
  | { error: "checklist_not_signed" }
  | CommentRefusal
  | RequestRaiseError
  | Extract<ReadingError, { error: "meter_input_invalid" }>;

/** An agent's requester reason that breaks the rule: named apart from its own `reason`. */
export type RequesterReasonError = {
  error: "invalid";
  field: "requester_reason";
  problem: WorkOrderProblem;
};

export type ProposeResult =
  | { proposal: AgentOwnProposal; created: boolean }
  | { written: AgentWritten }
  | AgentProposeError
  | TargetError
  | RequesterReasonError;

export type WithdrawResult =
  | { proposal: AgentOwnProposal }
  | { written: AgentWritten }
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "comment_not_author" | "comment_withdrawn" }
  | { error: "comment_edit_window"; reason: string }
  | { error: "agent_read_only"; reason: string };

export type UndoHold = { left_ms: number; held: boolean };

export interface AgentProposalsService {
  reviewedGrantActions?(siteId: string): readonly GrantAction[];
  /** A program's write: never a change to the record, unless granted. */
  propose(caller: AgentCaller, call: ProposeCall): Promise<ProposeResult>;
  /**
   * Withdraws a program's own comment at once under V1, or proposes
   * withdrawing it under the site's outside-comment review policy.
   */
  withdrawComment(
    caller: AgentCaller,
    workOrderId: string,
    commentId: string,
  ): Promise<WithdrawResult>;
  mine(
    agentId: string,
    before: string | null,
    size?: number,
  ): Promise<AgentOwnProposals | { error: "role_refused" | "bad_request" }>;
  /** `reads`, here and below: the later kinds the client can read (`AGENT_WRITES_HEADER`); others are left out. */
  queue(
    personId: string,
    siteId: string,
    reads?: readonly LaterWrite[],
  ): Promise<AgentProposalQueue | { error: "not_found" | "role_refused" }>;
  detail(
    personId: string,
    id: string,
    reads?: readonly LaterWrite[],
  ): Promise<AgentProposalDetail | AgentProposalError>;
  /** A record's proposals for its readers; a request's ends with its newest closed by a hand decision (#575). */
  onRecord(
    personId: string,
    target: ProposalTarget,
    id: string,
    reads?: readonly LaterWrite[],
  ): Promise<RecordProposals | { error: "not_found" }>;
  confirm(
    personId: string,
    id: string,
    body: AgentProposalConfirm,
    reads?: readonly LaterWrite[],
  ): Promise<AgentProposalDecision | AgentProposalError>;
  reject(
    personId: string,
    id: string,
    body: AgentProposalReject,
    reads?: readonly LaterWrite[],
  ): Promise<AgentProposalDecision | AgentProposalError>;
  undo(
    personId: string,
    id: string,
    reads?: readonly LaterWrite[],
  ): Promise<AgentProposalDecision | AgentProposalError>;
  holdUndo(
    personId: string,
    id: string,
    hold: boolean,
  ): Promise<UndoHold | AgentProposalError>;
  /**
   * Writes each decision whose Undo has closed, and closes each triage
   * proposal whose request was decided and each edit of a comment that was
   * withdrawn or ran out of time; the count.
   */
  finalizeDue(): Promise<number>;
}

/** Thrown inside a transaction to roll it back and answer the refusal. */
class Refused extends Error {
  readonly refusal: AgentProposalError;
  constructor(refusal: AgentProposalError) {
    super(refusal.error);
    this.refusal = refusal;
  }
}

/** A rule the database refused, for whichever record it was. */
function refusalOf(err: unknown): TargetError | null {
  const comment = commentRefusal(err);
  if (comment) return comment;
  const order = refusal(err);
  if (order) return order;
  const asset = assetRefusal(err);
  if (asset) return { error: asset };
  const tree = treeRefusal(err);
  if (tree) return { error: tree };
  const request = requestRefusal(err);
  if (request) return { error: request };
  return triageRefusal(err);
}

/** Runs `fn` in a savepoint that always rolls back: a refusal, or what it returned. */
async function dryRun<T>(
  tx: ActorTx,
  fn: () => Promise<T>,
): Promise<T | TargetError> {
  await tx.client.query("SAVEPOINT agent_proposal_try");
  try {
    return await fn();
  } catch (err) {
    const refused = refusalOf(err);
    if (refused) return refused;
    throw err;
  } finally {
    await tx.client.query("ROLLBACK TO SAVEPOINT agent_proposal_try");
  }
}

/** Runs `fn` in a savepoint kept when it succeeds and rolled back when it refuses. */
async function attempt<T extends object>(
  tx: ActorTx,
  fn: () => Promise<T | { error: string }>,
): Promise<T | null> {
  await tx.client.query("SAVEPOINT agent_proposal_write");
  try {
    const done = await fn();
    if ("error" in done) {
      await tx.client.query("ROLLBACK TO SAVEPOINT agent_proposal_write");
      return null;
    }
    await tx.client.query("RELEASE SAVEPOINT agent_proposal_write");
    return done as T;
  } catch (err) {
    if (!refusalOf(err)) throw err;
    await tx.client.query("ROLLBACK TO SAVEPOINT agent_proposal_write");
    return null;
  }
}

/**
 * Writes as the agent with the grant rows it used on its audit entry
 * (#553), in a savepoint: a refusal now (the record changed since the dry
 * run) writes nothing.
 */
export async function underGrant<T extends object>(
  tx: ActorTx,
  granted: readonly GrantAction[],
  fn: () => Promise<T>,
): Promise<T> {
  await tx.client.query("SAVEPOINT agent_grant_write");
  await tx.client.query("SELECT set_config('hum.grant_actions', $1, true)", [
    granted.join(","),
  ]);
  const done = await fn();
  if ("error" in done) {
    await tx.client.query("ROLLBACK TO SAVEPOINT agent_grant_write");
    return done;
  }
  await tx.client.query("SELECT set_config('hum.grant_actions', '', true)");
  await tx.client.query("RELEASE SAVEPOINT agent_grant_write");
  return done;
}

/** A triage proposal's values as the decision `applyTriageDecision` takes. */
function triageOf(
  values: StoredValues,
  workOrderId: string,
  urgency: Urgency,
): TriageDecision {
  switch (values.decision) {
    case "approve":
      return {
        kind: "approve",
        work_order_id: workOrderId,
        title: String(values.title ?? ""),
        work_type: values.work_type as WorkType,
        urgency,
      };
    case "merge":
      return { kind: "merge", work_order_id: String(values.merge_into ?? "") };
    default:
      return { kind: "reject", reason: String(values.requester_reason ?? "") };
  }
}

/** The requester's reason is `requester_reason` to an agent and in a proposal; `reason` is the agent's own. */
function asProposalError<E extends { error: string }>(
  err: E,
): E | RequesterReasonError {
  if (
    err.error === "invalid" &&
    "field" in err &&
    err.field === "reason" &&
    "problem" in err
  )
    return {
      error: "invalid",
      field: "requester_reason",
      problem: err.problem as WorkOrderProblem,
    };
  return err;
}

/**
 * Locks the agent row, so a read-only switch and a write never cross: the
 * one that locks second waits and reads what the first left. Whether it is
 * read-only now.
 */
async function lockAgent(tx: ActorTx, agentId: string): Promise<boolean> {
  const res = await tx.client.query<{ read_only: boolean }>(
    "SELECT read_only_at IS NOT NULL AS read_only FROM agent WHERE id = $1 FOR SHARE",
    [agentId],
  );
  return res.rows[0]?.read_only ?? false;
}

function readOnlyRefusal(): AgentProposeError {
  return {
    error: "agent_read_only",
    reason: agentProposeReason("agent_read_only"),
  };
}

async function liveSafetyProcedure(db: Db, workOrderId: string) {
  const res = await db.query(
    `SELECT 1 FROM document d
     WHERE d.work_order_id = $1 AND d.safety AND d.kind = 'instruction'
       AND d.archived_at IS NULL AND d.deleted_at IS NULL`,
    [workOrderId],
  );
  return (res.rowCount ?? 0) > 0;
}

function sameProposal(
  row: ProposalRow,
  call: { proposed: Record<string, unknown>; reason: string; sources: unknown },
): boolean {
  return (
    isDeepStrictEqual(row.proposed, call.proposed) &&
    row.reason === call.reason &&
    isDeepStrictEqual(row.sources, call.sources)
  );
}

/** Reads a person's edit of one field as the edit route reads it, or null. */
function editOf(
  field: AgentProposalField,
  v: ProposalFieldValue,
): ProposalFieldValue | undefined {
  if (field === "priority") return isPriority(v) ? v : undefined;
  const read = readWorkOrderChanges({ [field]: v });
  if ("error" in read) return undefined;
  return stored(
    field,
    (read as Record<string, ProposalFieldValue>)[field] ?? null,
  );
}

/** What the call is answered with, and what its agent must still hold to hear it again. */
function savedAnswer(
  result: object | { written: AgentWritten } | ProposalRow,
): SavedAnswer | null {
  if ("error" in result) return null;
  if ("written" in result) {
    const { written } = result as { written: AgentWritten };
    return savedJson(
      200,
      { written },
      {
        actions:
          "moveAction" in result
            ? [result.moveAction as Action]
            : written.comment
              ? ["commentOnRecords"]
              : written.under_grants
                  .filter((g) => g !== "moveWorkOrderStatus")
                  .map((g) => grantNeeds(g)),
        grants: written.under_grants,
      },
    );
  }
  const row = result as ProposalRow;
  return savedJson(202, { proposal: ownOf(row) }, { actions: actionsOf(row) });
}

export function createAgentProposalsService({
  pool,
  now = Date.now,
  drafting = NO_DRAFTING,
  reviewOutsideWrites = false,
}: {
  pool: Pool;
  /** The server's clock, for Undo. */
  now?: () => number;
  drafting?: CloseOutDrafting;
  /** Sends each write in `REVIEWED_CHECKS` to a person, whatever its grant. Only tests turn it on until #1807. */
  reviewOutsideWrites?: boolean | ((siteId: string) => boolean);
}): AgentProposalsService {
  const reviewed = (check: GrantCheck, siteId: string) =>
    REVIEWED_CHECKS.has(check) &&
    (typeof reviewOutsideWrites === "function"
      ? reviewOutsideWrites(siteId)
      : reviewOutsideWrites);

  const reviewedGrantActions = (siteId: string) =>
    GRANT_ACTIONS.filter((action) => {
      const checks = (Object.keys(GRANT_CHECKS) as GrantCheck[]).filter(
        (check) =>
          (GRANT_CHECKS[check] as readonly GrantAction[]).includes(action),
      );
      return (
        checks.length > 0 && checks.every((check) => reviewed(check, siteId))
      );
    });

  async function directGrantCount(
    row: ProposalRow,
    reads: readonly LaterWrite[],
  ) {
    if (row.read_only_at || row.live_keys === 0 || row.acts_for_ended_at)
      return 0;
    const reviewedActions = reviewedGrantActions(row.site_id);
    const eligible = GRANT_ACTIONS.filter(
      (action) =>
        !reviewedActions.includes(action) && readsGrant(reads, action),
    );
    if (eligible.length === 0) return 0;
    const [held, grants] = await Promise.all([
      rolesAt(pool, row.agent_id, row.site_id),
      pool.query<{ action: string }>(
        "SELECT action FROM agent_grant WHERE agent_id = $1 AND site_id = $2 AND deleted_at IS NULL",
        [row.agent_id, row.site_id],
      ),
    ]);
    return eligible.filter(
      (action) =>
        agentHolds(held, grantNeeds(action)) &&
        grants.rows.some((grant) => grant.action === action),
    ).length;
  }

  const needsProposalClient = () =>
    ({
      error: "proposal_client_required",
      reason: agentProposeReason("proposal_client_required"),
    }) as const;

  /**
   * The live grants that count at `check`, or those of them among `actions`,
   * locked so a grant removed meanwhile is either seen removed or waits for
   * this write. None at a reviewed check: a verified fixed integration
   * (#1802) would be let through here, and nowhere else.
   */
  async function liveGrants(
    db: Db,
    agentId: string,
    siteId: string,
    check: GrantCheck,
    actions: readonly (Action | GrantAction)[] = GRANT_CHECKS[check],
  ): Promise<GrantAction[]> {
    if (reviewed(check, siteId)) return [];
    const res = await db.query<{ action: string }>(
      `SELECT action FROM agent_grant
       WHERE agent_id = $1 AND site_id = $2 AND action = ANY($3::text[])
         AND deleted_at IS NULL
       FOR SHARE`,
      [agentId, siteId, actions],
    );
    const live = res.rows.map((r) => r.action);
    return GRANT_CHECKS[check].filter((a) => live.includes(a));
  }

  async function write<T>(
    actor: string,
    fn: (tx: ActorTx) => Promise<T>,
  ): Promise<T | AgentProposalError> {
    try {
      return await withActor(pool, actor, fn);
    } catch (err) {
      if (err instanceof Refused) return err.refusal;
      const refused = refusalOf(err);
      if (refused) return refused;
      throw err;
    }
  }

  /** An agent's write, with its answer saved beside what it made (#1456). */
  async function writeOnce<T extends object>(
    caller: AgentCaller,
    fn: (tx: ActorTx) => Promise<T>,
  ): Promise<T | AgentProposalError> {
    const run = () =>
      write(caller.agentId, (tx) =>
        answerOnce<object>(tx, caller.request, () => fn(tx), savedAnswer),
      ) as Promise<T | AgentProposalError>;
    try {
      return await run();
    } catch (err) {
      // Undoing an import took away a record it names after the dry run let go
      // of it (#1478). A second dry run gives the refusal for a missing record.
      if (
        err instanceof pg.DatabaseError &&
        err.message === "agent_proposal_wrong_site"
      )
        return run();
      throw err;
    }
  }

  async function viewOf(
    db: Db,
    personId: string,
    row: ProposalRow,
    access: Access,
  ): Promise<AgentProposalView> {
    const exact =
      row.kind === "status_move" &&
      (reviewed("work_order_status", row.site_id) ||
        hasExactMove(row.proposed));
    const view = await proposalView(db, personId, row, access, exact, drafting);
    if (view.undo_until && !view.final && row.pending) {
      // Sample after rendering. Include transit, but never add the paused interval.
      view.undo_remaining_ms = undoLeft(
        undoWindow({
          resolved_at: row.decided_at,
          undo_until: row.undo_until,
          undo_held_until: row.undo_held_until,
        }),
        now(),
        0,
      );
    }
    return view;
  }

  async function freshView(
    db: Db,
    personId: string,
    id: string,
  ): Promise<AgentProposalView> {
    const row = (await readProposal(db, id)) as ProposalRow;
    const access = (await accessTo(db, personId, row)) ?? {
      held: { company: null, site: [] },
      agent: false,
      mayDecide: false,
    };
    return viewOf(db, personId, row, access);
  }

  /** `siteId` holds the evidence to the site the write is for, as the reviewed path does (#1805). */
  async function checkSources(
    db: Db,
    agentId: string,
    sources: readonly AgentProposalSourceRef[],
    siteId: string | null = null,
  ): Promise<AgentProposeError | null> {
    for (const ref of sources)
      if (
        !(await sourceFor(db, agentId, ref)) ||
        (siteId !== null && !(await sourceAtSite(db, siteId, ref)))
      )
        return {
          error: "source_refused",
          reason: agentProposeReason("source_refused"),
        };
    return null;
  }

  /** A create sent again with its id: the same proposal again, or id_taken. */
  async function earlierProposal(
    caller: AgentCaller,
    id: string,
    kind: AgentProposalKind,
    call: {
      siteId: string;
      proposed: Record<string, unknown>;
      reason: string;
      sources: unknown;
    },
  ): Promise<ProposeResult | null> {
    const row = await readProposal(pool, id);
    if (!row) return null;
    if (
      row.site_id !== call.siteId ||
      row.agent_id !== caller.agentId ||
      row.kind !== kind ||
      !sameProposal(row, call)
    )
      return { error: "id_taken" };
    return { proposal: ownOf(row), created: false };
  }

  async function proposeCreate(
    caller: AgentCaller,
    call: Extract<ProposeCall, { kind: "create" }>,
  ): Promise<ProposeResult> {
    const { input, siteId } = call;
    const held = await rolesAt(pool, caller.agentId, siteId);
    const site = await pool.query(
      "SELECT 1 FROM site WHERE id = $1 AND deleted_at IS NULL",
      [siteId],
    );
    if (!site.rowCount || !mayDo(held, "readSiteRecords"))
      return { error: "not_found" };
    if (!mayDo(held, "planWorkOrders")) return { error: "role_refused" };
    const review = reviewed("work_order_fields", siteId);
    if (review && !call.acceptsProposal) return needsProposalClient();
    const problem = workOrderFieldsProblem({
      title: input.title,
      work_type: input.work_type,
      sub_type_id: input.sub_type_id,
      description: input.description,
      estimated_hours: input.estimated_hours,
    });
    if (problem) return { error: "invalid", ...problem };
    const id = input.id ?? randomUUID();
    const placeNow = async (db: Db) => {
      if (!input.asset_id) return input.location_id;
      const asset = await db.query<{ location_id: string }>(
        "SELECT location_id FROM asset WHERE id = $1 AND site_id = $2 AND undone_at IS NULL",
        [input.asset_id, siteId],
      );
      return asset.rows[0]?.location_id ?? null;
    };
    const noPlace = {
      error: input.asset_id ? "work_order_asset_missing" : "bad_request",
    } as const;
    const locationId = await placeNow(pool);
    if (!locationId) return noPlace;
    const proposed = {
      title: stored("title", input.title),
      work_type: input.work_type,
      sub_type_id: input.sub_type_id,
      description: stored("description", input.description),
      estimated_hours: input.estimated_hours,
      asset_id: input.asset_id,
      location_id: locationId,
      urgency: input.urgency,
    };
    const sent = {
      siteId,
      proposed,
      reason: call.reason,
      sources: call.sources,
    };
    const earlier = await earlierProposal(caller, id, "create", sent);
    if (earlier) return earlier;
    const taken = await pool.query("SELECT 1 FROM work_order WHERE id = $1", [
      id,
    ]);
    if (taken.rowCount) return { error: "id_taken" };
    try {
      const made = await writeOnce(caller, async (tx) => {
        const readOnly = await lockAgent(tx, caller.agentId);
        // Each try reads it again: the asset may have moved off a place that
        // an import undo then took away (#1478).
        const place = await placeNow(tx.client);
        if (!place) return noPlace;
        const tried = await dryRun(tx, async () => {
          const allowed = await workOrderCreateAction(
            tx,
            held,
            caller.agentId,
            siteId,
            {},
          );
          if ("error" in allowed) return allowed;
          await actAs(tx, held, allowed.action);
          await insertWorkOrder(tx, caller.agentId, siteId, {
            ...input,
            id,
            location_id: place,
          });
          return { ok: true as const };
        });
        if ("error" in tried) return tried;
        // A create is a proposal under any grant: a person picks urgency (WO rule 6).
        if (readOnly) return readOnlyRefusal();
        const source = await checkSources(
          tx.client,
          caller.agentId,
          call.sources,
          review ? siteId : null,
        );
        if (source) return source;
        return insertProposal(tx, caller, held, {
          id,
          site_id: siteId,
          kind: "create",
          links: {},
          proposed: { ...proposed, location_id: place },
          base: {},
          base_versions: {},
          reason: call.reason,
          sources: call.sources,
          action: "planWorkOrders",
        });
      });
      if ("error" in made) return made as ProposeResult;
      return { proposal: ownOf(made), created: true };
    } catch (err) {
      if (
        err instanceof pg.DatabaseError &&
        err.constraint === "agent_proposal_pkey"
      )
        return (
          (await earlierProposal(caller, id, "create", sent)) ?? {
            error: "id_taken",
          }
        );
      throw err;
    }
  }

  async function insertProposal(
    tx: ActorTx,
    caller: AgentCaller,
    held: HeldRoles,
    p: {
      id?: string;
      site_id: string;
      kind: AgentProposalKind;
      /** The record it is about, by its column; none for a create. */
      links: Links;
      proposed: Record<string, unknown>;
      base: Record<string, unknown>;
      base_versions: Record<string, number>;
      reason: string;
      sources: AgentProposalSourceRef[];
      action: Action;
    },
  ): Promise<ProposalRow> {
    const acting = actingRole(held, p.action);
    if (!acting) throw new Error("agent proposal with no acting role");
    await actAs(tx, held, p.action);
    const made = await createRecord(tx, "agent_proposal", {
      ...(p.id ? { id: p.id } : {}),
      site_id: p.site_id,
      agent_id: caller.agentId,
      agent_key_id: caller.keyId,
      acting_role: acting.role,
      acting_company: acting.company,
      kind: p.kind,
      ...p.links,
      proposed: JSON.stringify(p.proposed),
      base: JSON.stringify(p.base),
      base_versions: JSON.stringify(p.base_versions),
      reason: p.reason,
      sources: JSON.stringify(p.sources),
    });
    await emitEvent(tx, {
      kind: "agent_proposal_made",
      siteId: p.site_id,
      recordId: made.id,
      payload: p.links,
    });
    return (await readProposal(tx.client, made.id)) as ProposalRow;
  }

  async function proposeOnOrder(
    caller: AgentCaller,
    call: Extract<ProposeCall, { kind: "change" | "priority" }>,
  ): Promise<ProposeResult> {
    const result = await writeOnce(caller, async (tx) => {
      const readOnly = await lockAgent(tx, caller.agentId);
      const before = await readOrder(tx.client, call.workOrderId);
      if (!before) return { error: "not_found" } as const;
      const review = reviewed("work_order_fields", before.site_id);
      // Keep the exact base while the savepoint tries and rolls back the edit.
      const locked = review
        ? await readOrder(tx.client, call.workOrderId, WRITE_ORDER)
        : null;
      const tried = await dryRun(tx, async () =>
        call.kind === "change"
          ? applyWorkOrderUpdate(
              tx,
              caller.agentId,
              call.workOrderId,
              call.changes,
            )
          : applyPriorityChange(
              tx,
              caller.agentId,
              call.workOrderId,
              call.change,
            ),
      );
      if ("error" in tried)
        return tried.error === "wrong_site"
          ? ({ error: "not_found" } as const)
          : tried;
      const order =
        locked ?? (await readOrder(tx.client, call.workOrderId, SHARE_ORDER));
      if (!order) return { error: "not_found" } as const;
      if (review && !call.acceptsProposal) return needsProposalClient();
      let proposed: Record<string, ProposalFieldValue>;
      if (call.kind === "priority") proposed = { priority: call.change.to };
      else {
        proposed = {};
        for (const [field, v] of Object.entries(call.changes)) {
          if (!isProposalFieldOf(call.kind, field)) {
            if (review) return { error: "bad_request" } as const;
            continue;
          }
          const next = stored(field, (v ?? null) as ProposalFieldValue);
          if (!isDeepStrictEqual(order.values[field] ?? null, next))
            proposed[field] = next;
        }
      }
      const fields = sortProposalFields(
        Object.keys(proposed) as AgentProposalField[],
      );
      if (fields.length === 0) return { error: "bad_request" } as const;
      // Free text on a work order with a safety procedure is a person's to write (AI rule 5).
      if (
        fields.some((f) => agentTextFields.includes(f)) &&
        (await liveSafetyProcedure(tx.client, order.id))
      )
        return {
          error: "person_only",
          reason: agentProposeReason("person_only"),
        } as const;
      if (readOnly) return readOnlyRefusal();
      const source = await checkSources(
        tx.client,
        caller.agentId,
        call.sources,
        review ? order.site_id : null,
      );
      if (source) return source;
      const held = await rolesAt(tx.client, caller.agentId, order.site_id);
      const actions = proposalActions(call.kind, fields);
      // Agent-written text always waits for a person (AI rules 4 and 5), and
      // a call that needs a grant it lacks is one whole proposal.
      const granted = fields.some((f) => agentTextFields.includes(f))
        ? []
        : await liveGrants(
            tx.client,
            caller.agentId,
            order.site_id,
            "work_order_fields",
            actions,
          );
      if (
        actions.every((a) => granted.includes(a as GrantAction)) &&
        mayDoAll(held, actions)
      ) {
        const written = await writeUnderGrant(
          tx,
          caller.agentId,
          call,
          granted,
        );
        if ("error" in written) return written;
        return {
          written: {
            target: "work_order" as const,
            record_id: order.id,
            work_order_id: order.id,
            code: order.code,
            fields,
            under_grants: granted,
          },
        };
      }
      const [action] = actions;
      return insertProposal(tx, caller, held, {
        site_id: order.site_id,
        kind: call.kind,
        links: { work_order_id: order.id },
        proposed,
        base: Object.fromEntries(
          fields.map((f) => [f, order.values[f] ?? null]),
        ),
        base_versions: versionsOf(fields, order.field_versions),
        reason: call.reason,
        sources: call.sources,
        action: action as Action,
      });
    });
    if ("error" in result) return result as ProposeResult;
    if ("written" in result) return result;
    return { proposal: ownOf(result), created: true };
  }

  /**
   * The call as a person's same change, through the same functions, with
   * the rows it used on its audit entry (#553).
   */
  async function writeUnderGrant(
    tx: ActorTx,
    agentId: string,
    call: Extract<ProposeCall, { kind: "change" | "priority" }>,
    granted: readonly GrantAction[],
  ): Promise<{ ok: true } | WorkOrderError> {
    const done = await underGrant(tx, granted, () =>
      call.kind === "change"
        ? applyWorkOrderUpdate(
            tx,
            agentId,
            call.workOrderId,
            call.changes,
            call.reason,
          )
        : applyPriorityChange(tx, agentId, call.workOrderId, call.change),
    );
    if ("error" in done)
      return done.error === "wrong_site" ? { error: "not_found" } : done;
    return { ok: true };
  }

  /** Who made a record with this id, and its code: null when there is none (#575). */
  async function madeBy(
    db: Db,
    target: "asset" | "location",
    id: string,
  ): Promise<{ site_id: string; by: string; code: string | null } | null> {
    const res = await db.query<{
      site_id: string;
      by: string;
      code: string | null;
    }>(
      target === "asset"
        ? "SELECT site_id, created_by AS by, code FROM asset WHERE id = $1"
        : "SELECT site_id, created_by AS by, code FROM location WHERE id = $1",
      [id],
    );
    return res.rows[0] ?? null;
  }

  /**
   * An agent's new asset or location (#575): tried as the agent exactly as
   * a person's create, then written under a live grant or kept for a
   * person. Sent again with its id, the same answer again.
   */
  async function proposeRecordCreate(
    caller: AgentCaller,
    call: Extract<ProposeCall, { kind: "asset_create" | "location_create" }>,
  ): Promise<ProposeResult> {
    const { siteId } = call;
    const target: ProposalTarget =
      call.kind === "asset_create" ? "asset" : "location";
    const site = await pool.query<{ organisation_id: string }>(
      `SELECT s.organisation_id FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
      [caller.agentId, siteId],
    );
    const organisationId = site.rows[0]?.organisation_id;
    const held = await rolesAt(pool, caller.agentId, siteId);
    if (!organisationId || !mayDo(held, "readSiteRecords"))
      return { error: "not_found" };
    if (!mayDo(held, "editAssetsAndLocations"))
      return { error: "role_refused" };
    const id = call.input.id ?? randomUUID();
    let proposed: Record<string, ProposalFieldValue>;
    let writeIt: (tx: ActorTx) => Promise<{ code: string | null } | AssetError>;
    if (call.kind === "asset_create") {
      const values = assetCreateValues(siteId, call.input);
      if ("error" in values) return values;
      proposed = {
        name: values.name,
        asset_type_id: values.asset_type_id,
        state: values.state,
        location_id: values.location_id,
        parent_id: values.parent_id,
        make: values.make,
        model: values.model,
        serial_number: values.serial_number,
        installed_on: values.installed_on,
        field_values: values.field_values,
      };
      writeIt = async (tx) => {
        const made = await writeNewAsset(
          tx,
          caller.agentId,
          held,
          organisationId,
          values,
          processNameplateProofs,
          id,
        );
        return "error" in made
          ? (made as AssetError)
          : { code: (made as { code?: string }).code ?? null };
      };
    } else {
      const problem = locationNameProblem(call.input.name);
      if (problem) return { error: "invalid", field: "name", problem };
      const input = {
        id,
        name: call.input.name.trim(),
        parent_id: call.input.parent_id,
      };
      proposed = { name: input.name, parent_id: input.parent_id };
      writeIt = async (tx) => ({
        code: (await writeNewLocation(tx, held, siteId, input)).code,
      });
    }
    const fields = fieldsOf({ kind: call.kind, proposed });
    const sent = {
      siteId,
      proposed,
      reason: call.reason,
      sources: call.sources,
    };
    const written = (code: string | null, grants: GrantAction[]) => ({
      written: {
        target,
        record_id: id,
        work_order_id: null,
        code,
        fields,
        under_grants: grants,
      },
    });
    const earlier = await earlierProposal(caller, id, call.kind, sent);
    if (earlier) return earlier;
    const made = await madeBy(pool, target, id);
    // A granted create sent again: its own record answers again. Reviewed, it
    // doesn't: this content may differ, and nobody would have seen it.
    if (made)
      return made.site_id === siteId &&
        made.by === caller.agentId &&
        !reviewed("new_asset_or_location", siteId)
        ? written(made.code, ["editAssetsAndLocations"])
        : { error: "id_taken" };
    try {
      const result = await writeOnce(caller, async (tx) => {
        const readOnly = await lockAgent(tx, caller.agentId);
        const tried = await dryRun(tx, () => writeIt(tx));
        if ("error" in tried) return tried;
        if (readOnly) return readOnlyRefusal();
        const source = await checkSources(
          tx.client,
          caller.agentId,
          call.sources,
          reviewed("new_asset_or_location", siteId) ? siteId : null,
        );
        if (source) return source;
        const granted = await liveGrants(
          tx.client,
          caller.agentId,
          siteId,
          "new_asset_or_location",
        );
        if (granted.includes("editAssetsAndLocations")) {
          const done = await underGrant(tx, granted, () => writeIt(tx));
          if ("error" in done) return done;
          return written(done.code, granted);
        }
        return insertProposal(tx, caller, held, {
          id,
          site_id: siteId,
          kind: call.kind,
          links: {},
          proposed,
          base: {},
          base_versions: {},
          reason: call.reason,
          sources: call.sources,
          action: "editAssetsAndLocations",
        });
      });
      if ("error" in result) return result as ProposeResult;
      if ("written" in result) return result;
      return { proposal: ownOf(result), created: true };
    } catch (err) {
      if (
        err instanceof pg.DatabaseError &&
        err.constraint === "agent_proposal_pkey"
      )
        return (
          (await earlierProposal(caller, id, call.kind, sent)) ?? {
            error: "id_taken",
          }
        );
      throw err;
    }
  }

  /**
   * An agent's edit of an asset or location (#575): tried as the agent
   * exactly as a person's edit, so it is refused as theirs would be, then
   * written under a live grant or kept for a person. The main photo is a
   * person's to set in every case.
   */
  async function proposeRecordChange(
    caller: AgentCaller,
    call: Extract<ProposeCall, { kind: "asset_change" | "location_change" }>,
  ): Promise<ProposeResult> {
    if (call.kind === "asset_change" && call.changes.main_photo !== undefined)
      return {
        error: "person_only",
        reason: agentProposeReason("person_only"),
      };
    const target =
      call.kind === "asset_change" ? ("asset" as const) : ("location" as const);
    const id = call.kind === "asset_change" ? call.assetId : call.locationId;
    const apply = (
      tx: ActorTx,
    ): Promise<
      | { row: { code: string | null }; changed: string[] }
      | { location: LocationRow }
      | AssetError
      | LocationError
    > =>
      call.kind === "asset_change"
        ? applyAssetUpdate(tx, caller.agentId, id, call.changes)
        : applyLocationUpdate(tx, caller.agentId, id, call.changes);
    const result = await writeOnce(caller, async (tx) => {
      const readOnly = await lockAgent(tx, caller.agentId);
      const tried = await dryRun(tx, () => apply(tx));
      if ("error" in tried) return tried;
      const now = (await readRecordNow(
        tx.client,
        target,
        id,
        true,
      )) as RecordNow;
      const proposed: Record<string, ProposalFieldValue> = {};
      if ("changed" in tried) {
        const row = tried.row as unknown as Record<string, ProposalFieldValue>;
        for (const column of tried.changed) {
          if (!isProposalFieldOf(call.kind, column)) continue;
          proposed[column] =
            column === "field_values"
              ? (call.kind === "asset_change" && call.changes.field_values) ||
                {}
              : (row[column] ?? null);
        }
      } else if ("location" in tried) {
        for (const field of locationProposalFields) {
          const next = tried.location[field] ?? null;
          if (!isDeepStrictEqual(now.values[field] ?? null, next))
            proposed[field] = next;
        }
      }
      const fields = fieldsOf({ kind: call.kind, proposed });
      if (fields.length === 0) return { error: "bad_request" } as const;
      if (readOnly) return readOnlyRefusal();
      const source = await checkSources(
        tx.client,
        caller.agentId,
        call.sources,
        reviewed("asset_or_location_fields", now.site_id) ? now.site_id : null,
      );
      if (source) return source;
      const held = await rolesAt(tx.client, caller.agentId, now.site_id);
      const granted = await liveGrants(
        tx.client,
        caller.agentId,
        now.site_id,
        "asset_or_location_fields",
      );
      if (
        granted.includes("editAssetsAndLocations") &&
        mayDo(held, "editAssetsAndLocations")
      ) {
        const done = await underGrant(tx, granted, () => apply(tx));
        if ("error" in done) return done;
        return {
          written: {
            target,
            record_id: id,
            work_order_id: null,
            code: "row" in done ? done.row.code : done.location.code,
            fields,
            under_grants: granted,
          },
        };
      }
      return insertProposal(tx, caller, held, {
        site_id: now.site_id,
        kind: call.kind,
        links: target === "asset" ? { asset_id: id } : { location_id: id },
        proposed,
        base: Object.fromEntries(fields.map((f) => [f, now.values[f] ?? null])),
        base_versions: versionsOf(fields, now.field_versions),
        reason: call.reason,
        sources: call.sources,
        action: "editAssetsAndLocations",
      });
    });
    if ("error" in result) return result as ProposeResult;
    if ("written" in result) return result;
    return { proposal: ownOf(result), created: true };
  }

  /**
   * An agent's triage of a request (#575): tried as the agent exactly as a
   * person's decision. A merge or reject is written under a live grant; an
   * approve always waits, since a person picks its urgency (WO rule 6).
   */
  async function proposeTriage(
    caller: AgentCaller,
    call: Extract<ProposeCall, { kind: "triage" }>,
  ): Promise<ProposeResult> {
    const t = call.triage;
    const decision: TriageDecision =
      t.decision === "approve"
        ? {
            kind: "approve",
            work_order_id: randomUUID(),
            title: t.title,
            work_type: t.work_type,
            urgency: t.urgency ?? "normal",
          }
        : t.decision === "merge"
          ? { kind: "merge", work_order_id: t.merge_into }
          : { kind: "reject", reason: t.requester_reason };
    const decide = (tx: ActorTx) =>
      applyTriageDecision(tx, caller.agentId, call.requestId, decision);
    const result = await writeOnce(caller, async (tx) => {
      const readOnly = await lockAgent(tx, caller.agentId);
      const tried = await dryRun(tx, () => decide(tx));
      if ("error" in tried)
        return tried.error === "wrong_site"
          ? ({ error: "not_found" } as const)
          : asProposalError(tried);
      const request = await tx.client.query<{ site_id: string }>(
        "SELECT site_id FROM request WHERE id = $1",
        [call.requestId],
      );
      const siteId = request.rows[0]?.site_id as string;
      const review = reviewed("triage", siteId);
      if (review && !call.acceptsProposal) return needsProposalClient();
      const proposed: Record<string, ProposalFieldValue> =
        t.decision === "approve"
          ? {
              decision: "approve",
              title: t.title.trim(),
              work_type: t.work_type,
              urgency: t.urgency,
            }
          : t.decision === "merge"
            ? { decision: "merge", merge_into: t.merge_into }
            : {
                decision: "reject",
                requester_reason: t.requester_reason.trim(),
              };
      const fields = fieldsOf({ kind: "triage", proposed });
      const written = (grants: GrantAction[]) => ({
        written: {
          target: "request" as const,
          record_id: call.requestId,
          work_order_id: t.decision === "merge" ? t.merge_into : null,
          code: null,
          fields,
          under_grants: grants,
        },
      });
      if (tried.repeated)
        return review
          ? ({ error: "request_decided" } as const)
          : written(["triageRequests"]);
      if (readOnly) return readOnlyRefusal();
      const source = await checkSources(
        tx.client,
        caller.agentId,
        call.sources,
        review ? siteId : null,
      );
      if (source) return source;
      const held = await rolesAt(tx.client, caller.agentId, siteId);
      if (t.decision !== "approve") {
        const granted = await liveGrants(
          tx.client,
          caller.agentId,
          siteId,
          "triage",
        );
        if (
          granted.includes("triageRequests") &&
          mayDo(held, "triageRequests")
        ) {
          const done = await underGrant(tx, granted, () => decide(tx));
          if ("error" in done)
            return done.error === "wrong_site"
              ? ({ error: "not_found" } as const)
              : asProposalError(done);
          return written(granted);
        }
      }
      return insertProposal(tx, caller, held, {
        site_id: siteId,
        kind: "triage",
        links: { request_id: call.requestId },
        proposed,
        base: {},
        base_versions: {},
        reason: call.reason,
        sources: call.sources,
        action: "triageRequests",
      });
    });
    if ("error" in result) return result as ProposeResult;
    if ("written" in result) return result;
    return { proposal: ownOf(result), created: true };
  }

  /** Locks a proposal a person is deciding, or refuses as its reader sees it. */
  async function lockFor(
    tx: ActorTx,
    personId: string,
    id: string,
    reads?: readonly LaterWrite[],
  ): Promise<{ row: ProposalRow; access: Access }> {
    const row = await lockProposal(tx.client, id);
    if (
      reads &&
      (row?.kind === "status_move" || row?.kind === "comment_withdraw") &&
      !reads.includes(row.kind)
    )
      throw new Refused({ error: "not_found" });
    const access = row ? await accessTo(tx.client, personId, row) : null;
    if (!row || !access) throw new Refused({ error: "not_found" });
    if (access.agent)
      throw new Refused({
        error: "person_only",
        reason: agentProposeReason("person_only"),
      });
    return { row, access };
  }

  function alreadyDecided(row: ProposalRow): Refused {
    return new Refused({
      error: "already_decided",
      state: shownState(row),
      decided: decidedOf(row) ?? {
        by_name: null,
        at: new Date(now()).toISOString(),
      },
      ...(row.closed_as ? { closed_as: row.closed_as } : {}),
    });
  }

  async function decisionAnswer(
    db: Db,
    personId: string,
    id: string,
  ): Promise<AgentProposalDecision> {
    const proposal = await freshView(db, personId, id);
    const row = (await readProposal(db, id)) as ProposalRow;
    if (row.status !== "confirmed") return { proposal };
    if (
      (row.kind === "create" || row.kind === "triage") &&
      row.work_order_id &&
      row.wo_code !== null
    )
      return {
        proposal,
        work_order: { id: row.work_order_id, code: row.wo_code },
      };
    const record = isCreateProposal(row.kind) ? recordOf(row) : null;
    return record
      ? {
          proposal,
          record: {
            target: proposalTarget(row.kind),
            id: record.id,
            code: record.code,
          },
        }
      : { proposal };
  }

  async function confirmCreate(
    tx: ActorTx,
    personId: string,
    row: ProposalRow,
    access: Access,
    body: AgentProposalConfirm,
  ): Promise<AgentProposalDecision> {
    if (!body.urgency)
      throw new Refused({
        error: "invalid",
        field: "urgency",
        problem: "required",
      });
    if (body.priority === undefined)
      throw new Refused({
        error: "invalid",
        field: "priority",
        problem: "required",
      });
    const fields = fieldsOf(row);
    const values: Record<string, ProposalFieldValue> = {};
    const outcomes: Record<string, ProposalOutcome> = {};
    for (const field of fields) {
      const edit = body.edits?.[field];
      const saved =
        edit === undefined
          ? (row.proposed[field] ?? null)
          : editOf(field, edit);
      if (saved === undefined) throw new Refused({ error: "bad_request" });
      values[field] = saved;
      outcomes[field] = proposalOutcome(
        row.proposed[field] ?? null,
        saved,
        undefined,
      );
    }
    if (
      Object.keys(body.edits ?? {}).some(
        (f) => !fields.includes(f as AgentProposalField),
      )
    )
      throw new Refused({ error: "bad_request" });
    const input = {
      title: values.title as string,
      work_type: values.work_type as WorkOrderInput["work_type"],
      sub_type_id: (values.sub_type_id as string | null) ?? null,
      description: (values.description as string | null) ?? null,
      estimated_hours: (values.estimated_hours as number | null) ?? null,
    };
    const problem = workOrderFieldsProblem(input);
    if (problem) throw new Refused({ error: "invalid", ...problem });
    const assetId = (row.proposed.asset_id as string | null) ?? null;
    let locationId = row.proposed.location_id as string;
    if (assetId) {
      const asset = await tx.client.query<{ location_id: string }>(
        "SELECT location_id FROM asset WHERE id = $1 AND site_id = $2",
        [assetId, row.site_id],
      );
      const at = asset.rows[0]?.location_id;
      if (!at) throw new Refused({ error: "work_order_asset_missing" });
      locationId = at;
    }
    const allowed = await workOrderCreateAction(
      tx,
      access.held,
      personId,
      row.site_id,
      {},
    );
    if ("error" in allowed) throw new Refused(allowed);
    await actAs(tx, access.held, allowed.action);
    await insertWorkOrder(tx, personId, row.site_id, {
      ...input,
      id: row.id,
      asset_id: assetId,
      location_id: locationId,
      urgency: body.urgency,
    });
    // Compared as saved, so a change to the table or the asset's score at any moment undoes the create.
    const saved = await tx.client.query<{ priority: Priority }>(
      "SELECT priority FROM work_order WHERE id = $1",
      [row.id],
    );
    if (saved.rows[0]?.priority !== body.priority)
      throw new Refused({
        error: "priority_changed",
        proposal: await viewOf(tx.client, personId, row, access),
      });
    const decision: Decision = {
      values,
      outcomes,
      versions: {},
      urgency: body.urgency,
      priority: body.priority,
    };
    await updateRecord(tx, "agent_proposal", row.id, {
      status: "confirmed",
      work_order_id: row.id,
      decided_by: personId,
      decided_at: new Date(now()),
      decision: JSON.stringify(decision),
      saved_versions: JSON.stringify(
        Object.fromEntries(
          fields.filter((f) => values[f] !== null).map((f) => [f, 0]),
        ),
      ),
    });
    await emitEvent(tx, {
      kind: "agent_proposal_decided",
      siteId: row.site_id,
      recordId: row.id,
      payload: { work_order_id: row.id },
    });
    return decisionAnswer(tx.client, personId, row.id);
  }

  /** Records a confirm of a change or priority; it is written when its Undo closes. */
  async function confirmChange(
    tx: ActorTx,
    personId: string,
    row: ProposalRow,
    access: Access,
    body: AgentProposalConfirm,
  ): Promise<AgentProposalDecision | AgentProposalError> {
    const order = (await readOrder(
      tx.client,
      row.work_order_id as string,
      SHARE_ORDER,
    )) as OrderRow;
    if (isLocked(order.status)) {
      await actAs(tx, access.held, actionsOf(row));
      await updateRecord(tx, "agent_proposal", row.id, {
        status: "closed",
        closed_as: order.status === "closed" ? "closed" : "cancelled",
        decided_by: personId,
        decided_at: new Date(now()),
      });
      await emitEvent(tx, {
        kind: "agent_proposal_decided",
        siteId: row.site_id,
        recordId: row.id,
        payload: { work_order_id: order.id },
      });
      // Answered, not thrown: the proposal stays closed.
      return {
        error: "work_order_locked",
        proposal: await freshView(tx.client, personId, row.id),
      };
    }
    const fields = fieldsOf(row);
    const seen = versionsOf(fields, order.field_versions);
    if (!isDeepStrictEqual(seen, versionsOf(fields, body.seen)))
      throw new Refused({
        error: "proposal_changed",
        proposal: await viewOf(tx.client, personId, row, access),
      });
    if (
      Object.keys(body.edits ?? {}).some(
        (f) => !fields.includes(f as AgentProposalField),
      )
    )
      throw new Refused({ error: "bad_request" });
    const values: Record<string, ProposalFieldValue> = {};
    const outcomes: Record<string, ProposalOutcome> = {};
    for (const field of fields) {
      const stale = changedSince(row, order, field);
      const edit = body.edits?.[field];
      const choice = stale ? body.choices?.[field] : undefined;
      if (stale && edit === undefined && choice === undefined)
        throw new Refused({
          error: "invalid",
          field: "choices",
          problem: "required",
        });
      const proposed = row.proposed[field] ?? null;
      if (edit !== undefined) {
        const saved = editOf(field, edit);
        if (saved === undefined) throw new Refused({ error: "bad_request" });
        values[field] = saved;
        outcomes[field] = proposalOutcome(proposed, saved, undefined);
      } else if (choice === "now") {
        values[field] = order.values[field] ?? null;
        outcomes[field] = "kept_now";
      } else {
        values[field] = proposed;
        outcomes[field] = "unchanged";
      }
    }
    const tried = await dryRun(tx, () =>
      applyDecision(tx, personId, row, order, values, outcomes),
    );
    if ("error" in tried)
      throw new Refused(
        tried.error === "wrong_site" ? { error: "not_found" } : tried,
      );
    await actAs(tx, access.held, actionsOf(row));
    const decision: Decision = { values, outcomes, versions: seen };
    await updateRecord(tx, "agent_proposal", row.id, {
      pending: "confirm",
      decided_by: personId,
      decided_at: new Date(now()),
      decision: JSON.stringify(decision),
      undo_until: new Date(now() + REVIEW_UNDO_GRACE_MS),
    });
    return decisionAnswer(tx.client, personId, row.id);
  }

  /**
   * Writes a decided change as the person, through the same functions as
   * their own edit or override; fields they kept as they were are left.
   * Null when there was nothing to write.
   */
  async function applyDecision(
    tx: ActorTx,
    personId: string,
    row: ProposalRow,
    order: OrderRow,
    values: StoredValues,
    outcomes: Record<string, ProposalOutcome>,
  ): Promise<{ written: string[] } | WorkOrderError | { error: "wrong_site" }> {
    const written = fieldsOf(row).filter(
      (f) =>
        outcomes[f] !== "kept_now" &&
        !isDeepStrictEqual(order.values[f] ?? null, values[f] ?? null),
    );
    if (written.length === 0) return { written };
    if (row.kind === "priority") {
      const done = await applyPriorityChange(tx, personId, order.id, {
        kind: "priority",
        from: order.values.priority as Priority,
        to: values.priority as Priority,
        reason: row.reason,
      });
      return "error" in done ? done : { written };
    }
    const done = await applyWorkOrderUpdate(
      tx,
      personId,
      order.id,
      Object.fromEntries(
        written.map((f) => [f, values[f]]),
      ) as WorkOrderChanges & PlanChanges,
    );
    return "error" in done ? done : { written };
  }

  /** The values a person confirms: the agent's, or their edit of each field it may take. */
  function editedValues(
    row: ProposalRow,
    body: AgentProposalConfirm,
    editable: readonly AgentProposalField[],
  ): {
    values: Record<string, ProposalFieldValue>;
    outcomes: Record<string, ProposalOutcome>;
  } {
    if (
      Object.keys(body.edits ?? {}).some(
        (f) => !editable.includes(f as AgentProposalField),
      )
    )
      throw new Refused({ error: "bad_request" });
    const values: Record<string, ProposalFieldValue> = {};
    const outcomes: Record<string, ProposalOutcome> = {};
    for (const field of fieldsOf(row)) {
      const proposed = row.proposed[field] ?? null;
      const edit = body.edits?.[field];
      values[field] = edit === undefined ? proposed : edit;
      outcomes[field] = proposalOutcome(proposed, values[field], undefined);
    }
    return { values, outcomes };
  }

  /**
   * Confirms an asset or location create (#575): the values, with any edit,
   * go through the person's own create, its checks and its default PMs,
   * and are written at once. No urgency: nothing here is a work order.
   */
  async function confirmRecordCreate(
    tx: ActorTx,
    personId: string,
    row: ProposalRow,
    access: Access,
    body: AgentProposalConfirm,
  ): Promise<AgentProposalDecision> {
    const { values, outcomes } = editedValues(row, body, fieldsOf(row));
    let link: Links;
    if (row.kind === "asset_create") {
      const read = readNewAsset({ ...values, id: row.id });
      if ("error" in read) throw new Refused(read);
      const stored = assetCreateValues(row.site_id, read);
      if ("error" in stored) throw new Refused(stored);
      const site = await tx.client.query<{ organisation_id: string }>(
        "SELECT organisation_id FROM site WHERE id = $1",
        [row.site_id],
      );
      const made = await writeNewAsset(
        tx,
        personId,
        access.held,
        site.rows[0]?.organisation_id as string,
        stored,
        processNameplateProofs,
        row.id,
      );
      if ("error" in made) throw new Refused(made as AssetError);
      link = { asset_id: row.id };
    } else {
      const read = readLocationFields(values, ["name", "parent_id"]);
      if ("error" in read) throw new Refused(read);
      const name = read.name ?? "";
      const problem = locationNameProblem(name);
      if (problem)
        throw new Refused({ error: "invalid", field: "name", problem });
      await writeNewLocation(tx, access.held, row.site_id, {
        id: row.id,
        name,
        parent_id: read.parent_id ?? null,
      });
      link = { location_id: row.id };
    }
    const decision: Decision = { values, outcomes, versions: {} };
    await updateRecord(tx, "agent_proposal", row.id, {
      status: "confirmed",
      ...link,
      decided_by: personId,
      decided_at: new Date(now()),
      decision: JSON.stringify(decision),
      saved_versions: JSON.stringify(
        Object.fromEntries(
          fieldsOf(row)
            .filter((f) => values[f] !== null)
            .map((f) => [f, 0]),
        ),
      ),
    });
    await emitEvent(tx, {
      kind: "agent_proposal_decided",
      siteId: row.site_id,
      recordId: row.id,
      payload: link,
    });
    return decisionAnswer(tx.client, personId, row.id);
  }

  /** Closes a proposal whose record can't take it now; it reads closed by `closedAs`. */
  async function closeProposal(
    tx: ActorTx,
    row: ProposalRow,
    closedAs: AgentProposalClosedAs,
    by: { id: string; at: Date },
  ): Promise<void> {
    await updateRecord(tx, "agent_proposal", row.id, {
      status: "closed",
      closed_as: closedAs,
      pending: null,
      decision: null,
      decision_reason: null,
      undo_until: null,
      undo_held_until: null,
      returned_as: null,
      decided_by: by.id,
      decided_at: by.at,
    });
    await emitEvent(tx, {
      kind: "agent_proposal_decided",
      siteId: row.site_id,
      recordId: row.id,
      payload: linksOf(row),
    });
  }

  /**
   * Records a confirm of an asset or location change (#575); it is written
   * when its Undo closes. A Retired asset closes it.
   */
  async function confirmRecordChange(
    tx: ActorTx,
    personId: string,
    row: ProposalRow,
    access: Access,
    body: AgentProposalConfirm,
  ): Promise<AgentProposalDecision | AgentProposalError> {
    const target = row.kind === "asset_change" ? "asset" : "location";
    const current = await readRecordNow(
      tx.client,
      target,
      (row.asset_id ?? row.location_id) as string,
      true,
    );
    if (!current) throw new Refused({ error: "not_found" });
    if (current.state === "retired") {
      await actAs(tx, access.held, actionsOf(row));
      await closeProposal(tx, row, "retired", {
        id: personId,
        at: new Date(now()),
      });
      // Answered, not thrown: the proposal stays closed.
      return {
        error: "asset_retired",
        proposal: await freshView(tx.client, personId, row.id),
      };
    }
    const fields = fieldsOf(row);
    const seen = versionsOf(fields, current.field_versions);
    if (!isDeepStrictEqual(seen, versionsOf(fields, body.seen)))
      throw new Refused({
        error: "proposal_changed",
        proposal: await viewOf(tx.client, personId, row, access),
      });
    if (
      Object.keys(body.edits ?? {}).some(
        (f) => !fields.includes(f as AgentProposalField),
      )
    )
      throw new Refused({ error: "bad_request" });
    const values: Record<string, ProposalFieldValue> = {};
    const outcomes: Record<string, ProposalOutcome> = {};
    for (const field of fields) {
      const stale = changedSince(row, current, field);
      const edit = body.edits?.[field];
      const choice = stale ? body.choices?.[field] : undefined;
      if (stale && edit === undefined && choice === undefined)
        throw new Refused({
          error: "invalid",
          field: "choices",
          problem: "required",
        });
      const proposed = row.proposed[field] ?? null;
      if (edit !== undefined) {
        const read =
          target === "asset"
            ? readAssetChanges({ [field]: edit })
            : readLocationFields({ [field]: edit }, locationProposalFields);
        if ("error" in read) throw new Refused(read);
        values[field] = edit;
        outcomes[field] = proposalOutcome(proposed, edit, undefined);
      } else if (choice === "now") {
        values[field] = current.values[field] ?? null;
        outcomes[field] = "kept_now";
      } else {
        values[field] = proposed;
        outcomes[field] = "unchanged";
      }
    }
    const tried = await dryRun(tx, () =>
      applyRecordDecision(tx, personId, row, current, values, outcomes),
    );
    if ("error" in tried) throw new Refused(tried);
    await actAs(tx, access.held, actionsOf(row));
    const decision: Decision = { values, outcomes, versions: seen };
    await updateRecord(tx, "agent_proposal", row.id, {
      pending: "confirm",
      decided_by: personId,
      decided_at: new Date(now()),
      decision: JSON.stringify(decision),
      undo_until: new Date(now() + REVIEW_UNDO_GRACE_MS),
    });
    return decisionAnswer(tx.client, personId, row.id);
  }

  /**
   * Writes a decided asset or location change as the person, through their
   * own edit (#575); fields they kept as they were are left. A new asset
   * type brings its extra field values with it.
   */
  async function applyRecordDecision(
    tx: ActorTx,
    personId: string,
    row: ProposalRow,
    current: RecordNow,
    values: StoredValues,
    outcomes: Record<string, ProposalOutcome>,
  ): Promise<{ written: string[] } | AssetError | LocationError> {
    const asked = fieldsOf(row).filter(
      (f) =>
        outcomes[f] !== "kept_now" &&
        !isDeepStrictEqual(current.values[f] ?? null, values[f] ?? null),
    );
    if (asked.length === 0) return { written: asked };
    const changes: Record<string, unknown> = Object.fromEntries(
      asked.map((f) => [f, values[f]]),
    );
    if (row.kind === "location_change") {
      const done = await applyLocationUpdate(
        tx,
        personId,
        current.id,
        changes as LocationChanges,
      );
      return "error" in done ? done : { written: asked };
    }
    if ("asset_type_id" in changes && !("field_values" in changes))
      changes.field_values = values.field_values ?? {};
    const done = await applyAssetUpdate(
      tx,
      personId,
      current.id,
      changes as AssetChanges,
    );
    if ("error" in done) return done;
    // The edit judges extra field values with the removed fields' saved
    // values merged in: an equal set writes nothing, so it marks nothing.
    return { written: asked.filter((f) => done.changed.includes(f)) };
  }

  /** A triage proposal's request, locked as a decision locks it; its state. */
  async function lockRequest(
    tx: ActorTx,
    row: ProposalRow,
  ): Promise<RequestState | null> {
    const res = await tx.client.query<{ state: RequestState }>(
      "SELECT state FROM request WHERE id = $1 FOR NO KEY UPDATE",
      [row.request_id],
    );
    return res.rows[0]?.state ?? null;
  }

  /**
   * Closes a triage proposal whose request a person decided another way,
   * as decided by them (#575). False when the request names no person.
   */
  async function closeForRequest(
    tx: ActorTx,
    row: ProposalRow,
  ): Promise<boolean> {
    const res = await tx.client.query<{ id: string | null; at: Date | null }>(
      `SELECT p.id, r.decided_at AS at FROM request r
       LEFT JOIN person p ON p.id::text = r.decided_by WHERE r.id = $1`,
      [row.request_id],
    );
    const by = res.rows[0];
    if (!by?.id) return false;
    await closeProposal(tx, row, "request_decided", {
      id: by.id,
      at: by.at ?? new Date(now()),
    });
    return true;
  }

  /** The answer when the request was decided while the proposal waited: it closed. */
  async function requestDecided(
    tx: ActorTx,
    personId: string,
    row: ProposalRow,
    access: Access,
  ): Promise<AgentProposalError> {
    await actAs(tx, access.held, actionsOf(row));
    await closeForRequest(tx, row);
    return {
      error: "request_decided",
      proposal: await freshView(tx.client, personId, row.id),
    };
  }

  /**
   * Confirms a triage approve (#575): the work order, the request's
   * decision and the proposal in one transaction, written at once with no
   * Undo, as a person's own approve. The person picks urgency and sees its
   * priority; a changed priority table refuses it.
   */
  async function confirmTriageApprove(
    tx: ActorTx,
    personId: string,
    row: ProposalRow,
    access: Access,
    body: AgentProposalConfirm,
  ): Promise<AgentProposalDecision | AgentProposalError> {
    if (!body.urgency)
      throw new Refused({
        error: "invalid",
        field: "urgency",
        problem: "required",
      });
    if (body.priority === undefined)
      throw new Refused({
        error: "invalid",
        field: "priority",
        problem: "required",
      });
    const { values, outcomes } = editedValues(row, body, [
      "title",
      "work_type",
    ]);
    if (typeof values.title !== "string" || !isWorkType(values.work_type))
      throw new Refused({ error: "bad_request" });
    if ((await lockRequest(tx, row)) !== "sent")
      return requestDecided(tx, personId, row, access);
    const done = await applyTriageDecision(
      tx,
      personId,
      row.request_id as string,
      {
        kind: "approve",
        work_order_id: row.id,
        title: values.title,
        work_type: values.work_type,
        urgency: body.urgency,
      },
    );
    if ("error" in done)
      throw new Refused(
        done.error === "wrong_site" ? { error: "not_found" } : done,
      );
    const saved = await tx.client.query<{
      priority: Priority;
      field_versions: Record<string, number>;
    }>("SELECT priority, field_versions FROM work_order WHERE id = $1", [
      row.id,
    ]);
    const order = saved.rows[0];
    if (order?.priority !== body.priority)
      throw new Refused({
        error: "priority_changed",
        proposal: await viewOf(tx.client, personId, row, access),
      });
    values.title = values.title.trim();
    const decision: Decision = {
      values,
      outcomes,
      versions: {},
      urgency: body.urgency,
      priority: body.priority,
    };
    await actAs(tx, access.held, actionsOf(row));
    await updateRecord(tx, "agent_proposal", row.id, {
      status: "confirmed",
      work_order_id: row.id,
      decided_by: personId,
      decided_at: new Date(now()),
      decision: JSON.stringify(decision),
      // The work order's title and work type are the agent's: its marks read these.
      saved_versions: JSON.stringify(
        versionsOf(["title", "work_type"], order.field_versions),
      ),
    });
    await emitEvent(tx, {
      kind: "agent_proposal_decided",
      siteId: row.site_id,
      recordId: row.id,
      payload: { request_id: row.request_id, work_order_id: row.id },
    });
    return decisionAnswer(tx.client, personId, row.id);
  }

  /**
   * Records a confirm of a triage merge or reject (#575); the request is
   * decided when its Undo closes, so Undo leaves it Sent with no event.
   */
  async function confirmTriageDecision(
    tx: ActorTx,
    personId: string,
    row: ProposalRow,
    access: Access,
    body: AgentProposalConfirm,
  ): Promise<AgentProposalDecision | AgentProposalError> {
    const merge = row.proposed.decision === "merge";
    const { values, outcomes } = editedValues(row, body, [
      merge ? "merge_into" : "requester_reason",
    ]);
    if (typeof values[merge ? "merge_into" : "requester_reason"] !== "string")
      throw new Refused({ error: "bad_request" });
    if ((await lockRequest(tx, row)) !== "sent")
      return requestDecided(tx, personId, row, access);
    const decision = triageOf(values, "", "normal");
    const tried = await dryRun(tx, () =>
      applyTriageDecision(tx, personId, row.request_id as string, decision),
    );
    if ("error" in tried)
      throw new Refused(
        tried.error === "wrong_site" ? { error: "not_found" } : tried,
      );
    await actAs(tx, access.held, actionsOf(row));
    await updateRecord(tx, "agent_proposal", row.id, {
      pending: "confirm",
      decided_by: personId,
      decided_at: new Date(now()),
      decision: JSON.stringify({ values, outcomes, versions: {} }),
      undo_until: new Date(now() + REVIEW_UNDO_GRACE_MS),
    });
    return decisionAnswer(tx.client, personId, row.id);
  }

  async function proposeMove(
    caller: AgentCaller,
    call: Extract<ProposeCall, { kind: "status_move" }>,
  ): Promise<ProposeResult> {
    const { workOrderId: id, move } = call;
    const result = await writeOnce(caller, async (tx) => {
      const readOnly = await lockAgent(tx, caller.agentId);
      const before = await readOrder(tx.client, id);
      if (!before) return { error: "not_found" } as const;
      const review = reviewed("work_order_status", before.site_id);
      const run = () => runMove(tx, id, move, now, drafting);
      const tried = await dryRun(tx, run);
      if ("error" in tried) return tried;
      if (readOnly) return readOnlyRefusal();
      const order = await readOrder(tx.client, id, review ? SHARE_ORDER : "");
      if (!order) return { error: "not_found" } as const;
      if (review && !call.acceptsProposal) return needsProposalClient();
      if (
        review &&
        !isDeepStrictEqual(before.field_versions, order.field_versions)
      )
        return { error: "work_order_status_changed" } as const;
      const source = await checkSources(
        tx.client,
        caller.agentId,
        call.sources,
        review ? order.site_id : null,
      );
      if (source) return source;
      const proposed = moveValues(move, tried.row.status, review);
      const action = proposed.action;
      if (order.status !== proposed.from)
        return { error: "work_order_status_changed" } as const;
      const granted = await liveGrants(
        tx.client,
        caller.agentId,
        order.site_id,
        "work_order_status",
      );
      if (granted.length) {
        const saved = await underGrant(tx, granted, run);
        if ("error" in saved) return saved;
        return {
          moveAction: action,
          written: {
            target: "work_order" as const,
            record_id: id,
            work_order_id: id,
            code: order.code,
            fields: fieldsOf({ kind: call.kind, proposed }),
            under_grants: granted,
          },
        };
      }
      const held = await rolesAt(tx.client, caller.agentId, order.site_id);
      if (!mayDo(held, action)) return { error: "role_refused" } as const;
      return insertProposal(tx, caller, held, {
        site_id: order.site_id,
        kind: call.kind,
        links: { work_order_id: id },
        proposed,
        base: { status: order.status },
        base_versions: versionsOf(["status"], order.field_versions),
        reason: call.reason,
        sources: call.sources,
        action,
      });
    });
    if ("error" in result) return result as ProposeResult;
    if ("written" in result) return { written: result.written };
    return { proposal: ownOf(result), created: true };
  }

  async function confirmMove(
    tx: ActorTx,
    row: ProposalRow,
    access: Access,
    body: AgentProposalConfirm,
  ) {
    if (
      body.choices ||
      body.urgency ||
      body.priority ||
      body.mentions ||
      (body.edits &&
        body.expected_status !== undefined &&
        body.edits.status !== body.expected_status)
    )
      throw new Refused({ error: "bad_request" });
    const id = row.work_order_id as string;
    const exact =
      reviewed("work_order_status", row.site_id) ||
      hasExactMove(row.proposed) ||
      body.expected_status !== undefined;
    const move = body.edits
      ? await editedMove(
          tx.client,
          id,
          tx.actor,
          access.held,
          row.agent_id,
          body.edits,
          exact,
        )
      : storedMove(row.proposed);
    if (!move) throw new Refused({ error: "bad_request" });
    const current = await readOrder(tx.client, id);
    if (!current) throw new Refused({ error: "not_found" });
    const versions = versionsOf(["status"], current.field_versions);
    if (!isDeepStrictEqual(body.seen, versions))
      throw new Refused({
        error: "proposal_changed",
        proposal: await viewOf(tx.client, tx.actor, row, access),
      });
    const tried = await dryRun(tx, () =>
      runMove(tx, id, move, now, drafting, versions.status, row.agent_id),
    );
    if ("error" in tried) throw new Refused(tried);
    const values = moveValues(move, tried.row.status, exact);
    if (
      exact &&
      values.status !==
        (body.edits?.status ?? body.expected_status ?? row.proposed.status)
    )
      throw new Refused({
        error: "proposal_changed",
        message: t("server.agentProposals.moveOutcomeChanged"),
        proposal: await viewOf(tx.client, tx.actor, row, access),
      });
    await actAs(tx, access.held, values.action);
    const decision: Decision = {
      values,
      versions,
      outcomes: Object.fromEntries(
        fieldsOf(row).map((f) => [
          f,
          proposalOutcome(
            row.proposed[f] ?? null,
            values[f] ?? null,
            undefined,
          ),
        ]),
      ),
    };
    return waitForUndo(tx, row.id, decision);
  }

  /**
   * A meter reading (#1472): tried as the program exactly as a person's,
   * then recorded under a live grant or kept for a person.
   */
  async function proposeReading(
    caller: AgentCaller,
    call: Extract<ProposeCall, { kind: "meter_reading" }>,
  ): Promise<ProposeResult> {
    const { siteId, reading } = call;
    const id = randomUUID();
    const record = (tx: ActorTx) =>
      recordReading(tx, siteId, id, reading, new Date(now()));
    const result = await writeOnce(caller, async (tx) => {
      const readOnly = await lockAgent(tx, caller.agentId);
      const tried = await dryRun(tx, () => record(tx));
      if ("error" in tried) return tried;
      const at = await readingContext(tx.client, reading);
      if (!at) return { error: "not_found" } as const;
      if (at.asset.state === "retired")
        return { error: "asset_retired" } as const;
      if (readOnly) return readOnlyRefusal();
      const source = await checkSources(
        tx.client,
        caller.agentId,
        call.sources,
        reviewed("meter_reading", siteId) ? siteId : null,
      );
      if (source) return source;
      const values = readingValues(reading);
      const granted = await liveGrants(
        tx.client,
        caller.agentId,
        siteId,
        "meter_reading",
      );
      if (granted.length > 0) {
        const done = await underGrant(tx, granted, () => record(tx));
        if ("error" in done) return done;
        return {
          written: {
            target: "asset" as const,
            record_id: at.asset.id,
            work_order_id: null,
            code: at.asset.code,
            fields: fieldsOf({ kind: call.kind, proposed: values }),
            under_grants: granted,
            reading: { id, meter_id: reading.meter_id, flag: done.flag },
          },
        };
      }
      const held = await rolesAt(tx.client, caller.agentId, siteId);
      return insertProposal(tx, caller, held, {
        id,
        site_id: siteId,
        kind: call.kind,
        links: { asset_id: at.asset.id, meter_id: reading.meter_id },
        proposed: values,
        base: at.last ? { value: at.last.value, recorded_at: at.last.at } : {},
        base_versions: {},
        reason: call.reason,
        sources: call.sources,
        action: "recordMeterReading",
      });
    });
    if ("error" in result) return result as ProposeResult;
    if ("written" in result) return result;
    return { proposal: ownOf(result), created: true };
  }

  /**
   * Records a confirm of a meter reading (#1472); it is saved, as the
   * program's, when its Undo closes. Only the value may be edited.
   */
  async function confirmReading(
    tx: ActorTx,
    personId: string,
    row: ProposalRow,
    access: Access,
    body: AgentProposalConfirm,
  ): Promise<AgentProposalDecision | AgentProposalError> {
    const { value: edit, ...otherEdits } = body.edits ?? {};
    if (Object.keys(otherEdits).length > 0 || body.choices)
      throw new Refused({ error: "bad_request" });
    if (edit !== undefined && !Number.isFinite(edit))
      throw new Refused({ error: "meter_input_invalid" });
    const at = await lockedReadingContext(
      tx,
      row.site_id,
      readingOf(row.proposed),
    );
    if (!at) throw new Refused({ error: "not_found" });
    if (at.asset.state === "retired") {
      await actAs(tx, access.held, actionsOf(row));
      await closeProposal(tx, row, "retired", {
        id: personId,
        at: new Date(now()),
      });
      // Answered, not thrown: the proposal stays closed.
      return {
        error: "asset_retired",
        proposal: await freshView(tx.client, personId, row.id),
      };
    }
    if (!isDeepStrictEqual(at.seen, body.seen))
      throw new Refused({
        error: "proposal_changed",
        proposal: await viewOf(tx.client, personId, row, access),
      });
    const values: StoredValues = {
      ...row.proposed,
      ...(edit === undefined ? {} : { value: edit }),
    };
    const tried = await dryRun(tx, () => recordProposed(tx, row, values));
    if ("error" in tried) throw new Refused(tried);
    await actAs(tx, access.held, actionsOf(row));
    const decision: Decision = {
      values,
      outcomes: Object.fromEntries(
        fieldsOf(row).map((f) => [
          f,
          proposalOutcome(
            row.proposed[f] ?? null,
            values[f] ?? null,
            undefined,
          ),
        ]),
      ),
      versions: at.seen,
      flag: tried.flag,
    };
    return waitForUndo(tx, row.id, decision);
  }

  async function waitForUndo(tx: ActorTx, id: string, decision: Decision) {
    const personId = tx.actor;
    await updateRecord(tx, "agent_proposal", id, {
      pending: "confirm",
      decided_by: personId,
      decided_at: new Date(now()),
      decision: JSON.stringify(decision),
      undo_until: new Date(now() + REVIEW_UNDO_GRACE_MS),
      returned_as: null,
    });
    return decisionAnswer(tx.client, personId, id);
  }

  /** Saves a confirmed reading as the program's, with the proposal's id; `tx.actor` is the person confirming. */
  function recordProposed(tx: ActorTx, row: ProposalRow, values: StoredValues) {
    return recordReading(
      tx,
      row.site_id,
      row.id,
      readingOf(values),
      new Date(now()),
      {
        id: row.agent_id,
        role: row.acting_role,
        company: row.acting_company,
      },
    );
  }

  /**
   * Saves a confirmed reading whose Undo closed (#1472). When it would now
   * be flagged otherwise than the person saw, they decide again.
   */
  async function finalizeReading(
    tx: ActorTx,
    row: ProposalRow,
    held: HeldRoles,
    holds: boolean,
  ): Promise<boolean> {
    if (!holds) {
      await backToWaiting(tx, row.id, "role_refused");
      return true;
    }
    await actAs(tx, held, actionsOf(row));
    const decision = row.decision as Decision;
    const at = await lockedReadingContext(
      tx,
      row.site_id,
      readingOf(decision.values),
    );
    if (at?.asset.state === "retired") {
      await closeProposal(tx, row, "retired", {
        id: tx.actor,
        at: row.decided_at ?? new Date(now()),
      });
      return true;
    }
    let returned: AgentProposalReturnedAs = "not_saved";
    const done = await attempt<SavedReading>(tx, async () => {
      const saved = await recordProposed(tx, row, decision.values);
      if ("error" in saved || saved.flag === decision.flag) return saved;
      returned = "flag_changed";
      return { error: returned };
    });
    if (!done) {
      await backToWaiting(tx, row.id, returned);
      return true;
    }
    await updateRecord(tx, "agent_proposal", row.id, {
      status: "confirmed",
      pending: null,
      undo_until: null,
      undo_held_until: null,
    });
    await emitEvent(tx, {
      kind: "agent_proposal_decided",
      siteId: row.site_id,
      recordId: row.id,
      payload: linksOf(row),
    });
    return true;
  }

  /**
   * A new request (#1475): tried as the program exactly as a person's, then
   * sent to triage under a live grant or kept for a person.
   */
  async function proposeRequest(
    caller: AgentCaller,
    call: Extract<ProposeCall, { kind: "request_create" }>,
  ): Promise<ProposeResult> {
    const { siteId, request } = call;
    const id = randomUUID();
    const result = await writeOnce(caller, async (tx) => {
      const readOnly = await lockAgent(tx, caller.agentId);
      const held = await rolesAt(tx.client, caller.agentId, siteId);
      const tried = await dryRun(tx, () =>
        raiseRequest(tx, siteId, id, request, false),
      );
      if ("error" in tried)
        return tried.error === "role_refused" && !heldList(held).length
          ? ({ error: "not_found" } as const)
          : tried;
      const review = reviewed("new_request", siteId);
      if (review && !call.acceptsProposal) return needsProposalClient();
      if (readOnly) return readOnlyRefusal();
      const source = await checkSources(
        tx.client,
        caller.agentId,
        call.sources,
        review ? siteId : null,
      );
      if (source) return source;
      const granted = await liveGrants(
        tx.client,
        caller.agentId,
        siteId,
        "new_request",
      );
      if (granted.length > 0) {
        const done = await underGrant(tx, granted, () =>
          raiseRequest(tx, siteId, id, request, true),
        );
        if ("error" in done) return done;
        return {
          written: {
            target: "request" as const,
            record_id: id,
            work_order_id: null,
            code: null,
            fields: [...requestProposalFields],
            under_grants: granted,
          },
        };
      }
      return insertProposal(tx, caller, held, {
        id,
        site_id: siteId,
        kind: call.kind,
        links: {},
        proposed: { ...request },
        base: {},
        base_versions: {},
        reason: call.reason,
        sources: call.sources,
        action: "sendAppRequest",
      });
    });
    if ("error" in result) return result as ProposeResult;
    if ("written" in result) return result;
    return { proposal: ownOf(result), created: true };
  }

  /**
   * Sends a proposed request to triage at once, as the program's and with
   * the proposal's id (#1475); the person may edit its words first.
   */
  async function confirmRequest(
    tx: ActorTx,
    personId: string,
    row: ProposalRow,
    access: Access,
    body: AgentProposalConfirm,
  ): Promise<AgentProposalDecision> {
    if (body.choices || body.urgency)
      throw new Refused({ error: "bad_request" });
    const edited = body.edits?.description;
    const edits =
      typeof edited === "string" ? { description: edited.trim() } : body.edits;
    const { values, outcomes } = editedValues(
      row,
      { ...body, edits },
      requestProposalFields,
    );
    const { description } = values;
    if (typeof description !== "string")
      throw new Refused({
        error: "invalid",
        field: "description",
        problem: "blank",
      });
    const problem = requestDescriptionProblem(description);
    if (problem)
      throw new Refused({ error: "invalid", field: "description", problem });
    await actAs(tx, access.held, actionsOf(row));
    const sent = await raiseProposed(tx, row, description);
    if ("error" in sent) throw new Refused(sent);
    const link: Links = { request_id: sent.id };
    const decision: Decision = { values, outcomes, versions: {} };
    await updateRecord(tx, "agent_proposal", row.id, {
      status: "confirmed",
      ...link,
      decided_by: personId,
      decided_at: new Date(now()),
      decision: JSON.stringify(decision),
      saved_versions: JSON.stringify({ description: 0 }),
    });
    await emitEvent(tx, {
      kind: "agent_proposal_decided",
      siteId: row.site_id,
      recordId: row.id,
      payload: link,
    });
    return decisionAnswer(tx.client, personId, row.id);
  }

  const programOf = (row: ProposalRow) => ({
    id: row.agent_id,
    role: row.acting_role,
    company: row.acting_company,
  });

  const orderOf = (row: ProposalRow) => ({
    id: row.work_order_id as string,
    site_id: row.site_id,
  });

  const commentCall = (
    commentId: string | null,
    words: ProgramWords,
  ): ProgramComment =>
    commentId === null
      ? { kind: "post", commentId, ...words }
      : { kind: "edit", commentId, ...words };

  /**
   * A program's comment on a work order, or an edit of its own (#1473): tried
   * as the program exactly as a person's, then posted under a live grant or
   * kept for a person. The comment or version gets the proposal's id.
   */
  async function proposeComment(
    caller: AgentCaller,
    call: Extract<ProposeCall, { kind: "comment" | "comment_edit" }>,
  ): Promise<ProposeResult> {
    const id = randomUUID();
    const commentId = call.kind === "comment_edit" ? call.commentId : null;
    const result = await writeOnce(caller, async (tx) => {
      const readOnly = await lockAgent(tx, caller.agentId);
      const order = await readOrder(tx.client, call.workOrderId);
      if (!order) return { error: "not_found" } as const;
      const comment = commentId
        ? await readCommentNow(tx.client, commentId, true)
        : null;
      if (commentId && comment?.work_order_id !== order.id)
        return { error: "not_found" } as const;
      const save = () =>
        writeProgramComment(tx, order, id, commentCall(commentId, call.words));
      const tried = await dryRun(tx, save);
      if ("error" in tried) return tried;
      if (comment && now() > comment.edit_until.getTime())
        return { error: "comment_edit_window" } as const;
      if (readOnly) return readOnlyRefusal();
      const source = await checkSources(
        tx.client,
        caller.agentId,
        call.sources,
      );
      if (source) return source;
      const granted = await liveGrants(
        tx.client,
        caller.agentId,
        order.site_id,
        "work_order_comment",
      );
      if (granted.length > 0) {
        const done = await underGrant(tx, granted, save);
        if ("error" in done) return done;
        return {
          written: {
            target: "work_order" as const,
            record_id: order.id,
            work_order_id: order.id,
            code: order.code,
            fields: ["comment" as const],
            under_grants: granted,
            comment: { id: commentId ?? id, withdrawn: false },
          },
        };
      }
      const held = await rolesAt(tx.client, caller.agentId, order.site_id);
      return insertProposal(tx, caller, held, {
        id,
        site_id: order.site_id,
        kind: call.kind,
        links: {
          work_order_id: order.id,
          ...(commentId ? { comment_id: commentId } : {}),
        },
        proposed: commentValues(call.words),
        base: comment ? commentValues(comment.words) : {},
        base_versions: comment ? { comment: comment.version } : {},
        reason: call.reason,
        sources: call.sources,
        action: "commentOnRecords",
      });
    });
    if ("error" in result) return result as ProposeResult;
    if ("written" in result) return result;
    return { proposal: ownOf(result), created: true };
  }

  async function withdrawComment(
    caller: AgentCaller,
    workOrderId: string,
    commentId: string,
  ): Promise<WithdrawResult> {
    const result = await writeOnce(caller, async (tx) => {
      const readOnly = await lockAgent(tx, caller.agentId);
      // The proposals before the comment, as a confirm's save locks them.
      const waiting = await tx.client.query<{ id: string }>(
        `SELECT id FROM agent_proposal
         WHERE comment_id = $1 AND agent_id = $2 AND status = 'waiting'
         ORDER BY id FOR UPDATE`,
        [commentId, caller.agentId],
      );
      const order = await readOrder(tx.client, workOrderId);
      const comment = await readCommentNow(tx.client, commentId, true);
      if (!order || comment?.work_order_id !== order.id)
        return { error: "not_found" } as const;
      const save = () =>
        writeProgramComment(tx, order, randomUUID(), {
          kind: "withdraw",
          commentId,
        });
      const tried = await dryRun(tx, save);
      if ("error" in tried) return tried;
      if (readOnly) return readOnlyRefusal();
      if (reviewed("work_order_comment", order.site_id)) {
        if (comment.over || now() > comment.edit_until.getTime())
          return {
            error: "comment_edit_window",
            reason: t("server.key-errors.commentWithdrawalWindow"),
          } as const;
        const held = await rolesAt(tx.client, caller.agentId, order.site_id);
        return insertProposal(tx, caller, held, {
          site_id: order.site_id,
          kind: "comment_withdraw",
          links: { work_order_id: order.id, comment_id: comment.id },
          proposed: { comment: null },
          base: commentValues(comment.words),
          base_versions: { comment: comment.version },
          reason: whatChanges([], "comment_withdraw"),
          sources: [],
          action: "commentOnRecords",
        });
      }
      const done = await save();
      if ("error" in done) return done;
      for (const { id } of waiting.rows) {
        const row = await readProposal(tx.client, id);
        // A person's reject inside its Undo stands.
        if (row?.status === "waiting" && row.pending !== "reject")
          await closeProposal(tx, row, "comment_withdrawn", {
            id: caller.agentId,
            at: new Date(now()),
          });
      }
      return {
        written: {
          target: "work_order" as const,
          record_id: order.id,
          work_order_id: order.id,
          code: order.code,
          fields: [],
          under_grants: [],
          comment: { id: commentId, withdrawn: true },
        },
      };
    });
    if ("error" in result) return result as WithdrawResult;
    if ("written" in result) return result;
    return { proposal: ownOf(result) };
  }

  /**
   * Records a confirm of a program's comment (#1473); it is posted, as the
   * program's, when its Undo closes. Nobody is told before. A new comment's
   * words may be edited; an edit of one is confirmed as it stands.
   */
  async function confirmComment(
    tx: ActorTx,
    personId: string,
    row: ProposalRow,
    access: Access,
    body: AgentProposalConfirm,
  ): Promise<AgentProposalDecision | AgentProposalError> {
    const { comment: edit, ...otherEdits } = body.edits ?? {};
    if (
      Object.keys(otherEdits).length > 0 ||
      body.choices ||
      (edit === undefined
        ? body.mentions !== undefined
        : row.kind !== "comment" || typeof edit !== "string")
    )
      throw new Refused({ error: "bad_request" });
    const comment = row.comment_id
      ? await readCommentNow(tx.client, row.comment_id, true)
      : null;
    const closeAs = async (lapsed: LapsedAs) => {
      await actAs(tx, access.held, actionsOf(row));
      await closeProposal(tx, row, lapsed, {
        id: row.agent_id,
        at: new Date(now()),
      });
      // Answered, not thrown: the proposal stays closed.
      return {
        error: lapsed,
        proposal: await freshView(tx.client, personId, row.id),
      };
    };
    const lapsed = comment && lapsedAs(comment, now());
    if (lapsed) return closeAs(lapsed);
    if (row.kind === "comment_withdraw" && comment?.over)
      return closeAs("comment_edit_window");
    const versions = commentVersions(comment);
    if (!isDeepStrictEqual(commentSeen(row, versions), body.seen))
      throw new Refused({
        error: "proposal_changed",
        proposal: await viewOf(tx.client, personId, row, access),
      });
    const proposed = commentWordsOf(row.proposed);
    const words =
      typeof edit === "string"
        ? trimWords({ body: edit, mentions: body.mentions ?? [] })
        : proposed;
    const tried = await dryRun(tx, () => saveConfirmed(tx, row, words));
    if ("error" in tried) {
      if (tried.error === "comment_edit_window") return closeAs(tried.error);
      throw new Refused(tried);
    }
    await actAs(tx, access.held, actionsOf(row));
    const decision: Decision = {
      values: commentValues(words),
      outcomes: {
        comment: isDeepStrictEqual(words, proposed) ? "unchanged" : "edited",
      },
      versions,
    };
    // The database stamps an edit or withdrawal by its own clock, and refuses a late confirm.
    await tx.client.query("SAVEPOINT comment_confirm");
    try {
      await updateRecord(tx, "agent_proposal", row.id, {
        pending: "confirm",
        decided_by: personId,
        decided_at: new Date(now()),
        decision: JSON.stringify(decision),
        undo_until: new Date(now() + REVIEW_UNDO_GRACE_MS),
        returned_as: null,
      });
    } catch (err) {
      if (commentRefusal(err)?.error !== "comment_edit_window") throw err;
      await tx.client.query("ROLLBACK TO SAVEPOINT comment_confirm");
      return closeAs("comment_edit_window");
    }
    return decisionAnswer(tx.client, personId, row.id);
  }

  /** Posts confirmed words as the program's, with the proposal's id; `tx.actor` is the person confirming. */
  const saveConfirmed = (tx: ActorTx, row: ProposalRow, words: ProgramWords) =>
    writeProgramComment(
      tx,
      orderOf(row),
      row.id,
      row.kind === "comment_withdraw" && row.comment_id
        ? { kind: "withdraw", commentId: row.comment_id }
        : commentCall(row.comment_id, words),
      programOf(row),
    );

  /**
   * Posts a confirmed comment whose Undo closed (#1473). Every check of the
   * person's confirm runs again: one that fails now sends it back with why, or
   * closes an edit no one can confirm any more, saying what stopped it. An edit
   * confirmed inside the comment's 15 minutes may be saved after them; the
   * database decides. Any other error rolls it all back, still confirmed, for
   * the next `finalizeDue`.
   */
  async function finalizeComment(
    tx: ActorTx,
    row: ProposalRow,
    held: HeldRoles,
    holds: boolean,
  ): Promise<boolean> {
    const decision = row.decision as Decision;
    const comment = row.comment_id
      ? await readCommentNow(tx.client, row.comment_id, true)
      : null;
    let refused: string | null = null;
    if (!holds) refused = "role_refused";
    else if (comment?.withdrawn) refused = "comment_withdrawn";
    else if (comment && comment.version !== decision.versions.comment)
      refused = "comment_changed";
    if (holds) await actAs(tx, held, actionsOf(row));
    const done =
      refused === null &&
      (await attempt<{ ok: true }>(tx, async () => {
        try {
          const saved = await saveConfirmed(
            tx,
            row,
            commentWordsOf(decision.values),
          );
          if ("error" in saved) refused = saved.error;
          return saved;
        } catch (err) {
          refused = refusalOf(err)?.error ?? null;
          throw err;
        }
      }));
    if (!done) {
      const why = STOPPED.find((w) => w === refused) ?? "not_saved";
      if (comment?.withdrawn) await closeLapsed(tx, row, "comment_withdrawn");
      else if (comment && (comment.over || lapsedAs(comment, now())))
        // It was confirmed in time, so time isn't what stopped it.
        await closeLapsed(tx, row, why);
      else
        await backToWaiting(
          tx,
          row.id,
          why === "comment_changed" ? "not_saved" : why,
        );
      return true;
    }
    await updateRecord(tx, "agent_proposal", row.id, {
      status: "confirmed",
      pending: null,
      undo_until: null,
      undo_held_until: null,
    });
    await emitEvent(tx, {
      kind: "agent_proposal_decided",
      siteId: row.site_id,
      recordId: row.id,
      payload: linksOf(row),
    });
    return true;
  }

  /** Closes waiting edits whose comment was withdrawn or ran out of time (#1473), as the system; the count. */
  async function closeLapsedEdits(): Promise<number> {
    const due = await pool.query<{ id: string }>(
      `SELECT p.id FROM agent_proposal p JOIN comment c ON c.id = p.comment_id
       WHERE p.status = 'waiting' AND p.pending IS NULL
         AND (c.created_at < $1 OR EXISTS (SELECT 1 FROM comment_version v
           WHERE v.comment_id = c.id AND v.kind = 'withdraw'))
       ORDER BY p.created_at, p.id LIMIT $2`,
      [new Date(now() - COMMENT_EDIT_MS), FINALIZE_BATCH],
    );
    let done = 0;
    for (const { id } of due.rows) {
      const closed = await withActor(
        pool,
        AGENT_PROPOSALS_ACTOR,
        async (tx) => {
          const row = await lockProposal(tx.client, id);
          if (row?.status !== "waiting" || row.pending || !row.comment_id)
            return false;
          const comment = await readCommentNow(tx.client, row.comment_id);
          const lapsed = comment && lapsedAs(comment, now());
          if (!lapsed) return false;
          await closeLapsed(tx, row, lapsed);
          return true;
        },
      ).catch((err: unknown) => {
        console.error(`could not close agent proposal ${id}:`, err);
        return false;
      });
      if (closed) done++;
    }
    return done;
  }

  /** The rest of the transaction is written by Hum, not the person who decided. */
  const actAsHum = (tx: ActorTx) =>
    tx.client.query(
      `SELECT set_config('hum.actor', $1, true), set_config('hum.actor_role', '', true),
              set_config('hum.actor_company_role', '', true)`,
      [AGENT_PROPOSALS_ACTOR],
    );

  async function closeLapsed(
    tx: ActorTx,
    row: ProposalRow,
    why: LapsedAs | (typeof STOPPED)[number],
  ) {
    await actAsHum(tx);
    await closeProposal(tx, row, why, {
      id: row.agent_id,
      at: new Date(now()),
    });
  }

  async function backToWaiting(
    tx: ActorTx,
    id: string,
    returnedAs: string | null = null,
  ): Promise<void> {
    await actAsHum(tx);
    await updateRecord(tx, "agent_proposal", id, {
      returned_as: returnedAs,
      pending: null,
      decided_by: null,
      decided_at: null,
      decision: null,
      decision_reason: null,
      undo_until: null,
      undo_held_until: null,
    });
  }

  /** Writes a decided asset or location change whose Undo closed (#575). */
  async function finalizeRecord(
    tx: ActorTx,
    row: ProposalRow,
    decider: string,
    holds: boolean,
  ): Promise<boolean> {
    const target = row.kind === "asset_change" ? "asset" : "location";
    const id = (row.asset_id ?? row.location_id) as string;
    const current = await readRecordNow(tx.client, target, id, true);
    if (current?.state === "retired") {
      await closeProposal(tx, row, "retired", {
        id: decider,
        at: row.decided_at ?? new Date(now()),
      });
      return true;
    }
    const decision = row.decision as Decision;
    const fields = fieldsOf(row);
    // The person decided on these values: a field changed inside Undo sends it back.
    const still =
      holds &&
      current !== null &&
      isDeepStrictEqual(
        versionsOf(fields, current.field_versions),
        versionsOf(fields, decision.versions),
      );
    const done =
      still && current
        ? await attempt<{ written: string[] }>(tx, () =>
            applyRecordDecision(
              tx,
              decider,
              row,
              current,
              decision.values,
              decision.outcomes,
            ),
          )
        : null;
    if (!done) {
      await backToWaiting(tx, row.id);
      return true;
    }
    const after = (await readRecordNow(tx.client, target, id)) as RecordNow;
    await updateRecord(tx, "agent_proposal", row.id, {
      status: "confirmed",
      pending: null,
      undo_until: null,
      undo_held_until: null,
      saved_versions: JSON.stringify(
        versionsOf(done.written, after.field_versions),
      ),
    });
    await emitEvent(tx, {
      kind: "agent_proposal_decided",
      siteId: row.site_id,
      recordId: row.id,
      payload: linksOf(row),
    });
    return true;
  }

  /**
   * Decides the request of a confirmed triage merge or reject whose Undo
   * closed (#575): its one `request_decided` event is written here. A
   * request decided another way meanwhile closes the proposal.
   */
  async function finalizeTriage(
    tx: ActorTx,
    row: ProposalRow,
    decider: string,
    holds: boolean,
  ): Promise<boolean> {
    if ((await lockRequest(tx, row)) !== "sent") {
      if (!(await closeForRequest(tx, row))) await backToWaiting(tx, row.id);
      return true;
    }
    const decision = row.decision as Decision;
    const done = holds
      ? await attempt<{
          row: { version: number; field_versions: Record<string, number> };
        }>(tx, () =>
          applyTriageDecision(
            tx,
            decider,
            row.request_id as string,
            triageOf(decision.values, "", "normal"),
          ),
        )
      : null;
    if (!done) {
      await backToWaiting(tx, row.id);
      return true;
    }
    await updateRecord(tx, "agent_proposal", row.id, {
      status: "confirmed",
      pending: null,
      undo_until: null,
      undo_held_until: null,
      saved_versions: JSON.stringify({
        state: done.row.field_versions.state ?? done.row.version,
      }),
    });
    await emitEvent(tx, {
      kind: "agent_proposal_decided",
      siteId: row.site_id,
      recordId: row.id,
      payload: linksOf(row),
    });
    return true;
  }

  /**
   * Closes waiting triage proposals whose request a person decided by hand
   * (#575), as the system; the count. A request that names no person is
   * left out: a closed proposal names its decider, and it would come back
   * every round and fill the batch.
   */
  async function closeDecidedRequests(): Promise<number> {
    const due = await pool.query<{ id: string }>(
      `SELECT p.id FROM agent_proposal p JOIN request r ON r.id = p.request_id
       JOIN person d ON d.id::text = r.decided_by
       WHERE p.kind = 'triage' AND p.status = 'waiting' AND p.pending IS NULL
         AND r.state <> 'sent'
       ORDER BY p.created_at, p.id LIMIT $1`,
      [FINALIZE_BATCH],
    );
    let done = 0;
    for (const { id } of due.rows) {
      const closed = await withActor(
        pool,
        AGENT_PROPOSALS_ACTOR,
        async (tx) => {
          const row = await lockProposal(tx.client, id);
          if (row?.status !== "waiting" || row.pending) return false;
          if ((await lockRequest(tx, row)) === "sent") return false;
          await tx.client.query(
            `SELECT set_config('hum.actor_role', '', true),
                  set_config('hum.actor_company_role', '', true)`,
          );
          return closeForRequest(tx, row);
        },
      ).catch((err: unknown) => {
        console.error(`could not close agent proposal ${id}:`, err);
        return false;
      });
      if (closed) done++;
    }
    return done;
  }

  async function finalize(id: string): Promise<boolean> {
    const first = await pool.query<{ decided_by: string }>(
      "SELECT decided_by FROM agent_proposal WHERE id = $1 AND pending IS NOT NULL",
      [id],
    );
    const decider = first.rows[0]?.decided_by;
    if (!decider) return false;
    return withActor(pool, decider, async (tx) => {
      const row = await lockProposal(tx.client, id);
      if (
        !row?.pending ||
        row.decided_by !== decider ||
        !row.undo_until ||
        row.undo_until.getTime() > now()
      )
        return false;
      const decided = () =>
        emitEvent(tx, {
          kind: "agent_proposal_decided",
          siteId: row.site_id,
          recordId: row.id,
          payload: linksOf(row),
        });
      const held = await rolesAt(tx.client, decider, row.site_id);
      // A decider who lost the role inside Undo no longer decides it (Foundation rule 10).
      const holds =
        mayDo(held, "readSiteRecords") && mayDoAll(held, actionsOf(row));
      if (row.pending === "reject") {
        if (!holds) {
          await backToWaiting(tx, id);
          return true;
        }
        await actAs(tx, held, actionsOf(row));
        await updateRecord(tx, "agent_proposal", id, {
          status: "rejected",
          pending: null,
          undo_until: null,
          undo_held_until: null,
        });
        await decided();
        return true;
      }
      if (row.kind === "triage") return finalizeTriage(tx, row, decider, holds);
      if (row.kind === "status_move") {
        const decision = row.decision as Decision;
        let reason = "role_refused";
        const exact =
          reviewed("work_order_status", row.site_id) ||
          hasExactMove(decision.values);
        const done = holds
          ? await attempt<{ row: WorkOrderRow }>(tx, async () => {
              const saved = await runMove(
                tx,
                row.work_order_id as string,
                storedMove(decision.values),
                now,
                drafting,
                decision.versions.status,
                row.agent_id,
              );
              if ("error" in saved) reason = saved.error;
              else if (exact && saved.row.status !== decision.values.status) {
                reason = MOVE_OUTCOME_CHANGED;
                return { error: reason };
              }
              return saved;
            })
          : null;
        if (!done) {
          await backToWaiting(tx, id, reason);
          return true;
        }
        await updateRecord(tx, "agent_proposal", id, {
          status: "confirmed",
          pending: null,
          undo_until: null,
          undo_held_until: null,
          saved_versions: JSON.stringify(
            versionsOf(["status"], done.row.field_versions),
          ),
        });
        await decided();
        return true;
      }
      if (row.kind === "meter_reading")
        return finalizeReading(tx, row, held, holds);
      if (isCommentProposal(row.kind))
        return finalizeComment(tx, row, held, holds);
      if (proposalTarget(row.kind) !== "work_order")
        return finalizeRecord(tx, row, decider, holds);
      const order = (await readOrder(
        tx.client,
        row.work_order_id as string,
        WRITE_ORDER,
      )) as OrderRow;
      if (isLocked(order.status)) {
        await updateRecord(tx, "agent_proposal", id, {
          status: "closed",
          closed_as: order.status === "closed" ? "closed" : "cancelled",
          pending: null,
          decision: null,
          undo_until: null,
          undo_held_until: null,
        });
        await decided();
        return true;
      }
      const decision = row.decision as Decision;
      const fields = fieldsOf(row);
      // The person decided on these values: a field changed inside Undo sends it back.
      const still =
        holds &&
        isDeepStrictEqual(
          versionsOf(fields, order.field_versions),
          versionsOf(fields, decision.versions),
        );
      const done = still
        ? await attempt<{ written: string[] }>(tx, () =>
            applyDecision(
              tx,
              decider,
              row,
              order,
              decision.values,
              decision.outcomes,
            ),
          )
        : null;
      if (!done) {
        await backToWaiting(tx, id);
        return true;
      }
      const after = (await readOrder(tx.client, order.id)) as OrderRow;
      await updateRecord(tx, "agent_proposal", id, {
        status: "confirmed",
        pending: null,
        undo_until: null,
        undo_held_until: null,
        saved_versions: JSON.stringify(
          versionsOf(done.written, after.field_versions),
        ),
      });
      await decided();
      return true;
    });
  }

  async function finalizeDue(): Promise<number> {
    const due = await pool.query<{ id: string }>(
      `SELECT id FROM agent_proposal
       WHERE undo_until IS NOT NULL AND undo_until <= $1
       ORDER BY undo_until LIMIT $2`,
      [new Date(now()), FINALIZE_BATCH],
    );
    let done = 0;
    for (const { id } of due.rows) {
      // One that can't be made final now is tried again on the next call.
      const final = await finalize(id).catch((err: unknown) => {
        console.error(`could not finalize agent proposal ${id}:`, err);
        return false;
      });
      if (final) done++;
    }
    return done + (await closeDecidedRequests()) + (await closeLapsedEdits());
  }

  return {
    finalizeDue,
    reviewedGrantActions,
    withdrawComment,

    propose(caller, call) {
      switch (call.kind) {
        case "create":
          return proposeCreate(caller, call);
        case "change":
        case "priority":
          return proposeOnOrder(caller, call);
        case "asset_create":
        case "location_create":
          return proposeRecordCreate(caller, call);
        case "asset_change":
        case "location_change":
          return proposeRecordChange(caller, call);
        case "triage":
          return proposeTriage(caller, call);
        case "status_move":
          return proposeMove(caller, call);
        case "meter_reading":
          return proposeReading(caller, call);
        case "comment":
        case "comment_edit":
          return proposeComment(caller, call);
        case "request_create":
          return proposeRequest(caller, call);
      }
    },

    async mine(agentId, before, size = PAGE) {
      if (!(await isAgent(pool, agentId))) return { error: "role_refused" };
      await finalizeDue();
      const res = await queryProposals(
        pool,
        `${PROPOSAL_SQL}
         WHERE p.agent_id = $1
           AND ($2::uuid IS NULL OR (p.created_at, p.id) <
                (SELECT b.created_at, b.id FROM agent_proposal b WHERE b.id = $2 AND b.agent_id = $1))
         ORDER BY p.created_at DESC, p.id DESC LIMIT $3`,
        [agentId, before, size + 1],
      );
      const rows = res.rows.slice(0, size);
      const roles = await personRoles(pool, agentId);
      // A Requester's program learns what became of its request, never who decided it.
      const hidesDecider = (row: ProposalRow) =>
        row.kind === "request_create" &&
        !mayDo(heldAt(roles, row.site_id), "readSiteRecords");
      return {
        proposals: rows.map((row) =>
          ownOf(hidesDecider(row) ? { ...row, decided_name: null } : row),
        ),
        next: res.rows.length > size ? (rows.at(-1)?.id ?? null) : null,
      };
    },

    async queue(personId, siteId, reads = []) {
      const person = await personRoles(pool, personId);
      const held = heldAt(person, siteId);
      const site = await pool.query(
        "SELECT 1 FROM site WHERE id = $1 AND deleted_at IS NULL",
        [siteId],
      );
      if (!site.rowCount || !mayDo(held, "readSiteRecords"))
        return { error: "not_found" };
      const may = (a: Action) => (mayDo(held, a) ? [siteId] : []);
      const moves = readsProposalKind(reads, "status_move")
        ? Object.fromEntries(statusActions.map((a) => [a, may(a)]))
        : {};
      const later = (kind: LaterWrite, a: Action) =>
        readsProposalKind(reads, kind) ? may(a) : [];
      const readings = later("meter_reading", "recordMeterReading");
      const comments = later("comment", "commentOnRecords");
      const commentEdits = later("comment_edit", "commentOnRecords");
      const requests = later("request_create", "sendAppRequest");
      const commentWithdrawals = later("comment_withdraw", "commentOnRecords");
      if (
        (await isAgent(pool, personId)) ||
        (readings.length === 0 &&
          comments.length === 0 &&
          commentEdits.length === 0 &&
          commentWithdrawals.length === 0 &&
          !Object.values(moves).some((s) => s.length) &&
          requests.length === 0 &&
          !mayDo(held, [
            "planWorkOrders",
            "editWorkOrders",
            "overridePriority",
            "editAssetsAndLocations",
            "triageRequests",
          ]))
      )
        return { error: "role_refused" };
      await finalizeDue();
      const res = await queryProposals(
        pool,
        `${PROPOSAL_SQL}
         WHERE p.site_id = $1 AND p.status = 'waiting'
           AND p.pending IS NULL
           AND ${confirmableSql("$2::uuid[]", "$3::uuid[]", "$4::uuid[]", "$5::uuid[]", "$6::uuid[]", "$7::uuid[]", "$8::uuid[]", "$9::uuid[]", "$10::uuid[]", "$11", "$12::uuid[]")}
         ORDER BY p.created_at, p.id`,
        [
          siteId,
          may("planWorkOrders"),
          may("editWorkOrders"),
          may("overridePriority"),
          may("editAssetsAndLocations"),
          may("triageRequests"),
          readings,
          comments,
          commentEdits,
          requests,
          moves,
          commentWithdrawals,
        ],
      );
      const proposals = [];
      for (const row of res.rows) {
        if (!(await accessTo(pool, personId, row))) continue;
        const place = isCreateProposal(row.kind)
          ? await placeOf(pool, row)
          : null;
        const record = recordOf(row);
        proposals.push({
          id: row.id,
          kind: row.kind,
          record: record
            ? {
                id: record.id,
                code: record.code,
                title: record.title,
                ...(record.title_by && { title_by: record.title_by }),
              }
            : null,
          place_name: place
            ? ((row.kind === "request_create"
                ? place.asset?.code
                : place.asset?.name) ?? place.location.name)
            : null,
          fields: isCreateProposal(row.kind)
            ? fieldsOf(row).filter((f) => !leftEmpty(row.proposed[f]))
            : fieldsOf(row),
          ...(row.kind === "status_move"
            ? { move: String(row.proposed.move) }
            : {}),
          ...(row.me_name === null ? {} : { meter_name: row.me_name }),
          agent: {
            id: row.agent_id,
            name: row.agent_name,
            kind: row.agent_kind,
          },
          created_at: row.created_at.toISOString(),
        });
      }
      return { proposals };
    },

    async detail(personId, id, reads = []) {
      await finalizeDue();
      const row = await readProposal(pool, id);
      // A kind the client can't read is gone to it, whatever the person may read.
      if (!row || !readsProposalKind(reads, row.kind))
        return { error: "not_found" };
      const access = await readerOf(pool, personId, row);
      if ("error" in access) return access;
      const decided = await queryProposals(
        pool,
        `${PROPOSAL_SQL}
         WHERE p.agent_id = $1 AND p.id <> $2 AND p.status <> 'waiting'
         ORDER BY p.decided_at DESC, p.id DESC LIMIT 50`,
        [row.agent_id, row.id],
      );
      const earlier: AgentProposalEarlier[] = [];
      for (const e of decided.rows) {
        if (earlier.length === EARLIER) break;
        if (
          !readsProposalKind(reads, e.kind) ||
          "error" in (await readerOf(pool, personId, e))
        )
          continue;
        const record = recordOf(e);
        earlier.push({
          id: e.id,
          kind: e.kind,
          record: record ? { id: record.id, code: record.code } : null,
          fields: fieldsOf(e),
          state: stateOf(e) as AgentProposalEarlier["state"],
          at: (e.decided_at ?? e.created_at).toISOString(),
        });
      }
      const [proposal, effectiveGrantCount] = await Promise.all([
        viewOf(pool, personId, row, access),
        access.mayDecide ? directGrantCount(row, reads) : undefined,
      ]);
      return {
        proposal,
        earlier,
        ...(effectiveGrantCount === undefined
          ? {}
          : { effective_grant_count: effectiveGrantCount }),
      };
    },

    async onRecord(personId, target, id, reads = []) {
      if (!(await mayReadRecord(pool, personId, target, id)))
        return { error: "not_found" };
      await finalizeDue();
      const res = await queryProposals(
        pool,
        `${PROPOSAL_SQL} WHERE p.${RECORD_LINK[target]} = $1
           AND (p.status = 'waiting' OR p.closed_as = 'request_decided')
         ORDER BY p.created_at, p.id`,
        [id],
      );
      const waiting = res.rows.filter(
        (row) =>
          asShown(row).status === "waiting" &&
          readsProposalKind(reads, row.kind),
      );
      const closed = res.rows.filter(
        (row) => asShown(row).closed_as === "request_decided",
      );
      const shown = [...waiting, ...closed.slice(-1)];
      // A contractor guest reads the order but gets an empty list, as if none waited (Ife, 2026-12-13).
      const proposals: AgentProposalView[] = [];
      for (const row of shown) {
        const access = await accessTo(pool, personId, row);
        if (access) proposals.push(await viewOf(pool, personId, row, access));
      }
      return { proposals };
    },

    confirm(personId, id, body, reads) {
      return write(personId, async (tx) => {
        const { row, access } = await lockFor(tx, personId, id, reads);
        if (row.status !== "waiting" || row.pending) throw alreadyDecided(row);
        if (!access.mayDecide) throw new Refused({ error: "role_refused" });
        if (row.kind !== "status_move" && body.expected_status !== undefined)
          throw new Refused({ error: "bad_request" });
        switch (row.kind) {
          case "create":
            return confirmCreate(tx, personId, row, access, body);
          case "change":
          case "priority":
            return confirmChange(tx, personId, row, access, body);
          case "asset_create":
          case "location_create":
            return confirmRecordCreate(tx, personId, row, access, body);
          case "asset_change":
          case "location_change":
            return confirmRecordChange(tx, personId, row, access, body);
          case "triage":
            return row.proposed.decision === "approve"
              ? confirmTriageApprove(tx, personId, row, access, body)
              : confirmTriageDecision(tx, personId, row, access, body);
          case "status_move":
            return confirmMove(tx, row, access, body);
          case "meter_reading":
            return confirmReading(tx, personId, row, access, body);
          case "comment":
          case "comment_edit":
          case "comment_withdraw":
            return confirmComment(tx, personId, row, access, body);
          case "request_create":
            return confirmRequest(tx, personId, row, access, body);
        }
      });
    },

    reject(personId, id, { reason, seen_decision: seen }, reads) {
      return write(personId, async (tx) => {
        const { row, access } = await lockFor(tx, personId, id, reads);
        if (row.status !== "waiting" || row.pending) throw alreadyDecided(row);
        if (!access.mayDecide) throw new Refused({ error: "role_refused" });
        if (seen !== undefined) {
          // Ignored, it would look like a check that was made.
          if (!isCommentProposal(row.kind))
            throw new Refused({ error: "bad_request" });
          if (seen !== decisionVersion(row))
            throw new Refused({
              error: "proposal_changed",
              proposal: await viewOf(tx.client, personId, row, access),
            });
        }
        if (row.kind === "triage" && (await lockRequest(tx, row)) !== "sent")
          return requestDecided(tx, personId, row, access);
        await actAs(tx, access.held, actionsOf(row));
        await updateRecord(tx, "agent_proposal", row.id, {
          pending: "reject",
          decided_by: personId,
          decided_at: new Date(now()),
          decision_reason: reason,
          undo_until: new Date(now() + REVIEW_UNDO_GRACE_MS),
          returned_as: null,
        });
        return decisionAnswer(tx.client, personId, row.id);
      });
    },

    undo(personId, id, reads) {
      return write(personId, async (tx) => {
        const { row } = await lockFor(tx, personId, id, reads);
        if (
          row.status !== "waiting" ||
          !row.pending ||
          row.decided_by !== personId
        )
          throw new Refused({
            // An edit that closed was never saved, so no Undo came too late.
            error:
              row.status === "waiting" ||
              (row.status === "closed" && isCommentProposal(row.kind))
                ? "undo_unavailable"
                : "undo_too_late",
          });
        if (!row.undo_until || now() >= row.undo_until.getTime())
          throw new Refused({ error: "undo_too_late" });
        await updateRecord(tx, "agent_proposal", row.id, {
          pending: null,
          decided_by: null,
          decided_at: null,
          decision: null,
          decision_reason: null,
          undo_until: null,
          undo_held_until: null,
        });
        // An edit confirmed in time and undone after the 15 minutes can't be confirmed again.
        const comment = row.comment_id
          ? await readCommentNow(tx.client, row.comment_id)
          : null;
        const lapsed = comment && lapsedAs(comment, now());
        if (lapsed) await closeLapsed(tx, row, lapsed);
        return decisionAnswer(tx.client, personId, row.id);
      });
    },

    holdUndo(personId, id, hold) {
      return write(personId, async (tx) => {
        const { row } = await lockFor(tx, personId, id);
        const t = now();
        const was = undoWindow({
          resolved_at: row.decided_at,
          undo_until: row.undo_until,
          undo_held_until: row.undo_held_until,
        });
        if (
          !row.pending ||
          row.decided_by !== personId ||
          !row.undo_until ||
          t >= was.until
        )
          return { error: "undo_unavailable" as const };
        const next = hold
          ? holdUndo(was, t, REVIEW_UNDO_TRIP_MS)
          : releaseUndo(was, t);
        if (!next) return { error: "undo_unavailable" as const };
        if (next.until !== was.until || next.heldUntil !== was.heldUntil)
          await updateRecord(tx, "agent_proposal", row.id, {
            undo_until: new Date(next.until),
            undo_held_until:
              next.heldUntil === null ? null : new Date(next.heldUntil),
          });
        return {
          left_ms: undoLeft(next, t, REVIEW_UNDO_TRIP_MS),
          held: next.heldUntil !== null,
        };
      });
    },
  };
}
