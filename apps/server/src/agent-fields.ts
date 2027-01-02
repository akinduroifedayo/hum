import { recordText } from "@hum/i18n/session";
import {
  type Action,
  type AgentProposalField,
  type AgentProposalKind,
  assetProposalFields,
  type CommentMention,
  locationProposalFields,
  type ProposalFieldValue,
  type ProposalOutcome,
  proposalTarget,
  type RequestAgentDecision,
  type RequestAgentWaiting,
  type RequestRaisedBy,
  type TitleBy,
  titleFromRequest,
  type WordsBy,
  type WorkOrder,
  type WorkOrderAgentField,
  type WorkOrderGrantField,
  type WorkOrderStatus,
  workOrderProposalFields,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import type { StatusMove } from "./agent-status.ts";

type Db = Pick<Pool | PoolClient, "query">;

/**
 * A row stores creation details, mentions and move metadata beside its fields.
 * Reading by AgentProposalField never returns a comment's mentions.
 */
export type StoredValues = {
  [key in AgentProposalField | "asset_id" | "urgency"]?: ProposalFieldValue;
} & {
  exact_move?: WorkOrderStatus;
  mentions?: CommentMention[];
  action?: Action;
  move?: StatusMove["kind"];
  from?: WorkOrderStatus;
  hold_id?: string;
};

const NAMED: Partial<Record<AgentProposalField, string>> = {
  sub_type_id: "work_sub_type",
  scheduled_shift_id: "site_shift",
  crew_id: "site_crew",
  lead_id: "person",
  assignee_ids: "person",
  asset_type_id: "asset_type",
  location_id: "location",
  merge_into: "work_order",
  meter_id: "meter",
};

// i18n-ignore: SQL
const NAME_SQL: Record<string, string> = {
  // A starter location's name is read in the reader's language below.
  location: "name, name_message_key AS key",
  // A work order reads as its code, as everywhere a person picks one.
  work_order: "code AS name, NULL AS key",
};

/** The table a field's id points at: a parent is an asset's or a location's own kind (#575). */
function namedTable(
  field: AgentProposalField,
  kind: AgentProposalKind,
): string | undefined {
  if (field === "parent_id")
    return proposalTarget(kind) === "location" ? "location" : "asset";
  return NAMED[field];
}

/** The names of the records a proposal's value points at, in its order. */
export async function proposalNames(
  db: Db,
  field: AgentProposalField,
  value: ProposalFieldValue,
  kind: AgentProposalKind = "change",
): Promise<string[]> {
  const table = namedTable(field, kind);
  if (!table || value === null) return [];
  const ids = Array.isArray(value) ? value : [String(value)];
  if (ids.length === 0) return [];
  const res = await db.query<{ id: string; name: string; key: string | null }>(
    // i18n-ignore: SQL
    `SELECT id::text, ${NAME_SQL[table] ?? "name, NULL AS key"} FROM ${table}
     WHERE id::text = ANY($1::text[])`,
    [ids],
  );
  const names = new Map(res.rows.map((r) => [r.id, recordText(r.key, r.name)]));
  return ids.map((id) => names.get(id) ?? "");
}

/** The records that carry marks, with the proposal link that names each (#575). */
export type MarkTarget = "work_order" | "asset" | "location";

// i18n-ignore: SQL names
const MARKED: Record<
  MarkTarget,
  { table: string; link: string; fields: readonly AgentProposalField[] }
> = {
  work_order: {
    table: "work_order",
    link: "work_order_id",
    fields: workOrderProposalFields,
  },
  asset: { table: "asset", link: "asset_id", fields: assetProposalFields },
  location: {
    table: "location",
    link: "location_id",
    fields: locationProposalFields,
  },
};

function marksOf<T>(
  ids: readonly string[],
  rows: Array<{ record_id: string; mark: T }>,
): Map<string, T[]> {
  const out = new Map<string, T[]>(ids.map((id) => [id, []]));
  for (const r of rows) out.get(r.record_id)?.push(r.mark);
  return out;
}

/**
 * The fields of a record still holding a value a person confirmed from an
 * agent's proposal (#572, #575): the field's version now is the one the
 * confirm saved, so a later change by anyone ends it. Newest confirm first.
 */
export async function agentFieldsOf(
  db: Db,
  id: string,
  target: MarkTarget = "work_order",
): Promise<WorkOrderAgentField[]> {
  return (await agentFieldsFor(db, target, [id])).get(id) ?? [];
}

/** `agentFieldsOf` for many records of one kind, such as a site's locations. */
export async function agentFieldsFor(
  db: Db,
  target: MarkTarget,
  ids: readonly string[],
): Promise<Map<string, WorkOrderAgentField[]>> {
  if (ids.length === 0) return new Map();
  const { table, link, fields: known } = MARKED[target];
  const res = await db.query<{
    id: string;
    record_id: string;
    kind: AgentProposalKind;
    agent_name: string;
    by_name: string | null;
    proposed: StoredValues;
    outcomes: Record<string, ProposalOutcome> | null;
    saved_versions: Record<string, number>;
    field_versions: Record<string, number>;
  }>(
    `SELECT p.id, p.${link}::text AS record_id, p.kind, a.name AS agent_name,
            d.name AS by_name, p.proposed, p.decision -> 'outcomes' AS outcomes,
            p.saved_versions, r.field_versions
     FROM agent_proposal p
     JOIN ${table} r ON r.id = p.${link}
     JOIN person a ON a.id = p.agent_id
     LEFT JOIN person d ON d.id = p.decided_by
     WHERE p.${link} = ANY($1::uuid[]) AND p.status = 'confirmed' AND p.saved_versions IS NOT NULL
     ORDER BY p.decided_at DESC, p.id`,
    [ids],
  );
  const rows: Array<{ record_id: string; mark: WorkOrderAgentField }> = [];
  for (const p of res.rows) {
    const fields = known.filter((f) => f in p.saved_versions);
    for (const field of fields) {
      if (
        rows.some((r) => r.record_id === p.record_id && r.mark.field === field)
      )
        continue;
      if ((p.field_versions[field] ?? 0) !== p.saved_versions[field]) continue;
      const value = p.proposed[field] ?? null;
      rows.push({
        record_id: p.record_id,
        mark: {
          field,
          proposal_id: p.id,
          agent_name: p.agent_name,
          by_name: p.by_name,
          edited: (p.outcomes?.[field] ?? "unchanged") !== "unchanged",
          proposed: {
            value,
            names: await proposalNames(db, field, value, p.kind),
          },
        },
      });
    }
  }
  return marksOf(ids, rows);
}

/**
 * The values a granted create writes (#575), a default state included: the
 * agent made the record in that state. The code is Hum's own.
 */
const CREATED: Record<MarkTarget, string[]> = {
  // A work order's create is never written under a grant.
  work_order: [],
  asset: assetProposalFields.filter((f) => f !== "code"),
  location: locationProposalFields.filter((f) => f !== "code"),
};

/**
 * The fields of a record still holding a value an outside agent wrote
 * under a grant (#573, #575). The entry that set each field's version now
 * is the owner of the fact: a granted one marks the field, and a later
 * change by anyone, a person's offline value included, sets a new version
 * and ends it. A field with no version yet holds its insert's value, so a
 * granted create marks each value it wrote, until anyone changes that field.
 */
export async function agentGrantFieldsOf(
  db: Db,
  id: string,
  target: MarkTarget = "work_order",
): Promise<WorkOrderGrantField[]> {
  return (await agentGrantFieldsFor(db, target, [id])).get(id) ?? [];
}

/** `agentGrantFieldsOf` for many records of one kind. */
export async function agentGrantFieldsFor(
  db: Db,
  target: MarkTarget,
  ids: readonly string[],
): Promise<Map<string, WorkOrderGrantField[]>> {
  if (ids.length === 0) return new Map();
  const { table, fields: known } = MARKED[target];
  const res = await db.query<{
    record_id: string;
    field: string;
    agent_id: string;
    agent_name: string;
    at: Date;
  }>(
    `SELECT r.id::text AS record_id, e.field, a.id::text AS agent_id,
            a.name AS agent_name, e.created_at AS at
     FROM ${table} r
     CROSS JOIN LATERAL (
       -- A changed field: the entry that set its version now.
       SELECT k.key AS field, w.created_by, w.created_at, w.grant_actions
       FROM jsonb_each(r.field_versions) k
       JOIN LATERAL (
         SELECT x.created_by, x.created_at, x.grant_actions FROM audit_entry x
         WHERE x.table_name = '${table}' AND x.record_id = r.id
           AND x.after_value -> 'field_versions' -> k.key = k.value
           AND (x.before_value -> 'field_versions' -> k.key) IS DISTINCT FROM k.value
         ORDER BY x.id LIMIT 1) w ON true
       UNION ALL
       -- A field unchanged since a granted insert that gave it a value.
       SELECT v.key, x.created_by, x.created_at, x.grant_actions
       FROM audit_entry x CROSS JOIN LATERAL jsonb_each(x.after_value) v
       WHERE x.table_name = '${table}' AND x.record_id = r.id
         AND x.action = 'create' AND x.grant_actions IS NOT NULL
         AND v.key = ANY($2::text[]) AND NOT r.field_versions ? v.key
         AND v.value NOT IN ('null', '{}', '[]')) e
     JOIN person a ON a.id::text = e.created_by
     WHERE r.id = ANY($1::uuid[]) AND e.grant_actions IS NOT NULL`,
    [ids, CREATED[target]],
  );
  const rows = known.flatMap((field) =>
    res.rows
      .filter((r) => r.field === field)
      .map((r) => ({
        record_id: r.record_id,
        mark: {
          field,
          agent_id: r.agent_id,
          agent_name: r.agent_name,
          at: r.at.toISOString(),
        },
      })),
  );
  return marksOf(ids, rows);
}

/**
 * The staff mark on each request an outside agent decided (#575): through
 * a proposal a person confirmed, or a merge or reject under a grant, where
 * the request names the agent itself. Never read for a Requester.
 */
export async function agentDecisionsOf(
  db: Db,
  requestIds: readonly string[],
): Promise<Map<string, RequestAgentDecision>> {
  if (requestIds.length === 0) return new Map();
  const res = await db.query<{
    request_id: string;
    agent_id: string;
    agent_name: string;
    proposal_id: string | null;
    confirmed_by_name: string | null;
  }>(
    `SELECT r.id::text AS request_id, a.id::text AS agent_id, a.name AS agent_name,
            p.id::text AS proposal_id, d.name AS confirmed_by_name
     FROM request r
     LEFT JOIN agent_proposal p ON p.request_id = r.id AND p.status = 'confirmed'
       AND p.kind = 'triage'
     LEFT JOIN agent g ON g.id::text = r.decided_by
     JOIN person a ON a.id = coalesce(p.agent_id, g.id)
     LEFT JOIN person d ON d.id = p.decided_by
     WHERE r.id = ANY($1::uuid[])`,
    [requestIds],
  );
  return new Map(res.rows.map(({ request_id, ...mark }) => [request_id, mark]));
}

// i18n-ignore: SQL
const RAISED_SQL = `a.id::text AS agent_id, a.name AS agent_name, g.kind,
  d.name AS confirmed_by_name,
  coalesce(p.decision -> 'outcomes' ->> 'description' <> 'unchanged', false) AS edited`;

// i18n-ignore: SQL
const raisedJoinsSql = (request: "r" | "x") => `
  JOIN agent g ON g.id::text = ${request}.created_by
  JOIN person a ON a.id = g.id
  LEFT JOIN agent_proposal p ON p.request_id = ${request}.id AND p.kind = 'request_create'
  LEFT JOIN person d ON d.id = p.decided_by`;

/** What a pulled request row `x` adds when a program raised it (#1475): `raised_by`, or nothing. */
export const PULLED_RAISED_BY_SQL = `
  || coalesce((SELECT jsonb_build_object('raised_by', to_jsonb(raised))
     FROM (SELECT ${RAISED_SQL}
           FROM (SELECT 1) one ${raisedJoinsSql("x")}) raised), '{}'::jsonb)`;

/**
 * The agent or integration that raised each request (#1475), and who
 * confirmed it; no person when it was sent under a grant. Staff only, as
 * `agentDecisionsOf`; never read for a Requester.
 */
export async function raisedByOf(
  db: Db,
  requestIds: readonly string[],
): Promise<Map<string, RequestRaisedBy>> {
  if (requestIds.length === 0) return new Map();
  const res = await db.query<RequestRaisedBy & { request_id: string }>(
    `SELECT r.id::text AS request_id, ${RAISED_SQL}
     FROM request r ${raisedJoinsSql("r")}
     WHERE r.id = ANY($1::uuid[])`,
    [requestIds],
  );
  return new Map(res.rows.map(({ request_id, ...mark }) => [request_id, mark]));
}

/** The program whose words each request is, by the request's id; no person's name. */
export async function requestWordsOf(
  db: Db,
  requestIds: readonly string[],
): Promise<Map<string, WordsBy>> {
  const raised = await raisedByOf(db, requestIds);
  return new Map(
    [...raised].map(([id, { agent_name, kind }]) => [id, { agent_name, kind }]),
  );
}

/** Whose words a work order's title and its description are, by its id and that text. */
export interface OrderWords {
  title(orderId: string, title: string): WordsBy | undefined;
  description(orderId: string, description: string): WordsBy | undefined;
}

/**
 * Judges titles and descriptions of these work orders (#1475). One is a
 * program's while it still reads as Hum filled it in from the program's
 * request, whoever typed it; a merged order's own words never are. Give it
 * the words as they are shown, so an earlier title is judged as it was.
 */
export async function wordsOfOrders(
  db: Db,
  orderIds: readonly string[],
): Promise<OrderWords> {
  const res = orderIds.length
    ? await db.query<WordsBy & { work_order_id: string; description: string }>(
        `SELECT r.work_order_id::text, r.description, a.name AS agent_name, g.kind
         FROM request r
         JOIN agent g ON g.id::text = r.created_by
         JOIN person a ON a.id = g.id
         WHERE r.work_order_id = ANY($1::uuid[]) AND r.state = 'approved'
           AND r.deleted_at IS NULL`,
        [[...new Set(orderIds)]],
      )
    : { rows: [] };
  const raised = new Map(
    res.rows.map(({ work_order_id, description, agent_name, kind }) => [
      work_order_id,
      {
        title: titleFromRequest(description),
        description,
        by: { agent_name, kind },
      },
    ]),
  );
  const judge = (text: "title" | "description") => (id: string, now: string) =>
    raised.get(id)?.[text] === now ? raised.get(id)?.by : undefined;
  return { title: judge("title"), description: judge("description") };
}

/** The rows, each with the program its title still quotes; any other row is unchanged. */
export async function withTitleBy<T extends { title: string | null }>(
  db: Db,
  rows: readonly T[],
  orderId: (row: T) => string | null,
): Promise<(T & TitleBy)[]> {
  const words = await wordsOfOrders(
    db,
    rows.flatMap((row) => orderId(row) ?? []),
  );
  return rows.map((row) => {
    const id = orderId(row);
    const by = id && row.title !== null && words.title(id, row.title);
    return by ? { ...row, title_by: by } : row;
  });
}

/**
 * The orders, each with the program whose request it was approved from while
 * its description is still that request's words, and the program its title
 * still quotes: each is judged on its own (#1475).
 */
export async function withRaisedBy<
  T extends Pick<WorkOrder, "id" | "title" | "request_raised_by">,
>(db: Db, orders: readonly T[]): Promise<T[]> {
  if (orders.length === 0) return [];
  const res = await db.query<
    RequestRaisedBy & { work_order_id: string; raised_at: Date }
  >(
    `SELECT w.id::text AS work_order_id, r.created_at AS raised_at, ${RAISED_SQL}
     FROM work_order w
     JOIN request r ON r.work_order_id = w.id AND r.state = 'approved'
       AND r.deleted_at IS NULL AND r.description = w.description
     ${raisedJoinsSql("r")}
     WHERE w.id = ANY($1::uuid[])`,
    [orders.map((order) => order.id)],
  );
  const raised = new Map(
    res.rows.map(({ work_order_id, raised_at, ...mark }) => [
      work_order_id,
      { ...mark, raised_at: raised_at.toISOString() },
    ]),
  );
  return (await withTitleBy(db, orders, ({ id }) => id)).map((order) => {
    const by = raised.get(order.id);
    return by ? { ...order, request_raised_by: by } : order;
  });
}

/**
 * What a contractor guest is told of a program's words on their work order:
 * the program, never who confirmed them, as a guest sees no other person.
 */
export const raisedForGuest = <T extends Pick<WorkOrder, "request_raised_by">>(
  order: T,
): T =>
  order.request_raised_by
    ? {
        ...order,
        request_raised_by: {
          ...order.request_raised_by,
          confirmed_by_name: null,
          edited: false,
        },
      }
    : order;

/**
 * On each Sent request, the oldest outside agent's triage proposal still
 * waiting for a person, not one inside its Undo (#575). Staff only, as
 * `agentDecisionsOf`; never read for a Requester.
 */
export async function agentWaitingOf(
  db: Db,
  requestIds: readonly string[],
): Promise<Map<string, RequestAgentWaiting>> {
  if (requestIds.length === 0) return new Map();
  const res = await db.query<RequestAgentWaiting & { request_id: string }>(
    `SELECT DISTINCT ON (p.request_id) p.request_id::text AS request_id,
            p.id::text AS proposal_id, a.id::text AS agent_id, a.name AS agent_name,
            p.proposed ->> 'decision' AS decision
     FROM agent_proposal p JOIN request r ON r.id = p.request_id
     JOIN person a ON a.id = p.agent_id
     WHERE p.request_id = ANY($1::uuid[]) AND p.kind = 'triage'
       AND p.status = 'waiting' AND p.pending IS NULL AND r.state = 'sent'
     ORDER BY p.request_id, p.created_at, p.id`,
    [requestIds],
  );
  return new Map(res.rows.map(({ request_id, ...mark }) => [request_id, mark]));
}
