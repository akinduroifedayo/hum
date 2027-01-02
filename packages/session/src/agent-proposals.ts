import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import type { GrantAction } from "./agent-grants.ts";
import { type AgentCallCode, type AgentKind, programKind } from "./agents.ts";
import type { AssetValues } from "./asset-types.ts";
import {
  type AssetError,
  type AssetState,
  assetStates,
  isAssetRefusal,
} from "./assets.ts";
import { type CommentMention, commentMentionsOf } from "./comments.ts";
import { type LocationError, TREE_REFUSALS } from "./locations.ts";
import type { MeterPoint, MeterSummary } from "./meters.ts";
import { bool, isObject, role, SessionViewError, str } from "./parse.ts";
import { type RequestState, requestStates } from "./requests.ts";
import { rejectReasonProblem } from "./review.ts";
import { type Action, can, type Role, roles } from "./roles.ts";
import { planFields } from "./schedule.ts";
import {
  isTriageRefusal,
  MAX_TRIAGE_REASON_LENGTH,
  type TriageError,
  type TriageKind,
} from "./triage.ts";
import { type TitleBy, titleByOf } from "./words-by.ts";
import {
  isWorkOrderStatus,
  MAX_WORK_ORDER_REASON_LENGTH,
  moveReasonProblem,
  type ReasonProblem,
  type WorkOrderStatus,
  workOrderStatuses,
  workOrderStatusLabels,
} from "./work-order-lifecycle.ts";
import {
  isPriority,
  isUrgency,
  type Priority,
  type Urgency,
} from "./work-order-priority.ts";
import {
  editableWorkOrderFields,
  isWorkOrderRefusal,
  isWorkType,
  MAX_WORK_ORDER_TITLE_LENGTH,
  type WorkOrderError,
  type WorkType,
} from "./work-orders.ts";

/**
 * An outside agent's proposals (#572; AI rules 2, 3, 6 and 7, Foundation
 * rule 14), shared by the server, the web app and the phone. An agent's
 * write to a work order waits as a proposal until a person whose role could
 * make the same change confirms it, edits then confirms it, or rejects it
 * with a reason. Parsers here run at the client boundary, except
 * `parseAgentProposalBody`, `parseConfirmRequest` and `parseRejectRequest`,
 * which the server runs.
 */

/** `create`, `change` and `priority` are on work orders, from before #575. */
export type AgentProposalKind =
  | "create"
  | "change"
  | "priority"
  | "asset_create"
  | "asset_change"
  | "location_create"
  | "location_change"
  | "triage"
  /** A reading for a meter on the asset it links (#1472). */
  | "meter_reading"
  /** A new comment on the work order it links, and an edit of the program's own (#1473). */
  | "comment"
  | "comment_edit"
  | "comment_withdraw"
  | "status_move"
  /** A new request for triage (#1475). */
  | "request_create";

export const agentProposalKinds: readonly AgentProposalKind[] = [
  "create",
  "change",
  "priority",
  "asset_create",
  "asset_change",
  "location_create",
  "location_change",
  "triage",
  "meter_reading",
  "comment",
  "comment_edit",
  "comment_withdraw",
  "status_move",
  "request_create",
];

/**
 * The proposal kinds added since #1472, each with the grant that lets a
 * program make that change directly. A client refuses a whole list over one
 * kind or grant it doesn't know, so it names the kinds it reads in
 * `AGENT_WRITES_HEADER`, and the server leaves the others out of its answers.
 */
export const laterWrites = {
  meter_reading: "recordMeterReading",
  comment: "commentOnWorkOrders",
  comment_edit: "commentOnWorkOrders",
  comment_withdraw: "commentOnWorkOrders",
  status_move: "moveWorkOrderStatus",
  request_create: "sendAppRequest",
} as const satisfies Partial<Record<AgentProposalKind, GrantAction>>;
export type LaterWrite = keyof typeof laterWrites;
export const agentWrites = Object.keys(laterWrites) as readonly LaterWrite[];

/** The client's own `agentWrites`, sent on every call the web makes. */
export const AGENT_WRITES_HEADER = "x-hum-agent-writes";

export function readableAgentWrites(
  header: string | undefined,
): readonly LaterWrite[] {
  const listed = new Set(header?.split(",").map((name) => name.trim()));
  return agentWrites.filter((w) => listed.has(w));
}

/** Whether a client that reads `reads` can read this kind of proposal. */
export function readsProposalKind(
  reads: readonly LaterWrite[],
  kind: AgentProposalKind,
): boolean {
  return !(kind in laterWrites) || (reads as readonly string[]).includes(kind);
}

/** Whether a client that reads `reads` can read this grant. */
export function readsGrant(
  reads: readonly LaterWrite[],
  action: GrantAction,
): boolean {
  const kinds = agentWrites.filter((w) => laterWrites[w] === action);
  return kinds.length === 0 || kinds.some((w) => reads.includes(w));
}

/** Whether a program proposes to write or edit its own comment (#1473). */
export function isCommentProposal(
  kind: AgentProposalKind,
): kind is "comment" | "comment_edit" | "comment_withdraw" {
  return (
    kind === "comment" || kind === "comment_edit" || kind === "comment_withdraw"
  );
}

/** The record a proposal is about (#575). */
export type ProposalTarget = "work_order" | "asset" | "location" | "request";

export function proposalTarget(kind: AgentProposalKind): ProposalTarget {
  switch (kind) {
    case "asset_create":
    case "asset_change":
    case "meter_reading":
      return "asset";
    case "location_create":
    case "location_change":
      return "location";
    case "triage":
    case "request_create":
      return "request";
    default:
      return "work_order";
  }
}

/** A create has no record until it is confirmed, so it waits only in the tab. */
export function isCreateProposal(kind: AgentProposalKind): boolean {
  return (
    kind === "create" ||
    kind === "asset_create" ||
    kind === "location_create" ||
    kind === "request_create"
  );
}

/** A work order's fields, in the order a proposal shows them. */
export const workOrderProposalFields = [
  "title",
  "work_type",
  "sub_type_id",
  "description",
  "estimated_hours",
  "scheduled_day",
  "scheduled_shift_id",
  "scheduled_start_time",
  "lead_id",
  "assignee_ids",
  "crew_id",
  "priority",
] as const;

/** An asset's fields, in its create form's order. The main photo is never one: a person sets it. */
export const assetProposalFields = [
  "name",
  "code",
  "asset_type_id",
  "state",
  "location_id",
  "parent_id",
  "make",
  "model",
  "serial_number",
  "installed_on",
  "field_values",
] as const;

export const locationProposalFields = ["name", "code", "parent_id"] as const;

/**
 * A triage proposal: the decision, then what it carries. An approve's
 * suggested urgency is not a field; a person always picks it (WO rule 6).
 */
export const triageProposalFields = [
  "decision",
  "title",
  "work_type",
  "merge_into",
  "requester_reason",
] as const;

/** A meter reading (#1472). A person may edit only its value. */
export const readingProposalFields = [
  "meter_id",
  "value",
  "recorded_at",
] as const;

export const statusProposalFields = [
  "status",
  "move_reason",
  "reason_key",
  "note",
] as const;
/** A comment's words (#1473). Who it mentions comes beside them, on `AgentProposalView.comment`. */
export const commentProposalFields = ["comment"] as const;

/** A new request (#1475): what's wrong, in the words a person may edit. */
export const requestProposalFields = ["description"] as const;

export type AgentProposalField =
  | (typeof statusProposalFields)[number]
  | (typeof workOrderProposalFields)[number]
  | (typeof assetProposalFields)[number]
  | (typeof locationProposalFields)[number]
  | (typeof triageProposalFields)[number]
  | (typeof readingProposalFields)[number]
  | (typeof commentProposalFields)[number];

/** Every field any proposal can carry. */
export const agentProposalFields: readonly AgentProposalField[] = [
  ...new Set<AgentProposalField>([
    ...workOrderProposalFields,
    ...assetProposalFields,
    ...locationProposalFields,
    ...triageProposalFields,
    ...readingProposalFields,
    ...statusProposalFields,
    ...commentProposalFields,
  ]),
];

export function isAgentProposalField(
  value: unknown,
): value is AgentProposalField {
  return (agentProposalFields as readonly unknown[]).includes(value);
}

const ASSET_CREATE_FIELDS = assetProposalFields.filter((f) => f !== "code");
// Location, parent and state change only through an asset command (not yet for agents).
const ASSET_CHANGE_FIELDS = assetProposalFields.filter(
  (f) => f !== "location_id" && f !== "parent_id" && f !== "state",
);
// Only the server gives a new location its code.
const LOCATION_CREATE_FIELDS = locationProposalFields.filter(
  (f) => f !== "code",
);

/** The fields a kind of proposal may carry, in the order it shows them. */
export function proposalFieldsOf(
  kind: AgentProposalKind,
): readonly AgentProposalField[] {
  switch (kind) {
    case "asset_create":
      return ASSET_CREATE_FIELDS;
    case "asset_change":
      return ASSET_CHANGE_FIELDS;
    case "location_create":
      return LOCATION_CREATE_FIELDS;
    case "location_change":
      return locationProposalFields;
    case "triage":
      return triageProposalFields;
    case "meter_reading":
      return readingProposalFields;
    case "status_move":
      return statusProposalFields;
    case "comment":
    case "comment_edit":
    case "comment_withdraw":
      return commentProposalFields;
    case "request_create":
      return requestProposalFields;
    default:
      return workOrderProposalFields;
  }
}

export function isProposalFieldOf(
  kind: AgentProposalKind,
  value: unknown,
): value is AgentProposalField {
  return (proposalFieldsOf(kind) as readonly unknown[]).includes(value);
}

/** Free text an agent writes always waits for a person (AI rules 4 and 5). */
export const agentTextFields: readonly AgentProposalField[] = [
  "title",
  "description",
];

/** An asset's `field_values` is one field: the type's extra fields by id. */
export type ProposalFieldValue =
  | string
  | number
  | string[]
  | AssetValues
  | null;

/** One extra field of an asset's `field_values`, as shown: one line each. */
export interface ProposalValuePart {
  label: string;
  unit: string | null;
  value: string;
}

/** A value as stored, and the names of the records it points at, in order. */
export interface ProposalValue {
  value: ProposalFieldValue;
  /** For a sub-type, shift, crew, lead, assignees, asset type, location, parent or merge target: their names. Empty otherwise. */
  names: string[];
  /** For `field_values`: each extra field's label, unit and shown value (#575). */
  parts?: ProposalValuePart[];
}

/**
 * A decision inside its Undo already reads as made to people; the agent
 * reads waiting until it is final. Edited is a confirm where the person
 * changed at least one value.
 */
export type AgentProposalState =
  | "waiting"
  | "confirmed"
  | "edited"
  | "rejected"
  | "closed";

/** What happened to one field of a confirmed proposal. */
export type ProposalOutcome = "unchanged" | "edited" | "kept_now";

export interface AgentProposalRow {
  field: AgentProposalField;
  /** What the record held when the agent proposed; null for a create. */
  base: ProposalValue | null;
  /** What the record holds now; null for a create. */
  now: ProposalValue | null;
  proposed: ProposalValue;
  /** The record's field changed after the proposal: by whom and when. */
  changed_since: { by_name: string | null; at: string } | null;
  /** Once confirmed (or inside its Undo): what was kept, and how. */
  saved: ProposalValue | null;
  outcome: ProposalOutcome | null;
}

export type AgentProposalSourceKind =
  | "work_order"
  | "asset"
  | "location"
  | "document"
  | "request";

export const agentProposalSourceKinds: readonly AgentProposalSourceKind[] = [
  "work_order",
  "asset",
  "location",
  "document",
  "request",
];

/** A source the agent cites, as it sends it. */
export interface AgentProposalSourceRef {
  kind: AgentProposalSourceKind;
  id: string;
}

/** A source as a reader sees it; sources they can't read are left out. */
export interface AgentProposalSource extends AgentProposalSourceRef, TitleBy {
  code: string | null;
  title: string;
}

export interface AgentProposalAgent {
  id: string;
  name: string;
  /** As in `AgentRow`: none from a server before #1464. */
  kind?: AgentKind;
  /** The role it acted as (AI rule 7): `acting as Planner at D02`. */
  acting_role: Role;
  /** Whether that role is its company-level role. */
  acting_company: boolean;
  site_code: string;
  /** The last four of the key it proposed with. */
  key_ending: string;
  /** When that key was revoked; the proposal still waits for a person (#557). */
  key_revoked_at: string | null;
  /** When the agent was switched read-only, and by whom; the proposal still waits (#573). */
  read_only?: { at: string; by_name: string | null } | null;
  /**
   * Its keys are off because the person it acts for has no access; null
   * when they aren't, or when the key it proposed with is revoked (#1008).
   */
  key_off?: AgentKeyOff | null;
}

export interface AgentKeyOff {
  person_name: string;
  ended_at: string;
  /** Two or more unrevoked keys: `keys are off`. */
  many_keys: boolean;
}

/**
 * The record a proposal is about. A work order's code and title; an asset's
 * code and name; a location's code (else its name) and name; a request's
 * place code and the start of its text. Status is null for a location.
 */
export interface AgentProposalRecord extends TitleBy {
  id: string;
  code: string;
  title: string;
  status: WorkOrderStatus | AssetState | RequestState | null;
  /** Absent in answers from before #575: a work order. */
  target?: ProposalTarget;
}

/** Why a waiting proposal closed: the record was Closed, Cancelled or Retired, or the request was decided another way. */
export type AgentProposalClosedAs =
  | "closed"
  | "cancelled"
  | "retired"
  | "request_decided"
  /** An edit whose comment the program withdrew, or whose time ran out (#1473). */
  | "comment_withdrawn"
  | "comment_edit_window"
  /**
   * An edit confirmed in time that couldn't be saved, once its 15 minutes were
   * over: the comment changed, who confirmed it can't save it any more, someone
   * it mentions can't read the work order, or Hum couldn't.
   */
  | "comment_changed"
  | "role_refused"
  | "mention_refused"
  | "not_saved";

export const agentProposalClosedAs: readonly AgentProposalClosedAs[] = [
  "closed",
  "cancelled",
  "retired",
  "request_decided",
  "comment_withdrawn",
  "comment_edit_window",
  "comment_changed",
  "role_refused",
  "mention_refused",
  "not_saved",
];

/** How a request was decided by a person while a triage proposal waited. */
export interface AgentProposalRequestDecision {
  state: Exclude<RequestState, "sent">;
  by_name: string | null;
  at: string;
}

/** Where a create would put its work order: the asset or location, and its path. */
export interface AgentProposalPlace {
  asset: { id: string; code: string; name: string } | null;
  location: { id: string; code: string | null; name: string };
  /** Location names from the top of the site down to the location. */
  path: string[];
}

export interface AgentProposalUrgencyOption {
  urgency: Urgency;
  /** The priority the site's table gives now: the priority saved. */
  priority: Priority;
  finish_by: string;
}

/** A create's urgency: only a suggestion; a person always picks it (WO rule 6). */
export interface AgentProposalUrgency {
  suggested: Urgency | null;
  options: AgentProposalUrgencyOption[];
  /** The asset's latest rescore after the agent proposed. */
  rescored: { asset_code: string; at: string } | null;
}

/** A proposed reading's meter, so a client runs the usual flag check on it (#1472). */
export interface AgentProposalReading {
  meter: Pick<
    MeterSummary,
    "id" | "name" | "kind" | "unit" | "flag_multiple" | "recent_confirmed"
  >;
  /** The newest confirmed reading; null when there is none. */
  last: Pick<MeterPoint, "value" | "at"> | null;
  /** `last` isn't the one there was when the program proposed. */
  changed: boolean;
}

/** What a comment proposal carries beside its row (#1473). */
export interface AgentProposalComment {
  /** The mentions in the words the row shows as proposed, or saved once confirmed. */
  mentions: CommentMention[];
  /** The mentions in the words an edit replaces; null for a new comment. */
  now_mentions: CommentMention[] | null;
  /** Who is told once it is confirmed: for an edit, only those it adds. */
  tells: string[];
  /** Until when an edit can be confirmed; null for a new comment. */
  confirm_until: string | null;
  /**
   * The proposal's version when a decision was last made, taken back or
   * returned; 0 before any. A reject may send it as `seen_decision`. A server
   * that doesn't send it refuses that field (#1525).
   */
  decision_version?: number;
}

/**
 * Why a confirmed proposal went back to waiting when its Undo closed: the
 * decider can no longer make the change, the reading would now be flagged
 * otherwise than they saw, someone the comment mentions can no longer read
 * the work order, or it can't be saved.
 */
export type AgentProposalReturnedAs =
  | "role_refused"
  | "flag_changed"
  | "mention_refused"
  | "not_saved";

export const agentProposalReturnedAs: readonly AgentProposalReturnedAs[] = [
  "role_refused",
  "flag_changed",
  "mention_refused",
  "not_saved",
];

export interface AgentProposalDecided {
  by_name: string | null;
  at: string;
}

/** One proposal as a person reads it: on the record, in the tab or the preview. */
export interface AgentProposalView {
  move?: {
    targets: WorkOrderStatus[];
    reasons: { key: string; name: string; active: boolean }[];
    blocked: string | null;
    blocked_code?: string;
    exact?: boolean;
    expected_status?: WorkOrderStatus;
    returned: string | null;
  };
  id: string;
  kind: AgentProposalKind;
  site_id: string;
  agent: AgentProposalAgent;
  /** The work order; null for a create until it is confirmed. */
  record: AgentProposalRecord | null;
  /** A create's asset or location; null otherwise. */
  place: AgentProposalPlace | null;
  rows: AgentProposalRow[];
  reason: string;
  /** Only those the reader can read. Empty: `No sources given`. */
  sources: AgentProposalSource[];
  /** Whether the agent cited any source at all, readable or not. */
  cited: boolean;
  created_at: string;
  /** The reader's role could make this change by hand at the site. */
  may_decide: boolean;
  /** Who could: `Only a Planner at D02 can confirm this.` */
  needs: { roles: Role[]; site_code: string };
  /** People who could confirm, never an agent: up to 3 names, then how many more. */
  waits_for: { names: string[]; more: number };
  state: AgentProposalState;
  /** False while waiting, and while a decision is inside its Undo. */
  final: boolean;
  decided: AgentProposalDecided | null;
  /** The Undo deadline, to the person who decided only. */
  undo_until: string | null;
  /** Server time left including transit, only for the decider. Older servers omit it. */
  undo_remaining_ms?: number;
  /** The reject reason, once rejected. */
  reject_reason: string | null;
  /** Set when closed: the record was Closed, Cancelled or Retired, or the request decided another way. */
  closed_as: AgentProposalClosedAs | null;
  /** The versions the reader saw, sent back whole on confirm: the record's fields, and `decision` once a comment's confirm or reject was taken back or returned. */
  seen: Record<string, number>;
  /** A work order create's or triage approve's urgency choice; null otherwise. */
  urgency: AgentProposalUrgency | null;
  /** A triage proposal closed because a person decided the request: who, how and when (#575). */
  request_decision?: AgentProposalRequestDecision | null;
  /** Only on a meter reading (#1472). */
  reading?: AgentProposalReading;
  /** Only on a comment or an edit of one (#1473). */
  comment?: AgentProposalComment;
  /** Set while it waits again after a confirm Hum couldn't finish (#1472). */
  returned_as?: AgentProposalReturnedAs | null;
}

/** One row of the `Agent proposals` tab and the phone list. */
export interface AgentProposalQueueRow {
  id: string;
  kind: AgentProposalKind;
  /** Null for a create: the row shows `New` and `New work order · <place>`. */
  record: ({ id: string; code: string; title: string } & TitleBy) | null;
  /** A create's asset or location name; for a new request, the asset's code. */
  place_name: string | null;
  fields: AgentProposalField[];
  /** Only on a meter reading, for `New reading, Run hours` (#1472). */
  meter_name?: string;
  move?: string;
  agent: { id: string; name: string; kind?: AgentKind };
  created_at: string;
}

/** `GET /api/sites/:siteId/agent-proposals`: oldest first, only those the reader could confirm. */
export interface AgentProposalQueue {
  proposals: AgentProposalQueueRow[];
}

/** One of `Earlier from this agent`: its decided proposals on records the reader can read. */
export interface AgentProposalEarlier {
  id: string;
  /** Left out by a server older than #1475. */
  kind?: AgentProposalKind;
  record: { id: string; code: string } | null;
  fields: AgentProposalField[];
  state: Exclude<AgentProposalState, "waiting">;
  at: string;
}

/** `GET /api/agent-proposals/:id`: the proposal and the rail. */
export interface AgentProposalDetail {
  proposal: AgentProposalView;
  /** Effective direct-write grant count for this proposal’s author at its site. Zero while read-only. */
  effective_grant_count?: number;
  /** Its last 5 decided proposals, newest first. */
  earlier: AgentProposalEarlier[];
}

/**
 * `GET /api/{work-orders,assets,locations,requests}/:id/agent-proposals`
 * (#575): every waiting one, oldest first. A request's then ends with its
 * newest triage proposal closed as `request_decided`, with `request_decision`.
 */
export interface RecordProposals {
  proposals: AgentProposalView[];
}

/** `GET /api/work-orders/:id/agent-proposals`. */
export type WorkOrderProposals = RecordProposals;

/** What the agent reads back of its own proposal. Inside an Undo it still reads waiting. */
export interface AgentOwnProposal {
  id: string;
  kind: AgentProposalKind;
  site_id: string;
  /** The record it is about; a work order in answers from before #575. */
  target: ProposalTarget;
  /** That record, once it exists: a create's only after confirming. */
  record: { id: string; code: string | null } | null;
  /** The work order it is about or made (a confirmed triage approve's too). */
  work_order_id: string | null;
  work_order_code: string | null;
  /** The comment an edit is of, or that a confirmed new one made (#1473). */
  comment_id?: string | null;
  state: AgentProposalState;
  created_at: string;
  reason: string;
  sources: AgentProposalSourceRef[];
  fields: {
    field: AgentProposalField;
    proposed: ProposalFieldValue;
    saved: ProposalFieldValue | null;
    outcome: ProposalOutcome | null;
  }[];
  /** A work order create's or triage approve's suggested urgency, and the one the person picked. */
  urgency: { suggested: Urgency | null; picked: Urgency | null } | null;
  decided: AgentProposalDecided | null;
  reject_reason: string | null;
  /** Why it closed, in words: `WO-1042 is Closed, so this can’t be confirmed. Nothing changed.` */
  closed_reason: string | null;
}

/** `GET /api/agent-proposals/mine`: newest first, a page at a time. */
export interface AgentOwnProposals {
  proposals: AgentOwnProposal[];
  /** Send as `before` for the next page; null on the last. */
  next: string | null;
}

/** What a proposing call answers: 202, or 200 for a retry of the same create. */
export interface AgentProposalAnswer {
  proposal: AgentOwnProposal;
}

/** The body of a confirm. */
export function proposalMoveTargetLabel(
  view: AgentProposalView,
  target: WorkOrderStatus,
): string {
  return view.move?.exact &&
    view.record?.status === "in_progress" &&
    target === "closed"
    ? t("session.agentProposals.completeAndClose")
    : workOrderStatusLabels[target];
}

export interface AgentProposalConfirm {
  /** The outcome shown for a reviewed status move. */
  expected_status?: WorkOrderStatus;
  /** The `seen` of the view the person decided on. */
  seen: Record<string, number>;
  /** Values the person changed, by field. */
  edits?: Partial<Record<AgentProposalField, ProposalFieldValue>>;
  /** For each field changed since the proposal: keep the record's value or the agent's. */
  choices?: Partial<Record<AgentProposalField, "now" | "proposed">>;
  /** A work order create or triage approve: the urgency the person picked, and the priority they saw for it. */
  urgency?: Urgency;
  priority?: Priority;
  /** A new comment whose words the person changed: who they mention (#1473). */
  mentions?: CommentMention[];
}

export const MAX_PROPOSAL_REASON_LENGTH = MAX_WORK_ORDER_REASON_LENGTH;

/** What a confirm, reject or undo answers. */
export interface AgentProposalDecision {
  proposal: AgentProposalView;
  /** A confirmed work order create or triage approve: the work order it made. */
  work_order?: { id: string; code: string };
  /** A confirmed asset or location create: the record it made, for `Open AST-0312` (#575). */
  record?: { target: ProposalTarget; id: string; code: string };
}

/** Why Hum refused an agent's proposing call. Each comes with a plain `reason`. */
export type AgentProposeCode =
  | Extract<
      AgentCallCode,
      "person_only" | "not_yet_for_agents" | "agent_read_only"
    >
  /** 403: the agent's role couldn't make this change by hand (AI rule 7). */
  | "role_refused"
  /** 400: every proposal must say why (AI rule 3). */
  | "reason_required"
  /** 400: a create can't carry a priority override (WO rule 6). */
  | "override_not_allowed"
  /** 400: a source isn't a record the agent can read. */
  | "source_refused"
  | "proposal_client_required";

export interface AgentProposeError {
  error: AgentProposeCode;
  reason: string;
}

/** Why a program's comment, edit or withdrawal can't be taken (#1473). */
export type CommentRefusal = {
  error:
    | "comment_input_invalid"
    /** Someone it mentions can't read the work order. */
    | "mention_refused"
    /** The program didn't write that comment. */
    | "comment_not_author"
    | "comment_edit_window"
    | "comment_withdrawn";
};

/** Why a new request can't be sent now (#1475). */
export type RequestCreateError =
  | {
      error: "invalid";
      field: "description";
      problem: "blank" | "too_long";
    }
  /** Requests are paused for the asset or location. */
  | { error: "request_paused" }
  /** The asset or location was removed or retired. */
  | { error: "request_place_missing" }
  /** A Requester's hourly limit for the place or the sender. */
  | { error: "request_limit_reached" };

export type AgentProposalError =
  | WorkOrderError
  /** The asset's, location's or request's own rules refused the change (#575). */
  | AssetError
  | LocationError
  | TriageError
  | { error: "checklist_not_signed" }
  /** The value isn't one a meter takes (#1472). */
  | { error: "meter_input_invalid" }
  | CommentRefusal
  /** The edit's comment was withdrawn, or its time ran out, while it waited: it closed. */
  | {
      error: "comment_withdrawn" | "comment_edit_window";
      proposal: AgentProposalView;
    }
  | RequestCreateError
  | {
      error: "already_decided";
      state: AgentProposalState;
      decided: AgentProposalDecided;
      /** Why it closed, when it did. */
      closed_as?: AgentProposalClosedAs;
    }
  | { error: "proposal_changed"; proposal: AgentProposalView; message?: string }
  | { error: "priority_changed"; proposal: AgentProposalView }
  | { error: "work_order_locked"; proposal: AgentProposalView }
  /** The asset was retired while the proposal waited: it closed. */
  | { error: "asset_retired"; proposal: AgentProposalView }
  /** A person decided the request while the proposal waited: it closed. */
  | { error: "request_decided"; proposal: AgentProposalView }
  | {
      error: "invalid";
      field: "reason" | "urgency" | "choices" | "priority";
      problem: ReasonProblem | "required";
    }
  | { error: "undo_too_late" }
  | { error: "undo_unavailable" }
  | { error: "person_only"; reason: string };

/** The actions a proposal needs: the same as a person's change by hand. */
export function proposalActions(
  kind: AgentProposalKind,
  fields: readonly string[],
  moveAction?: Action,
): Action[] {
  if (kind === "status_move") {
    if (!moveAction) throw new Error("missing status action");
    return [moveAction];
  }
  if (kind === "meter_reading") return ["recordMeterReading"];
  if (isCommentProposal(kind)) return ["commentOnRecords"];
  if (kind === "request_create") return ["sendAppRequest"];
  const target = proposalTarget(kind);
  if (target === "asset" || target === "location")
    return ["editAssetsAndLocations"];
  if (target === "request") return ["triageRequests"];
  if (kind === "create") return ["planWorkOrders"];
  if (kind === "priority") return ["overridePriority"];
  const plan: readonly string[] = planFields;
  const actions: Action[] = [];
  if (fields.some((f) => !plan.includes(f))) actions.push("editWorkOrders");
  if (fields.some((f) => plan.includes(f))) actions.push("planWorkOrders");
  return actions;
}

/** The built-in roles that could make every one of the actions by hand, and read the proposal. */
export function rolesThatConfirm(actions: readonly Action[]): Role[] {
  return roles.filter(
    (r) => can(r, "readSiteRecords") && actions.every((a) => can(r, a)),
  );
}

const FIELD_LABELS: Record<AgentProposalField, string> = perLanguage(() => ({
  title: t("session.agentProposals.field.title"),
  work_type: t("session.agentProposals.field.workType"),
  sub_type_id: t("session.agentProposals.field.subType"),
  description: t("session.agentProposals.field.description"),
  estimated_hours: t("session.agentProposals.field.estimate"),
  scheduled_day: t("session.agentProposals.field.scheduled"),
  scheduled_shift_id: t("session.agentProposals.field.shift"),
  scheduled_start_time: t("session.agentProposals.field.startTime"),
  lead_id: t("session.agentProposals.field.lead"),
  assignee_ids: t("session.agentProposals.field.assignees"),
  crew_id: t("session.agentProposals.field.crew"),
  priority: t("session.agentProposals.field.priority"),
  name: t("session.agentProposals.field.name"),
  code: t("session.agentProposals.field.code"),
  asset_type_id: t("session.agentProposals.field.assetType"),
  state: t("session.agentProposals.field.assetState"),
  location_id: t("session.agentProposals.field.location"),
  parent_id: t("session.agentProposals.field.parentAsset"),
  make: t("session.agentProposals.field.make"),
  model: t("session.agentProposals.field.model"),
  serial_number: t("session.agentProposals.field.serialNumber"),
  installed_on: t("session.agentProposals.field.installed"),
  field_values: t("session.agentProposals.field.extraFields"),
  decision: t("session.agentProposals.field.decision"),
  merge_into: t("session.agentProposals.field.mergeInto"),
  requester_reason: t("session.agentProposals.field.requesterReason"),
  meter_id: t("session.agentProposals.field.meter"),
  value: t("session.agentProposals.field.newReading"),
  status: t("session.statusMove.status"),
  move_reason: t("session.statusMove.move_reason"),
  reason_key: t("session.statusMove.reason_key"),
  note: t("session.statusMove.note"),
  recorded_at: t("session.agentProposals.field.readAt"),
  comment: t("session.agentProposals.field.comment"),
}));

const FIELD_IN_LIST: Record<AgentProposalField, string> = perLanguage(() => ({
  title: t("session.agentProposals.inList.title"),
  work_type: t("session.agentProposals.inList.workType"),
  sub_type_id: t("session.agentProposals.inList.subType"),
  description: t("session.agentProposals.inList.description"),
  estimated_hours: t("session.agentProposals.inList.estimate"),
  scheduled_day: t("session.agentProposals.inList.scheduled"),
  scheduled_shift_id: t("session.agentProposals.inList.shift"),
  scheduled_start_time: t("session.agentProposals.inList.startTime"),
  lead_id: t("session.agentProposals.inList.lead"),
  assignee_ids: t("session.agentProposals.inList.assignees"),
  crew_id: t("session.agentProposals.inList.crew"),
  priority: t("session.agentProposals.inList.priority"),
  name: t("session.agentProposals.inList.name"),
  code: t("session.agentProposals.inList.code"),
  asset_type_id: t("session.agentProposals.inList.assetType"),
  state: t("session.agentProposals.inList.assetState"),
  location_id: t("session.agentProposals.inList.location"),
  parent_id: t("session.agentProposals.inList.parentAsset"),
  make: t("session.agentProposals.inList.make"),
  model: t("session.agentProposals.inList.model"),
  serial_number: t("session.agentProposals.inList.serialNumber"),
  installed_on: t("session.agentProposals.inList.installed"),
  field_values: t("session.agentProposals.inList.extraFields"),
  decision: t("session.agentProposals.inList.decision"),
  merge_into: t("session.agentProposals.inList.mergeInto"),
  requester_reason: t("session.agentProposals.inList.requesterReason"),
  meter_id: t("session.agentProposals.inList.meter"),
  value: t("session.agentProposals.inList.newReading"),
  status: t("session.statusMove.status"),
  move_reason: t("session.statusMove.move_reason"),
  reason_key: t("session.statusMove.reason_key"),
  note: t("session.statusMove.note"),
  recorded_at: t("session.agentProposals.inList.readAt"),
  comment: t("session.agentProposals.inList.comment"),
}));

const STALE_CHANGE: Record<AgentProposalField, string> = perLanguage(() => ({
  title: t("session.agentProposals.stale.title"),
  work_type: t("session.agentProposals.stale.workType"),
  sub_type_id: t("session.agentProposals.stale.subType"),
  description: t("session.agentProposals.stale.description"),
  estimated_hours: t("session.agentProposals.stale.estimate"),
  scheduled_day: t("session.agentProposals.stale.scheduled"),
  scheduled_shift_id: t("session.agentProposals.stale.shift"),
  scheduled_start_time: t("session.agentProposals.stale.startTime"),
  lead_id: t("session.agentProposals.stale.lead"),
  assignee_ids: t("session.agentProposals.stale.assignees"),
  crew_id: t("session.agentProposals.stale.crew"),
  priority: t("session.agentProposals.stale.priority"),
  name: t("session.agentProposals.stale.name"),
  code: t("session.agentProposals.stale.code"),
  asset_type_id: t("session.agentProposals.stale.assetType"),
  state: t("session.agentProposals.stale.assetState"),
  location_id: t("session.agentProposals.stale.location"),
  parent_id: t("session.agentProposals.stale.parentAsset"),
  make: t("session.agentProposals.stale.make"),
  model: t("session.agentProposals.stale.model"),
  serial_number: t("session.agentProposals.stale.serialNumber"),
  installed_on: t("session.agentProposals.stale.installed"),
  field_values: t("session.agentProposals.stale.extraFields"),
  decision: t("session.agentProposals.stale.decision"),
  merge_into: t("session.agentProposals.stale.mergeInto"),
  requester_reason: t("session.agentProposals.stale.requesterReason"),
  meter_id: t("session.agentProposals.stale.meter"),
  value: t("session.agentProposals.stale.newReading"),
  status: t("session.agentProposals.stale.status"),
  move_reason: t("session.statusMove.move_reason"),
  reason_key: t("session.statusMove.reason_key"),
  note: t("session.statusMove.note"),
  recorded_at: t("session.agentProposals.stale.readAt"),
  comment: t("session.agentProposals.stale.comment"),
}));

// A location's parent is a location; an asset's is an asset.
const PARENT_LOCATION = perLanguage(() => ({
  label: t("session.agentProposals.field.parentLocation"),
  inList: t("session.agentProposals.inList.parentLocation"),
  stale: t("session.agentProposals.stale.parentLocation"),
}));

// A request's description is what the sender says is wrong.
const WHATS_WRONG = perLanguage(() => ({
  label: t("session.agentProposals.field.whatsWrong"),
  inList: t("session.agentProposals.inList.whatsWrong"),
}));

function isLocationKind(kind: AgentProposalKind | undefined): boolean {
  return kind !== undefined && proposalTarget(kind) === "location";
}

const ROLE_WITH_ARTICLE: Record<Role, string> = perLanguage(() => ({
  Requester: t("session.agentProposals.role.requester"),
  Viewer: t("session.agentProposals.role.viewer"),
  Technician: t("session.agentProposals.role.technician"),
  "Team lead": t("session.agentProposals.role.teamLead"),
  Planner: t("session.agentProposals.role.planner"),
  Storekeeper: t("session.agentProposals.role.storekeeper"),
  Supervisor: t("session.agentProposals.role.supervisor"),
  Manager: t("session.agentProposals.role.manager"),
  Admin: t("session.agentProposals.role.admin"),
}));

/** `a Planner`, `an Admin`. */
export function roleWithArticle(role: Role): string {
  return ROLE_WITH_ARTICLE[role];
}

/** A field's label in the proposal table: `Scheduled`. Without a kind, a work order's or an asset's. */
export function proposalFieldLabel(
  field: AgentProposalField,
  kind?: AgentProposalKind,
): string {
  if (field === "parent_id" && isLocationKind(kind))
    return PARENT_LOCATION.label;
  if (kind === "request_create" && field === "description")
    return WHATS_WRONG.label;
  return FIELD_LABELS[field];
}

function inList(field: AgentProposalField, kind?: AgentProposalKind): string {
  if (field === "parent_id" && isLocationKind(kind))
    return PARENT_LOCATION.inList;
  if (kind === "request_create" && field === "description")
    return WHATS_WRONG.inList;
  return FIELD_IN_LIST[field];
}

/** In the kind's own order; without a kind, a work order's, then an asset's, then triage's. */
export function sortProposalFields<T extends string>(
  fields: readonly T[],
  kind?: AgentProposalKind,
): T[] {
  const order: readonly string[] = kind
    ? proposalFieldsOf(kind)
    : agentProposalFields;
  return [...fields].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

// The phone's Hermes has no Intl.ListFormat (#501), so the catalog joins.
export function andList(items: readonly string[]): string {
  const last = items.at(-1) ?? "";
  if (items.length < 2) return last;
  if (items.length === 2)
    return t("session.agentProposals.listTwo", { first: items[0] ?? "", last });
  return t("session.agentProposals.listMany", {
    rest: items.slice(0, -1).join(", "),
    last,
  });
}

export function commentWithdrawalConfirmed(): string {
  return t("session.agentProposals.commentWithdrawalConfirmed");
}

/** What changes, for a tab row: `Scheduled, shift and lead`, `New reading, Run hours` or `Edit a comment`. */
export function whatChanges(
  fields: readonly AgentProposalField[],
  kind?: AgentProposalKind,
  meterName?: string,
): string {
  if (kind === "meter_reading" || fields.includes("value"))
    return meterName === undefined
      ? FIELD_LABELS.value
      : t("session.agentProposals.newReadingOf", { meter: meterName });
  if (kind === "comment") return t("session.agentProposals.newComment");
  if (kind === "comment_edit") return t("session.agentProposals.editComment");
  if (kind === "comment_withdraw")
    return t("session.agentProposals.withdrawComment");
  const [first, ...rest] = sortProposalFields(fields, kind);
  if (!first) return "";
  return andList([
    proposalFieldLabel(first, kind),
    ...rest.map((f) => inList(f, kind)),
  ]);
}

/** `Only a Planner at D02 can confirm this. It waits for Priya Nair and Lena Okafor.` */
export function waitsForLine(
  needs: AgentProposalView["needs"],
  waits: AgentProposalView["waits_for"],
): string {
  const only = t("session.agentProposals.waits.only", {
    roles: needs.roles
      .map((r) => ROLE_WITH_ARTICLE[r])
      .join(t("session.agentProposals.waits.or")),
    site: needs.site_code,
  });
  if (waits.names.length === 0) return only;
  const names =
    waits.more > 0
      ? andList([
          ...waits.names,
          t("session.agentProposals.waits.others", { count: waits.more }),
        ])
      : andList(waits.names);
  return `${only} ${t("session.agentProposals.waits.for", { names })}`;
}

/** `proposed 08:12 · acting as Planner at D02`; `time` is already in the site's clock. */
export function proposedLine(agent: AgentProposalAgent, time: string): string {
  return t("session.agentProposals.proposed", {
    time,
    role: agent.acting_role,
    site: agent.site_code,
  });
}

/** `Lena Okafor confirmed this at 09:14.` (or rejected). */
export function decidedLine(
  state: AgentProposalState,
  decided: AgentProposalDecided,
  time: string,
): string {
  const name = decided.by_name ?? t("session.agentProposals.someone");
  return state === "rejected"
    ? t("session.agentProposals.decided.rejected", { name, time })
    : t("session.agentProposals.decided.confirmed", { name, time });
}

/** `Plant Copilot’s key was revoked at 09:52. This proposal came before, so it waits for you.` A reader who can't decide isn't told it waits for them. */
export function keyRevokedLine(
  agentName: string,
  time: string,
  mayDecide: boolean,
): string {
  return mayDecide
    ? t("session.agentProposals.keyRevoked", { name: agentName, time })
    : t("session.agentProposals.keyRevokedReader", { name: agentName, time });
}

/** `Lena’s assistant’s key is off because Lena Okafor’s access ended 13 Dec. This proposal came before, so it waits for you.` `date` is the platform's short day. */
export function keyOffLine(
  agentName: string,
  keyOff: AgentKeyOff,
  date: string,
  mayDecide: boolean,
): string {
  const params = {
    count: keyOff.many_keys ? 2 : 1,
    agent: agentName,
    name: keyOff.person_name,
    date,
  };
  return mayDecide
    ? t("session.agentProposals.keyOff", params)
    : t("session.agentProposals.keyOffReader", params);
}

/** `Changed since the proposal. Sam Kim moved the scheduled date at 08:40, after Plant Copilot proposed at 08:12.` */
export function staleLine(
  row: AgentProposalRow,
  agentName: string,
  changedTime: string,
  proposedTime: string,
  kind?: AgentProposalKind,
): string {
  return t("session.agentProposals.staleLine", {
    name: row.changed_since?.by_name ?? t("session.agentProposals.someone"),
    change:
      row.field === "parent_id" && isLocationKind(kind)
        ? PARENT_LOCATION.stale
        : STALE_CHANGE[row.field],
    time: changedTime,
    agent: agentName,
    proposed: proposedTime,
  });
}

/**
 * `WO-1042 is Closed, so this can’t be confirmed. Nothing changed.`, or for a
 * request decided another way, what the agent reads: `This request was
 * already decided by Lena Okafor.`
 */
export function closedLine(
  code: string,
  closedAs: AgentProposalClosedAs,
  decidedBy?: string | null,
): string {
  switch (closedAs) {
    case "closed":
      return t("session.agentProposals.closed.closed", { code });
    case "cancelled":
      return t("session.agentProposals.closed.cancelled", { code });
    case "retired":
      return t("session.agentProposals.closed.retired", { code });
    case "request_decided":
      return t("session.agentProposals.closed.requestDecided", {
        name: decidedBy ?? t("session.agentProposals.someone"),
      });
    case "comment_withdrawn":
      return t("session.agentProposals.closed.commentWithdrawn");
    case "comment_edit_window":
      return t("session.agentProposals.closed.commentEditWindow");
    case "comment_changed":
      return t("session.agentProposals.closed.commentChanged");
    case "role_refused":
      return t("session.agentProposals.closed.roleRefused");
    case "mention_refused":
      return t("session.agentProposals.closed.mentionRefused");
    case "not_saved":
      return t("session.agentProposals.closed.notSaved");
  }
}

/** `Lena Okafor approved this request at 09:14. Plant Copilot’s proposal is closed.`; `time` is already in the site's clock. */
export function requestDecidedLine(
  decision: AgentProposalRequestDecision,
  agentName: string,
  time: string,
): string {
  const name = decision.by_name ?? t("session.agentProposals.someone");
  switch (decision.state) {
    case "approved":
      return t("session.agentProposals.requestDecided.approved", {
        name,
        time,
        agent: agentName,
      });
    case "merged":
      return t("session.agentProposals.requestDecided.merged", {
        name,
        time,
        agent: agentName,
      });
    case "rejected":
      return t("session.agentProposals.requestDecided.rejected", {
        name,
        time,
        agent: agentName,
      });
  }
}

/** A triage proposal's decision row: `Approve into a work order`, `Merge into WO-1042`, `Reject`. */
export function triageDecisionLine(
  decision: TriageKind,
  mergeCode: string | null,
): string {
  switch (decision) {
    case "approve":
      return t("session.agentProposals.decision.approve");
    case "merge":
      return t("session.agentProposals.decision.merge", {
        code: mergeCode ?? "",
      });
    case "reject":
      return t("session.agentProposals.decision.reject");
  }
}

/** `Priority changed from 2 to 1: AST-0304 was rescored at 09:20. Confirm saves Priority 1.` */
export function priorityChangedLine(
  from: Priority,
  to: Priority,
  rescored: { asset_code: string } | null,
  time: string,
): string {
  return rescored
    ? t("session.agentProposals.priorityChanged.rescored", {
        from,
        to,
        asset: rescored.asset_code,
        time,
      })
    : t("session.agentProposals.priorityChanged.table", { from, to });
}

/** The fields changed on the record since the agent proposed: each needs a choice or an edit. */
export function staleFields(view: AgentProposalView): AgentProposalField[] {
  return view.rows.filter((r) => r.changed_since).map((r) => r.field);
}

/**
 * Whether confirming makes a work order, so a person must pick its urgency
 * (WO rule 6): a work order create, or a triage approve. Never an asset or
 * location create.
 */
export function proposalNeedsUrgency(
  kind: AgentProposalKind,
  decision?: unknown,
): boolean {
  return kind === "create" || (kind === "triage" && decision === "approve");
}

/** A triage proposal's decision, read from its rows; null for any other kind. */
export function triageDecisionOf(view: {
  kind: AgentProposalKind;
  rows: readonly Pick<AgentProposalRow, "field" | "proposed">[];
}): TriageKind | null {
  if (view.kind !== "triage") return null;
  const value = view.rows.find((r) => r.field === "decision")?.proposed.value;
  return value === "approve" || value === "merge" || value === "reject"
    ? value
    : null;
}

/** Whether Confirm may be sent: the reader may decide, it waits, each changed field has a choice or edit, a work order create or triage approve has urgency. */
export function mayConfirm(
  view: AgentProposalView,
  pick: Pick<AgentProposalConfirm, "choices" | "edits" | "urgency">,
): boolean {
  if (!view.may_decide || view.state !== "waiting") return false;
  if (proposalNeedsUrgency(view.kind, triageDecisionOf(view)) && !pick.urgency)
    return false;
  return staleFields(view).every(
    (f) => pick.choices?.[f] !== undefined || pick.edits?.[f] !== undefined,
  );
}

/** Two field values are the same; a list of people is the same in any order, and extra fields by id. */
export function sameProposalValue(
  a: ProposalFieldValue,
  b: ProposalFieldValue,
): boolean {
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v) => b.includes(v));
  if (isValues(a) && isValues(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((k) => Object.hasOwn(b, k) && a[k] === b[k])
    );
  }
  return a === b;
}

function isValues(value: unknown): value is AssetValues {
  return (
    isObject(value) &&
    Object.values(value).every(
      (v) =>
        typeof v === "string" ||
        (typeof v === "number" && Number.isFinite(v)) ||
        typeof v === "boolean",
    )
  );
}

/** How one field ended: the person kept the agent's value, changed it, or kept the record's. */
export function proposalOutcome(
  proposed: ProposalFieldValue,
  saved: ProposalFieldValue,
  choice: "now" | "proposed" | undefined,
): ProposalOutcome {
  if (choice === "now") return "kept_now";
  return sameProposalValue(proposed, saved) ? "unchanged" : "edited";
}

/** Shows a decision made elsewhere on the view in hand until a fresh read lands. */
export function withDecided(
  view: AgentProposalView,
  state: AgentProposalState,
  decided: AgentProposalDecided,
  closedAs: AgentProposalClosedAs | null = view.closed_as,
): AgentProposalView {
  const { undo_remaining_ms: _, ...rest } = view;
  return { ...rest, state, decided, closed_as: closedAs, undo_until: null };
}

/** A confirm where any field ended other than as proposed reads Edited. */
export function confirmedState(
  outcomes: readonly ProposalOutcome[],
): "confirmed" | "edited" {
  return outcomes.every((o) => o === "unchanged") ? "confirmed" : "edited";
}

/** The plain reason for each refused proposing call. */
export function agentProposeReason(code: AgentProposeCode): string {
  switch (code) {
    case "proposal_client_required":
      return t(
        "session.agentProposals.refused.proposalClientRequiredForReview",
      );
    case "person_only":
      return t("session.agents.call.personOnly");
    case "not_yet_for_agents":
      return t("session.agents.call.notYet");
    case "agent_read_only":
      return t("session.agents.call.readOnly");
    case "role_refused":
      return t("session.agentProposals.refused.roleRefused");
    case "reason_required":
      return t("session.agentProposals.refused.reasonRequired");
    case "override_not_allowed":
      return t("session.agentProposals.refused.overrideNotAllowed");
    case "source_refused":
      return t("session.agentProposals.refused.sourceRefused");
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Splits a proposing call's body into the route's body, reason and sources; no reason is `reason_required`. */
export function parseAgentProposalBody(body: unknown):
  | {
      rest: Record<string, unknown>;
      reason: string;
      sources: AgentProposalSourceRef[];
    }
  | AgentProposeError
  | { error: "bad_request" }
  | { error: "invalid"; field: "reason"; problem: ReasonProblem } {
  if (!isObject(body)) return { error: "bad_request" };
  const { reason, sources = [], ...rest } = body;
  if (reason !== undefined && reason !== null && typeof reason !== "string")
    return { error: "bad_request" };
  if (typeof reason !== "string" || reason.trim() === "")
    return {
      error: "reason_required",
      reason: agentProposeReason("reason_required"),
    };
  const problem = moveReasonProblem(reason);
  if (problem) return { error: "invalid", field: "reason", problem };
  if (!Array.isArray(sources) || sources.length > 20)
    return { error: "bad_request" };
  const refs: AgentProposalSourceRef[] = [];
  for (const s of sources) {
    if (
      !isObject(s) ||
      Object.keys(s).length !== 2 ||
      !(agentProposalSourceKinds as readonly unknown[]).includes(s.kind) ||
      typeof s.id !== "string" ||
      !UUID.test(s.id)
    )
      return { error: "bad_request" };
    const ref = {
      kind: s.kind as AgentProposalSourceKind,
      id: s.id.toLowerCase(),
    };
    if (!refs.some((r) => r.kind === ref.kind && r.id === ref.id))
      refs.push(ref);
  }
  return { rest, reason: reason.trim(), sources: refs };
}

/** An agent's triage call, as stored in its proposal (#575). */
export type AgentTriageProposal =
  | {
      decision: "approve";
      title: string;
      work_type: WorkType;
      /** Only a suggestion: a person picks urgency at confirm (WO rule 6). */
      urgency: Urgency | null;
    }
  | { decision: "merge"; merge_into: string }
  | { decision: "reject"; requester_reason: string };

const TRIAGE_KEYS: Record<TriageKind, readonly string[]> = {
  approve: ["kind", "title", "work_type", "urgency"],
  merge: ["kind", "work_order_id"],
  reject: ["kind", "requester_reason"],
};

/**
 * Reads an agent's `POST /api/requests/:id/decision` body once its reason and
 * sources are split off, or null when off-shape. The agent's own `reason` is
 * why it proposes; the requester's reason is `requester_reason`. An approve
 * sends no work order id: Hum makes it at confirm. Text rules are checked
 * with the person's (`triageProblem`).
 */
export function parseAgentTriageBody(
  rest: Record<string, unknown>,
): AgentTriageProposal | null {
  const kind = rest.kind;
  if (kind !== "approve" && kind !== "merge" && kind !== "reject") return null;
  const keys = Object.keys(rest);
  if (keys.some((k) => !TRIAGE_KEYS[kind].includes(k))) return null;
  switch (kind) {
    case "approve":
      if (
        typeof rest.title !== "string" ||
        rest.title.length > 4 * MAX_WORK_ORDER_TITLE_LENGTH ||
        !isWorkType(rest.work_type) ||
        (rest.urgency !== undefined &&
          rest.urgency !== null &&
          !isUrgency(rest.urgency))
      )
        return null;
      return {
        decision: "approve",
        title: rest.title,
        work_type: rest.work_type,
        urgency: isUrgency(rest.urgency) ? rest.urgency : null,
      };
    case "merge":
      if (
        typeof rest.work_order_id !== "string" ||
        !UUID.test(rest.work_order_id)
      )
        return null;
      return {
        decision: "merge",
        merge_into: rest.work_order_id.toLowerCase(),
      };
    case "reject":
      if (
        typeof rest.requester_reason !== "string" ||
        rest.requester_reason.length > 4 * MAX_TRIAGE_REASON_LENGTH
      )
        return null;
      return { decision: "reject", requester_reason: rest.requester_reason };
  }
}

/** Only an asset's `field_values` holds an object. */
function isFieldValue(
  value: unknown,
  field?: AgentProposalField,
): value is ProposalFieldValue {
  if (field === "status") return isWorkOrderStatus(value);
  if (field === "field_values") return isValues(value);
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    (Array.isArray(value) && value.every((v) => typeof v === "string")) ||
    (field === undefined && isValues(value))
  );
}

function versions(value: unknown): Record<string, number> | null {
  if (!isObject(value)) return null;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0) return null;
    out[k] = v;
  }
  return out;
}

/** Reads a confirm's body at the server boundary, or null when off-shape. */
export function parseConfirmRequest(
  body: unknown,
): AgentProposalConfirm | null {
  if (!isObject(body)) return null;
  const allowed = [
    "seen",
    "expected_status",
    "edits",
    "choices",
    "urgency",
    "priority",
    "mentions",
  ];
  if (Object.keys(body).some((k) => !allowed.includes(k))) return null;
  const seen = versions(body.seen);
  if (!seen) return null;
  const out: AgentProposalConfirm = { seen };
  if (body.expected_status !== undefined) {
    if (!isWorkOrderStatus(body.expected_status)) return null;
    out.expected_status = body.expected_status;
  }
  if (body.edits !== undefined) {
    if (!isObject(body.edits)) return null;
    const edits: AgentProposalConfirm["edits"] = {};
    for (const [k, v] of Object.entries(body.edits)) {
      if (!isAgentProposalField(k) || !isFieldValue(v, k)) return null;
      edits[k] = v;
    }
    out.edits = edits;
  }
  if (body.choices !== undefined) {
    if (!isObject(body.choices)) return null;
    const choices: AgentProposalConfirm["choices"] = {};
    for (const [k, v] of Object.entries(body.choices)) {
      if (!isAgentProposalField(k) || (v !== "now" && v !== "proposed"))
        return null;
      choices[k] = v;
    }
    out.choices = choices;
  }
  if (body.urgency !== undefined) {
    if (!isUrgency(body.urgency)) return null;
    out.urgency = body.urgency;
  }
  if (body.priority !== undefined) {
    if (!isPriority(body.priority)) return null;
    out.priority = body.priority;
  }
  if (body.mentions !== undefined) {
    const mentions = commentMentionsOf(body.mentions);
    if (!mentions) return null;
    out.mentions = mentions;
  }
  return out;
}

/** A reject's body. */
export interface AgentProposalReject {
  reason: string;
  /** Only for a comment or an edit of one: the `decision_version` on the card the person is rejecting. */
  seen_decision?: number;
}

/**
 * Whether a reject was refused because of the card it was sent from: the
 * proposal was decided and taken back since, or the server no longer takes
 * `seen_decision`. The person then decides again on the card as it is now;
 * nothing is sent again for them (#1525).
 */
export function rejectNeedsNewLook(
  error: { error: string },
  seenDecision: number | undefined,
): boolean {
  return (
    error.error === "proposal_changed" ||
    (error.error === "bad_request" && seenDecision !== undefined)
  );
}

/** Reads a reject's body at the server boundary: a reason is required, up to 500 characters. */
export function parseRejectRequest(
  body: unknown,
):
  | AgentProposalReject
  | { error: "bad_request" }
  | { error: "invalid"; field: "reason"; problem: ReasonProblem } {
  if (
    !isObject(body) ||
    Object.keys(body).some((k) => k !== "reason" && k !== "seen_decision")
  )
    return { error: "bad_request" };
  if (typeof body.reason !== "string") return { error: "bad_request" };
  const seen = body.seen_decision;
  if (
    seen !== undefined &&
    (typeof seen !== "number" || !Number.isSafeInteger(seen) || seen < 0)
  )
    return { error: "bad_request" };
  const problem = rejectReasonProblem(body.reason);
  if (problem) return { error: "invalid", field: "reason", problem };
  return {
    reason: body.reason.trim(),
    ...(seen === undefined ? {} : { seen_decision: seen }),
  };
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  return value;
}

function count(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0)
    throw new SessionViewError(`${path} is not a count`);
  return value;
}

function nullable<T>(value: unknown, read: (value: unknown) => T): T | null {
  return value === null || value === undefined ? null : read(value);
}

function list<T>(
  value: unknown,
  path: string,
  read: (item: unknown, path: string) => T,
): T[] {
  if (!Array.isArray(value))
    throw new SessionViewError(`${path} is not a list`);
  return value.map((item, i) => read(item, `${path}[${i}]`));
}

function oneOf<T extends string>(
  value: unknown,
  options: readonly T[],
  path: string,
): T {
  if (!(options as readonly unknown[]).includes(value))
    throw new SessionViewError(`${path} is not one of ${options.join(", ")}`);
  return value as T;
}

const KINDS = agentProposalKinds;
const STATES: readonly AgentProposalState[] = [
  "waiting",
  "confirmed",
  "edited",
  "rejected",
  "closed",
];
const OUTCOMES: readonly ProposalOutcome[] = [
  "unchanged",
  "edited",
  "kept_now",
];

function fieldValue(value: unknown, path: string): ProposalFieldValue {
  if (!isFieldValue(value))
    throw new SessionViewError(`${path} is not a field value`);
  return value;
}

function proposalValue(value: unknown, path: string): ProposalValue {
  const body = object(value, path);
  const parts = nullable(body.parts, (v) =>
    list(v, `${path}.parts`, (item, p) => {
      const part = object(item, p);
      return {
        label: str(part.label, `${p}.label`),
        unit: nullable(part.unit, (u) => str(u, `${p}.unit`)),
        value: str(part.value, `${p}.value`),
      };
    }),
  );
  return {
    value: fieldValue(body.value, `${path}.value`),
    names: list(body.names, `${path}.names`, str),
    ...(parts ? { parts } : {}),
  };
}

function field(value: unknown, path: string): AgentProposalField {
  return oneOf(value, agentProposalFields, path);
}

function decided(value: unknown, path: string): AgentProposalDecided {
  const body = object(value, path);
  return {
    by_name: nullable(body.by_name, (n) => str(n, `${path}.by_name`)),
    at: str(body.at, `${path}.at`),
  };
}

function row(value: unknown, path: string): AgentProposalRow {
  const body = object(value, path);
  return {
    field: field(body.field, `${path}.field`),
    base: nullable(body.base, (v) => proposalValue(v, `${path}.base`)),
    now: nullable(body.now, (v) => proposalValue(v, `${path}.now`)),
    proposed: proposalValue(body.proposed, `${path}.proposed`),
    changed_since: nullable(body.changed_since, (v) =>
      decided(v, `${path}.changed_since`),
    ),
    saved: nullable(body.saved, (v) => proposalValue(v, `${path}.saved`)),
    outcome: nullable(body.outcome, (o) =>
      oneOf(o, OUTCOMES, `${path}.outcome`),
    ),
  };
}

function sourceRef(value: unknown, path: string): AgentProposalSourceRef {
  const body = object(value, path);
  return {
    kind: oneOf(body.kind, agentProposalSourceKinds, `${path}.kind`),
    id: str(body.id, `${path}.id`),
  };
}

function source(value: unknown, path: string): AgentProposalSource {
  const body = object(value, path);
  return {
    ...sourceRef(value, path),
    code: nullable(body.code, (c) => str(c, `${path}.code`)),
    title: str(body.title, `${path}.title`),
    ...titleByOf(body),
  };
}

function urgencyOf(value: unknown, path: string): Urgency {
  if (!isUrgency(value))
    throw new SessionViewError(`${path} is not an urgency`);
  return value;
}

function priorityOf(value: unknown, path: string): Priority {
  if (!isPriority(value))
    throw new SessionViewError(`${path} is not a priority`);
  return value;
}

/** Reads one proposal as a person reads it, or throws SessionViewError. */
export function parseAgentProposalView(
  value: unknown,
  path = "proposal",
): AgentProposalView {
  const body = object(value, path);
  const agent = object(body.agent, `${path}.agent`);
  const needs = object(body.needs, `${path}.needs`);
  const waits = object(body.waits_for, `${path}.waits_for`);
  const kind = oneOf(body.kind, KINDS, `${path}.kind`);
  const requestDecision = nullable(body.request_decision, (v) => {
    const d = object(v, `${path}.request_decision`);
    return {
      state: oneOf(
        d.state,
        ["approved", "merged", "rejected"] as const,
        `${path}.request_decision.state`,
      ),
      by_name: nullable(d.by_name, (n) =>
        str(n, `${path}.request_decision.by_name`),
      ),
      at: str(d.at, `${path}.request_decision.at`),
    };
  });
  return {
    id: str(body.id, `${path}.id`),
    kind,
    site_id: str(body.site_id, `${path}.site_id`),
    agent: {
      id: str(agent.id, `${path}.agent.id`),
      name: str(agent.name, `${path}.agent.name`),
      ...programKind(agent.kind, `${path}.agent.kind`),
      acting_role: role(agent.acting_role, `${path}.agent.acting_role`),
      acting_company: bool(
        agent.acting_company,
        `${path}.agent.acting_company`,
      ),
      site_code: str(agent.site_code, `${path}.agent.site_code`),
      key_ending: str(agent.key_ending, `${path}.agent.key_ending`),
      key_revoked_at: nullable(agent.key_revoked_at, (v) =>
        str(v, `${path}.agent.key_revoked_at`),
      ),
      read_only: nullable(agent.read_only, (v) => {
        const readOnly = object(v, `${path}.agent.read_only`);
        return {
          at: str(readOnly.at, `${path}.agent.read_only.at`),
          by_name: nullable(readOnly.by_name, (n) =>
            str(n, `${path}.agent.read_only.by_name`),
          ),
        };
      }),
      // A server before #1008 doesn't send it.
      ...(agent.key_off === undefined
        ? {}
        : {
            key_off: nullable(agent.key_off, (v) => {
              const off = object(v, `${path}.agent.key_off`);
              return {
                person_name: str(
                  off.person_name,
                  `${path}.agent.key_off.person_name`,
                ),
                ended_at: str(off.ended_at, `${path}.agent.key_off.ended_at`),
                many_keys: bool(
                  off.many_keys,
                  `${path}.agent.key_off.many_keys`,
                ),
              };
            }),
          }),
    },
    record: nullable(body.record, (v) =>
      proposalRecord(v, `${path}.record`, kind),
    ),
    place: nullable(body.place, (v) => {
      const p = object(v, `${path}.place`);
      const location = object(p.location, `${path}.place.location`);
      return {
        asset: nullable(p.asset, (a) => {
          const asset = object(a, `${path}.place.asset`);
          return {
            id: str(asset.id, `${path}.place.asset.id`),
            code: str(asset.code, `${path}.place.asset.code`),
            name: str(asset.name, `${path}.place.asset.name`),
          };
        }),
        location: {
          id: str(location.id, `${path}.place.location.id`),
          code: nullable(location.code, (c) =>
            str(c, `${path}.place.location.code`),
          ),
          name: str(location.name, `${path}.place.location.name`),
        },
        path: list(p.path, `${path}.place.path`, str),
      };
    }),
    rows: list(body.rows, `${path}.rows`, row),
    reason: str(body.reason, `${path}.reason`),
    sources: list(body.sources, `${path}.sources`, source),
    cited: bool(body.cited, `${path}.cited`),
    created_at: str(body.created_at, `${path}.created_at`),
    may_decide: bool(body.may_decide, `${path}.may_decide`),
    needs: {
      roles: list(needs.roles, `${path}.needs.roles`, role),
      site_code: str(needs.site_code, `${path}.needs.site_code`),
    },
    waits_for: {
      names: list(waits.names, `${path}.waits_for.names`, str),
      more: count(waits.more, `${path}.waits_for.more`),
    },
    state: oneOf(body.state, STATES, `${path}.state`),
    final: bool(body.final, `${path}.final`),
    decided: nullable(body.decided, (v) => decided(v, `${path}.decided`)),
    undo_until: nullable(body.undo_until, (v) => str(v, `${path}.undo_until`)),
    ...(body.undo_remaining_ms === undefined
      ? {}
      : {
          undo_remaining_ms: count(
            body.undo_remaining_ms,
            `${path}.undo_remaining_ms`,
          ),
        }),
    reject_reason: nullable(body.reject_reason, (v) =>
      str(v, `${path}.reject_reason`),
    ),
    closed_as: nullable(body.closed_as, (v) =>
      oneOf(v, agentProposalClosedAs, `${path}.closed_as`),
    ),
    seen: (() => {
      const seen = versions(body.seen);
      if (!seen) throw new SessionViewError(`${path}.seen is not versions`);
      return seen;
    })(),
    urgency: nullable(body.urgency, (v) => {
      const u = object(v, `${path}.urgency`);
      return {
        suggested: nullable(u.suggested, (s) =>
          urgencyOf(s, `${path}.urgency.suggested`),
        ),
        options: list(u.options, `${path}.urgency.options`, (o, p) => {
          const option = object(o, p);
          return {
            urgency: urgencyOf(option.urgency, `${p}.urgency`),
            priority: priorityOf(option.priority, `${p}.priority`),
            finish_by: str(option.finish_by, `${p}.finish_by`),
          };
        }),
        rescored: nullable(u.rescored, (r) => {
          const rescored = object(r, `${path}.urgency.rescored`);
          return {
            asset_code: str(
              rescored.asset_code,
              `${path}.urgency.rescored.asset_code`,
            ),
            at: str(rescored.at, `${path}.urgency.rescored.at`),
          };
        }),
      };
    }),
    ...(requestDecision ? { request_decision: requestDecision } : {}),
    ...(kind === "status_move" ? { move: readMove(body.move, path) } : {}),
    ...(kind === "meter_reading"
      ? { reading: proposedReading(body.reading, `${path}.reading`) }
      : {}),
    ...(isCommentProposal(kind)
      ? { comment: proposedComment(body.comment, `${path}.comment`) }
      : {}),
    ...(body.returned_as === undefined
      ? {}
      : {
          returned_as: nullable(body.returned_as, (v) =>
            oneOf(v, agentProposalReturnedAs, `${path}.returned_as`),
          ),
        }),
  };
}

function finite(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new SessionViewError(`${path} is not a number`);
  return value;
}

function readMove(value: unknown, path: string) {
  const m = object(value, path);
  return {
    targets: list(m.targets, path, (v, p) => oneOf(v, workOrderStatuses, p)),
    reasons: list(m.reasons, path, (v, p) => {
      const r = object(v, p);
      return {
        key: str(r.key, p),
        name: str(r.name, p),
        active: bool(r.active, p),
      };
    }),
    blocked: nullable(m.blocked, (v) => str(v, path)),
    ...(m.blocked_code === undefined
      ? {}
      : { blocked_code: str(m.blocked_code, path) }),
    ...(m.exact === undefined ? {} : { exact: bool(m.exact, path) }),
    ...(m.expected_status === undefined
      ? {}
      : { expected_status: oneOf(m.expected_status, workOrderStatuses, path) }),
    returned: nullable(m.returned, (v) => str(v, path)),
  };
}

function proposedReading(value: unknown, path: string): AgentProposalReading {
  const body = object(value, path);
  const meter = object(body.meter, `${path}.meter`);
  return {
    meter: {
      id: str(meter.id, `${path}.meter.id`),
      name: str(meter.name, `${path}.meter.name`),
      kind: oneOf(
        meter.kind,
        ["hours", "counter"] as const,
        `${path}.meter.kind`,
      ),
      unit: str(meter.unit, `${path}.meter.unit`),
      flag_multiple: finite(meter.flag_multiple, `${path}.meter.flag_multiple`),
      recent_confirmed: list(
        meter.recent_confirmed,
        `${path}.meter.recent_confirmed`,
        (v, at) => {
          const point = object(v, at);
          return {
            id: str(point.id, `${at}.id`),
            value: finite(point.value, `${at}.value`),
            at: str(point.at, `${at}.at`),
            adjustment: finite(point.adjustment, `${at}.adjustment`),
            reset: bool(point.reset, `${at}.reset`),
          };
        },
      ),
    },
    last: nullable(body.last, (v) => {
      const last = object(v, `${path}.last`);
      return {
        value: finite(last.value, `${path}.last.value`),
        at: str(last.at, `${path}.last.at`),
      };
    }),
    changed: bool(body.changed, `${path}.changed`),
  };
}

function mentionList(value: unknown, path: string): CommentMention[] {
  const mentions = commentMentionsOf(value);
  if (!mentions) throw new SessionViewError(`${path} is not mentions`);
  return mentions;
}

function proposedComment(value: unknown, path: string): AgentProposalComment {
  const body = object(value, path);
  return {
    mentions: mentionList(body.mentions, `${path}.mentions`),
    now_mentions: nullable(body.now_mentions, (v) =>
      mentionList(v, `${path}.now_mentions`),
    ),
    tells: list(body.tells, `${path}.tells`, str),
    confirm_until: nullable(body.confirm_until, (v) =>
      str(v, `${path}.confirm_until`),
    ),
    ...(body.decision_version === undefined
      ? {}
      : {
          decision_version: count(
            body.decision_version,
            `${path}.decision_version`,
          ),
        }),
  };
}

const TARGETS: readonly ProposalTarget[] = [
  "work_order",
  "asset",
  "location",
  "request",
];

const STATUSES: Record<ProposalTarget, readonly string[] | null> = {
  work_order: workOrderStatuses,
  asset: assetStates,
  location: null,
  request: requestStates,
};

function proposalRecord(
  value: unknown,
  path: string,
  kind: AgentProposalKind,
): AgentProposalRecord {
  const r = object(value, path);
  const target =
    r.target === undefined
      ? proposalTarget(kind)
      : oneOf(r.target, TARGETS, `${path}.target`);
  const statuses = STATUSES[target];
  return {
    id: str(r.id, `${path}.id`),
    code: str(r.code, `${path}.code`),
    title: str(r.title, `${path}.title`),
    ...titleByOf(r),
    status: statuses
      ? (oneOf(
          r.status,
          statuses,
          `${path}.status`,
        ) as AgentProposalRecord["status"])
      : null,
    target,
  };
}

/** Reads `GET /api/sites/:siteId/agent-proposals`, or throws SessionViewError. */
export function parseAgentProposalQueue(value: unknown): AgentProposalQueue {
  const body = object(value, "queue");
  return {
    proposals: list(body.proposals, "proposals", (v, path) => {
      const r = object(v, path);
      const agent = object(r.agent, `${path}.agent`);
      return {
        id: str(r.id, `${path}.id`),
        kind: oneOf(r.kind, KINDS, `${path}.kind`),
        record: nullable(r.record, (rec) => {
          const record = object(rec, `${path}.record`);
          return {
            id: str(record.id, `${path}.record.id`),
            code: str(record.code, `${path}.record.code`),
            title: str(record.title, `${path}.record.title`),
            ...titleByOf(record),
          };
        }),
        place_name: nullable(r.place_name, (n) => str(n, `${path}.place_name`)),
        fields: list(r.fields, `${path}.fields`, field),
        ...(r.move === undefined ? {} : { move: str(r.move, path) }),
        ...(r.meter_name === undefined
          ? {}
          : { meter_name: str(r.meter_name, `${path}.meter_name`) }),
        agent: {
          id: str(agent.id, `${path}.agent.id`),
          name: str(agent.name, `${path}.agent.name`),
          ...programKind(agent.kind, `${path}.agent.kind`),
        },
        created_at: str(r.created_at, `${path}.created_at`),
      };
    }),
  };
}

/** Reads `GET /api/agent-proposals/:id`, or throws SessionViewError. */
export function parseAgentProposalDetail(value: unknown): AgentProposalDetail {
  const body = object(value, "detail");
  const count = body.effective_grant_count;
  if (
    count !== undefined &&
    (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0)
  )
    throw new SessionViewError("detail.effective_grant_count is not a count");
  return {
    proposal: parseAgentProposalView(body.proposal),
    ...(count === undefined ? {} : { effective_grant_count: count }),
    earlier: list(body.earlier, "earlier", (v, path) => {
      const e = object(v, path);
      return {
        id: str(e.id, `${path}.id`),
        ...(e.kind === undefined
          ? {}
          : { kind: oneOf(e.kind, KINDS, `${path}.kind`) }),
        record: nullable(e.record, (rec) => {
          const record = object(rec, `${path}.record`);
          return {
            id: str(record.id, `${path}.record.id`),
            code: str(record.code, `${path}.record.code`),
          };
        }),
        fields: list(e.fields, `${path}.fields`, field),
        state: oneOf(
          e.state,
          ["confirmed", "edited", "rejected", "closed"] as const,
          `${path}.state`,
        ),
        at: str(e.at, `${path}.at`),
      };
    }),
  };
}

/** Reads a record's `GET …/:id/agent-proposals` (#575), or throws SessionViewError. */
export function parseRecordProposals(value: unknown): RecordProposals {
  const body = object(value, "proposals");
  return {
    proposals: list(body.proposals, "proposals", (v, path) =>
      parseAgentProposalView(v, path),
    ),
  };
}

/** Reads `GET /api/work-orders/:id/agent-proposals`, or throws SessionViewError. */
export const parseWorkOrderProposals: (value: unknown) => WorkOrderProposals =
  parseRecordProposals;

/** Reads what a confirm, reject or undo answers, or throws SessionViewError. */
export function parseAgentProposalDecision(
  value: unknown,
): AgentProposalDecision {
  const body = object(value, "decision");
  const made = nullable(body.work_order, (w) => {
    const order = object(w, "work_order");
    return {
      id: str(order.id, "work_order.id"),
      code: str(order.code, "work_order.code"),
    };
  });
  const record = nullable(body.record, (r) => {
    const rec = object(r, "record");
    return {
      target: oneOf(rec.target, TARGETS, "record.target"),
      id: str(rec.id, "record.id"),
      code: str(rec.code, "record.code"),
    };
  });
  return {
    proposal: parseAgentProposalView(body.proposal),
    ...(made ? { work_order: made } : {}),
    ...(record ? { record } : {}),
  };
}

function ownProposal(value: unknown, path: string): AgentOwnProposal {
  const body = object(value, path);
  const kind = oneOf(body.kind, KINDS, `${path}.kind`);
  const workOrderId = nullable(body.work_order_id, (v) =>
    str(v, `${path}.work_order_id`),
  );
  const workOrderCode = nullable(body.work_order_code, (v) =>
    str(v, `${path}.work_order_code`),
  );
  return {
    id: str(body.id, `${path}.id`),
    kind,
    site_id: str(body.site_id, `${path}.site_id`),
    target:
      body.target === undefined
        ? proposalTarget(kind)
        : oneOf(body.target, TARGETS, `${path}.target`),
    record:
      body.record === undefined
        ? workOrderId
          ? { id: workOrderId, code: workOrderCode }
          : null
        : nullable(body.record, (r) => {
            const rec = object(r, `${path}.record`);
            return {
              id: str(rec.id, `${path}.record.id`),
              code: nullable(rec.code, (c) => str(c, `${path}.record.code`)),
            };
          }),
    work_order_id: workOrderId,
    work_order_code: workOrderCode,
    ...(body.comment_id === undefined
      ? {}
      : {
          comment_id: nullable(body.comment_id, (v) =>
            str(v, `${path}.comment_id`),
          ),
        }),
    state: oneOf(body.state, STATES, `${path}.state`),
    created_at: str(body.created_at, `${path}.created_at`),
    reason: str(body.reason, `${path}.reason`),
    sources: list(body.sources, `${path}.sources`, sourceRef),
    fields: list(body.fields, `${path}.fields`, (v, p) => {
      const f = object(v, p);
      return {
        field: field(f.field, `${p}.field`),
        proposed: fieldValue(f.proposed, `${p}.proposed`),
        saved: f.saved === undefined ? null : fieldValue(f.saved, `${p}.saved`),
        outcome: nullable(f.outcome, (o) => oneOf(o, OUTCOMES, `${p}.outcome`)),
      };
    }),
    urgency: nullable(body.urgency, (v) => {
      const u = object(v, `${path}.urgency`);
      return {
        suggested: nullable(u.suggested, (s) =>
          urgencyOf(s, `${path}.urgency.suggested`),
        ),
        picked: nullable(u.picked, (s) =>
          urgencyOf(s, `${path}.urgency.picked`),
        ),
      };
    }),
    decided: nullable(body.decided, (v) => decided(v, `${path}.decided`)),
    reject_reason: nullable(body.reject_reason, (v) =>
      str(v, `${path}.reject_reason`),
    ),
    closed_reason: nullable(body.closed_reason, (v) =>
      str(v, `${path}.closed_reason`),
    ),
  };
}

/** Reads a proposing call's answer, or throws SessionViewError. */
export function parseAgentProposalAnswer(value: unknown): AgentProposalAnswer {
  return {
    proposal: ownProposal(object(value, "answer").proposal, "proposal"),
  };
}

/** Reads `GET /api/agent-proposals/mine`, or throws SessionViewError. */
export function parseAgentOwnProposals(value: unknown): AgentOwnProposals {
  const body = object(value, "mine");
  return {
    proposals: list(body.proposals, "proposals", ownProposal),
    next: nullable(body.next, (n) => str(n, "next")),
  };
}

/** Reads the error of a refused decision, with any fresh view parsed, or null when it isn't one. */
export function parseAgentProposalError(
  body: unknown,
): AgentProposalError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  // The work order's own rules refused the change: no proposal comes with it.
  if (body.proposal === undefined && isWorkOrderRefusal(body.error))
    return { error: body.error };
  // So did the asset's, location's or request's (#575).
  if (
    body.proposal === undefined &&
    (isAssetRefusal(body.error) ||
      isTriageRefusal(body.error) ||
      (TREE_REFUSALS as readonly string[]).includes(body.error))
  )
    return { error: body.error } as AgentProposalError;
  try {
    switch (body.error) {
      case "already_decided":
        return {
          error: "already_decided",
          state: oneOf(body.state, STATES, "state"),
          decided: decided(body.decided, "decided"),
          ...(body.closed_as === undefined
            ? {}
            : {
                closed_as: oneOf(
                  body.closed_as,
                  agentProposalClosedAs,
                  "closed_as",
                ),
              }),
        };
      case "proposal_changed":
        return {
          error: body.error,
          proposal: parseAgentProposalView(body.proposal),
          ...(typeof body.message === "string"
            ? { message: body.message }
            : {}),
        };
      case "priority_changed":
      case "work_order_locked":
        return {
          error: body.error,
          proposal: parseAgentProposalView(body.proposal),
        };
      // A proposal that closed comes with it; the same refusal of a granted write doesn't.
      case "asset_retired":
      case "request_decided":
        return body.proposal === undefined
          ? ({ error: body.error } as AgentProposalError)
          : {
              error: body.error,
              proposal: parseAgentProposalView(body.proposal),
            };
      case "comment_edit_window":
      case "comment_withdrawn":
        return body.proposal === undefined
          ? { error: body.error }
          : {
              error: body.error,
              proposal: parseAgentProposalView(body.proposal),
            };
      case "comment_input_invalid":
      case "mention_refused":
      case "comment_not_author":
      case "undo_too_late":
      case "undo_unavailable":
      case "not_found":
      case "role_refused":
      case "bad_request":
      case "checklist_not_signed":
      case "meter_input_invalid":
      case "request_paused":
      case "request_place_missing":
        return { error: body.error };
      case "person_only":
        return { error: "person_only", reason: str(body.reason, "reason") };
      default:
        return null;
    }
  } catch (err) {
    if (err instanceof SessionViewError) return null;
    throw err;
  }
}

/** Reads the error of a refused proposing call, or null when it isn't one. */
export function parseAgentProposeError(
  body: unknown,
): AgentProposeError | null {
  if (!isObject(body) || typeof body.reason !== "string") return null;
  switch (body.error) {
    case "person_only":
    case "not_yet_for_agents":
    case "agent_read_only":
    case "role_refused":
    case "reason_required":
    case "override_not_allowed":
    case "source_refused":
    case "proposal_client_required":
      return { error: body.error, reason: body.reason };
    default:
      return null;
  }
}

/** Every field a create proposal carries in its table, in order. */
export const createProposalFields: readonly AgentProposalField[] =
  editableWorkOrderFields;
