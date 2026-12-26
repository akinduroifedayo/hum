import {
  isNotificationKind,
  isWorkOrderStatus,
  NOTIFICATION_EVENTS,
  type NotificationEvent,
  type NotificationEventRecord,
  type NotificationKind,
  workOrderStatuses,
} from "@hum/session";
import type { Pool } from "pg";
import {
  type HeldRoles,
  heldList,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { createAgentsService } from "./agents.ts";
import { createAssetsService } from "./assets.ts";
import { commentRecord, readThread } from "./comments.ts";
import { createConflictsService } from "./conflicts.ts";
import { createDocumentsService } from "./documents.ts";
import type { ReadEvent } from "./event-readers.ts";
import type { EventChange, Json } from "./events.ts";
import { createFlagsService } from "./flags.ts";
import { createHomeDefaultsService } from "./home-defaults.ts";
import { API_VERSION } from "./key-errors.ts";
import { keyAnswer, keyWorkOrderStatuses } from "./key-status.ts";
import { createLocationsService } from "./locations.ts";
import { createMediaService } from "./media.ts";
import { createMetersService } from "./meters.ts";
import { canRead } from "./notifications.ts";
import { createPartTransfersService } from "./part-transfers.ts";
import { createPartsService } from "./parts.ts";
import { createPmsService } from "./pms.ts";
import { createPurchasingService, signedInPurchasing } from "./purchasing.ts";
import { createRequestsService } from "./requests.ts";
import { createVendorsService } from "./vendors.ts";
import type { WebhookDeliveryTarget } from "./webhook-setup.ts";
import { createWorkOrdersService } from "./work-orders.ts";

/** Why a kind isn't sent: nothing can yet read its record for the account and only read. */
type NotSent =
  /**
   * Its only read, `agentProposals.detail`, first makes decisions past their
   * Undo final. That writes records as the person who decided and raises more
   * events, which reading a payload must not do.
   */
  | "read_writes"
  /** Only the person who asked for the report can open it. */
  | "asker_only"
  /** The work orders it sums up are in the sender's `payload`, which a reader never gets. */
  | "records_not_on_event";

/**
 * Every kind on the one event list, and whether a webhook sends it. A new kind
 * doesn't compile until it is placed here.
 */
export const WEBHOOK_EVENTS = {
  work_assigned: "sent",
  work_on_hold: "sent",
  work_moved_back: "sent",
  work_cancelled: "sent",
  work_reopened: "sent",
  work_rescheduled: "sent",
  breakdown_on_the_spot: "sent",
  safety_on_the_spot: "sent",
  priority_one_created: "sent",
  safety_procedure_waiting: "sent",
  document_needs_update: "sent",
  equipment_flagged: "sent",
  flag_handled: "sent",
  request_waiting: "sent",
  request_decided: "sent",
  requester_message: "sent",
  conflict_waiting: "sent",
  review_entry_waiting: "sent",
  pm_cycle_outcome_recorded: "sent",
  mentioned: "sent",
  work_commented: "sent",
  work_due: "sent",
  pm_work_order_created: "sent",
  pm_work_orders_summary: "records_not_on_event",
  home_default_changed: "sent",
  meter_reading_recorded: "sent",
  meter_reading_flagged: "sent",
  meter_reading_confirmed: "sent",
  meter_reading_voided: "sent",
  agent_added: "sent",
  agent_key_issued: "sent",
  agent_key_revoked: "sent",
  agent_proposal_made: "read_writes",
  agent_proposal_decided: "read_writes",
  agent_grant_given: "sent",
  agent_grant_removed: "sent",
  agent_read_only_on: "sent",
  agent_read_only_off: "sent",
  part_created: "sent",
  part_placed: "sent",
  pm_part_linked: "sent",
  part_fit_linked: "sent",
  part_fit_removed: "sent",
  stock_below_minimum: "sent",
  purchase_request_needs_approval: "sent",
  purchase_request_decided: "sent",
  purchase_order_changed: "sent",
  purchase_plan_changed: "sent",
  vendor_created: "sent",
  part_vendor_updated: "sent",
  part_opening_balance_posted: "sent",
  work_parts_reserved: "sent",
  work_parts_moved: "sent",
  serial_spare_inspection_failed: "sent",
  work_parts_short: "sent",
  work_parts_issued: "sent",
  work_parts_returned: "sent",
  part_issued: "sent",
  part_returned: "sent",
  work_parts_picked: "sent",
  part_transfer_dispatched: "sent",
  part_transfer_received: "sent",
  part_transfer_rate_recorded: "sent",
  work_parts_kit_ready: "sent",
  report_ready: "asker_only",
  report_failed: "asker_only",
  report_export_ready: "asker_only",
  report_export_failed: "asker_only",
  work_order_created: "sent",
  work_order_status_moved: "sent",
  asset_created: "sent",
  asset_changed: "sent",
  location_created: "sent",
  location_changed: "sent",
  pm_created: "sent",
  pm_changed: "sent",
} as const satisfies Record<NotificationKind, "sent" | NotSent>;

type SentKind = {
  [K in NotificationKind]: (typeof WEBHOOK_EVENTS)[K] extends "sent"
    ? K
    : never;
}[NotificationKind];
type RecordOf<K extends NotificationKind> =
  (typeof NOTIFICATION_EVENTS)[K]["record"] extends infer R
    ? R extends readonly (infer T)[]
      ? T
      : R
    : never;
type SentTable = RecordOf<SentKind> & NotificationEventRecord;

/** What a Requester may hear of: their own requests, and messages written to them. */
const REQUESTER_KINDS: readonly NotificationKind[] = [
  "request_waiting",
  "request_decided",
  "requester_message",
];

/** An import raises no event (Event rules 5), so one here is a mistake and isn't sent. */
const SENT_SOURCES = [
  "person",
  "hum",
  "sensor_feed",
  "agent",
  "integration",
  "automation_rule",
] as const;
type SentSource = (typeof SENT_SOURCES)[number];

export interface WebhookActor {
  /** `requester`: someone who reported from a label, without signing in. */
  type: "person" | "agent" | "integration" | "requester" | "hum";
  id: string | null;
  name: string | null;
  /** The role they acted in. */
  role: string | null;
}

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

/** The body of one delivery (Webhook rules 2 and 3), before it is signed. */
export interface WebhookEnvelope {
  /** The delivery's own ID, the same on every try. */
  id: string;
  type: NotificationKind;
  version: typeof API_VERSION;
  /** When the event happened: when its change reached Hum. The same on every try. */
  timestamp: string;
  data: {
    event: {
      id: string;
      /** Null for a record every site shares. */
      site_id: string | null;
      actor: WebhookActor;
      source: SentSource;
      made_offline: boolean;
      /** The time on the device, for a change a device sent. */
      made_at: string | null;
      /**
       * What it changed, less what the account may not read. Null when Hum
       * recorded no changes for it.
       */
      changes: WebhookChange[] | null;
    };
    record: {
      type: string;
      id: string;
      /**
       * The record now, as the API answers the account's own key. An agent
       * comes with this site's part only, and without its keys' last four.
       */
      detail: JsonObject;
    };
  };
}

export interface WebhookPayloadInput {
  deliveryId: string;
  event: ReadEvent;
  target: Pick<WebhookDeliveryTarget, "siteId" | "accountId" | "held">;
}

type JsonObject = { readonly [key: string]: Json };

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const objects = (value: Json | undefined): JsonObject[] =>
  Array.isArray(value) ? value.filter(isObject) : [];
const inside = (value: Json | undefined, field: string): Json | undefined =>
  isObject(value) ? value[field] : undefined;

/** The rows an answer shows, by table. A change to any other row isn't sent. */
type Rows = Readonly<Record<string, readonly (Json | undefined)[]>>;

interface RecordRead {
  /** The route whose answer this is, for the names a key reads there. */
  route?: string;
  read(
    pool: Pool,
    account: string,
    site: string,
    id: string,
  ): Promise<object | null>;
  rows(answer: JsonObject): Rows;
}

const purchasingOf = (pool: Pool) =>
  createPurchasingService({ pool, policy: signedInPurchasing });

/** What a purchase request's or order's answer shows: both, their terms, and the orders it was combined into. */
function purchaseRows(request: Json | undefined): Rows {
  return {
    purchase_request: [request],
    purchase_order: [inside(request, "order")],
    // The history names every version of the terms, the ones in force included.
    purchase_terms: objects(inside(request, "history")).map(
      ({ terms }) => terms,
    ),
    purchase_allocated_order: objects(inside(request, "allocation_orders")),
  };
}

/**
 * An agent as an Admin of the site reads it. Its events name no site, so only
 * a site where it works and the account is Admin hears of them. What the
 * answer says of its other sites is left out, and so is the part of a key it
 * shows.
 */
async function agentAt(pool: Pool, account: string, site: string, id: string) {
  const found = await createAgentsService({ pool }).detail(account, id);
  if ("error" in found) return null;
  const sites = found.sites.filter((s) => s.id === site && s.may_edit);
  if (sites.length === 0) return null;
  return {
    id: found.id,
    name: found.name,
    kind: found.kind,
    acts_for: found.acts_for,
    added_by: found.added_by,
    added_at: found.added_at,
    company_role: found.company_role,
    sites,
    keys: found.keys.map((key) => ({
      id: key.id,
      issued_at: key.issued_at,
      issued_by_name: key.issued_by_name,
      last_used_at: key.last_used_at,
    })),
    revoked: found.revoked,
    revoked_keys: found.revoked_keys,
    read_only: found.read_only,
    grants: found.grants?.filter((g) => g.site_id === site),
  };
}

const CONFLICTS = "/api/sites/:siteId/conflicts";

/** Each record as its own role-checked API read answers it. */
const READS: Readonly<Record<SentTable, RecordRead>> = {
  work_order: {
    route: "/api/work-orders/:id",
    read: (pool, account, _site, id) =>
      createWorkOrdersService({ pool }).detail(account, id),
    rows: ({ work_order, holds }) => ({
      work_order: [work_order],
      work_order_hold: objects(holds),
    }),
  },
  asset: {
    route: "/api/assets/:id",
    read: (pool, account, _site, id) =>
      createAssetsService({ pool }).detail(account, id),
    rows: ({ asset }) => ({ asset: [asset] }),
  },
  location: {
    route: "/api/sites/:siteId/locations/:id",
    async read(pool, account, site, id) {
      const found = await createLocationsService({ pool }).list(
        account,
        site,
        id,
      );
      const location = "error" in found ? undefined : found.locations[0];
      return location ? { location } : null;
    },
    rows: ({ location }) => ({ location: [location] }),
  },
  pm: {
    route: "/api/sites/:siteId/pms/:id",
    read: (pool, account, site, id) =>
      createPmsService(pool).detail(account, site, id),
    rows: ({ pm, outcomes }) => ({
      pm: [pm],
      pm_cycle_outcome: objects(outcomes),
    }),
  },
  meter_reading: {
    async read(pool, account, site, id) {
      const { rows } = await pool.query<{ meter_id: string }>(
        "SELECT meter_id FROM meter_reading WHERE id = $1 AND site_id = $2",
        [id, site],
      );
      const meterId = rows[0]?.meter_id;
      if (!meterId) return null;
      const found = await createMetersService(pool).detail(
        account,
        site,
        meterId,
      );
      if ("error" in found) return null;
      const reading = found.readings.find((r) => r.id === id);
      return reading
        ? {
            meter: found.meter,
            reading,
            decisions: found.decisions.filter((d) => d.reading_id === id),
          }
        : null;
    },
    rows: ({ reading, decisions }) => ({
      meter_reading: [reading],
      meter_decision: objects(decisions),
    }),
  },
  request: {
    route: "/api/sites/:siteId/requests/:id",
    async read(pool, account, site, id) {
      const found = await createRequestsService({
        pool,
        media: createMediaService({ pool }),
      }).list(account, site, id);
      const request = "error" in found ? undefined : found[0];
      return request ? { request } : null;
    },
    rows: ({ request }) => ({ request: [request] }),
  },
  document: {
    route: "/api/documents/:id",
    // The event is for those who can act on the note, as its notification is.
    read: async (pool, account, _site, id) =>
      (await canRead(pool, account, "document", id))
        ? createDocumentsService({ pool }).detail(account, id)
        : null,
    rows: (document) => ({
      document: [document],
      document_note: objects(document.notes),
    }),
  },
  equipment_flag: {
    async read(pool, account, site, id) {
      const found = await createFlagsService({ pool }).list(account, site);
      const flag =
        "error" in found ? undefined : found.flags.find((f) => f.id === id);
      return flag ? { flag } : null;
    },
    rows: ({ flag }) => ({ equipment_flag: [flag] }),
  },
  part: {
    route: "/api/sites/:siteId/parts/:id",
    read: (pool, account, site, id) =>
      createPartsService({ pool }).detail(account, site, id),
    rows: ({ part }) => ({
      part: [part],
      part_bin: objects(inside(part, "storerooms")).flatMap((storeroom) =>
        objects(storeroom.bins),
      ),
    }),
  },
  part_stock_alert: {
    route: "/api/sites/:siteId/stock-alerts/:alertId",
    read: (pool, account, site, id) =>
      purchasingOf(pool).replenishment(account, site, id),
    rows: () => ({}),
  },
  part_transfer_site: {
    route: "/api/sites/:siteId/part-transfers/:id",
    read: (pool, account, site, id) =>
      createPartTransfersService(pool).list(account, site, id, null),
    // `id` is the transfer's own; `sync_id` is this site's row of it.
    rows: (transfer) => ({
      part_transfer_site: [{ ...transfer, id: transfer.sync_id ?? null }],
    }),
  },
  vendor: {
    route: "/api/sites/:siteId/vendors/:id",
    read: (pool, account, site, id) =>
      createVendorsService({ pool }).detailVendor(account, site, id),
    rows: ({ vendor }) => ({ vendor: [vendor] }),
  },
  purchase_request: {
    route: "/api/sites/:siteId/purchase-requests/:requestId",
    read: (pool, account, site, id) =>
      purchasingOf(pool).detail(account, site, id),
    rows: ({ request }) => purchaseRows(request),
  },
  purchase_order: {
    route: "/api/sites/:siteId/purchase-orders/:orderId",
    read: (pool, account, site, id) =>
      purchasingOf(pool).orderDetail(account, site, id),
    rows: ({ request }) => purchaseRows(request),
  },
  home_default: {
    route: "/api/sites/:siteId/home-defaults/:id",
    read: (pool, account, site, id) =>
      createHomeDefaultsService({ pool }).preview(account, site, id),
    // Its `crew_id` or `role` is in `audience`.
    rows: (home) => ({
      home_default: [
        { ...home, ...(isObject(home.audience) ? home.audience : {}) },
      ],
    }),
  },
  sync_conflict: {
    route: CONFLICTS,
    // The one entry of the site's list, in the list it is on. Who may not see
    // its values gets the same marker the API gives them.
    async read(pool, account, site, id) {
      const found = await createConflictsService({
        pool,
        readablePurchaseCommentOrders: purchasingOf(pool).readableCommentOrders,
      }).list({ person_id: account, device_id: "", client: "web" }, site);
      if ("error" in found) return null;
      const open = found.open.filter(({ row }) => row.id === id);
      const review = found.review.filter(({ row }) => row.id === id);
      if (open.length > 0) return { open };
      return review.length > 0 ? { review } : null;
    },
    rows: ({ open, review }) => ({
      sync_conflict: [...objects(open), ...objects(review)].map(
        ({ row }) => row,
      ),
    }),
  },
  agent: {
    route: "/api/agents/:id",
    read: agentAt,
    rows: (agent) => ({
      person: [agent],
      agent: [
        {
          ...agent,
          acts_for_id: inside(agent.acts_for, "id") ?? null,
          read_only_at: inside(agent.read_only, "at") ?? null,
        },
      ],
      agent_key: objects(agent.keys).map((key) => ({
        ...key,
        agent_id: agent.id ?? null,
      })),
    }),
  },
  agent_grant: {
    async read(pool, account, site, id) {
      const { rows } = await pool.query<{ agent_id: string; action: string }>(
        "SELECT agent_id, action FROM agent_grant WHERE id = $1 AND site_id = $2",
        [id, site],
      );
      const grant = rows[0];
      const agent =
        grant && (await agentAt(pool, account, site, grant.agent_id));
      return agent ? { grant: { id, site_id: site, ...grant }, agent } : null;
    },
    rows: ({ grant }) => ({ agent_grant: [grant] }),
  },
};

const isSentTable = (table: string): table is SentTable =>
  Object.hasOwn(READS, table);

function sends(event: ReadEvent, kind: NotificationKind): boolean {
  if (WEBHOOK_EVENTS[kind] !== "sent") return false;
  const { record }: NotificationEvent = NOTIFICATION_EVENTS[kind];
  return typeof record === "string"
    ? record === event.record_table
    : record.some((table) => table === event.record_table);
}

interface CommentRows {
  rows: Rows;
  /** The versions whose older words the account may not read. */
  hidesBefore: ReadonlySet<unknown>;
}

/** The comments the changes touch, as the account reads the record's thread. */
async function commentRows(
  pool: Pool,
  account: string,
  event: ReadEvent,
): Promise<CommentRows> {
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

/**
 * The changes to the rows the account was shown, and in each only the fields
 * it was shown: whatever its read leaves out, or blanks for a Requester, is
 * left out here too.
 */
function changesFor(
  changes: EventChange[],
  rows: Rows,
  hidesBefore: CommentRows["hidesBefore"],
  site: string,
  staff: boolean,
): WebhookChange[] {
  return changes.flatMap(({ table, record_id, site_id, fields }) => {
    if (site_id !== null && site_id !== site) return [];
    const shown = rows[table]
      ?.filter(isObject)
      .find((row) => row.id === record_id);
    if (!shown) return [];
    const kept = Object.entries(fields)
      .filter(
        ([field]) =>
          Object.hasOwn(shown, field) && (staff || shown[field] !== null),
      )
      .map(([field, { before, after }]) => [
        field,
        WORK_ORDER_STATUS_FIELDS[table] === field
          ? { before: keyStatus(before), after: keyStatus(after) }
          : hidesBefore.has(record_id)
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

async function actorOf(
  pool: Pool,
  { actor, actor_person_id, actor_role }: ReadEvent,
): Promise<WebhookActor> {
  if (actor_person_id === null || actor !== actor_person_id)
    return {
      type: actor.startsWith("request:") ? "requester" : "hum",
      id: null,
      name: null,
      role: null,
    };
  const { rows } = await pool.query<{ name: string; kind: string | null }>(
    `SELECT p.name, a.kind FROM person p LEFT JOIN agent a ON a.id = p.id
     WHERE p.id = $1`,
    [actor_person_id],
  );
  const found = rows[0];
  const kind = found?.kind ?? null;
  return {
    type: kind === null ? "person" : kind === "agent" ? "agent" : "integration",
    id: actor_person_id,
    name: found?.name ?? null,
    role: actor_role,
  };
}

async function siteOpenTo(
  pool: Pool,
  account: string,
  site: string,
  organisation: string,
): Promise<boolean> {
  const { rowCount } = await pool.query(
    `SELECT 1 FROM site s
     WHERE s.id = $2 AND s.organisation_id = $3 AND ${siteVisibleTo("$1")}`,
    [account, site, organisation],
  );
  return rowCount === 1;
}

/** A record of one site belongs to that site's webhooks only, wherever else the account may read. */
function atSite(answer: Rows, table: string, site: string): boolean {
  return (answer[table] ?? []).every((row) => {
    const own = inside(row, "site_id");
    return own === undefined || own === null || own === site;
  });
}

/**
 * What one try of a delivery sends: the event, and its record read now with
 * the account's roles now (Webhook rules 3 and 5). Null when there is nothing
 * the account may be told: the kind isn't sent, the record is gone or another
 * site's, or the account can't read it. Read it again for every try and keep
 * none, since the roles or the record may change between them.
 */
export async function webhookPayload(
  pool: Pool,
  { deliveryId, event, target }: WebhookPayloadInput,
): Promise<WebhookEnvelope | null> {
  const { siteId, accountId } = target;
  const { kind, record_table: table, record_id: id } = event;
  const source = SENT_SOURCES.find((known) => known === event.source);
  if (!isNotificationKind(kind) || !sends(event, kind)) return null;
  if (!source || !isSentTable(table)) return null;
  if (event.site_id !== null && event.site_id !== siteId) return null;
  if (!(await siteOpenTo(pool, accountId, siteId, event.organisation_id)))
    return null;

  const { route, read, rows } = READS[table];
  const found = await read(pool, accountId, siteId, id);
  if (!found || "error" in found) return null;
  const answer = await keyAnswer(route, Response.json(found));
  const detail = (await answer.json()) as JsonObject;
  const shown = rows(detail);
  if (!atSite(shown, table, siteId)) return null;
  const comments = await commentRows(pool, accountId, event);
  const changes =
    event.changes &&
    (await Promise.all(
      event.changes.map((change) =>
        change.table === "sync_conflict" ? conflictForKey(change) : change,
      ),
    ));
  const actor = await actorOf(pool, event);

  // Both the roles the delivery began with and those held now must allow it.
  const held = [target.held, await rolesAt(pool, accountId, siteId)];
  const all = (allows: (roles: HeldRoles) => boolean) => held.every(allows);
  if (!all((roles) => heldList(roles).length > 0)) return null;
  const staff = all((roles) => mayDo(roles, "readSiteRecords"));
  if (!staff && !REQUESTER_KINDS.includes(kind)) return null;

  return {
    id: deliveryId,
    type: kind,
    version: API_VERSION,
    timestamp: event.created_at.toISOString(),
    data: {
      event: {
        id: event.id,
        site_id: event.site_id,
        // A Requester isn't told who at the site handled their request.
        actor:
          staff || actor.id === accountId
            ? actor
            : { ...actor, id: null, name: null, role: null },
        source,
        made_offline: event.made_offline,
        made_at: event.made_at?.toISOString() ?? null,
        changes:
          changes &&
          changesFor(
            changes,
            { ...shown, ...comments.rows },
            comments.hidesBefore,
            siteId,
            staff,
          ),
      },
      record: { type: table, id, detail },
    },
  };
}
