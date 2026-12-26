import { isRole, isWorkOrderStatus, workOrderStatuses } from "@hum/session";
import { SYNC_REGISTRY } from "@hum/sync";
import type { Pool } from "pg";
import { commentRecord, readThread } from "./comments.ts";
import { createDocumentsService } from "./documents.ts";
import type { ReadEvent } from "./event-readers.ts";
import type { EventChange, Json } from "./events.ts";
import { keyAnswer, keyWorkOrderStatuses } from "./key-status.ts";
import { createOpeningBalancesService } from "./opening-balances.ts";
import { createPartsService } from "./parts.ts";
import { createPurchasingService, signedInPurchasing } from "./purchasing.ts";
import { adapterFor, type PullSql } from "./sync/index.ts";
import { createVendorsService } from "./vendors.ts";

/** Which of an event's changes a webhook's account may be told, and which of their columns. */

export type JsonObject = { readonly [key: string]: Json };

export function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export const objects = (value: Json | undefined): JsonObject[] =>
  Array.isArray(value) ? value.filter(isObject) : [];
export const inside = (
  value: Json | undefined,
  field: string,
): Json | undefined => (isObject(value) ? value[field] : undefined);

/** The rows an answer shows, by table. */
export type Rows = Readonly<Record<string, readonly (Json | undefined)[]>>;

export interface WebhookFieldChange {
  /**
   * Null when there was nothing before. Absent when there was something the
   * account may not read, such as a comment's older words.
   */
  before?: Json;
  after: Json;
}

export interface WebhookChange {
  record: { type: string; id: string };
  fields: Record<string, WebhookFieldChange>;
}

export const purchasingOf = (pool: Pool) =>
  createPurchasingService({ pool, policy: signedInPurchasing });

/** Whose changes these are, with the account's roles as they are now. */
export interface ChangeReader {
  pool: Pool;
  account: string;
  site: string;
  /** Reads the site's records; else the account is a Requester there. */
  staff: boolean;
  /** A guest now, or when the delivery began: they read a job, but not its approval. */
  guest: boolean;
  event: ReadEvent;
  /** What the event's own record, as the account was just answered it, shows. */
  answer: Rows;
}

/**
 * The rule that lets an account see a changed row. Each asks one that Hum
 * already has, with the account's roles now:
 *
 * - `answer`: the read of the event's own record shows the row.
 * - `thread`: the read of the record's comments shows it.
 * - `agent`: the row is about the event's own agent, whose read is for Admins
 *   of a site where it works.
 * - `sync`: the sync pull sends a reader of the site the row.
 * - `list`: the row's own list, which the API answers for the record it
 *   belongs to, shows it.
 * - `purchase`: the account can read the purchase the row belongs to, or each
 *   request in it when an order combines several.
 * - `approval`: the event is one of a work order's approval, and the account
 *   reads the site, isn't a guest and has just been answered that work order.
 */
type Rule =
  | "answer"
  | "thread"
  | "agent"
  | "sync"
  | "list"
  | "purchase"
  | "approval";

interface Policy {
  rule: Rule;
  /** The columns that may go, or `shown`: those the read answers for the row. */
  columns: "shown" | readonly string[];
}

const shown = { rule: "answer", columns: "shown" } as const;

/**
 * Every table whose changes a webhook may send. A table or a column that isn't
 * here stays out, so a new one waits until someone places it.
 */
export const CHANGE_POLICIES = {
  work_order: shown,
  work_order_hold: shown,
  asset: shown,
  location: shown,
  pm: shown,
  pm_cycle_outcome: shown,
  meter_reading: shown,
  meter_decision: shown,
  request: shown,
  document: shown,
  document_note: shown,
  equipment_flag: shown,
  part: shown,
  part_transfer_site: shown,
  vendor: shown,
  home_default: shown,
  sync_conflict: shown,
  person: shown,
  agent: shown,
  agent_grant: shown,
  comment: { rule: "thread", columns: "shown" },
  comment_version: { rule: "thread", columns: "shown" },
  part_stock_alert: { rule: "answer", columns: ["target_id", "resolved_at"] },
  // What the trail shows of it in words is the record's `detail`. The values
  // proposed, their sources and the key it came with stay out. So does
  // `returned_as`, a code for those who decide it, and `confirm_reached_at`,
  // which only times an edit's confirm against the comment's 15 minutes.
  agent_proposal: {
    rule: "answer",
    columns: [
      "agent_id",
      "kind",
      "status",
      "work_order_id",
      "asset_id",
      "location_id",
      "request_id",
      "meter_id",
      "comment_id",
      "reason",
      "decision_reason",
      "closed_as",
      "decided_at",
    ],
  },
  // #1488. What the rule matched, the work it was decided on and whether it was
  // their own request stay out: they show costs, and who sent a request.
  work_order_approval: {
    rule: "approval",
    columns: [
      "work_order_id",
      "rule_id",
      "rule_name",
      "state",
      "end_cause",
      "approver_person_id",
      "approver_role",
      "backup_person_id",
    ],
  },
  work_order_approval_decision: {
    rule: "approval",
    columns: [
      "approval_id",
      "work_order_id",
      "decision",
      "reason",
      "estimated_cost",
    ],
  },
  site_member: { rule: "agent", columns: ["person_id", "roles", "deleted_at"] },
  // Never its hash or its last four.
  agent_key: { rule: "agent", columns: ["agent_id", "revoked_at"] },
  work_order_part_reservation: {
    rule: "sync",
    columns: [
      "work_order_id",
      "part_bin_id",
      "moved_from_id",
      "queue_position",
      "requested",
      "picked",
      "reserved",
      "shortage",
      "issued",
      "issued_from_picks",
      "deleted_at",
    ],
  },
  work_order_part_pick: {
    rule: "sync",
    columns: [
      "work_order_id",
      "reservation_id",
      "part_bin_id",
      "quantity",
      "staging_spot",
    ],
  },
  // A part's costs are for everyone who reads the site (Labour and other cost
  // rule 7). What a receipt cost shows only to those who read purchases, so it
  // and the variance worked out from it stay out.
  part_movement: {
    rule: "sync",
    columns: [
      "part_id",
      "part_bin_id",
      "issue_id",
      "work_order_id",
      "checkpoint_id",
      "asset_id",
      "location_id",
      "cost_centre",
      "reason",
      "quantity",
      "unit_cost",
      "amount",
      "currency",
      "no_cost",
      "serial_number",
      "made_at",
      "pending",
      "recharged_asset_id",
      "recharged_location_id",
      "recharged_cost_centre",
    ],
  },
  part_bin: {
    rule: "sync",
    columns: [
      "storeroom_id",
      "bin_id",
      "part_id",
      "on_hand",
      "reserved",
      "on_order",
      "needs_count",
      "last_completed_count_at",
      "deleted_at",
    ],
  },
  serial_spare_action: {
    rule: "sync",
    columns: ["cycle_id", "kind", "outcome"],
  },
  media: {
    rule: "sync",
    columns: [
      "work_order_id",
      "request_id",
      "comment_id",
      "kind",
      "mime_type",
      "byte_size",
      "duration_ms",
      "verified_at",
      "deleted_at",
    ],
  },
  part_vendor: {
    rule: "list",
    columns: [
      "part_id",
      "vendor_id",
      "vendor_part_number",
      "is_preferred",
      "pack_size",
      "pack_unit",
      "whole_pack_only",
      "last_price",
      "lead_time_days",
      "deleted_at",
    ],
  },
  part_opening_balance: {
    rule: "list",
    columns: [
      "storeroom_id",
      "bin_id",
      "part_id",
      "batch_id",
      "source_ref",
      "quantity",
      "unit_cost",
      "total_value",
      "currency",
      "note",
      "deleted_at",
    ],
  },
  asset_part: {
    rule: "list",
    columns: ["asset_id", "part_id", "notes", "deleted_at"],
  },
  asset_type_part: {
    rule: "list",
    columns: ["asset_type_id", "part_id", "notes", "deleted_at"],
  },
  document_version: {
    rule: "list",
    columns: [
      "document_id",
      "number",
      "file_name",
      "mime_type",
      "byte_size",
      "verified_at",
    ],
  },
  purchase_request: {
    rule: "purchase",
    columns: [
      "code",
      "line_kind",
      "part_id",
      "part_bin_id",
      "destination_work_order_id",
      "terms_id",
      "requested_units",
      "status",
    ],
  },
  purchase_order: {
    rule: "purchase",
    columns: ["code", "request_id", "part_id", "terms_id", "status"],
  },
  purchase_allocated_order: {
    rule: "purchase",
    columns: ["code", "vendor_id", "status", "decided_by", "decision_reason"],
  },
  purchase_order_allocation: {
    rule: "purchase",
    columns: [
      "order_id",
      "request_id",
      "part_id",
      "vendor_id",
      "terms_id",
      "assigned_units",
    ],
  },
  purchase_terms: {
    rule: "purchase",
    columns: [
      "part_id",
      "part_vendor_id",
      "vendor_id",
      "currency",
      "pack_size",
      "whole_pack_only",
      "pack_price",
      "lead_time_days",
      "stock_units",
      "total_minor",
      "expected_date",
    ],
  },
  purchase_receipt: {
    rule: "purchase",
    columns: [
      "order_id",
      "allocation_id",
      "request_id",
      "packs",
      "loose_units",
      "damaged_units",
      "delivered_units",
      "accepted_units",
      "excess_units",
      "remaining_units",
      "receipt_value",
      "held_source_receipt_id",
    ],
  },
  purchase_service_date: {
    rule: "purchase",
    columns: ["request_id", "order_id", "allocation_id", "vendor_date"],
  },
  purchase_balance_closure: {
    rule: "purchase",
    columns: ["order_id", "allocation_id", "request_id", "units", "reason"],
  },
  purchase_held_amendment: {
    rule: "purchase",
    columns: [
      "receipt_id",
      "units",
      "order_total_minor",
      "request_total_minor",
      "status",
      "decided_by",
      "decided_at",
      "decision_reason",
    ],
  },
} as const satisfies Readonly<Record<string, Policy>>;

type ChangedTable = keyof typeof CHANGE_POLICIES;
type TableBy<R extends Rule> = {
  [T in ChangedTable]: (typeof CHANGE_POLICIES)[T]["rule"] extends R
    ? T
    : never;
}[ChangedTable];

const isPlaced = (table: string): table is ChangedTable =>
  Object.hasOwn(CHANGE_POLICIES, table);

/**
 * The pull's placeholders. Of what they stand for, no table under the `sync`
 * rule reads more than `purchaseOrders`; the rest say what the least able
 * reader is given.
 */
const PULL_SQL: PullSql = {
  person: "$5",
  seesAll: "false",
  seesDetails: "false",
  handles: "false",
  photos: "0",
  commentHistory: "false",
  purchaseOrders: "$3",
  conflictView: () => "NULL",
  reviewPurchaseVisible: "false",
};

/**
 * The rows the sync pull sends the account, by the pull's own filter. Pull
 * itself first makes decisions past their Undo final, so it can't be called
 * here. It sends a removed row by the same filter, so one removed since is
 * found here too.
 */
async function syncedRows(
  { pool, account, site, staff }: ChangeReader,
  table: TableBy<"sync">,
  ids: readonly string[],
): Promise<readonly string[]> {
  const { pull } = adapterFor(table);
  const more = staff ? (pull.where?.(PULL_SQL) ?? "") : pull.requester?.where;
  if (more === undefined || pull.raisedBy) return [];
  const orders = staff
    ? await purchasingOf(pool).readableCommentOrders(pool, account, site)
    : [];
  // i18n-ignore: SQL
  const filter = staff ? more : `AND ${more}`;
  // The pull's numbers: $1 is the site and $5 the person.
  const { rows } = await pool.query<{ id: string }>(
    `SELECT x.id::text FROM ${table} x
     WHERE x.site_id = $1::uuid AND x.id = ANY ($2::uuid[])
       AND $3::uuid[] IS NOT NULL AND $4::text IS NULL AND $5::text IS NOT NULL
       ${filter}`,
    [site, ids, orders, null, account],
  );
  return rows.map(({ id }) => id);
}

interface RowList {
  /** The column that names the record the list is of. */
  of: string;
  /** The rows the account is answered for that record; null when it can't read it. */
  read(reader: ChangeReader, id: string): Promise<readonly unknown[] | null>;
  /**
   * The list judges the record and the account's role, and no row on its own,
   * so whoever may read it could see a row since removed.
   */
  oneRuleForAll: boolean;
}

const ROW_LISTS: Readonly<Record<TableBy<"list">, RowList>> = {
  part_vendor: {
    of: "part_id",
    async read({ pool, account, site }, id) {
      const found = await createVendorsService({ pool }).listPartVendors(
        account,
        site,
        id,
      );
      return "error" in found ? null : found.vendors.map((v) => v.id);
    },
    oneRuleForAll: true,
  },
  part_opening_balance: {
    of: "part_id",
    async read({ pool, account, site }, id) {
      const found = await createOpeningBalancesService({ pool }).list(
        account,
        site,
        { partId: id },
      );
      return "error" in found ? null : found.entries.map((entry) => entry.id);
    },
    oneRuleForAll: true,
  },
  asset_part: {
    of: "asset_id",
    async read({ pool, account, site }, id) {
      const found = await createPartsService({ pool }).listAssetParts(
        account,
        site,
        id,
      );
      return "error" in found ? null : found.parts.map((p) => p.asset_part_id);
    },
    oneRuleForAll: true,
  },
  asset_type_part: {
    of: "asset_type_id",
    async read({ pool, account, site }, id) {
      const found = await createPartsService({ pool }).listAssetTypeParts(
        account,
        site,
        id,
      );
      return "error" in found
        ? null
        : found.parts.map((p) => p.asset_type_part_id);
    },
    oneRuleForAll: true,
  },
  // A safety procedure's version waiting for approval shows only to those who
  // manage it, so each version is judged on its own.
  document_version: {
    of: "document_id",
    async read({ pool, account }, id) {
      const found = await createDocumentsService({ pool }).detail(account, id);
      return "error" in found ? null : found.versions.map((v) => v.id);
    },
    oneRuleForAll: false,
  },
};

async function listedRows(
  reader: ChangeReader,
  table: TableBy<"list">,
  ids: readonly string[],
): Promise<readonly string[]> {
  const list = ROW_LISTS[table];
  const { rows } = await reader.pool.query<{
    id: string;
    record: string;
    removed: boolean;
  }>(
    `SELECT id::text, ${list.of}::text AS record, deleted_at IS NOT NULL AS removed
     FROM ${table} WHERE id = ANY ($1::uuid[])`,
    [ids],
  );
  const kept: string[] = [];
  for (const record of new Set(rows.map((row) => row.record))) {
    const listed = await list.read(reader, record);
    if (!listed) continue;
    for (const { id, removed } of rows.filter((row) => row.record === record))
      if (listed.includes(id) || (removed && list.oneRuleForAll)) kept.push(id);
  }
  return kept;
}

/**
 * The request or combined order each purchase row belongs to. A row on one
 * line of a combined order belongs to that order.
 */
const PURCHASES: Readonly<Record<TableBy<"purchase">, string>> = {
  purchase_request: "SELECT x.id, x.id AS request FROM purchase_request x",
  purchase_order: "SELECT x.id, x.request_id AS request FROM purchase_order x",
  purchase_allocated_order:
    "SELECT x.id, x.id AS combined FROM purchase_allocated_order x",
  purchase_order_allocation:
    "SELECT x.id, x.order_id AS combined FROM purchase_order_allocation x",
  // Terms name no purchase. Each request and order names its own, and its
  // history those it had before.
  purchase_terms: `SELECT x.id, o.request, o.combined FROM purchase_terms x JOIN (
      SELECT terms_id, id AS request, NULL::uuid AS combined FROM purchase_request WHERE site_id = $1
      UNION SELECT terms_id, request_id, NULL FROM purchase_order WHERE site_id = $1
      UNION SELECT terms_id, request_id, NULL FROM purchase_history WHERE site_id = $1
      UNION SELECT terms_id, NULL, order_id FROM purchase_order_allocation WHERE site_id = $1
    ) o ON o.terms_id = x.id`,
  purchase_receipt: lineOf("purchase_receipt"),
  purchase_service_date: lineOf("purchase_service_date"),
  purchase_balance_closure: lineOf("purchase_balance_closure"),
  purchase_held_amendment: `SELECT x.id, r.request_id AS request, a.order_id AS combined
    FROM purchase_held_amendment x
    JOIN purchase_receipt r ON r.id = x.receipt_id
    LEFT JOIN purchase_order_allocation a ON a.id = r.allocation_id`,
};
function lineOf(table: string) {
  return `SELECT x.id, x.request_id AS request, a.order_id AS combined
    FROM ${table} x LEFT JOIN purchase_order_allocation a ON a.id = x.allocation_id`;
}

interface Purchase {
  id: string;
  request?: string | null;
  combined?: string | null;
}

/** Purchase rows the account can read the purchase of, each purchase read once. */
function purchaseReader({ pool, account, site, event }: ChangeReader) {
  const purchasing = purchasingOf(pool);
  const read = new Map<string, Promise<boolean>>();
  const mayRead = ({ request, combined }: Purchase): Promise<boolean> => {
    const id = combined ?? request;
    if (!id) return Promise.resolve(false);
    const known =
      read.get(id) ??
      (combined
        ? purchasing.allocatedOrderDetail(account, site, combined)
        : purchasing.detail(account, site, id)
      ).then((found) => !("error" in found));
    read.set(id, known);
    return known;
  };
  const purchasesOf = async (
    table: TableBy<"purchase">,
    ids: readonly string[],
  ): Promise<Purchase[]> => {
    const { rows } = await pool.query<Purchase>(
      `${PURCHASES[table]} WHERE x.site_id = $1::uuid AND x.id = ANY ($2::uuid[])`,
      [site, ids],
    );
    return rows;
  };
  /** Terms since replaced on a combined order: the line in the same event still names them. */
  const namedInEvent = async (terms: readonly string[]) => {
    const lines = (event.changes ?? []).flatMap(
      ({ table, record_id, fields }) => {
        const named = fields.terms_id?.after;
        return table === "purchase_order_allocation" &&
          typeof named === "string" &&
          terms.includes(named)
          ? [{ line: record_id, named }]
          : [];
      },
    );
    const found = await purchasesOf(
      "purchase_order_allocation",
      lines.map(({ line }) => line),
    );
    return lines.flatMap(({ line, named }) =>
      found
        .filter(({ id }) => id === line)
        .map((row) => ({ ...row, id: named })),
    );
  };
  return async (table: TableBy<"purchase">, ids: readonly string[]) => {
    const rows = await purchasesOf(table, ids);
    if (table === "purchase_terms") rows.push(...(await namedInEvent(ids)));
    const kept: string[] = [];
    for (const row of rows) if (await mayRead(row)) kept.push(row.id);
    return kept;
  };
}

interface CommentRows {
  rows: Rows;
  /** The versions whose older words the account may not read. */
  hidesBefore: ReadonlySet<unknown>;
}

/** The comments the changes touch, as the account reads the record's thread. */
async function commentRows({
  pool,
  account,
  event,
}: ChangeReader): Promise<CommentRows> {
  const none = { rows: {}, hidesBefore: new Set() };
  const thread = commentRecord(event.record_table, event.record_id);
  if (!thread || !event.changes?.some((c) => c.table === "comment_version"))
    return none;
  const found = await readThread(
    pool,
    account,
    thread,
    undefined,
    purchasingOf(pool).canReadOrder,
  );
  if ("error" in found) return none;
  // Without the comment's history the thread holds each newest version only,
  // so one since replaced isn't there to send.
  const later = found.viewer.sees_history
    ? []
    : found.versions.filter((version) => version.number !== 1);
  return {
    rows: JSON.parse(
      JSON.stringify({
        comment: found.comments,
        comment_version: found.versions,
      }),
    ),
    hidesBefore: new Set(later.map(({ id }) => id)),
  };
}

const WORK_ORDER_STATUS_FIELDS: Readonly<Record<string, string>> = {
  work_order: "status",
  work_order_hold: "from_status",
};
const keyStatus = (value: Json): Json =>
  isWorkOrderStatus(value)
    ? (keyWorkOrderStatuses[workOrderStatuses.indexOf(value)] ?? value)
    : value;

export const CONFLICTS = "/api/sites/:siteId/conflicts";

/** A conflict's new row, its work order statuses by the names a key reads. */
async function conflictForKey(change: EventChange): Promise<EventChange> {
  const fields = Object.entries(change.fields);
  const row = Object.fromEntries(fields.map(([f, { after }]) => [f, after]));
  const answer = await keyAnswer(CONFLICTS, Response.json({ open: [{ row }] }));
  const { open } = (await answer.json()) as JsonObject;
  const named = inside(objects(open)[0], "row");
  return {
    ...change,
    fields: Object.fromEntries(
      fields.map(([f, { before }]) => [
        f,
        { before, after: inside(named, f) ?? null },
      ]),
    ),
  };
}

/** The rows about the event's own agent, whose read has just answered the account. */
const AGENT_COLUMN: Readonly<Record<TableBy<"agent">, string>> = {
  site_member: "person_id",
  agent_key: "agent_id",
};
async function agentRows(
  { pool, event }: ChangeReader,
  table: TableBy<"agent">,
  ids: readonly string[],
): Promise<readonly string[]> {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id::text FROM ${table}
     WHERE ${AGENT_COLUMN[table]}::text = $1 AND id = ANY ($2::uuid[])`,
    [event.record_id, ids],
  );
  return rows.map(({ id }) => id);
}

/** The events an approval's rows may go with (#1488), and no other. */
const APPROVAL_KINDS: readonly string[] = [
  "approval_waiting",
  "approval_approved",
  "approval_rejected",
  "approval_reassigned",
];

type Check = (value: unknown) => boolean;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId: Check = (value) => typeof value === "string" && UUID.test(value);
const isText: Check = (value) => typeof value === "string";
const isCost: Check = (value) => Number.isFinite(value);
const oneOf =
  (...words: string[]): Check =>
  (value) =>
    words.some((word) => word === value);
const orNull =
  (is: Check): Check =>
  (value) =>
    value === null || is(value);

/** What each approval column may hold. Anything else is dropped. */
const APPROVAL_VALUES: Readonly<
  Record<
    (typeof CHANGE_POLICIES)[TableBy<"approval">]["columns"][number],
    Check
  >
> = {
  work_order_id: isId,
  rule_id: isId,
  rule_name: isText,
  state: oneOf("waiting", "approved", "rejected", "ended"),
  end_cause: orNull(
    oneOf(
      "cancelled",
      "rule_off",
      "rule_removed",
      "site_off",
      "replaced",
      "no_longer_needed",
    ),
  ),
  approver_person_id: orNull(isId),
  approver_role: orNull((value) => typeof value === "string" && isRole(value)),
  backup_person_id: isId,
  approval_id: isId,
  decision: oneOf("approved", "rejected"),
  reason: orNull(isText),
  estimated_cost: orNull(isCost),
};

/**
 * The approval rows of an approval event. A decision's reason and cost go only
 * when the work order just answered shows that same decision with them. No
 * key's answer shows one today.
 */
function approvalRows(
  { event, site, staff, guest, answer }: ChangeReader,
  table: TableBy<"approval">,
  ids: readonly string[],
): Allowed {
  const order = answer.work_order?.[0];
  if (
    !staff ||
    guest ||
    event.record_table !== "work_order" ||
    !APPROVAL_KINDS.includes(event.kind) ||
    inside(order, "id") !== event.record_id
  )
    return new Map();
  const { columns }: { columns: readonly string[] } = CHANGE_POLICIES[table];
  const decided = inside(inside(order, "approval"), "decided");
  return new Map(
    ids.flatMap((id) => {
      const [row, ...more] = (event.changes ?? []).filter(
        (change) => change.table === table && change.record_id === id,
      );
      if (!row || more.length > 0 || row.site_id !== site) return [];
      const { work_order_id, site_id, approval_id } = row.fields;
      const names = (value: EventChange["fields"][string], own: string) =>
        value.after === own && (value.before === null || value.before === own);
      // A decision always names its work order. A later change of an approval
      // names only what changed.
      if (!work_order_id && table === "work_order_approval_decision") return [];
      if (work_order_id && !names(work_order_id, event.record_id)) return [];
      if (site_id && !names(site_id, site)) return [];
      const isShown = (field: string) =>
        isObject(decided) &&
        isId(decided.approval_id) &&
        decided.approval_id === approval_id?.after &&
        (decided[field] ?? null) !== null;
      const goes: Goes = (field, value) => {
        if (!columns.includes(field) || !isObject(value)) return false;
        const is = APPROVAL_VALUES[field as keyof typeof APPROVAL_VALUES];
        return (
          is(value.after) &&
          (value.before === null || is(value.before)) &&
          ((field !== "reason" && field !== "estimated_cost") || isShown(field))
        );
      };
      return [[id, goes]];
    }),
  );
}

const isUnder = <R extends Rule>(
  table: ChangedTable,
  rule: R,
): table is TableBy<R> => CHANGE_POLICIES[table].rule === rule;

type Goes = (field: string, value: unknown) => boolean;
/** Which columns of each row the account may be told, by row. A row that isn't here is left out. */
type Allowed = ReadonlyMap<unknown, Goes>;

async function allowedIn(
  reader: ChangeReader,
  table: ChangedTable,
  ids: readonly string[],
  comments: Rows,
  bought: ReturnType<typeof purchaseReader>,
): Promise<Allowed> {
  const { columns }: Policy = CHANGE_POLICIES[table];
  if (isUnder(table, "approval")) return approvalRows(reader, table, ids);
  if (isUnder(table, "answer") || isUnder(table, "thread")) {
    const from = isUnder(table, "thread") ? comments : reader.answer;
    // A Requester's answer blanks what they may not see, so a null there says nothing.
    return new Map(
      (from[table] ?? [])
        .filter(isObject)
        .map((row) => [
          row.id,
          (field) =>
            columns === "shown"
              ? Object.hasOwn(row, field) &&
                (reader.staff || row[field] !== null)
              : columns.includes(field),
        ]),
    );
  }
  let seen: readonly string[] = [];
  if (isUnder(table, "sync")) seen = await syncedRows(reader, table, ids);
  else if (isUnder(table, "list")) seen = await listedRows(reader, table, ids);
  else if (isUnder(table, "purchase")) seen = await bought(table, ids);
  else if (isUnder(table, "agent")) seen = await agentRows(reader, table, ids);
  const hidden =
    SYNC_REGISTRY.find((synced) => synced.table === table)?.hidden ?? [];
  const goes = (field: string) =>
    columns !== "shown" && columns.includes(field) && !hidden.includes(field);
  return new Map(seen.map((id) => [id, goes]));
}

/**
 * The event's changes, less every row and column the account may not read now
 * (Event rules 1 and 3). Another site's rows never go, whoever may read them.
 */
export async function changesFor(
  reader: ChangeReader,
): Promise<WebhookChange[] | null> {
  const { event, site } = reader;
  if (!event.changes) return null;
  const changes = await Promise.all(
    event.changes
      .filter(({ site_id }) => site_id === null || site_id === site)
      .map((change) =>
        change.table === "sync_conflict" ? conflictForKey(change) : change,
      ),
  );
  const comments = await commentRows(reader);
  const bought = purchaseReader(reader);
  const allowed = new Map<string, Allowed>();
  for (const table of new Set(changes.map((change) => change.table))) {
    if (!isPlaced(table)) continue;
    const ids = changes
      .filter((change) => change.table === table)
      .map((change) => change.record_id);
    allowed.set(
      table,
      await allowedIn(reader, table, ids, comments.rows, bought),
    );
  }
  return changes.flatMap(({ table, record_id, fields }) => {
    const goes = allowed.get(table)?.get(record_id);
    if (!goes) return [];
    const kept = Object.entries(fields)
      .filter(([field, value]) => goes(field, value))
      .map(([field, { before, after }]) => [
        field,
        WORK_ORDER_STATUS_FIELDS[table] === field
          ? { before: keyStatus(before), after: keyStatus(after) }
          : comments.hidesBefore.has(record_id)
            ? { after }
            : { before, after },
      ]);
    return kept.length > 0
      ? [
          {
            record: { type: table, id: record_id },
            fields: Object.fromEntries(kept),
          },
        ]
      : [];
  });
}
