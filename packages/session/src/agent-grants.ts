import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import {
  type AgentProposalClosedAs,
  type AgentProposalField,
  agentProposalClosedAs,
  isAgentProposalField,
  type ProposalTarget,
  proposalFieldLabel,
  roleWithArticle,
} from "./agent-proposals.ts";
import type { AgentKind } from "./agents.ts";
import type { MeterFlag } from "./meter-forecast.ts";
import { bool, isObject, SessionViewError, str } from "./parse.ts";
import {
  type Action,
  can,
  level,
  permissions,
  type Role,
  roles,
} from "./roles.ts";

/**
 * Direct-write grants and read-only for outside agents (#573; AI rules 4, 6
 * and 7, Foundation rule 10), shared by the server, the web app and the
 * phone. Each grant covers one kind of change at one site. A status grant
 * still needs the specific Role table row for each move. Parsers
 * here run at the client boundary, except `parseAgentGrantRequest` and
 * `parseAgentReadOnlyRequest`, which the server runs.
 */

/** What an agent or integration can write directly. */
export const GRANT_ACTIONS = [
  "planWorkOrders",
  "editWorkOrders",
  "overridePriority",
  "moveWorkOrderStatus",
  "editAssetsAndLocations",
  "sendAppRequest",
  "triageRequests",
  "recordMeterReading",
  "commentOnWorkOrders",
] as const;
export type GrantAction = (typeof GRANT_ACTIONS)[number];

/**
 * The Role table row a grant's writes need. Commenting on work orders is the
 * one part of `commentOnRecords` that can be granted (#1473); the row itself
 * never is.
 */
export function grantNeeds(
  grant: Exclude<GrantAction, "moveWorkOrderStatus">,
): Action;
export function grantNeeds(grant: GrantAction): Action | "moveWorkOrderStatus";
export function grantNeeds(grant: GrantAction): Action | "moveWorkOrderStatus" {
  return grant === "commentOnWorkOrders" ? "commentOnRecords" : grant;
}

function isGrantAction(value: unknown): value is GrantAction {
  return (GRANT_ACTIONS as readonly unknown[]).includes(value);
}

/** Display-only: backed by the document guard, not a Role table row. */
export const APPROVE_DOCUMENT = "approveDocument" as const;
export type AgentListAction = Action | GrantAction | typeof APPROVE_DOCUMENT;

/**
 * `grant`: has a switch. `never`: a person always does it (WO rule 2, AI rule
 * 5, Approval rule 12). `read`: the agent makes it whenever its role allows, so
 * it is off the list. `not_yet`: a write agents can't make yet.
 */
export type AgentRowKind = "grant" | "never" | "read" | "not_yet";

const NEVER_ROWS = [
  "approveSafetyProcedure",
  "commentOnRecords",
  "messageRequester",
  "chooseReadinessChecks",
  "markMachineOrToolsCheck",
  "markPermitOrLockoutCheck",
  "markPartsKittedCheck",
  "decideWorkOrderApproval",
] as const satisfies readonly Action[];

const KINDS: Partial<
  Record<Action | GrantAction, Exclude<AgentRowKind, "not_yet">>
> = {
  planWorkOrders: "grant",
  editWorkOrders: "grant",
  overridePriority: "grant",
  editAssetsAndLocations: "grant",
  sendAppRequest: "grant",
  triageRequests: "grant",
  recordMeterReading: "grant",
  commentOnWorkOrders: "grant",
  approveSafetyProcedure: "never",
  commentOnRecords: "never",
  messageRequester: "never",
  chooseReadinessChecks: "never",
  markMachineOrToolsCheck: "never",
  markPermitOrLockoutCheck: "never",
  markPartsKittedCheck: "never",
  decideWorkOrderApproval: "never",
  readSiteRecords: "read",
  seeAuditTrail: "read",
  exportAuditTrail: "read",
  printQrLabels: "read",
};

export function agentRowKind(action: AgentListAction): AgentRowKind {
  if (action === "moveWorkOrderStatus") return "grant";
  if (action === APPROVE_DOCUMENT) return "never";
  return KINDS[action] ?? "not_yet";
}

export function isAgentListAction(value: unknown): value is AgentListAction {
  return (
    value === APPROVE_DOCUMENT ||
    isGrantAction(value) ||
    (typeof value === "string" && Object.hasOwn(permissions, value))
  );
}

/** The heading a grant's row sits under (#1462). */
export type GrantGroup = "work_orders" | "requests" | "assets";

const GRANT_GROUPS: Record<GrantAction, GrantGroup> = {
  planWorkOrders: "work_orders",
  editWorkOrders: "work_orders",
  overridePriority: "work_orders",
  moveWorkOrderStatus: "work_orders",
  commentOnWorkOrders: "work_orders",
  sendAppRequest: "requests",
  triageRequests: "requests",
  editAssetsAndLocations: "assets",
  recordMeterReading: "assets",
};

/** Rows by heading, in order; a heading with no row is left out. */
export function grantGroups<R extends { action: GrantAction }>(
  rows: readonly R[],
): { group: GrantGroup; rows: R[] }[] {
  const order: GrantGroup[] = ["work_orders", "requests", "assets"];
  return order
    .map((group) => ({
      group,
      rows: rows.filter((r) => GRANT_GROUPS[r.action] === group),
    }))
    .filter((g) => g.rows.length > 0);
}

/** The roles an agent holds at one site, its company-level role included. */
export interface AgentHeldRoles {
  company: Role | null;
  site: readonly Role[];
}

/** Whether a held role allows the row; a company-level row only for the company role. */
export function agentHolds(
  held: AgentHeldRoles,
  action: Action | "moveWorkOrderStatus",
): boolean {
  if (action === "moveWorkOrderStatus")
    return statusActions.some((a) => agentHolds(held, a));
  if (level(action) === "company")
    return held.company !== null && can(held.company, action);
  const all = held.company ? [...held.site, held.company] : held.site;
  return all.some((r) => can(r, action));
}

export interface AgentGrantListRow<A extends AgentListAction> {
  action: A;
  /** The Role table's words. */
  label: string;
}

/** The grant list at one site for the agent's roles there. */
export interface AgentGrantList {
  /** The rows with a switch that its role holds. */
  grants: AgentGrantListRow<GrantAction>[];
  /** Writes its role holds that agents can't make yet, in Role table order. */
  not_yet: AgentGrantListRow<Action>[];
  /** Always shown, whatever its role. */
  never: AgentGrantListRow<AgentListAction>[];
  /** Its most senior role there, for `<N> more a Planner can do`. */
  role: Role | null;
  moveRole?: Role | null;
}

export const statusActions = [
  "planWorkOrders",
  "startAndCompleteWork",
  "closeWorkOrders",
  "moveBackOrCancelWorkOrders",
] as const;

export function agentRowLabel(action: AgentListAction): string {
  if (action === "moveWorkOrderStatus") return t("session.statusMove.grant");
  if (action === APPROVE_DOCUMENT)
    return t("session.agentGrants.approveDocument");
  if (action === "recordMeterReading") return t("session.agentGrants.readings");
  if (action === "commentOnWorkOrders")
    return t("session.agentGrants.comments");
  if (action === "sendAppRequest")
    return t("session.agentGrants.raiseRequests");
  return permissions[action].specLabel;
}

export function agentGrantList(held: AgentHeldRoles): AgentGrantList {
  const row = <A extends AgentListAction>(action: A) => ({
    action,
    label: agentRowLabel(action),
  });
  const all = held.company ? [...held.site, held.company] : held.site;
  return {
    grants: GRANT_ACTIONS.filter((a) => agentHolds(held, grantNeeds(a))).map(
      row,
    ),
    not_yet: (Object.keys(permissions) as Action[])
      .filter(
        (a) =>
          !statusActions.some((move) => move === a) &&
          agentRowKind(a) === "not_yet" &&
          agentHolds(held, a),
      )
      .map(row),
    never: [...NEVER_ROWS, APPROVE_DOCUMENT].map(row),
    moveRole: all.length === 1 ? (all[0] ?? null) : null,
    role: roles.findLast((r) => all.includes(r)) ?? null,
  };
}

/** Why Hum refused a grant. Each comes with a plain `reason` (`agentGrantReason`). */
export type AgentGrantCode =
  /** 403: a person always does this (#551). */
  | "never_for_agents"
  /** 403: agents can't make this write yet. */
  | "not_yet_for_agents"
  /** 400: a read the agent already makes whenever its role allows. */
  | "no_grant_needed"
  /** 403: the agent's role at the site doesn't hold the row. */
  | "role_refused";

export interface AgentGrantRefusal {
  error: AgentGrantCode;
  reason: string;
}

export function agentGrantReason(code: AgentGrantCode): string {
  switch (code) {
    case "never_for_agents":
      return t("session.agentGrants.refused.never");
    case "not_yet_for_agents":
      return t("session.agentGrants.refused.notYet");
    case "no_grant_needed":
      return t("session.agentGrants.refused.read");
    case "role_refused":
      return t("session.agentGrants.refused.role");
  }
}

export function isAgentGrantCode(value: unknown): value is AgentGrantCode {
  return (
    value === "never_for_agents" ||
    value === "not_yet_for_agents" ||
    value === "no_grant_needed" ||
    value === "role_refused"
  );
}

/** The body of `PUT /api/agents/:id/grants`: switch one row at one site. */
export interface AgentGrantRequest {
  site_id: string;
  action: AgentListAction;
  on: boolean;
}

/** The body of `PUT /api/agents/:id/read-only`. */
export interface AgentReadOnlyRequest {
  on: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An unknown row is `bad_request`; whether it may be granted is the server's call. */
export function parseAgentGrantRequest(
  body: unknown,
): AgentGrantRequest | { error: "bad_request" } {
  const bad = { error: "bad_request" } as const;
  if (!isObject(body)) return bad;
  const { site_id, action, on } = body;
  if (typeof site_id !== "string" || !UUID.test(site_id)) return bad;
  if (!isAgentListAction(action) || typeof on !== "boolean") return bad;
  return { site_id: site_id.toLowerCase(), action, on };
}

export function parseAgentReadOnlyRequest(
  body: unknown,
): AgentReadOnlyRequest | { error: "bad_request" } {
  if (!isObject(body) || typeof body.on !== "boolean")
    return { error: "bad_request" };
  return { on: body.on };
}

/** A live grant, as its site's Admins see it. */
export interface AgentGrant {
  action: GrantAction;
  given_at: string;
  /** Null when no person is named. */
  given_by_name: string | null;
  /** The signed-in person gave it: `Recorded with your name`. */
  given_by_you: boolean;
}

/**
 * Grants at one site where the agent holds a role and the signed-in person
 * is Admin. A grant whose row its role no longer holds is left out; it
 * counts again if the role returns.
 */
export interface AgentSiteGrants {
  site_id: string;
  code: string;
  grants: AgentGrant[];
  /** Grant actions that still require confirmation under site policy. */
  reviewed_actions?: GrantAction[];
}

export interface AgentReadOnly {
  at: string;
  /** Null when no person is named. */
  by_name: string | null;
}

/** How a proposal ended, for `Confirmed by Priya Nair`. */
export interface AgentActivityOutcome {
  state: "confirmed" | "edited" | "rejected" | "closed";
  by_name: string | null;
  /** Why it closed; absent before #1473, or when this Hum doesn't know the reason. */
  closed_as?: AgentProposalClosedAs;
}

/** One granted write or proposal from the audit trail, each once. */
export interface AgentActivityItem {
  kind: "wrote" | "proposed";
  /** The write's audit entry, or the proposal. */
  id: string;
  /** The record it is about; absent before #575, meaning a work order. */
  target?: ProposalTarget;
  /** That record; null for a proposed new one. Absent before #575. */
  record_id?: string | null;
  /** Set only for a work order. */
  work_order_id: string | null;
  code: string | null;
  fields: AgentProposalField[];
  at: string;
  /** A decided proposal's outcome; null for a write or a waiting proposal. */
  outcome: AgentActivityOutcome | null;
}

/**
 * Last activity (#553): only entries at sites and on records the signed-in
 * person can read, filtered before the newest are taken. No reads are kept.
 */
export interface AgentActivity {
  last_change: AgentActivityItem | null;
  /** Newest first, at most 10. */
  recent: AgentActivityItem[];
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (!isObject(value)) throw new SessionViewError(`${path} is not an object`);
  return value;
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

function nullable<T>(value: unknown, read: (value: unknown) => T): T | null {
  return value === null || value === undefined ? null : read(value);
}

function grantAction(value: unknown, path: string): GrantAction {
  if (!isGrantAction(value))
    throw new SessionViewError(`${path} is not a grant`);
  return value;
}

export function parseAgentSiteGrants(
  value: unknown,
  path = "grants",
): AgentSiteGrants[] {
  return list(value, path, (item, at) => {
    const site = object(item, at);
    return {
      site_id: str(site.site_id, `${at}.site_id`),
      code: str(site.code, `${at}.code`),
      ...(site.reviewed_actions === undefined
        ? {}
        : {
            reviewed_actions: list(
              site.reviewed_actions,
              `${at}.reviewed_actions`,
              grantAction,
            ),
          }),
      grants: list(site.grants, `${at}.grants`, (g, gp) => {
        const body = object(g, gp);
        return {
          action: grantAction(body.action, `${gp}.action`),
          given_at: str(body.given_at, `${gp}.given_at`),
          given_by_name: nullable(body.given_by_name, (n) =>
            str(n, `${gp}.given_by_name`),
          ),
          given_by_you: bool(body.given_by_you, `${gp}.given_by_you`),
        };
      }),
    };
  });
}

export function parseAgentReadOnly(
  value: unknown,
  path = "read_only",
): AgentReadOnly | null {
  return nullable(value, (v) => {
    const body = object(v, path);
    return {
      at: str(body.at, `${path}.at`),
      by_name: nullable(body.by_name, (n) => str(n, `${path}.by_name`)),
    };
  });
}

const OUTCOMES = ["confirmed", "edited", "rejected", "closed"] as const;
const TARGETS = ["work_order", "asset", "location", "request"] as const;

function proposalTarget(value: unknown, path: string): ProposalTarget {
  const target = TARGETS.find((t) => t === value);
  if (!target) throw new SessionViewError(`${path} is not a record kind`);
  return target;
}

function activityItem(value: unknown, path: string): AgentActivityItem {
  const body = object(value, path);
  if (body.kind !== "wrote" && body.kind !== "proposed")
    throw new SessionViewError(`${path}.kind is not an activity`);
  const workOrderId = nullable(body.work_order_id, (v) =>
    str(v, `${path}.work_order_id`),
  );
  return {
    kind: body.kind,
    id: str(body.id, `${path}.id`),
    ...(body.target === undefined
      ? {}
      : { target: proposalTarget(body.target, `${path}.target`) }),
    ...(body.record_id === undefined
      ? {}
      : {
          record_id: nullable(body.record_id, (v) =>
            str(v, `${path}.record_id`),
          ),
        }),
    work_order_id: workOrderId,
    code: nullable(body.code, (v) => str(v, `${path}.code`)),
    fields: list(body.fields, `${path}.fields`, (f, fp) => {
      if (!isAgentProposalField(f))
        throw new SessionViewError(`${fp} is not a field`);
      return f;
    }),
    at: str(body.at, `${path}.at`),
    outcome: nullable(body.outcome, (v) => {
      const outcome = object(v, `${path}.outcome`);
      const state = OUTCOMES.find((s) => s === outcome.state);
      if (!state)
        throw new SessionViewError(`${path}.outcome.state is not an outcome`);
      const closedAs = agentProposalClosedAs.find(
        (c) => c === outcome.closed_as,
      );
      return {
        state,
        by_name: nullable(outcome.by_name, (n) =>
          str(n, `${path}.outcome.by_name`),
        ),
        ...(closedAs ? { closed_as: closedAs } : {}),
      };
    }),
  };
}

export function parseAgentActivity(
  value: unknown,
  path = "activity",
): AgentActivity {
  const body = object(value, path);
  return {
    last_change: nullable(body.last_change, (v) =>
      activityItem(v, `${path}.last_change`),
    ),
    recent: list(body.recent, `${path}.recent`, activityItem),
  };
}

/**
 * What an agent's call answers when a grant applied it (200), beside the
 * 202 `{ proposal }` of a call that became a proposal.
 */
export interface AgentWritten {
  /** The record written; a work order in answers from before #575. */
  target: ProposalTarget;
  record_id: string;
  /** Set only when the record is a work order. */
  work_order_id: string | null;
  /** Null for a location with no code. */
  code: string | null;
  /** The fields the call wrote. */
  fields: AgentProposalField[];
  /** Every Role table row the call used. */
  under_grants: GrantAction[];
  /** The reading a meter reading call saved on the record, and its flag (#1472). */
  reading?: { id: string; meter_id: string; flag: MeterFlag | null };
  /** The comment a comment, edit or withdrawal call wrote on the work order (#1473). */
  comment?: { id: string; withdrawn: boolean };
}

export interface AgentWrittenAnswer {
  written: AgentWritten;
}

export function parseAgentWrittenAnswer(value: unknown): AgentWrittenAnswer {
  const body = object(object(value, "answer").written, "written");
  const workOrderId = nullable(body.work_order_id, (v) =>
    str(v, "written.work_order_id"),
  );
  return {
    written: {
      target:
        body.target === undefined
          ? "work_order"
          : proposalTarget(body.target, "written.target"),
      record_id:
        body.record_id === undefined && workOrderId
          ? workOrderId
          : str(body.record_id, "written.record_id"),
      work_order_id: workOrderId,
      code: nullable(body.code, (v) => str(v, "written.code")),
      fields: list(body.fields, "written.fields", (f, fp) => {
        if (!isAgentProposalField(f))
          throw new SessionViewError(`${fp} is not a field`);
        return f;
      }),
      under_grants: list(
        body.under_grants,
        "written.under_grants",
        grantAction,
      ),
      ...(body.reading === undefined
        ? {}
        : { reading: writtenReading(body.reading, "written.reading") }),
      ...(body.comment === undefined
        ? {}
        : { comment: writtenComment(body.comment, "written.comment") }),
    },
  };
}

const FLAGS: readonly unknown[] = [
  "lower",
  "hours_per_day",
  "high_use",
] satisfies MeterFlag[];

function writtenReading(
  value: unknown,
  path: string,
): NonNullable<AgentWritten["reading"]> {
  const body = object(value, path);
  return {
    id: str(body.id, `${path}.id`),
    meter_id: str(body.meter_id, `${path}.meter_id`),
    flag: nullable(body.flag, (flag) => {
      if (!FLAGS.includes(flag))
        throw new SessionViewError(`${path}.flag is not a meter flag`);
      return flag as MeterFlag;
    }),
  };
}

function writtenComment(
  value: unknown,
  path: string,
): NonNullable<AgentWritten["comment"]> {
  const body = object(value, path);
  return {
    id: str(body.id, `${path}.id`),
    withdrawn: bool(body.withdrawn, `${path}.withdrawn`),
  };
}

/** The agent settings' words (#554), in DESIGN's text. */
export const agentGrantCopy = perLanguage(
  () =>
    ({
      title: (agent: string) => t("session.agentGrants.mayDo", { agent }),
      help: (site: string) => t("session.agentGrants.mayDoHelp", { site }),
      configuredTitle: (agent: string) =>
        t("session.agentGrants.configuredTitle", { agent }),
      configuredHelp: (site: string) =>
        t("session.agentGrants.configuredHelp", { site }),
      grantNeedsReview: t("session.agentGrants.grantNeedsReview"),
      keysOffHelp: (site: string) =>
        t("session.agentGrants.keysOffHelp", { site }),
      savedWithKeysOff: t("session.agentGrants.savedWithKeysOff"),
      noGrantConfigured: t("session.agentGrants.noGrantConfigured"),
      groups: {
        work_orders: t("session.agentGrants.group.workOrders"),
        requests: t("session.agentGrants.group.requests"),
        assets: t("session.agentGrants.group.assets"),
      },
      pausedHelp: (agent: string) =>
        t("session.agentGrants.pausedHelp", { agent }),
      proposalsOnly: t("session.agentGrants.proposalsOnly"),
      paused: t("session.agentGrants.paused"),
      notYetLine: (kind: AgentKind | undefined) =>
        kind === "integration"
          ? t("session.agentGrants.notYetLineIntegration")
          : t("session.agentGrants.notYetLine"),
      notYet: (kind: AgentKind | undefined) =>
        kind === "integration"
          ? t("session.agentGrants.notYetIntegration")
          : t("session.agentGrants.notYet"),
      neverLine: t("session.agentGrants.neverLine"),
      neverLineExceptWorkOrders: t(
        "session.agentGrants.neverLineExceptWorkOrders",
      ),
      never: t("session.agentGrants.never"),
      noSite: (agent: string) => t("session.agentGrants.noSite", { agent }),
      readOnly: t("session.agentGrants.readOnly"),
      readOnlyHelp: t("session.agentGrants.readOnlyHelp"),
      lastChange: t("session.agentGrants.lastChange"),
      lastChangeNone: t("session.agentGrants.lastChangeNone"),
      recent: t("session.agentGrants.recent"),
      openInAuditTrail: t("session.agentGrants.openInAuditTrail"),
    }) as const,
);

/**
 * A switched-on row's sub-line. The override row names who gave it: the
 * reader (`your name`) or the Admin. `date` is already formatted (`2 Dec`).
 * The comments row names the program its comments are marked with.
 */
export function agentGrantOnLine(
  action: GrantAction,
  grant: Pick<AgentGrant, "given_by_name" | "given_by_you">,
  date: string,
  agent: string,
  role?: Role | null,
): string {
  switch (action) {
    case "moveWorkOrderStatus":
      return role
        ? t("session.statusMove.promise", { role: roleWithArticle(role) })
        : t("session.statusMove.roles");
    case "planWorkOrders":
      return t("session.agentGrants.on.plan");
    case "editWorkOrders":
      return t("session.agentGrants.on.edit");
    case "overridePriority":
      return grant.given_by_you || grant.given_by_name === null
        ? t("session.agentGrants.on.overrideYours", { date })
        : t("session.agentGrants.on.override", {
            name: grant.given_by_name,
            date,
          });
    case "editAssetsAndLocations":
      return t("session.agentGrants.on.assets");
    case "sendAppRequest":
      return t("session.agentGrants.on.raiseRequests");
    case "triageRequests":
      return t("session.agentGrants.on.triage");
    case "recordMeterReading":
      return t("session.agentGrants.on.readings");
    case "commentOnWorkOrders":
      return t("session.agentGrants.on.comments", { agent });
  }
}

/** `<N> more a Planner can do · not yet for agents`, or for integrations. */
export function agentNotYetSummary(
  list: AgentGrantList,
  kind: AgentKind | undefined,
): string {
  return t(
    kind === "integration"
      ? "session.agentGrants.notYetMoreIntegration"
      : "session.agentGrants.notYetMore",
    {
      count: list.not_yet.length,
      role: list.role ? roleWithArticle(list.role) : "",
    },
  );
}

/** The toast after a switch, repeating the row's promise. */
export function agentGrantToast(
  agent: string,
  action: GrantAction,
  site: string,
  on: boolean,
  reviewed = false,
  unavailable = false,
): string {
  const row = agentRowLabel(action);
  if (unavailable)
    return on
      ? t("session.agentGrants.toast.savedWhileOff", { agent, row, site })
      : t("session.agentGrants.toast.removedWhileOff", { agent, row, site });
  if (reviewed)
    return on
      ? t("session.agentGrants.toast.savedForReview", { agent, row, site })
      : t("session.agentGrants.toast.removedForReview", { agent, row, site });
  if (!on) return t("session.agentGrants.toast.off", { agent, row, site });
  switch (action) {
    case "moveWorkOrderStatus":
      return t("session.statusMove.toast", { agent, site });
    case "planWorkOrders":
      return t("session.agentGrants.toast.plan", { agent, site });
    case "editWorkOrders":
      return t("session.agentGrants.toast.edit", { agent, site });
    case "sendAppRequest":
      return t("session.agentGrants.toast.raiseRequests", {
        agent,
        site,
      });
    case "triageRequests":
      return t("session.agentGrants.toast.triage", { agent, site });
    case "recordMeterReading":
      return t("session.agentGrants.toast.readings", { agent, site });
    case "commentOnWorkOrders":
      return t("session.agentGrants.toast.comments", { agent, site });
    default:
      return t("session.agentGrants.toast.on", { agent, row, site });
  }
}

/** A People row's trailing meta: `2 direct-write grants`, or `Proposals only`. */
export function agentGrantCount(count: number): string {
  return count === 0
    ? t("session.agentGrants.proposalsOnly")
    : t("session.agentGrants.count", { count });
}

export function effectiveAgentGrantCount(
  configured: number,
  effective = configured,
): string {
  const access = agentGrantCount(effective);
  return configured === effective
    ? access
    : t("session.agentGrants.effectiveCount", {
        access,
        configured: t("session.agentGrants.configuredCount", {
          count: configured,
        }),
      });
}

/** `Written by Plant Copilot under grant · 09:12`; `time` is in the site's clock. */
export function writtenUnderGrantLine(agent: string, time: string): string {
  return t("session.agentGrants.written", { agent, time });
}

/**
 * The proposal block's paused note. A reader who can't decide isn't told
 * it waits for them.
 */
export function pausedLine(
  agent: string,
  readOnly: AgentReadOnly,
  time: string,
  mayDecide: boolean,
): string {
  const name = readOnly.by_name ?? t("session.agentProposals.someone");
  return mayDecide
    ? t("session.agentGrants.pausedNote", { agent, name, time })
    : t("session.agentGrants.pausedNoteReader", { agent, name, time });
}

/** A new request; a triage decision carries no description. */
function isNewRequest(item: AgentActivityItem): boolean {
  return item.target === "request" && item.fields.includes("description");
}

function activityWhat(item: AgentActivityItem): string {
  if (isNewRequest(item))
    return proposalFieldLabel("description", "request_create");
  // A reading's meter, value and time are one thing it did.
  if (item.fields.includes("value")) return proposalFieldLabel("value");
  const [only] = item.fields;
  return item.fields.length === 1 && only
    ? proposalFieldLabel(
        only,
        item.target === "location" ? "location_change" : undefined,
      )
    : t("session.agentGrants.fields", { count: item.fields.length });
}

function newRecord(item: AgentActivityItem): string {
  if (isNewRequest(item)) return t("session.agentGrants.newRequest");
  switch (item.target) {
    case "asset":
      return t("session.agentGrants.newAsset");
    case "location":
      return t("session.agentGrants.newLocation");
    default:
      return t("session.agentGrants.newWorkOrder");
  }
}

/** `Wrote · Scheduled · WO-1051 · 09:12` or `Proposed · 3 fields · WO-1042 · 08:12`. */
export function agentActivityLine(
  item: AgentActivityItem,
  time: string,
): string {
  const code = item.code ?? newRecord(item);
  const what = activityWhat(item);
  return item.kind === "wrote"
    ? t("session.agentGrants.wrote", { what, code, time })
    : t("session.agentGrants.proposed", { what, code, time });
}

/** `Confirmed by Priya Nair`; null while it waits, and for a write. */
export function agentActivityOutcome(item: AgentActivityItem): string | null {
  const outcome = item.outcome;
  if (!outcome) return null;
  const name = outcome.by_name ?? t("session.agentProposals.someone");
  switch (outcome.state) {
    case "confirmed":
      return t("session.agentGrants.outcome.confirmed", { name });
    case "edited":
      return t("session.agentGrants.outcome.edited", { name });
    case "rejected":
      return t("session.agentGrants.outcome.rejected", { name });
    case "closed":
      switch (outcome.closed_as) {
        case "comment_withdrawn":
          return t("session.agentGrants.outcome.commentWithdrawn");
        case "comment_edit_window":
          return t("session.agentGrants.outcome.commentEditWindow");
        case "comment_changed":
          return t("session.agentGrants.outcome.commentChanged");
        case "role_refused":
          return t("session.agentGrants.outcome.roleRefused");
        case "mention_refused":
          return t("session.agentGrants.outcome.mentionRefused");
        case "not_saved":
          return t("session.agentGrants.outcome.notSaved");
        default:
          return (item.target ?? "work_order") === "work_order"
            ? t("session.agentGrants.outcome.closed")
            : t("session.agentGrants.outcome.closedRecord");
      }
  }
}

/** `Proposed a change to WO-1042 · 08:12`, or `Last change: none yet`. */
export function agentLastChangeLine(
  item: AgentActivityItem | null,
  time: string,
): string {
  if (!item) return t("session.agentGrants.lastChangeNone");
  if (isNewRequest(item))
    return item.kind === "wrote"
      ? t("session.agentGrants.last.wroteNewRequest", { time })
      : t("session.agentGrants.last.proposedNewRequest", { time });
  if (item.code === null) {
    if (item.target === "asset")
      return t("session.agentGrants.last.proposedNewAsset", { time });
    if (item.target === "location")
      return t("session.agentGrants.last.proposedNewLocation", { time });
    return t("session.agentGrants.last.proposedNew", { time });
  }
  return item.kind === "wrote"
    ? t("session.agentGrants.last.wrote", { code: item.code, time })
    : t("session.agentGrants.last.proposed", { code: item.code, time });
}
