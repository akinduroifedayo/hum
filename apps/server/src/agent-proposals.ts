import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import { recordText } from "@hum/i18n/session";
import {
  type Action,
  type AgentOwnProposal,
  type AgentOwnProposals,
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
  type AgentProposalRow,
  type AgentProposalSource,
  type AgentProposalSourceRef,
  type AgentProposalState,
  type AgentProposalUrgency,
  type AgentProposalView,
  type AgentProposeError,
  type AgentWritten,
  agentProposeReason,
  agentTextFields,
  closedLine,
  confirmedState,
  GRANT_ACTIONS,
  type GrantAction,
  isAgentProposalField,
  isLocked,
  isPriority,
  optionalText,
  type PlanChanges,
  type Priority,
  type PriorityChange,
  type ProposalFieldValue,
  type ProposalOutcome,
  type ProposalValue,
  planFields,
  proposalActions,
  proposalOutcome,
  type Role,
  rolesThatConfirm,
  sortProposalFields,
  type Urgency,
  urgencies,
  type WorkOrderChanges,
  type WorkOrderError,
  type WorkOrderProposals,
  type WorkOrderStatus,
  workOrderFieldsProblem,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actAs,
  actingRole,
  type HeldRoles,
  heldAt,
  mayDo,
  personRoles,
  rolesAt,
  rolesOf,
} from "./access.ts";
import { proposalNames } from "./agent-fields.ts";
import type { AgentCaller } from "./agents.ts";
import { workOrderCreateAction } from "./checklists.ts";
import { holdUndo, releaseUndo, undoLeft, undoWindow } from "./conflicts.ts";
import { canOpenDocument } from "./documents.ts";
import { emitEvent } from "./events.ts";
import { canRead } from "./notifications.ts";
import { REVIEW_UNDO_GRACE_MS, REVIEW_UNDO_TRIP_MS } from "./undo-time.ts";
import {
  applyPriorityChange,
  applyWorkOrderUpdate,
  givenPriority,
  insertWorkOrder,
  readWorkOrderChanges,
  refusal,
  type WorkOrderInput,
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
  values: Record<string, ProposalFieldValue>;
  outcomes: Record<string, ProposalOutcome>;
  versions: Record<string, number>;
  urgency?: Urgency;
  priority?: Priority;
}

interface ProposalRow {
  id: string;
  site_id: string;
  agent_id: string;
  agent_key_id: string;
  acting_role: Role;
  acting_company: boolean;
  kind: AgentProposalKind;
  work_order_id: string | null;
  proposed: Record<string, ProposalFieldValue>;
  base: Record<string, ProposalFieldValue>;
  base_versions: Record<string, number>;
  reason: string;
  sources: AgentProposalSourceRef[];
  status: Status;
  pending: "confirm" | "reject" | null;
  decided_by: string | null;
  decided_at: Date | null;
  decision: Decision | null;
  decision_reason: string | null;
  closed_as: "closed" | "cancelled" | null;
  undo_until: Date | null;
  undo_held_until: Date | null;
  saved_versions: Record<string, number> | null;
  created_at: Date;
  agent_name: string;
  key_ending: string;
  key_revoked_at: Date | null;
  read_only_at: Date | null;
  read_only_by_name: string | null;
  site_code: string;
  decided_name: string | null;
  wo_code: string | null;
  wo_title: string | null;
  wo_status: WorkOrderStatus | null;
}

const PROPOSAL_SQL = `SELECT p.*, a.name AS agent_name, k.last_four AS key_ending,
    k.revoked_at AS key_revoked_at, ag.read_only_at, ro.name AS read_only_by_name,
    coalesce(s.code, s.name) AS site_code,
    d.name AS decided_name, w.code AS wo_code, w.title AS wo_title, w.status AS wo_status
  FROM agent_proposal p
  JOIN person a ON a.id = p.agent_id
  JOIN agent ag ON ag.id = p.agent_id
  LEFT JOIN person ro ON ro.id = ag.read_only_by
  JOIN agent_key k ON k.id = p.agent_key_id
  JOIN site s ON s.id = p.site_id
  LEFT JOIN person d ON d.id = p.decided_by
  LEFT JOIN work_order w ON w.id = p.work_order_id`;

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
      'title', w.title, 'work_type', w.work_type, 'sub_type_id', w.sub_type_id,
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
  const res = await db.query<OrderRow>(`${ORDER_SQL} WHERE w.id = $1 ${lock}`, [
    id,
  ]);
  return res.rows[0] ?? null;
}

async function readProposal(db: Db, id: string): Promise<ProposalRow | null> {
  const res = await db.query<ProposalRow>(`${PROPOSAL_SQL} WHERE p.id = $1`, [
    id,
  ]);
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

function fieldsOf(row: Pick<ProposalRow, "proposed">): AgentProposalField[] {
  return sortProposalFields(
    Object.keys(row.proposed).filter(isAgentProposalField),
  );
}

function actionsOf(row: Pick<ProposalRow, "kind" | "proposed">): Action[] {
  return proposalActions(row.kind, fieldsOf(row));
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

/**
 * SQL: proposal `p` is one a person could confirm at sites `$plan`,
 * `$edit` and `$override` (uuid arrays where they may plan, edit or
 * override priority), as `proposalActions` decides.
 */
export function confirmableSql(
  plan: string,
  edit: string,
  override: string,
): string {
  return `(
    (p.kind = 'create' AND p.site_id = ANY(${plan}))
    OR (p.kind = 'priority' AND p.site_id = ANY(${override}))
    OR (p.kind = 'change'
        AND (p.site_id = ANY(${plan}) OR NOT EXISTS (
              SELECT 1 FROM jsonb_object_keys(p.proposed) k WHERE k = ANY(${PLAN_LIST})))
        AND (p.site_id = ANY(${edit}) OR NOT EXISTS (
              SELECT 1 FROM jsonb_object_keys(p.proposed) k WHERE k <> ALL(${PLAN_LIST})))))`;
}

/**
 * The `Agent proposals` row of Waiting for you (#572): proposals with no
 * decision at the sites given, that the person could confirm. Null when
 * they could confirm none anywhere, which hides the row.
 */
export async function waitingProposals(
  db: Db,
  sites: { plan: string[]; edit: string[]; override: string[] },
): Promise<{ count: number; oldest: Date | null } | null> {
  if (sites.plan.length + sites.edit.length + sites.override.length === 0)
    return null;
  const res = await db.query<{ count: number; oldest: Date | null }>(
    `SELECT count(*)::int AS count, min(p.created_at) AS oldest
     FROM agent_proposal p
     WHERE p.status = 'waiting' AND p.pending IS NULL
       AND ${confirmableSql("$1::uuid[]", "$2::uuid[]", "$3::uuid[]")}`,
    [sites.plan, sites.edit, sites.override],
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
    return row ? { ...ref, code: row.code, title: row.title } : null;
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
         WHERE l.id = $1 AND l.deleted_at IS NULL AND s.deleted_at IS NULL`,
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

/** The people who could confirm, never an agent, by name. */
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
      return !!person && mayDoAll(heldAt(person, siteId), actions);
    })
    .map((r) => r.name);
}

async function value(
  db: Db,
  field: AgentProposalField,
  v: ProposalFieldValue | undefined,
): Promise<ProposalValue> {
  const given = v ?? null;
  return { value: given, names: await proposalNames(db, field, given) };
}

async function placeOf(
  db: Db,
  row: ProposalRow,
): Promise<AgentProposalPlace | null> {
  if (row.kind !== "create") return null;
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
  const here = path.rows.at(-1);
  if (!here) return null;
  return {
    asset: asset ? { id: asset.id, code: asset.code, name: asset.name } : null,
    location: {
      id: here.id,
      code: here.code,
      name: recordText(here.key, here.name),
    },
    path: path.rows.map((l) => recordText(l.key, l.name)),
  };
}

async function urgencyOf(
  db: Db,
  row: ProposalRow,
): Promise<AgentProposalUrgency | null> {
  if (row.kind !== "create") return null;
  const assetId = (row.proposed.asset_id as string | null) ?? null;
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
  const suggested = row.proposed.urgency;
  return {
    suggested: urgencies.includes(suggested as Urgency)
      ? (suggested as Urgency)
      : null,
    options,
    rescored: rescored
      ? { asset_code: rescored.asset_code, at: rescored.at.toISOString() }
      : null,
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
  if (
    row.work_order_id &&
    !(await canRead(db, personId, "work_order", row.work_order_id))
  )
    return null;
  const agent = await isAgent(db, personId);
  return { held, agent, mayDecide: !agent && mayDoAll(held, actionsOf(row)) };
}

/** A create not confirmed has no record to read: only those who could confirm it see it. */
function mayReadProposal(row: ProposalRow, access: Access): boolean {
  return (
    row.kind !== "create" || row.status === "confirmed" || access.mayDecide
  );
}

/** One proposal as the person reads it; they may read the record (or, for a create, decide it). */
async function viewOf(
  db: Db,
  personId: string,
  row: ProposalRow,
  access: Access,
): Promise<AgentProposalView> {
  const fields = fieldsOf(row);
  const order =
    row.kind === "create" || !row.work_order_id
      ? null
      : await readOrder(db, row.work_order_id);
  const decision = row.decision;
  const mine = row.decided_by === personId;
  // Once confirmed, the record holds the proposed values: show what they replaced.
  const written = row.status === "confirmed";
  const rows: AgentProposalRow[] = [];
  for (const field of fields) {
    let changed: AgentProposalRow["changed_since"] = null;
    const version = order?.field_versions[field] ?? 0;
    if (order && !written && version > (row.base_versions[field] ?? 0)) {
      // Later edits to other fields carry this version too: the first entry made it.
      const by = await db.query<{ by_name: string | null; at: Date }>(
        `SELECT e.actor_name AS by_name, e.created_at AS at FROM audit_entry e
         WHERE e.table_name = 'work_order' AND e.record_id = $1
           AND (e.after_value -> 'field_versions' ->> $2::text)::int = $3
         ORDER BY e.created_at, e.id LIMIT 1`,
        [order.id, field, version],
      );
      const found = by.rows[0];
      changed = found
        ? { by_name: found.by_name, at: found.at.toISOString() }
        : { by_name: null, at: row.created_at.toISOString() };
    }
    const shown = decision && (row.status === "confirmed" || mine);
    const base = order ? await value(db, field, row.base[field]) : null;
    rows.push({
      field,
      base,
      now:
        order && !written ? await value(db, field, order.values[field]) : base,
      proposed: await value(db, field, row.proposed[field]),
      changed_since: changed,
      saved: shown ? await value(db, field, decision.values[field]) : null,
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
    },
    record:
      row.work_order_id && row.wo_code !== null
        ? {
            id: row.work_order_id,
            code: row.wo_code,
            title: row.wo_title ?? "",
            status: row.wo_status as WorkOrderStatus,
          }
        : null,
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
    seen: order ? versionsOf(fields, order.field_versions) : {},
    urgency: await urgencyOf(db, row),
  };
}

/** What the agent reads back of its own proposal. */
function ownOf(row: ProposalRow): AgentOwnProposal {
  const confirmed = row.status === "confirmed" ? row.decision : null;
  return {
    id: row.id,
    kind: row.kind,
    site_id: row.site_id,
    work_order_id: row.work_order_id,
    work_order_code: row.wo_code,
    state: stateOf(row),
    created_at: row.created_at.toISOString(),
    reason: row.reason,
    sources: row.sources,
    fields: fieldsOf(row).map((field) => ({
      field,
      proposed: row.proposed[field] ?? null,
      saved: confirmed ? (confirmed.values[field] ?? null) : null,
      outcome: confirmed ? (confirmed.outcomes[field] ?? null) : null,
    })),
    urgency:
      row.kind === "create"
        ? {
            suggested: urgencies.includes(row.proposed.urgency as Urgency)
              ? (row.proposed.urgency as Urgency)
              : null,
            picked: confirmed?.urgency ?? null,
          }
        : null,
    decided: row.status === "waiting" ? null : decidedOf(row),
    reject_reason: row.status === "rejected" ? row.decision_reason : null,
    closed_reason:
      row.status === "closed" && row.closed_as && row.wo_code
        ? closedLine(row.wo_code, row.closed_as)
        : null,
  };
}

/** A proposing call, split from the person's body at the route. */
export type ProposeCall = {
  reason: string;
  sources: AgentProposalSourceRef[];
} & (
  | { kind: "create"; siteId: string; input: WorkOrderInput }
  | {
      kind: "change";
      workOrderId: string;
      changes: WorkOrderChanges & PlanChanges;
    }
  | { kind: "priority"; workOrderId: string; change: PriorityChange }
);

export type ProposeResult =
  | { proposal: AgentOwnProposal; created: boolean }
  | { written: AgentWritten }
  | AgentProposeError
  | WorkOrderError;

export type UndoHold = { left_ms: number; held: boolean };

export interface AgentProposalsService {
  /** An agent's create, edit or priority call: never a change to the work order. */
  propose(caller: AgentCaller, call: ProposeCall): Promise<ProposeResult>;
  mine(
    agentId: string,
    before: string | null,
  ): Promise<AgentOwnProposals | { error: "role_refused" | "bad_request" }>;
  queue(
    personId: string,
    siteId: string,
  ): Promise<AgentProposalQueue | { error: "not_found" | "role_refused" }>;
  detail(
    personId: string,
    id: string,
  ): Promise<AgentProposalDetail | AgentProposalError>;
  onWorkOrder(
    personId: string,
    workOrderId: string,
  ): Promise<WorkOrderProposals | WorkOrderError>;
  confirm(
    personId: string,
    id: string,
    body: AgentProposalConfirm,
  ): Promise<AgentProposalDecision | AgentProposalError>;
  reject(
    personId: string,
    id: string,
    reason: string,
  ): Promise<AgentProposalDecision | AgentProposalError>;
  undo(
    personId: string,
    id: string,
  ): Promise<AgentProposalDecision | AgentProposalError>;
  holdUndo(
    personId: string,
    id: string,
    hold: boolean,
  ): Promise<UndoHold | AgentProposalError>;
  /** Writes each decision whose Undo has closed; the count written or sent back. */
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

/** Runs `fn` in a savepoint that always rolls back: a refusal, or what it returned. */
async function dryRun<T>(
  tx: ActorTx,
  fn: () => Promise<T>,
): Promise<T | WorkOrderError> {
  await tx.client.query("SAVEPOINT agent_proposal_try");
  try {
    return await fn();
  } catch (err) {
    const refused = refusal(err);
    if (refused) return refused;
    throw err;
  } finally {
    await tx.client.query("ROLLBACK TO SAVEPOINT agent_proposal_try");
  }
}

/** Runs `fn` in a savepoint kept when it succeeds and rolled back when it refuses. */
async function attempt<T extends object>(
  tx: ActorTx,
  fn: () => Promise<T | WorkOrderError | { error: "wrong_site" }>,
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
    if (!refusal(err)) throw err;
    await tx.client.query("ROLLBACK TO SAVEPOINT agent_proposal_write");
    return null;
  }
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

/**
 * The live grants among `actions`, locked so a grant removed meanwhile is
 * either seen removed or waits for this write.
 */
async function liveGrants(
  db: Db,
  agentId: string,
  siteId: string,
  actions: readonly Action[],
): Promise<GrantAction[]> {
  const res = await db.query<{ action: string }>(
    `SELECT action FROM agent_grant
     WHERE agent_id = $1 AND site_id = $2 AND action = ANY($3::text[])
       AND deleted_at IS NULL
     FOR SHARE`,
    [agentId, siteId, actions],
  );
  const live = res.rows.map((r) => r.action);
  return GRANT_ACTIONS.filter((a) => live.includes(a));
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

export function createAgentProposalsService({
  pool,
  now = Date.now,
}: {
  pool: Pool;
  /** The server's clock, for Undo. */
  now?: () => number;
}): AgentProposalsService {
  async function write<T>(
    actor: string,
    fn: (tx: ActorTx) => Promise<T>,
  ): Promise<T | AgentProposalError> {
    try {
      return await withActor(pool, actor, fn);
    } catch (err) {
      if (err instanceof Refused) return err.refusal;
      const refused = refusal(err);
      if (refused) return refused;
      throw err;
    }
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

  async function checkSources(
    db: Db,
    agentId: string,
    sources: readonly AgentProposalSourceRef[],
  ): Promise<AgentProposeError | null> {
    for (const ref of sources)
      if (!(await sourceFor(db, agentId, ref)))
        return {
          error: "source_refused",
          reason: agentProposeReason("source_refused"),
        };
    return null;
  }

  async function earlierCreate(
    caller: AgentCaller,
    id: string,
    call: {
      proposed: Record<string, unknown>;
      reason: string;
      sources: unknown;
    },
  ): Promise<ProposeResult | null> {
    const row = await readProposal(pool, id);
    if (!row) return null;
    if (
      row.agent_id !== caller.agentId ||
      row.kind !== "create" ||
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
    const problem = workOrderFieldsProblem({
      title: input.title,
      work_type: input.work_type,
      sub_type_id: input.sub_type_id,
      description: input.description,
      estimated_hours: input.estimated_hours,
    });
    if (problem) return { error: "invalid", ...problem };
    const id = input.id ?? randomUUID();
    let locationId = input.location_id;
    if (input.asset_id) {
      const asset = await pool.query<{ location_id: string }>(
        "SELECT location_id FROM asset WHERE id = $1 AND site_id = $2",
        [input.asset_id, siteId],
      );
      locationId = asset.rows[0]?.location_id ?? null;
      if (!locationId) return { error: "work_order_asset_missing" };
    }
    if (!locationId) return { error: "bad_request" };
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
    const sent = { proposed, reason: call.reason, sources: call.sources };
    const earlier = await earlierCreate(caller, id, sent);
    if (earlier) return earlier;
    const taken = await pool.query("SELECT 1 FROM work_order WHERE id = $1", [
      id,
    ]);
    if (taken.rowCount) return { error: "id_taken" };
    try {
      const made = await withActor(pool, caller.agentId, async (tx) => {
        const readOnly = await lockAgent(tx, caller.agentId);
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
            location_id: locationId,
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
        );
        if (source) return source;
        return insertProposal(tx, caller, held, {
          id,
          site_id: siteId,
          kind: "create",
          work_order_id: null,
          proposed,
          base: {},
          base_versions: {},
          reason: call.reason,
          sources: call.sources,
          action: "planWorkOrders",
        });
      });
      if ("error" in made) return made;
      return { proposal: ownOf(made), created: true };
    } catch (err) {
      if (
        err instanceof pg.DatabaseError &&
        err.constraint === "agent_proposal_pkey"
      )
        return (await earlierCreate(caller, id, sent)) ?? { error: "id_taken" };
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
      work_order_id: string | null;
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
      work_order_id: p.work_order_id,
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
      payload: p.work_order_id ? { work_order_id: p.work_order_id } : {},
    });
    return (await readProposal(tx.client, made.id)) as ProposalRow;
  }

  async function proposeOnOrder(
    caller: AgentCaller,
    call: Exclude<ProposeCall, { kind: "create" }>,
  ): Promise<ProposeResult> {
    const result = await write(caller.agentId, async (tx) => {
      const readOnly = await lockAgent(tx, caller.agentId);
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
      const order = (await readOrder(
        tx.client,
        call.workOrderId,
        SHARE_ORDER,
      )) as OrderRow;
      let proposed: Record<string, ProposalFieldValue>;
      if (call.kind === "priority") proposed = { priority: call.change.to };
      else {
        proposed = {};
        for (const [field, v] of Object.entries(call.changes)) {
          if (!isAgentProposalField(field)) continue;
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
      );
      if (source) return source;
      const held = await rolesAt(tx.client, caller.agentId, order.site_id);
      const actions = proposalActions(call.kind, fields);
      // Agent-written text always waits for a person (AI rules 4 and 5), and
      // a call that needs a grant it lacks is one whole proposal.
      const granted = fields.some((f) => agentTextFields.includes(f))
        ? []
        : await liveGrants(tx.client, caller.agentId, order.site_id, actions);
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
        work_order_id: order.id,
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
   * the rows it used on its audit entry (#553). A refusal now (the record
   * changed since the dry run) writes nothing.
   */
  async function writeUnderGrant(
    tx: ActorTx,
    agentId: string,
    call: Exclude<ProposeCall, { kind: "create" }>,
    granted: readonly GrantAction[],
  ): Promise<{ ok: true } | WorkOrderError> {
    await tx.client.query("SAVEPOINT agent_grant_write");
    await tx.client.query("SELECT set_config('hum.grant_actions', $1, true)", [
      granted.join(","),
    ]);
    const done =
      call.kind === "change"
        ? await applyWorkOrderUpdate(
            tx,
            agentId,
            call.workOrderId,
            call.changes,
            call.reason,
          )
        : await applyPriorityChange(tx, agentId, call.workOrderId, call.change);
    if ("error" in done) {
      await tx.client.query("ROLLBACK TO SAVEPOINT agent_grant_write");
      return done.error === "wrong_site" ? { error: "not_found" } : done;
    }
    await tx.client.query("SELECT set_config('hum.grant_actions', '', true)");
    await tx.client.query("RELEASE SAVEPOINT agent_grant_write");
    return { ok: true };
  }

  /** Locks a proposal a person is deciding, or refuses as its reader sees it. */
  async function lockFor(
    tx: ActorTx,
    personId: string,
    id: string,
  ): Promise<{ row: ProposalRow; access: Access }> {
    const row = await lockProposal(tx.client, id);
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
    });
  }

  async function decisionAnswer(
    db: Db,
    personId: string,
    id: string,
  ): Promise<AgentProposalDecision> {
    const proposal = await freshView(db, personId, id);
    return proposal.record && proposal.kind === "create"
      ? {
          proposal,
          work_order: { id: proposal.record.id, code: proposal.record.code },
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
      const stale = (seen[field] ?? 0) > (row.base_versions[field] ?? 0);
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
    values: Record<string, ProposalFieldValue>,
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

  async function backToWaiting(tx: ActorTx, id: string): Promise<void> {
    await tx.client.query(
      `SELECT set_config('hum.actor', $1, true), set_config('hum.actor_role', '', true),
              set_config('hum.actor_company_role', '', true)`,
      [AGENT_PROPOSALS_ACTOR],
    );
    await updateRecord(tx, "agent_proposal", id, {
      pending: null,
      decided_by: null,
      decided_at: null,
      decision: null,
      decision_reason: null,
      undo_until: null,
      undo_held_until: null,
    });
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
          payload: row.work_order_id
            ? { work_order_id: row.work_order_id }
            : {},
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
        ? await attempt(tx, () =>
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
    return done;
  }

  return {
    finalizeDue,

    propose(caller, call) {
      return call.kind === "create"
        ? proposeCreate(caller, call)
        : proposeOnOrder(caller, call);
    },

    async mine(agentId, before) {
      if (!(await isAgent(pool, agentId))) return { error: "role_refused" };
      await finalizeDue();
      const res = await pool.query<ProposalRow>(
        `${PROPOSAL_SQL}
         WHERE p.agent_id = $1
           AND ($2::uuid IS NULL OR (p.created_at, p.id) <
                (SELECT b.created_at, b.id FROM agent_proposal b WHERE b.id = $2 AND b.agent_id = $1))
         ORDER BY p.created_at DESC, p.id DESC LIMIT $3`,
        [agentId, before, PAGE + 1],
      );
      const rows = res.rows.slice(0, PAGE);
      return {
        proposals: rows.map(ownOf),
        next: res.rows.length > PAGE ? (rows.at(-1)?.id ?? null) : null,
      };
    },

    async queue(personId, siteId) {
      const person = await personRoles(pool, personId);
      const held = heldAt(person, siteId);
      const site = await pool.query(
        "SELECT 1 FROM site WHERE id = $1 AND deleted_at IS NULL",
        [siteId],
      );
      if (!site.rowCount || !mayDo(held, "readSiteRecords"))
        return { error: "not_found" };
      const may = (a: Action) => (mayDo(held, a) ? [siteId] : []);
      if (
        (await isAgent(pool, personId)) ||
        !mayDo(held, ["planWorkOrders", "editWorkOrders", "overridePriority"])
      )
        return { error: "role_refused" };
      await finalizeDue();
      const res = await pool.query<ProposalRow>(
        `${PROPOSAL_SQL}
         WHERE p.site_id = $1 AND p.status = 'waiting'
           AND p.pending IS NULL
           AND ${confirmableSql("$2::uuid[]", "$3::uuid[]", "$4::uuid[]")}
         ORDER BY p.created_at, p.id`,
        [
          siteId,
          may("planWorkOrders"),
          may("editWorkOrders"),
          may("overridePriority"),
        ],
      );
      const proposals = [];
      for (const row of res.rows) {
        if (
          row.work_order_id &&
          !(await canRead(pool, personId, "work_order", row.work_order_id))
        )
          continue;
        const place = row.kind === "create" ? await placeOf(pool, row) : null;
        proposals.push({
          id: row.id,
          kind: row.kind,
          record:
            row.work_order_id && row.wo_code
              ? {
                  id: row.work_order_id,
                  code: row.wo_code,
                  title: row.wo_title ?? "",
                }
              : null,
          place_name: place ? (place.asset?.name ?? place.location.name) : null,
          fields: fieldsOf(row),
          agent: { id: row.agent_id, name: row.agent_name },
          created_at: row.created_at.toISOString(),
        });
      }
      return { proposals };
    },

    async detail(personId, id) {
      await finalizeDue();
      const row = await readProposal(pool, id);
      const access = row ? await accessTo(pool, personId, row) : null;
      if (!row || !access) return { error: "not_found" };
      if (!mayReadProposal(row, access)) return { error: "role_refused" };
      const decided = await pool.query<ProposalRow>(
        `${PROPOSAL_SQL}
         WHERE p.agent_id = $1 AND p.id <> $2 AND p.status <> 'waiting'
         ORDER BY p.decided_at DESC, p.id DESC LIMIT 50`,
        [row.agent_id, row.id],
      );
      const earlier: AgentProposalEarlier[] = [];
      for (const e of decided.rows) {
        if (earlier.length === EARLIER) break;
        const read = await accessTo(pool, personId, e);
        if (!read || !mayReadProposal(e, read)) continue;
        earlier.push({
          id: e.id,
          record:
            e.work_order_id && e.wo_code
              ? { id: e.work_order_id, code: e.wo_code }
              : null,
          fields: fieldsOf(e),
          state: stateOf(e) as AgentProposalEarlier["state"],
          at: (e.decided_at ?? e.created_at).toISOString(),
        });
      }
      return { proposal: await viewOf(pool, personId, row, access), earlier };
    },

    async onWorkOrder(personId, workOrderId) {
      if (!(await canRead(pool, personId, "work_order", workOrderId)))
        return { error: "not_found" };
      await finalizeDue();
      const res = await pool.query<ProposalRow>(
        `${PROPOSAL_SQL} WHERE p.work_order_id = $1 AND p.status = 'waiting'
         ORDER BY p.created_at, p.id`,
        [workOrderId],
      );
      // A contractor guest reads the order but gets an empty list, as if none waited (Ife, 2026-12-13).
      const proposals: AgentProposalView[] = [];
      for (const row of res.rows) {
        const access = await accessTo(pool, personId, row);
        if (access) proposals.push(await viewOf(pool, personId, row, access));
      }
      return { proposals };
    },

    confirm(personId, id, body) {
      return write(personId, async (tx) => {
        const { row, access } = await lockFor(tx, personId, id);
        if (row.status !== "waiting" || row.pending) throw alreadyDecided(row);
        if (!access.mayDecide) throw new Refused({ error: "role_refused" });
        return row.kind === "create"
          ? confirmCreate(tx, personId, row, access, body)
          : confirmChange(tx, personId, row, access, body);
      });
    },

    reject(personId, id, reason) {
      return write(personId, async (tx) => {
        const { row, access } = await lockFor(tx, personId, id);
        if (row.status !== "waiting" || row.pending) throw alreadyDecided(row);
        if (!access.mayDecide) throw new Refused({ error: "role_refused" });
        await actAs(tx, access.held, actionsOf(row));
        await updateRecord(tx, "agent_proposal", row.id, {
          pending: "reject",
          decided_by: personId,
          decided_at: new Date(now()),
          decision_reason: reason,
          undo_until: new Date(now() + REVIEW_UNDO_GRACE_MS),
        });
        return decisionAnswer(tx.client, personId, row.id);
      });
    },

    undo(personId, id) {
      return write(personId, async (tx) => {
        const { row } = await lockFor(tx, personId, id);
        if (
          row.status !== "waiting" ||
          !row.pending ||
          row.decided_by !== personId
        )
          throw new Refused(
            row.status !== "waiting"
              ? { error: "undo_too_late" }
              : { error: "undo_unavailable" },
          );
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
