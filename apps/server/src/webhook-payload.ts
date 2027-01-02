import {
  agentWrites,
  isNotificationKind,
  NOTIFICATION_EVENTS,
  type NotificationEvent,
  type NotificationEventRecord,
  type NotificationKind,
} from "@hum/session";
import type { Pool } from "pg";
import {
  type HeldRoles,
  heldList,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import {
  isProposalKind,
  isProposalStatus,
  type ProposalThen,
  proposalReadable,
} from "./agent-proposals.ts";
import { createAgentsService } from "./agents.ts";
import { createAssetsService } from "./assets.ts";
import { readAuditEntry } from "./audit.ts";
import { createConflictsService } from "./conflicts.ts";
import { createDocumentsService } from "./documents.ts";
import type { ReadEvent } from "./event-readers.ts";
import { createFlagsService } from "./flags.ts";
import { createHomeDefaultsService } from "./home-defaults.ts";
import { API_VERSION } from "./key-errors.ts";
import { keyAnswer } from "./key-status.ts";
import { createLocationsService } from "./locations.ts";
import { createMediaService } from "./media.ts";
import { createMetersService } from "./meters.ts";
import { canRead } from "./notifications.ts";
import { createPartTransfersService } from "./part-transfers.ts";
import { createPartsService } from "./parts.ts";
import { createPmsService } from "./pms.ts";
import { createRequestsService } from "./requests.ts";
import { createVendorsService } from "./vendors.ts";
import {
  CONFLICTS,
  changesFor,
  inside,
  isObject,
  type JsonObject,
  objects,
  purchasingOf,
  type Rows,
  type WebhookChange,
} from "./webhook-changes.ts";
import type { WebhookDeliveryTarget } from "./webhook-setup.ts";
import { createWorkOrdersService } from "./work-orders.ts";

export type { WebhookChange, WebhookFieldChange } from "./webhook-changes.ts";

/** What decides whether a try has something to send, once the account holds a role at the site. */
type SentBy =
  /**
   * The record's own read, with the account's roles now. Some are for few
   * roles: an agent and its keys and grants for a site's Admins, a purchase for
   * those who read purchases, a stock alert for those who prepare them, and a
   * document's note for those who can act on it.
   */
  | "record"
  /**
   * What the audit trail shows the account of the proposal. A proposal to
   * create a record that isn't made yet is in no record's trail, only in the
   * site's, so it goes only to those who may export that and could make the
   * record. Nothing goes about an event with no changes kept.
   */
  | "audit_trail"
  /**
   * The work orders the event names, less those the account can't read now.
   * Nothing goes when that leaves none, or once Hum has pruned the event, 90
   * days on: their IDs are kept only there.
   */
  | "work_orders_named"
  /**
   * Nothing, for now: only the person who asked for a report can open its run
   * (`hum_report_run_open`), and a webhook's account can't ask for one.
   */
  | "asker_only"
  /**
   * Nothing: Hum makes it once, for work from before approvals, at the upgrade
   * that also brought webhooks. It names who could decide each approval.
   */
  | "upgrade_only"
  /** Nothing: an automation rule's word to people, by their ids or roles. */
  | "named_people_only";

/**
 * Every kind on the one event list, and what decides whether a webhook has
 * something to send for it. A webhook may ask for any but `peopleOnly`: choosing and
 * sending are separate, and a kind an account may hear nothing of now can
 * yield once its role changes. The picker leaves out what is `upgrade_only` or `named_people_only`. A new kind doesn't compile until it is placed
 * here.
 */
export const WEBHOOK_EVENTS = {
  work_assigned: "record",
  work_on_hold: "record",
  work_moved_back: "record",
  work_cancelled: "record",
  recheck_reopened: "record",
  work_reopened: "record",
  work_rescheduled: "record",
  breakdown_on_the_spot: "record",
  safety_on_the_spot: "record",
  priority_one_created: "record",
  // The approval's own rows go by the `approval` rule in `webhook-changes.ts`.
  approval_waiting: "record",
  approval_approved: "record",
  approval_rejected: "record",
  approval_reassigned: "record",
  approval_upgrade_summary: "upgrade_only",
  safety_procedure_waiting: "record",
  document_needs_update: "record",
  equipment_flagged: "record",
  flag_handled: "record",
  request_waiting: "record",
  request_decided: "record",
  requester_message: "record",
  conflict_waiting: "record",
  review_entry_waiting: "record",
  pm_cycle_outcome_recorded: "record",
  mentioned: "record",
  work_commented: "record",
  work_due: "record",
  pm_work_order_created: "record",
  pm_work_orders_summary: "work_orders_named",
  home_default_changed: "record",
  meter_reading_recorded: "record",
  meter_reading_flagged: "record",
  meter_reading_confirmed: "record",
  meter_reading_voided: "record",
  agent_added: "record",
  agent_key_issued: "record",
  agent_key_revoked: "record",
  agent_proposal_made: "audit_trail",
  agent_proposal_decided: "audit_trail",
  agent_grant_given: "record",
  agent_grant_removed: "record",
  agent_read_only_on: "record",
  agent_read_only_off: "record",
  part_created: "record",
  part_placed: "record",
  pm_part_linked: "record",
  part_fit_linked: "record",
  part_fit_removed: "record",
  stock_below_minimum: "record",
  purchase_request_needs_approval: "record",
  purchase_request_decided: "record",
  purchase_order_changed: "record",
  purchase_plan_changed: "record",
  vendor_created: "record",
  part_vendor_updated: "record",
  part_opening_balance_posted: "record",
  work_parts_reserved: "record",
  work_parts_moved: "record",
  serial_spare_inspection_failed: "record",
  work_parts_short: "record",
  work_parts_issued: "record",
  work_parts_returned: "record",
  part_issued: "record",
  part_returned: "record",
  work_parts_picked: "record",
  part_transfer_dispatched: "record",
  part_transfer_received: "record",
  part_transfer_rate_recorded: "record",
  work_parts_kit_ready: "record",
  report_ready: "asker_only",
  report_failed: "asker_only",
  report_export_ready: "asker_only",
  report_export_failed: "asker_only",
  work_order_created: "record",
  work_order_status_moved: "record",
  asset_created: "record",
  asset_changed: "record",
  location_created: "record",
  location_changed: "record",
  pm_created: "record",
  pm_changed: "record",
  automation_rule_notice: "named_people_only",
  automation_rule_paused: "named_people_only",
  purchase_suggested: "named_people_only",
} as const satisfies Record<NotificationKind, SentBy>;

type SentKind = {
  [K in NotificationKind]: (typeof WEBHOOK_EVENTS)[K] extends
    | "asker_only"
    | "upgrade_only"
    | "named_people_only"
    ? never
    : K;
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
      /**
       * The automation rule that made the change, as it was named then (its
       * name is null when Hum kept none with the change). Null for any other
       * source.
       */
      rule: { id: string; name: string | null } | null;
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
       * comes with this site's part only, and without its keys' last four. A
       * proposal is its `entry` in the audit trail, in words; a day's PM work
       * orders are those in `work_orders` that the account can read.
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

interface RecordRead {
  /** The route whose answer this is, for the names a key reads there. */
  route?: string;
  read(
    pool: Pool,
    account: string,
    site: string,
    id: string,
    event: ReadEvent,
  ): Promise<object | null>;
  /** What the answer shows of the event's own record and its rows. */
  rows(answer: JsonObject, id: string): Rows;
}

/**
 * An agent as an Admin of the site reads it. Its events name no site, so only
 * a site where it works and the account is Admin hears of them. What the
 * answer says of its other sites is left out, and so is the part of a key it
 * shows.
 */
async function agentAt(pool: Pool, account: string, site: string, id: string) {
  const found = await createAgentsService({ pool }).detail(
    account,
    id,
    agentWrites,
  );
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

/**
 * A proposal as the audit trail shows the account the change this event tells
 * of. The proposal's own reads can't be used: each first makes decisions past
 * their Undo final, which writes records as the person who decided. These two
 * only read: the proposal's rules say whether the account may read it, and the
 * trail gives that one entry in its own words.
 */
async function proposalAt(
  pool: Pool,
  account: string,
  site: string,
  id: string,
  { changes }: ReadEvent,
) {
  const told = changes?.find(
    (change) => change.table === "agent_proposal" && change.record_id === id,
  );
  if (!told) return null;
  const known = (
    [
      [told.fields.kind, isProposalKind],
      [told.fields.status, isProposalStatus],
    ] as const
  ).every(([says, is]) =>
    [says?.before, says?.after].every((value) => value == null || is(value)),
  );
  if (!known) return null;
  const { rows } = await pool.query<ProposalThen>(
    `SELECT site_id, after_value ->> 'kind' AS kind, after_value ->> 'status' AS status,
            after_value ->> 'work_order_id' AS work_order_id, after_value ->> 'asset_id' AS asset_id,
            after_value ->> 'location_id' AS location_id, after_value ->> 'request_id' AS request_id
     FROM audit_entry
     WHERE id = $1 AND table_name = 'agent_proposal' AND record_id = $2 AND site_id = $3`,
    [told.audit_entry_id, id, site],
  );
  const then = rows[0];
  if (!then) return null;
  // `role_refused` isn't the end: a create that made no record is refused to
  // every account, as none can decide it, but the site's trail may show it.
  if ((await proposalReadable(pool, account, id, then)) === "not_found")
    return null;
  // The trail lists a proposal under the first of these it names, and one that
  // names none only in the whole site's.
  const [on = { record: id }] = (
    ["work_order", "asset", "location", "request"] as const
  ).flatMap((table) => {
    const record = then[`${table}_id`];
    return record === null ? [] : [{ table, record }];
  });
  const found = await readAuditEntry(
    pool,
    account,
    site,
    String(told.audit_entry_id),
    on,
  );
  if (!found || "error" in found) return null;
  const { id: _entry, actorEmail, sourceBy, ...shown } = found;
  return { id, site_id: site, entry: shown };
}

const WORK_ORDER = "/api/work-orders/:id";

/** A work order as its route answers it, but not a deleted one, which that route still gives. */
async function workOrderAt(pool: Pool, account: string, id: string) {
  return (await canRead(pool, account, "work_order", id))
    ? createWorkOrdersService({ pool }).detail(account, id)
    : null;
}

const NAMED_WORK_ORDER_FIELDS = [
  "id",
  "code",
  "title",
  "status",
  "work_type",
  "priority",
  "asset_id",
  "location_id",
  "finish_by",
  "pm",
] as const;

/**
 * The PM work orders a day's summary names, less those the account can't read
 * now. Their IDs are only in the event's `payload`, which no reader is handed:
 * nothing else in it is read.
 */
async function namedWorkOrders(
  pool: Pool,
  account: string,
  site: string,
  _id: string,
  event: ReadEvent,
) {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT named.id FROM hum_event e
     CROSS JOIN LATERAL jsonb_array_elements_text(e.payload -> 'work_order_ids')
       WITH ORDINALITY AS named (id, at)
     WHERE e.id = $1 AND e.kind = 'pm_work_orders_summary' AND e.site_id = $2
     ORDER BY named.at`,
    [event.id, site],
  );
  const work_orders: JsonObject[] = [];
  for (const { id } of rows) {
    const found = await workOrderAt(pool, account, id);
    if (!found || "error" in found || found.work_order.site_id !== site)
      continue;
    const answer = await keyAnswer(WORK_ORDER, Response.json(found));
    const { work_order } = (await answer.json()) as JsonObject;
    work_orders.push(
      Object.fromEntries(
        NAMED_WORK_ORDER_FIELDS.map((field) => [
          field,
          inside(work_order, field) ?? null,
        ]),
      ),
    );
  }
  return work_orders.length > 0 ? { work_orders } : null;
}

/** Each record as its own role-checked API read answers it. */
const READS: Readonly<Record<SentTable, RecordRead>> = {
  work_order: {
    route: WORK_ORDER,
    read: (pool, account, _site, id) => workOrderAt(pool, account, id),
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
        agentWrites,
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
    rows: ({ part }) => ({ part: [part] }),
  },
  part_stock_alert: {
    route: "/api/sites/:siteId/stock-alerts/:alertId",
    read: (pool, account, site, id) =>
      purchasingOf(pool).replenishment(account, site, id),
    rows: (_answer, id) => ({ part_stock_alert: [{ id }] }),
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
    rows: ({ request }) => ({ purchase_request: [request] }),
  },
  purchase_order: {
    route: "/api/sites/:siteId/purchase-orders/:orderId",
    read: (pool, account, site, id) =>
      purchasingOf(pool).orderDetail(account, site, id),
    rows: ({ request }) => ({ purchase_order: [inside(request, "order")] }),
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
  agent_proposal: {
    read: proposalAt,
    rows: (proposal) => ({ agent_proposal: [proposal] }),
  },
  site: {
    read: namedWorkOrders,
    rows: () => ({}),
  },
};

const isSentTable = (table: string): table is SentTable =>
  Object.hasOwn(READS, table);

function sends(event: ReadEvent, kind: NotificationKind): boolean {
  const by: SentBy = WEBHOOK_EVENTS[kind];
  if (
    by === "asker_only" ||
    by === "upgrade_only" ||
    by === "named_people_only"
  )
    return false;
  const { record }: NotificationEvent = NOTIFICATION_EVENTS[kind];
  return typeof record === "string"
    ? record === event.record_table
    : record.some((table) => table === event.record_table);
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

/**
 * The automation rule a change came from (Automation rules 1), as its audit
 * entries kept it: never its author, nor which other rules were on. An event
 * that itself names its rule, as #1494's do, is believed over them.
 */
async function ruleOf(
  pool: Pool,
  event: ReadEvent & { caused_by_rule?: string | null },
): Promise<WebhookEnvelope["data"]["event"]["rule"]> {
  if (event.source !== "automation_rule") return null;
  const { rows } = await pool.query<{ id: string; name: string }>(
    `SELECT DISTINCT ON (source_id) source_id AS id, source_name AS name FROM audit_entry
     WHERE id = ANY ($1::bigint[]) AND organisation_id = $2 AND source = 'automation_rule'
     ORDER BY source_id, id DESC`,
    [
      (event.changes ?? []).map((change) => change.audit_entry_id),
      event.organisation_id,
    ],
  );
  const cause = event.caused_by_rule ?? null;
  if (cause)
    return { id: cause, name: rows.find((r) => r.id === cause)?.name ?? null };
  return rows.length === 1 && rows[0] ? rows[0] : null;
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
  const found = await read(pool, accountId, siteId, id, event);
  if (!found || "error" in found) return null;
  const answer = await keyAnswer(route, Response.json(found));
  const detail = (await answer.json()) as JsonObject;
  const shown = rows(detail, id);
  if (!atSite(shown, table, siteId)) return null;
  const actor = await actorOf(pool, event);

  // Both the roles the delivery began with and those held now must allow it.
  const held = [target.held, await rolesAt(pool, accountId, siteId)];
  const all = (allows: (roles: HeldRoles) => boolean) => held.every(allows);
  if (!all((roles) => heldList(roles).length > 0)) return null;
  const staff = all((roles) => mayDo(roles, "readSiteRecords"));
  if (!staff && !REQUESTER_KINDS.includes(kind)) return null;
  const changes = await changesFor({
    pool,
    account: accountId,
    site: siteId,
    staff,
    guest: held.some((roles) => roles.guest === true),
    event,
    answer: shown,
  });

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
        rule: await ruleOf(pool, event),
        made_offline: event.made_offline,
        made_at: event.made_at?.toISOString() ?? null,
        changes,
      },
      record: { type: table, id, detail },
    },
  };
}
