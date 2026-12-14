import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import type { AgentCallCode } from "./agents.ts";
import { bool, isObject, role, SessionViewError, str } from "./parse.ts";
import { rejectReasonProblem } from "./review.ts";
import { type Action, can, type Role, roles } from "./roles.ts";
import { planFields } from "./schedule.ts";
import {
  MAX_WORK_ORDER_REASON_LENGTH,
  moveReasonProblem,
  type ReasonProblem,
  type WorkOrderStatus,
  workOrderStatuses,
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
  type WorkOrderError,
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

export type AgentProposalKind = "create" | "change" | "priority";

/** The fields a proposal can carry, in the order a proposal shows them. */
export const agentProposalFields = [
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
export type AgentProposalField = (typeof agentProposalFields)[number];

export function isAgentProposalField(
  value: unknown,
): value is AgentProposalField {
  return (agentProposalFields as readonly unknown[]).includes(value);
}

/** Free text an agent writes always waits for a person (AI rules 4 and 5). */
export const agentTextFields: readonly AgentProposalField[] = [
  "title",
  "description",
];

export type ProposalFieldValue = string | number | string[] | null;

/** A value as stored, and the names of the records it points at, in order. */
export interface ProposalValue {
  value: ProposalFieldValue;
  /** For a sub-type, shift, crew, lead or assignees: their names. Empty otherwise. */
  names: string[];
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
export interface AgentProposalSource extends AgentProposalSourceRef {
  code: string | null;
  title: string;
}

export interface AgentProposalAgent {
  id: string;
  name: string;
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
}

export interface AgentProposalRecord {
  id: string;
  code: string;
  title: string;
  status: WorkOrderStatus;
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

export interface AgentProposalDecided {
  by_name: string | null;
  at: string;
}

/** One proposal as a person reads it: on the record, in the tab or the preview. */
export interface AgentProposalView {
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
  /** The reject reason, once rejected. */
  reject_reason: string | null;
  /** Set when closed: the record was Closed or Cancelled. */
  closed_as: "closed" | "cancelled" | null;
  /** The record's field versions the reader saw, sent back on confirm. */
  seen: Record<string, number>;
  /** A create's urgency choice; null otherwise. */
  urgency: AgentProposalUrgency | null;
}

/** One row of the `Agent proposals` tab and the phone list. */
export interface AgentProposalQueueRow {
  id: string;
  kind: AgentProposalKind;
  /** Null for a create: the row shows `New` and `New work order · <place>`. */
  record: { id: string; code: string; title: string } | null;
  /** A create's asset or location name. */
  place_name: string | null;
  fields: AgentProposalField[];
  agent: { id: string; name: string };
  created_at: string;
}

/** `GET /api/sites/:siteId/agent-proposals`: oldest first, only those the reader could confirm. */
export interface AgentProposalQueue {
  proposals: AgentProposalQueueRow[];
}

/** One of `Earlier from this agent`: its decided proposals on records the reader can read. */
export interface AgentProposalEarlier {
  id: string;
  record: { id: string; code: string } | null;
  fields: AgentProposalField[];
  state: Exclude<AgentProposalState, "waiting">;
  at: string;
}

/** `GET /api/agent-proposals/:id`: the proposal and the rail. */
export interface AgentProposalDetail {
  proposal: AgentProposalView;
  /** Its last 5 decided proposals, newest first. */
  earlier: AgentProposalEarlier[];
}

/** `GET /api/work-orders/:id/agent-proposals`: every waiting one, oldest first. */
export interface WorkOrderProposals {
  proposals: AgentProposalView[];
}

/** What the agent reads back of its own proposal. Inside an Undo it still reads waiting. */
export interface AgentOwnProposal {
  id: string;
  kind: AgentProposalKind;
  site_id: string;
  work_order_id: string | null;
  work_order_code: string | null;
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
  /** A create's suggested urgency, and the one the person picked. */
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
export interface AgentProposalConfirm {
  /** The `seen` of the view the person decided on. */
  seen: Record<string, number>;
  /** Values the person changed, by field. */
  edits?: Partial<Record<AgentProposalField, ProposalFieldValue>>;
  /** For each field changed since the proposal: keep the record's value or the agent's. */
  choices?: Partial<Record<AgentProposalField, "now" | "proposed">>;
  /** A create: the urgency the person picked, and the priority they saw for it. */
  urgency?: Urgency;
  priority?: Priority;
}

export const MAX_PROPOSAL_REASON_LENGTH = MAX_WORK_ORDER_REASON_LENGTH;

/** What a confirm, reject or undo answers. */
export interface AgentProposalDecision {
  proposal: AgentProposalView;
  /** A confirmed create: the work order it made. */
  work_order?: { id: string; code: string };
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
  | "source_refused";

export interface AgentProposeError {
  error: AgentProposeCode;
  reason: string;
}

export type AgentProposalError =
  | WorkOrderError
  | {
      error: "already_decided";
      state: AgentProposalState;
      decided: AgentProposalDecided;
    }
  | { error: "proposal_changed"; proposal: AgentProposalView }
  | { error: "priority_changed"; proposal: AgentProposalView }
  | { error: "work_order_locked"; proposal: AgentProposalView }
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
): Action[] {
  if (kind === "create") return ["planWorkOrders"];
  if (kind === "priority") return ["overridePriority"];
  const plan: readonly string[] = planFields;
  const actions: Action[] = [];
  if (fields.some((f) => !plan.includes(f))) actions.push("editWorkOrders");
  if (fields.some((f) => plan.includes(f))) actions.push("planWorkOrders");
  return actions;
}

/** The built-in roles that could make every one of the actions by hand. */
export function rolesThatConfirm(actions: readonly Action[]): Role[] {
  return roles.filter((r) => actions.every((a) => can(r, a)));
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
}));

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

/** A field's label in the proposal table: `Scheduled`. */
export function proposalFieldLabel(field: AgentProposalField): string {
  return FIELD_LABELS[field];
}

export function sortProposalFields<T extends string>(
  fields: readonly T[],
): T[] {
  const order: readonly string[] = agentProposalFields;
  return [...fields].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

// The phone's Hermes has no Intl.ListFormat (#501), so the catalog joins.
function andList(items: readonly string[]): string {
  const last = items.at(-1) ?? "";
  if (items.length < 2) return last;
  if (items.length === 2)
    return t("session.agentProposals.listTwo", { first: items[0] ?? "", last });
  return t("session.agentProposals.listMany", {
    rest: items.slice(0, -1).join(", "),
    last,
  });
}

/** What changes, for a tab row: `Scheduled, shift and lead`. */
export function whatChanges(fields: readonly AgentProposalField[]): string {
  const [first, ...rest] = sortProposalFields(fields);
  if (!first) return "";
  return andList([FIELD_LABELS[first], ...rest.map((f) => FIELD_IN_LIST[f])]);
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

/** `Changed since the proposal. Sam Kim moved the scheduled date at 08:40, after Plant Copilot proposed at 08:12.` */
export function staleLine(
  row: AgentProposalRow,
  agentName: string,
  changedTime: string,
  proposedTime: string,
): string {
  return t("session.agentProposals.staleLine", {
    name: row.changed_since?.by_name ?? t("session.agentProposals.someone"),
    change: STALE_CHANGE[row.field],
    time: changedTime,
    agent: agentName,
    proposed: proposedTime,
  });
}

/** `WO-1042 is Closed, so this can’t be confirmed. Nothing changed.` */
export function closedLine(
  code: string,
  closedAs: "closed" | "cancelled",
): string {
  return closedAs === "closed"
    ? t("session.agentProposals.closed.closed", { code })
    : t("session.agentProposals.closed.cancelled", { code });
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

/** Whether Confirm may be sent: the reader may decide, it waits, each changed field has a choice or edit, a create has urgency. */
export function mayConfirm(
  view: AgentProposalView,
  pick: Pick<AgentProposalConfirm, "choices" | "edits" | "urgency">,
): boolean {
  if (!view.may_decide || view.state !== "waiting") return false;
  if (view.kind === "create" && !pick.urgency) return false;
  return staleFields(view).every(
    (f) => pick.choices?.[f] !== undefined || pick.edits?.[f] !== undefined,
  );
}

/** Two field values are the same; a list of people is the same in any order. */
export function sameProposalValue(
  a: ProposalFieldValue,
  b: ProposalFieldValue,
): boolean {
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v) => b.includes(v));
  return a === b;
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

/** Numbers with units and times read in mono (DESIGN.md #554). */
export function isMonoProposalField(field: AgentProposalField): boolean {
  return field === "estimated_hours" || field === "scheduled_start_time";
}

/** Shows a decision made elsewhere on the view in hand until a fresh read lands. */
export function withDecided(
  view: AgentProposalView,
  state: AgentProposalState,
  decided: AgentProposalDecided,
): AgentProposalView {
  return { ...view, state, decided, undo_until: null };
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

function isFieldValue(value: unknown): value is ProposalFieldValue {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    (Array.isArray(value) && value.every((v) => typeof v === "string"))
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
  const allowed = ["seen", "edits", "choices", "urgency", "priority"];
  if (Object.keys(body).some((k) => !allowed.includes(k))) return null;
  const seen = versions(body.seen);
  if (!seen) return null;
  const out: AgentProposalConfirm = { seen };
  if (body.edits !== undefined) {
    if (!isObject(body.edits)) return null;
    const edits: AgentProposalConfirm["edits"] = {};
    for (const [k, v] of Object.entries(body.edits)) {
      if (!isAgentProposalField(k) || !isFieldValue(v)) return null;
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
  return out;
}

/** Reads a reject's body at the server boundary: a reason is required, up to 500 characters. */
export function parseRejectRequest(
  body: unknown,
):
  | { reason: string }
  | { error: "bad_request" }
  | { error: "invalid"; field: "reason"; problem: ReasonProblem } {
  if (!isObject(body) || Object.keys(body).some((k) => k !== "reason"))
    return { error: "bad_request" };
  if (typeof body.reason !== "string") return { error: "bad_request" };
  const problem = rejectReasonProblem(body.reason);
  if (problem) return { error: "invalid", field: "reason", problem };
  return { reason: body.reason.trim() };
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

const KINDS: readonly AgentProposalKind[] = ["create", "change", "priority"];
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
  return {
    value: fieldValue(body.value, `${path}.value`),
    names: list(body.names, `${path}.names`, str),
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
  return {
    id: str(body.id, `${path}.id`),
    kind: oneOf(body.kind, KINDS, `${path}.kind`),
    site_id: str(body.site_id, `${path}.site_id`),
    agent: {
      id: str(agent.id, `${path}.agent.id`),
      name: str(agent.name, `${path}.agent.name`),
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
    },
    record: nullable(body.record, (v) => {
      const r = object(v, `${path}.record`);
      return {
        id: str(r.id, `${path}.record.id`),
        code: str(r.code, `${path}.record.code`),
        title: str(r.title, `${path}.record.title`),
        status: oneOf(r.status, workOrderStatuses, `${path}.record.status`),
      };
    }),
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
    reject_reason: nullable(body.reject_reason, (v) =>
      str(v, `${path}.reject_reason`),
    ),
    closed_as: nullable(body.closed_as, (v) =>
      oneOf(v, ["closed", "cancelled"] as const, `${path}.closed_as`),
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
          };
        }),
        place_name: nullable(r.place_name, (n) => str(n, `${path}.place_name`)),
        fields: list(r.fields, `${path}.fields`, field),
        agent: {
          id: str(agent.id, `${path}.agent.id`),
          name: str(agent.name, `${path}.agent.name`),
        },
        created_at: str(r.created_at, `${path}.created_at`),
      };
    }),
  };
}

/** Reads `GET /api/agent-proposals/:id`, or throws SessionViewError. */
export function parseAgentProposalDetail(value: unknown): AgentProposalDetail {
  const body = object(value, "detail");
  return {
    proposal: parseAgentProposalView(body.proposal),
    earlier: list(body.earlier, "earlier", (v, path) => {
      const e = object(v, path);
      return {
        id: str(e.id, `${path}.id`),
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

/** Reads `GET /api/work-orders/:id/agent-proposals`, or throws SessionViewError. */
export function parseWorkOrderProposals(value: unknown): WorkOrderProposals {
  const body = object(value, "proposals");
  return {
    proposals: list(body.proposals, "proposals", (v, path) =>
      parseAgentProposalView(v, path),
    ),
  };
}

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
  return {
    proposal: parseAgentProposalView(body.proposal),
    ...(made ? { work_order: made } : {}),
  };
}

function ownProposal(value: unknown, path: string): AgentOwnProposal {
  const body = object(value, path);
  return {
    id: str(body.id, `${path}.id`),
    kind: oneOf(body.kind, KINDS, `${path}.kind`),
    site_id: str(body.site_id, `${path}.site_id`),
    work_order_id: nullable(body.work_order_id, (v) =>
      str(v, `${path}.work_order_id`),
    ),
    work_order_code: nullable(body.work_order_code, (v) =>
      str(v, `${path}.work_order_code`),
    ),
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
  try {
    switch (body.error) {
      case "already_decided":
        return {
          error: "already_decided",
          state: oneOf(body.state, STATES, "state"),
          decided: decided(body.decided, "decided"),
        };
      case "proposal_changed":
      case "priority_changed":
      case "work_order_locked":
        return {
          error: body.error,
          proposal: parseAgentProposalView(body.proposal),
        };
      case "undo_too_late":
      case "undo_unavailable":
      case "not_found":
      case "role_refused":
      case "bad_request":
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
      return { error: body.error, reason: body.reason };
    default:
      return null;
  }
}

/** Every field a create proposal carries in its table, in order. */
export const createProposalFields: readonly AgentProposalField[] =
  editableWorkOrderFields;
