import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  readDeviceTime,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AcceptEffect,
  acceptEffect,
  assetPlaceFields,
  CHECKLIST_TABLES,
  type ConflictCommand,
  checkWorkOrderStart,
  commentProblem,
  correctionFor,
  type FlagCommand,
  isNoteEffect,
  isUrgency,
  LATE_ENTRY_REOPEN_REASON,
  type LateReason,
  newAssetDowntimeOf,
  parseAssetCommand,
  parseChecklistResultInput,
  parseChecklistSignoffInput,
  parseCheckpointResultInput,
  parseCloseOutChanges,
  parseConflictCommand,
  parseFindingRecheckInput,
  parseFindingResponseInput,
  parseFlagCommand,
  parseLateChoice,
  parseOtherCostInput,
  parsePartKitCommand,
  parsePartReservationCommand,
  parseTimeEntryInput,
  planFields,
  requestDescriptionProblem,
  seesCommentHistory,
  type TemporaryFixRefusal,
  type TitleBy,
  titleProblem,
  validEstimatedCost,
  type WorkOrder,
} from "@hum/session";
import {
  type Change,
  type ConflictRef,
  CursorRefused,
  type Json,
  needsFor,
  type OnTheSpotStart,
  type PullPage,
  type PullRequest,
  type PullResponse,
  type Receipt,
  type RefusalReason,
  reasonProblem,
  type ServerRow,
  SYNC_REGISTRY,
  type SyncedTable,
  sameCommandAgain,
} from "@hum/sync";
import pg, { type Pool, type PoolClient } from "pg";
import {
  accessEndedAt,
  actAs,
  type HeldRoles,
  heldAt,
  heldList,
  mayDo,
  personRoles,
  queuedBeforeAccessEnded,
  rolesAt,
  rolesOnWorkOrder,
  siteVisibleTo,
} from "./access.ts";
import { raisedForGuest, withRaisedBy } from "./agent-fields.ts";
import { holdAiSettings } from "./ai.ts";
import {
  type DowntimeError,
  insertAssetDowntime,
  lockStopsOn,
} from "./asset-downtime.ts";
import {
  type AssetCommandError,
  assetCreateValues,
  insertAsset,
  readNewAsset,
  type SeenOnDevice,
} from "./assets.ts";
import type { Identity } from "./auth.ts";
import {
  applyChecklistResult,
  applyChecklistSignoff,
  workOrderCreateAction,
} from "./checklists.ts";
import {
  acceptsDraft,
  type CloseOutDrafting,
  checkCloseOutEdit,
  NO_DRAFTING,
} from "./close-out.ts";
import { hiddenDraftsAt } from "./close-out-draft.ts";
import {
  applyComment,
  applyCommentVersion,
  commentId,
  commentOwner,
  commentPhotos,
} from "./comments.ts";
import {
  conflictViewSql,
  conflictVisibility,
  holdUndo,
  releaseUndo,
  reviewPurchaseOrderSql,
  reviewPurchaseVisibleSql,
  undoLeft,
  undoWindow,
} from "./conflicts.ts";
import { copyDefaultPms } from "./default-pm-copies.ts";
import { reviewDocumentNote } from "./documents.ts";
import {
  emitEvent,
  emitPlanChanges,
  emitWorkOrderCreated,
  readWorkPlan,
} from "./events.ts";
import {
  applyFindingRecheck,
  applyFindingResponse,
  keptWorkOf,
} from "./findings.ts";
import { applyFlagCommand, type FlagCommandError } from "./flags.ts";
import {
  parseMeterReading,
  recordMeterReading,
  settleLateReading,
} from "./meters.ts";
import {
  type createNameplateProofs,
  processNameplateProofs,
} from "./nameplate.ts";
import { applyOtherCost } from "./other-cost.ts";
import {
  approveBinCount,
  assignedGuestCount,
  postLiveBinCount,
  reverseReplayedCount,
} from "./part-count-posting.ts";
import { parsePartMovement, parsePartRecharge } from "./part-movement-input.ts";
import {
  applyPartMovement,
  partRechargeTarget,
  pendingPartMovement,
} from "./part-movements.ts";
import { lockPartReservations } from "./part-reservation-store.ts";
import type { TransferError } from "./part-transfers.ts";
import { lockPmOrdersOnMeter, type PmError } from "./pms.ts";
import type {
  PurchaseOrderRead,
  ReadablePurchaseCommentOrders,
} from "./purchasing.ts";
import { sendOfflineRequest } from "./requests.ts";
import { applyCheckpointResult, routeEntryAsset } from "./route-checkpoints.ts";
import {
  parseSyncedSerialInspection,
  parseSyncedSerialRemoval,
  recordSerialRemoval,
  writeSerialInspection,
} from "./serial-spare-inspection-store.ts";
import {
  adapterFor,
  lockAssets,
  type PullRules,
  type PullSql,
  type RestrictedPull,
  serialInspectionOrder,
  UUID_TEXT,
} from "./sync/index.ts";
import {
  applyTemporaryFix,
  arrivalOf,
  temporaryFixOf,
} from "./temporary-fixes.ts";
import type { TriageCommandError } from "./triage.ts";
import { REVIEW_UNDO_GRACE_MS, REVIEW_UNDO_TRIP_MS } from "./undo-time.ts";
import { approvalRefusedStart, toldOf } from "./work-order-approval-reads.ts";
import { askForApproval, ruledWorkOf } from "./work-order-approvals.ts";
import { applyTimeEntry, switchTimersForStart } from "./work-order-time.ts";
import {
  applyWorkOrderCommand,
  givenPriority,
  type WorkOrderCommandError,
  refusal as workOrderRefusal,
} from "./work-orders.ts";

export class PhoneUpdateRequired extends Error {}

/**
 * The person's access ended while their push was on its way: a session
 * whose access ended uploads nothing more (Foundation rule 8). The route
 * answers 401 `signed_out`.
 */
export class AccessEnded extends Error {
  override name = "AccessEnded";
}

/** A guest whose access Hum ended, as the session it ended names them (#177). */
export interface EndedGuest extends Identity {
  site_id: string;
}

export interface SyncService {
  /** Applies each change once, in order, each in its own transaction. */
  push(who: Identity, changes: Change[]): Promise<Receipt[]>;
  pull(who: Identity, request: PullRequest): Promise<PullResponse>;
  /**
   * Makes final every late entry decision whose Undo time is over on Hum's
   * clock (#77): applies an accepted entry as its author's change, or opens
   * the entry again when it no longer applies. Push, pull and the inbox
   * read call it first; the server also runs it on a timer. Answers how
   * many it made final or opened again.
   */
  finalizeDue(): Promise<number>;
  /**
   * Keeps the queued assigned work of a guest whose access ended on its own
   * (#177, Roles rule 8), sent with the session their access ended: each
   * change made for a work order still assigned to them, of a kind a guest
   * makes there (no files: their bytes can't follow), queued before the end,
   * goes whole to the review queue. A meter reading is also recorded as a
   * held physical fact, excluded from forecasts until accepted. Its receipt names the
   * entry only, never the record. Every other change gets no receipt and
   * stays on the phone.
   */
  pushEndedGuest(who: EndedGuest, changes: Change[]): Promise<Receipt[]>;
  /**
   * Pauses or resumes the Undo time of the person's pending late entry
   * decision from the browser that made it, like a clash choice's hold.
   */
  holdReviewUndo(
    who: Identity,
    reviewId: string,
    changeId: string,
    hold: boolean,
  ): Promise<
    | { left_ms: number; held: boolean }
    | { error: "not_found" | "undo_unavailable" }
  >;
}

export { REVIEW_UNDO_GRACE_MS, REVIEW_UNDO_TRIP_MS };

/** The actor that opens a late entry again when its accepted change no longer applies. */

const REVIEW_ACTOR = "system:review-queue";

/**
 * How far past the end of a guest's access their device's clock may put a
 * queued change before the ended guest intake refuses it (#177): phone
 * clocks disagree by minutes (WO rule 18's own allowance).
 */
const DEVICE_SKEW_MS = 5 * 60 * 1000;

/** How many due decisions one call makes final, so a backlog never holds up a sync. */
const FINALIZE_BATCH = 50;

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

function ident(name: string): string {
  if (!IDENTIFIER.test(name)) throw new Error(`invalid identifier: ${name}`);
  return `"${name}"`;
}

function scopeColumn(entry: SyncedTable): string {
  return entry.scope === "self" ? "id" : "site_id";
}

function inSite(entry: SyncedTable, site: string): string {
  return entry.scope === "organisation"
    ? `x.organisation_id = (SELECT organisation_id FROM site WHERE id = ${site})`
    : `x.${scopeColumn(entry)} = ${site}`;
}

/** Why the change's data or a rule stopped it, or null for a fault of Hum's own. */
function refusedFor(err: unknown): string | null {
  const refused = workOrderRefusal(err);
  if (refused) return refused.error;
  return err instanceof pg.DatabaseError &&
    (err.code?.startsWith("22") ||
      err.code?.startsWith("23") ||
      err.code === "P0001")
    ? err.message
    : null;
}

function refuse(
  change: Change,
  reason: RefusalReason,
  detail?: string,
): Receipt {
  return {
    change_id: change.change_id,
    outcome: "refused",
    reason,
    ...(detail ? { detail } : {}),
  };
}

type JsonRow = Record<string, Json> & {
  version: number;
  field_versions: Record<string, number>;
  deleted_at: string | null;
};

interface Cursor {
  txidFloor: bigint;
  after: string | null;
  nextTxidFloor: bigint | null;
}

const START: Cursor = { txidFloor: 0n, after: null, nextTxidFloor: null };

/**
 * The sync_seq a page starts after. Once a first download is done, that is at
 * least `baseSeq`: rows up to it were there when this install got its sync
 * identity, and after a restore their transaction IDs mean nothing here.
 */
function pageAfter(cursor: Cursor, baseSeq: bigint): string | null {
  if (cursor.txidFloor === START.txidFloor) return cursor.after;
  const after = BigInt(cursor.after ?? 0);
  return String(after > baseSeq ? after : baseSeq);
}

/**
 * Flag photos are up to about 1 MB of base64 each (#98), so one pull carries
 * at most six, about 8.4 MB, whatever its page size; the rest come on the
 * pulls after it.
 */
export const PHOTO_PAGE_LIMIT = 6;
const PHOTO_TABLE = "equipment_flag_photo";

function encodeCursor(epoch: string, c: Cursor): string {
  return `${epoch}:${c.txidFloor}.${c.after ?? ""}.${c.nextTxidFloor ?? ""}`;
}

const XID8_MAX = 2n ** 64n - 1n;
const INT8_MAX = 2n ** 63n - 1n;
const ENCODED_CURSOR =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(0|[1-9]\d*)\.(?:\.|(0|[1-9]\d*)\.(0|[1-9]\d*))$/;

function decodeCursor(
  text: string,
): { epoch: string; cursor: Cursor } | undefined {
  const [, epoch, floor, after, next] = ENCODED_CURSOR.exec(text) ?? [];
  if (
    epoch === undefined ||
    floor === undefined ||
    BigInt(floor) > XID8_MAX ||
    BigInt(after ?? 0) > INT8_MAX ||
    BigInt(next ?? 0) > XID8_MAX
  )
    return undefined;
  return {
    epoch,
    cursor: {
      txidFloor: BigInt(floor),
      after: after ?? null,
      nextTxidFloor: next === undefined ? null : BigInt(next),
    },
  };
}

// Refresh every cached conflict when its payload shape or access changes,
// and every flag when the person starts or stops handling flags (#98).
// `members-v1`: phones pull the site's members from #157, rows written long
// before their cursor included.
function siteReaderCursorEpoch(
  epoch: string,
  visibility: ReturnType<typeof conflictVisibility>,
  handlesFlags: boolean,
  commentHistory: boolean,
  purchaseOrders: readonly string[],
  hiddenDrafts: readonly string[],
): string {
  return epochOf(
    `${epoch}:conflicts-v2:members-v1:record-keys-v2:comments-v1:labour-setting-v1:${commentHistory}:${visibility}${handlesFlags ? ":flags-all" : ""}${purchaseOrders.length ? `:purchase-comments:${purchaseOrders.join(",")}` : ""}${hiddenDraftsView(hiddenDrafts)}`,
  );
}

/**
 * The close-out drafts Hum hides (#1800), by id. Switching AI changes no
 * draft's row, so a phone that holds one downloads the site again to lose it,
 * and again to get it back.
 */
const hiddenDraftsView = (ids: readonly string[]) =>
  ids.length ? `:hidden-drafts:${ids.join(",")}` : "";

/** A guest's view (#176): the work orders assigned to them, by id. */
function guestViewEpoch(
  epoch: string,
  assigned: string,
  hiddenDrafts: readonly string[],
): string {
  return epochOf(
    `${epoch}:guest-v4:${assigned}${hiddenDraftsView(hiddenDrafts)}`,
  );
}

/** Rows of a page without the drafts its reader may not see. */
const withoutDrafts = <T extends { table_name: string; row: ServerRow }>(
  rows: readonly T[],
  hidden: readonly string[],
) =>
  rows.filter(
    (r) => r.table_name !== "closeout_draft" || !hidden.includes(r.row.id),
  );

/**
 * A Requester's view (#287): their own requests and the work orders those
 * became, by id. When a request is approved or merged into a work order the
 * epoch changes, so the phone downloads the site again and the work order's
 * status arrives even if the work order itself did not change.
 */
function requesterViewEpoch(
  epoch: string,
  personId: string,
  linked: string,
): string {
  return epochOf(`${epoch}:requester-v5:${personId}:${linked}`);
}

function epochOf(view: string): string {
  const hex = createHash("sha256").update(view).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function changedSinceSeenAndDiffers(
  seenVersion: number | undefined,
  serverVersion: number,
  serverValue: Json | undefined,
  clientValue: Json,
): boolean {
  return (
    (seenVersion === undefined || serverVersion > seenVersion) &&
    !isDeepStrictEqual(serverValue, clientValue)
  );
}

function commandRefusal(
  change: Change,
  result:
    | AssetCommandError
    | DowntimeError
    | WorkOrderCommandError
    | PmError
    | TriageCommandError
    | TransferError
    | TemporaryFixRefusal,
): Receipt {
  switch (result.error) {
    case "not_found":
      return refuse(change, "unknown_record");
    case "wrong_site":
      return refuse(change, "wrong_site");
    case "role_refused":
      return refuse(change, "not_allowed");
    case "invalid":
      return refuse(
        change,
        "invalid",
        "field" in result ? `${result.field}_invalid` : "invalid",
      );
    default:
      return refuse(change, "invalid", result.error);
  }
}

function flagRefusal(change: Change, result: FlagCommandError): Receipt {
  switch (result.error) {
    case "not_found":
      return refuse(change, "unknown_record");
    case "wrong_site":
      return refuse(change, "wrong_site");
    case "role_refused":
    case "flag_not_raiser":
      return refuse(change, "not_allowed", result.error);
    case "invalid":
      return refuse(change, "invalid", `${result.field}_${result.problem}`);
    default:
      return refuse(change, "invalid", result.error);
  }
}

async function createReviewedAsset(
  tx: ActorTx,
  personId: string,
  change: Change,
  proofs: ReturnType<typeof createNameplateProofs>,
) {
  const input = readNewAsset(change.fields);
  if ("error" in input) return input;
  const stored = assetCreateValues(change.site_id, input);
  if ("error" in stored) return stored;
  return insertAsset(
    tx,
    personId,
    change.record_id,
    stored,
    proofs,
    change.nameplate,
  );
}

/** A device's fields as pg sends them: a list as JSON (jsonb), never a Postgres array. */
function forDb(fields: Record<string, Json>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).map(([k, v]) => [
      k,
      Array.isArray(v) ? JSON.stringify(v) : v,
    ]),
  );
}

function storedPayload(change: Change): string {
  if (change.table !== "media") return JSON.stringify(change);
  // Peaks go with the recording. The permanent sync log and the late Review
  // entry it feeds carry only the fields needed to replay the attachment.
  const fields = { ...change.fields };
  delete fields.peaks;
  return JSON.stringify({ ...change, fields });
}

/**
 * The time a device says it made a change, or null when it isn't a time
 * Hum can keep. A time later than when Hum received it is kept as sent;
 * the trail shows the received time and says the clock was ahead. It is a
 * `Date`, and the database gets it whole (`DeviceTime`).
 */
export function deviceTime(madeAt: string): Date | null {
  const time = readDeviceTime(madeAt);
  const year = time?.getUTCFullYear() ?? 0;
  return year < 2000 || year > 9999 ? null : time;
}

type WritableTable = Extract<SyncedTable, { needs: unknown }>;

type ConflictRecord = {
  id: string;
  site_id: string;
  table_name: string;
  record_id: string;
  field: string;
  client_value: Json;
  client_person_id: string;
  client_device_id: string;
  status: "open" | "resolved";
  resolution: string | null;
  reject_reason: string | null;
  resolved_by: string | null;
  resolved_at: Date | null;
  resolved_change_id: string | null;
  undo_until: Date | null;
  undo_held_until: Date | null;
  route: "conflict_inbox" | "review_queue";
  late_reason: LateReason | null;
  late_choice: Json;
  change_id: string;
  version: number;
  field_versions: Record<string, number>;
};

/** A decided late entry whose Undo time hasn't been made final (`0017_review_undo.sql`). */
function lifecycleOf(record: JsonRow | undefined): string | null {
  const value = record?.state ?? record?.status;
  return typeof value === "string" ? value : null;
}

function pendingDecision(c: ConflictRecord): boolean {
  return (
    c.route === "review_queue" &&
    c.status === "resolved" &&
    c.undo_until !== null
  );
}

/** Why a change is late, and since when by Hum's clock; null when it isn't. */
type Lateness = { reason: LateReason; at: Date } | null;

/** The author as Hum holds them while their push is applied (locked FOR SHARE). */
interface Author {
  access_generation: number;
}

/**
 * The work order a change acts on, where a guest assigned to it may make the
 * change (#176): a move, a close-out edit or confirm, their own time, a photo
 * or recording. Null for every other change, so a guest's grant never
 * reaches it.
 */
async function guestWorkOrderOf(
  tx: ActorTx,
  change: Change,
  person = tx.actor,
): Promise<string | null> {
  return adapterFor(change.table).access.guestWorkOrder(tx, change, person);
}

/** What a change needs: its registry row, or what its table names instead. */
function needsOf(entry: WritableTable, change: Change) {
  return (
    adapterFor(change.table).push.needs(change) ?? needsFor(entry, change.op)
  );
}

function replayPayload({
  before_restore: _history,
  queued_install: _install,
  ...payload
}: Change) {
  return payload;
}

/**
 * A late change over the record version its reviewer saw: nothing clashes and
 * every field is written, also from before a restore.
 */
function asReviewed(sent: Change, record: JsonRow | undefined): Change {
  return { ...replayPayload(sent), base: record?.field_versions ?? {} };
}

/** Whether a replay must be the very change Hum stored. */
function exactReplay(change: Change): boolean {
  return adapterFor(change.table).push.exactReplay(change);
}

/**
 * The roles a change is judged by: the person's roles at the change's site,
 * or a guest's grant on the work order it acts on when it is assigned to them.
 */
async function rolesForChange(
  tx: ActorTx,
  who: Identity,
  change: Change,
): Promise<HeldRoles> {
  const order = await guestWorkOrderOf(tx, change);
  if (order) {
    const found = await tx.client.query(
      "SELECT 1 FROM work_order WHERE id = $1 AND site_id = $2",
      [order, change.site_id],
    );
    if (found.rowCount)
      return rolesOnWorkOrder(tx.client, who.person_id, {
        id: order,
        site_id: change.site_id,
      });
  }
  return rolesAt(tx.client, who.person_id, change.site_id);
}

/** A read-only projection in a restricted pull, kept on the phone as `name`. */
interface RestrictedView {
  name: string;
  from: string;
  where: string;
  row: string;
}

/**
 * What a Requester's phone keeps beside their own requests (#287, product
 * lead's calls 3 and 4): every label at the site, as the public form shows
 * it to anyone who scans (name, code and the places above it, never a photo,
 * type or anything else), so the form fills offline and My requests names
 * each request's place; and the status of the work orders their requests
 * became (WO rule 3), nothing else of them. The phone keeps these as
 * `request_label` and `request_work_order`, apart from the `asset`,
 * `location` and `work_order` records a member reads, so no record page or
 * list opens from them.
 */
const REQUESTER_VIEWS: readonly RestrictedView[] = [
  {
    name: "request_label",
    from: "location",
    where: "x.site_id = $1",
    row: `jsonb_build_object('id', x.id, 'site_id', x.site_id, 'kind', 'location',
      'name', x.name, 'name_message_key', x.name_message_key, 'code', x.code,
      'parent_id', x.parent_id, 'location_id', NULL,
      'requests_paused', x.requests_paused, 'deleted_at', coalesce(x.deleted_at,x.undone_at),
      'version', x.version, 'field_versions', '{}'::jsonb)`,
  },
  {
    name: "request_label",
    from: "asset",
    where: "x.site_id = $1",
    row: `jsonb_build_object('id', x.id, 'site_id', x.site_id, 'kind', 'asset',
      'name', x.name, 'name_message_key', NULL, 'code', x.code,
      'parent_id', x.parent_id, 'location_id', x.location_id,
      'requests_paused', x.requests_paused,
      'deleted_at', coalesce(x.deleted_at, x.undone_at),
      'version', x.version, 'field_versions', '{}'::jsonb)`,
  },
  {
    name: "request_work_order",
    from: "work_order",
    where: `x.site_id = $1 AND x.id IN (SELECT r.work_order_id FROM request r
      WHERE r.site_id = $1 AND r.created_by = $5::text AND r.deleted_at IS NULL)`,
    row: `jsonb_build_object('id', x.id, 'site_id', x.site_id, 'status', x.status,
      'deleted_at', x.deleted_at, 'version', x.version,
      'field_versions', '{}'::jsonb)`,
  },
];

async function setReason(tx: ActorTx, reason: string): Promise<void> {
  await tx.client.query("SELECT set_config('hum.reason', $1, true)", [reason]);
}

async function lockChange(tx: ActorTx, changeId: string): Promise<void> {
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
    [changeId],
  );
}

async function storedChange(
  tx: ActorTx,
  changeId: string,
): Promise<
  | { response: Receipt; person_id: string; device_id: string; payload: Change }
  | undefined
> {
  const prior = await tx.client.query<{
    response: Receipt;
    person_id: string;
    device_id: string;
    payload: Change;
  }>(
    "SELECT response, person_id, device_id, payload FROM sync_change WHERE change_id = $1",
    [changeId],
  );
  return prior.rows[0];
}

function isRequestCreate(change: Change): boolean {
  return change.table === "request" && change.op === "create";
}

/** The priority Hum gives a work order a device made (WO rule 6), or null with no urgency. */
async function workOrderGiven(
  tx: ActorTx,
  change: Change,
): Promise<Record<string, unknown> | null> {
  const { urgency, asset_id } = change.fields;
  if (!isUrgency(urgency)) return null;
  return givenPriority(
    tx.client,
    change.site_id,
    typeof asset_id === "string" ? asset_id : null,
    urgency,
    deviceTime(change.made_at),
  );
}

export function createSyncService({
  pool,
  registry = SYNC_REGISTRY,
  pageSize = 500,
  photoPageLimit = PHOTO_PAGE_LIMIT,
  now = Date.now,
  proofs = processNameplateProofs,
  drafting = NO_DRAFTING,
  readablePurchaseCommentOrders,
  purchaseOrderRead,
}: {
  pool: Pool;
  purchaseOrderRead?: PurchaseOrderRead;
  readablePurchaseCommentOrders?: ReadablePurchaseCommentOrders;
  proofs?: ReturnType<typeof createNameplateProofs>;
  /**
   * Whether a site drafts close-outs (#165): the Complete gate asks it, and
   * each pull tells the phone which of its sites do.
   */
  drafting?: CloseOutDrafting;
  registry?: readonly SyncedTable[];
  pageSize?: number;
  /** The most flag photos one pull carries, across every site's page. */
  photoPageLimit?: number;
  /** The server's clock, for the Undo time. */
  now?: () => number;
}): SyncService {
  const tables = new Map(registry.map((t) => [t.table, t]));

  async function history(
    tx: ActorTx,
    table: string,
    recordId: string,
    field: string,
    versions: number[],
  ): Promise<Map<number, { value: Json; by: string }>> {
    const res = await tx.client.query<{
      version: number;
      value: Json;
      created_by: string;
    }>(
      `SELECT DISTINCT ON (version) (after_value ->> 'version')::int AS version,
              after_value -> $3 AS value, created_by
       FROM audit_entry
       WHERE table_name = $1 AND record_id = $2
         AND (after_value ->> 'version')::int = ANY ($4::int[])
       ORDER BY version, id DESC`,
      [table, recordId, field, versions],
    );
    return new Map(
      res.rows.map((r) => [r.version, { value: r.value, by: r.created_by }]),
    );
  }

  /**
   * Whether an automation rule made this version of the record. A rule only
   * fills what nobody has set, so a person's late change to the same field
   * has nobody to clash with and stands (Automation rules 4 and 10).
   */
  async function setByRule(
    tx: ActorTx,
    table: string,
    recordId: string,
    version: number,
  ): Promise<boolean> {
    const { rows } = await tx.client.query<{ rule: string | null }>(
      `SELECT caused_by_rule AS rule FROM audit_entry
       WHERE table_name = $1 AND record_id = $2
         AND (after_value ->> 'version')::int = $3
       ORDER BY id DESC LIMIT 1`,
      [table, recordId, version],
    );
    return !!rows[0]?.rule;
  }

  async function update(
    tx: ActorTx,
    who: Identity,
    entry: SyncedTable,
    change: Change,
    row: JsonRow,
    late = false,
  ): Promise<Receipt> {
    const write: Record<string, Json> = {};
    const clashes: Array<{ field: string; base: number; server: number }> = [];
    // Undoing an import took the record away before this reached Hum (#1478).
    // It has no page to show the edit on, so a person settles every value.
    const gone =
      (entry.table === "asset" || entry.table === "location") &&
      Boolean(row.deleted_at ?? row.undone_at);
    // A person is already settling a late one, and accepting it would write nothing.
    if (gone && late) return refuse(change, "unknown_record");
    for (const [field, value] of Object.entries(change.fields)) {
      const server = row.field_versions[field] ?? 0;
      const base = change.base[field] ?? 0;
      if (
        changedSinceSeenAndDiffers(
          gone || change.before_restore ? undefined : base,
          server,
          row[field],
          value,
        ) &&
        (gone ||
          change.before_restore ||
          !(await setByRule(tx, entry.table, change.record_id, server)))
      )
        clashes.push({ field, base, server });
      else if (!gone) write[field] = value;
    }

    let current: Pick<RecordFields, "version" | "field_versions"> = row;
    if (Object.keys(write).length > 0) {
      // A locked week's change record reads the reason from this write.
      const reason = change.reason?.trim();
      if (reason) await setReason(tx, reason);
      // A plan change from a phone tells whoever it puts on the work, or
      // whose day or shift it moves (Notifications rule 3).
      const before =
        entry.table === "work_order" &&
        Object.keys(write).some((f) =>
          (planFields as readonly string[]).includes(f),
        )
          ? await readWorkPlan(tx.client, change.record_id)
          : null;
      current = await updateRecord(
        tx,
        entry.table,
        change.record_id,
        forDb(write),
      );
      if (before) await emitPlanChanges(tx, change.record_id, before);
      if (entry.table === "work_order")
        await askForApproval(tx, change.record_id, ruledWorkOf(row));
      if (reason) await setReason(tx, "");
    }

    const conflicts: ConflictRef[] = [];
    for (const clash of clashes) {
      const baseVersion = Math.max(clash.base, 1);
      const seen = await history(
        tx,
        entry.table,
        change.record_id,
        clash.field,
        [baseVersion, clash.server],
      );
      const conflict = await createRecord<RecordFields>(tx, "sync_conflict", {
        site_id: change.site_id,
        table_name: entry.table,
        record_id: change.record_id,
        field: clash.field,
        base_value: JSON.stringify(seen.get(baseVersion)?.value ?? null),
        server_value: JSON.stringify(row[clash.field] ?? null),
        client_value: JSON.stringify(change.fields[clash.field] ?? null),
        base_field_version: clash.base,
        server_field_version: clash.server,
        server_updated_by: seen.get(clash.server)?.by ?? row.updated_by,
        client_person_id: who.person_id,
        client_device_id: who.device_id,
        change_id: change.change_id,
      });
      conflicts.push({ id: conflict.id, field: clash.field });
      await emitEvent(tx, {
        kind: "conflict_waiting",
        siteId: change.site_id,
        recordId: conflict.id,
        payload: { table_name: entry.table, record_id: change.record_id },
      });
    }

    const outcome =
      conflicts.length === 0
        ? "applied"
        : Object.keys(write).length > 0
          ? "merged"
          : "conflict";
    return {
      change_id: change.change_id,
      outcome,
      record_version: current.version,
      field_versions: current.field_versions,
      conflicts,
    };
  }

  async function createAndStart(
    tx: ActorTx,
    who: Identity,
    change: Change,
    start: OnTheSpotStart,
  ): Promise<Receipt> {
    const { site_id: site, record_id: id, fields } = change;
    const held = await rolesAt(tx.client, who.person_id, site);
    if (!held.site.includes("Technician") || start.person_id !== who.person_id)
      return refuse(change, "not_allowed");
    const allowed = [
      "title",
      "asset_id",
      "location_id",
      "work_type",
      "urgency",
    ];
    const extra = Object.keys(fields).find((key) => !allowed.includes(key));
    if (extra) return refuse(change, "field_not_writable", extra);
    if (fields.work_type !== "breakdown" && fields.work_type !== "safety")
      return refuse(change, "invalid", "work_order_start_status");
    if (typeof fields.asset_id !== "string" || !UUID_TEXT.test(fields.asset_id))
      return refuse(change, "invalid", "work_order_asset_missing");

    if (typeof fields.title !== "string" || titleProblem(fields.title))
      return refuse(change, "invalid", "title_invalid");
    if (
      typeof fields.location_id !== "string" ||
      !UUID_TEXT.test(fields.location_id)
    )
      return refuse(change, "invalid", "work_order_location_missing");
    const madeAt = deviceTime(change.made_at);
    const at = new Date(
      Math.min(madeAt?.getTime() ?? Date.now(), Date.now()),
    ).toISOString();
    await setAuditContext(tx, { role: { role: "Technician", company: false } });
    const switchedAt = await switchTimersForStart(
      tx,
      site,
      who.person_id,
      at,
      start.timer_snapshot,
    );
    // Concurrent reports of the same stopped machine share its open interval.
    await lockStopsOn(tx, fields.asset_id);
    await tx.client.query(
      "SELECT id FROM asset WHERE id = $1 AND site_id = $2 FOR UPDATE",
      [fields.asset_id, site],
    );
    const given = await workOrderGiven(tx, change);
    if (!given) return refuse(change, "invalid", "urgency_invalid");
    const startCheck = checkWorkOrderStart({
      from: null,
      to: "in_progress",
      hasStarted: false,
      readiness: [],
    });
    if ("error" in startCheck) return commandRefusal(change, startCheck);
    const order = await createRecord(tx, "work_order", {
      ...fields,
      ...given,
      id,
      site_id: site,
      status: "in_progress",
      unplanned: true,
      lead_id: who.person_id,
    });
    await emitWorkOrderCreated(tx, id, { onTheSpot: true });
    await askForApproval(tx, id, null);
    const timer = await applyTimeEntry(
      tx,
      who.person_id,
      id,
      { id, kind: "start", at },
      { siteId: site, madeAt },
    );
    if ("error" in timer) return commandRefusal(change, timer);
    if (switchedAt) {
      const stop = await applyTimeEntry(
        tx,
        who.person_id,
        id,
        { kind: "stop", at: switchedAt, reason: "switched" },
        { siteId: site, madeAt },
      );
      if ("error" in stop) return commandRefusal(change, stop);
    }
    let sharedStop: string | undefined;
    if (start.machine_stopped) {
      const stop = await insertAssetDowntime(
        tx,
        who.person_id,
        site,
        id,
        {
          asset_id: fields.asset_id,
          work_order_id: id,
          stopped_at: at,
          restarted_at: null,
          planned: "unknown",
          start_uncertain: false,
        },
        { madeAt, share: "open" },
      );
      if ("error" in stop) return commandRefusal(change, stop);
      if (stop.row.id !== id) sharedStop = stop.row.id;
    }
    return {
      change_id: change.change_id,
      outcome: "applied",
      ...(sharedStop && { downtime_id: sharedStop }),
      record_version: order.version,
      field_versions: order.field_versions,
      conflicts: [],
    };
  }

  async function apply(
    tx: ActorTx,
    who: Identity,
    entry: SyncedTable,
    change: Change,
    { late = false }: { late?: boolean } = {},
  ): Promise<Receipt> {
    if (
      change.on_the_spot &&
      change.op === "create" &&
      entry.table === "work_order"
    )
      return createAndStart(tx, who, change, change.on_the_spot);
    if (
      change.op === "create" &&
      (entry.table === "comment" || entry.table === "comment_version")
    ) {
      const write =
        entry.table === "comment" ? applyComment : applyCommentVersion;
      const result = await write(tx, {
        id: change.record_id.toLowerCase(),
        site: change.site_id,
        fields: change.fields,
        madeAt: deviceTime(change.made_at),
        offline: change.made_offline === true,
        purchaseOrderRead,
        photos: commentPhotos(change.fields.photos) ?? [],
      });
      if ("error" in result)
        return refuse(
          change,
          result.error === "role_refused"
            ? "not_allowed"
            : result.error === "not_found"
              ? "unknown_record"
              : "invalid",
          result.detail,
        );
      return {
        change_id: change.change_id,
        outcome: "applied",
        record_version: 1,
        field_versions:
          entry.table === "comment_version" ? { number: result.number } : {},
        conflicts: [],
      };
    }
    if (entry.table === "serial_spare_repair_cycle") {
      const removal = parseSyncedSerialRemoval(change.fields);
      if (!removal) return refuse(change, "invalid", "bad_request");
      const result = await recordSerialRemoval(
        tx,
        change.site_id,
        change.record_id,
        removal.issueId,
        removal.orderId,
        late,
      );
      if (result.error)
        return refuse(
          change,
          result.error === "role_refused"
            ? "not_allowed"
            : result.error === "not_found"
              ? "unknown_record"
              : "invalid",
          result.error,
        );
      const row = await versionOf(tx, entry.table, change.record_id);
      return {
        change_id: change.change_id,
        outcome: "applied",
        record_version: row.version,
        field_versions: row.field_versions,
        conflicts: [],
      };
    }
    if (entry.table === "serial_spare_action") {
      const inspection = parseSyncedSerialInspection(
        change.record_id,
        change.fields,
      );
      if (!inspection) return refuse(change, "invalid", "bad_request");
      const result = await writeSerialInspection(
        tx,
        change.site_id,
        inspection,
      );
      if (result.kind === "deny")
        return refuse(
          change,
          result.reason === "forbidden"
            ? "not_allowed"
            : result.reason === "not_found"
              ? "unknown_record"
              : "invalid",
          result.reason,
        );
      const row = await versionOf(tx, entry.table, change.record_id);
      return {
        change_id: change.change_id,
        outcome: "applied",
        record_version: row.version,
        field_versions: row.field_versions,
        conflicts: [],
      };
    }
    if (change.op === "create" && entry.table === "work_order_time")
      return timeEntry(tx, who, change, late);
    if (change.op === "create" && CHECKLIST_TABLES.includes(entry.table))
      return checklistEntry(tx, who, entry, change, late);
    if (
      change.op === "create" &&
      (entry.table === "checklist_finding_response" ||
        entry.table === "checklist_finding_recheck")
    )
      return findingEntry(tx, who, entry, change, late);
    if (change.op === "create" && entry.table === "temporary_fix_record")
      return temporaryFixEntry(tx, change, late);
    if (change.op === "create" && entry.table === "work_order_other_cost")
      return otherCostEntry(tx, who, change, late);
    if (change.op === "create" && entry.table === "asset_downtime") {
      const input = newAssetDowntimeOf(change.fields);
      if (!input) return refuse(change, "invalid", "downtime_times_invalid");
      const result = await insertAssetDowntime(
        tx,
        who.person_id,
        change.site_id,
        change.record_id,
        input,
        {
          madeAt: deviceTime(change.made_at),
          // A phone from before #1734 can't follow its stop into another one.
          ...(change.fields.planned !== undefined && { share: "over" }),
        },
      );
      if ("error" in result) return commandRefusal(change, result);
      return {
        change_id: change.change_id,
        outcome: "applied",
        ...(result.row.id !== change.record_id && {
          downtime_id: result.row.id,
        }),
        record_version: result.row.version,
        field_versions: result.row.field_versions,
        conflicts: [],
      };
    }
    if (
      entry.table === "work_order_closeout" &&
      (change.op === "create" || change.op === "update")
    )
      return closeOutEdit(tx, who, entry, change);
    if (change.op === "create") {
      const given =
        entry.table === "work_order" ? await workOrderGiven(tx, change) : {};
      if (given === null) return refuse(change, "invalid", "urgency_invalid");
      if (entry.table === "work_order") {
        // A Planner makes any; a person on the work, a step's follow-up (#171).
        const held = await rolesAt(tx.client, who.person_id, change.site_id);
        const { follow_up_of, follow_up_step_id } = change.fields;
        const allowed = await workOrderCreateAction(
          tx,
          held,
          who.person_id,
          change.site_id,
          {
            ...(typeof follow_up_of === "string" ? { follow_up_of } : {}),
            ...(typeof follow_up_step_id === "string"
              ? { follow_up_step_id }
              : {}),
            planned_headcount: change.fields.planned_headcount,
            labour_hours_override: change.fields.labour_hours_override,
          },
          {
            madeAt: deviceTime(change.made_at),
            offline: change.made_offline === true,
          },
        );
        if ("error" in allowed) return commandRefusal(change, allowed);
        await actAs(tx, held, allowed.action, {
          siteId: change.site_id,
          madeAt: deviceTime(change.made_at),
        });
      }
      const created = change.nameplate
        ? await createReviewedAsset(tx, who.person_id, change, proofs)
        : await createRecord(tx, entry.table, {
            ...forDb(change.fields),
            ...given,
            id: change.record_id,
            ...(entry.scope === "site_id" ? { site_id: change.site_id } : {}),
          });
      if ("error" in created) return refuse(change, "invalid", created.error);
      if (entry.table === "asset" && !change.nameplate)
        await copyDefaultPms(tx, created.id);
      if (entry.table === "work_order") {
        await emitWorkOrderCreated(tx, created.id);
        await askForApproval(tx, created.id, null);
      }
      if (entry.table === "equipment_flag")
        await emitEvent(tx, {
          kind: "equipment_flagged",
          siteId: change.site_id,
          recordId: created.id,
        });
      return {
        change_id: change.change_id,
        outcome: "applied",
        record_version: created.version,
        field_versions: created.field_versions,
        conflicts: [],
      };
    }

    const found = await tx.client.query<{ row: JsonRow; scope: string }>(
      `SELECT to_jsonb(t) AS row, t.${scopeColumn(entry)}::text AS scope
       FROM ${ident(entry.table)} t WHERE t.id = $1 FOR NO KEY UPDATE`,
      [change.record_id],
    );
    const record = found.rows[0];
    if (!record) return refuse(change, "unknown_record");
    if (record.scope !== change.site_id) return refuse(change, "wrong_site");
    // Undoing its import took the order away before this reached Hum (#1489).
    if (entry.table === "work_order" && record.row.undone_at !== null)
      return refuse(change, "unknown_record");

    if (change.op === "update")
      return update(tx, who, entry, change, record.row, late);

    const removed =
      record.row.deleted_at === null
        ? await removeRecord(tx, entry.table, change.record_id)
        : record.row;
    return {
      change_id: change.change_id,
      outcome: "applied",
      record_version: removed.version,
      field_versions: removed.field_versions,
      conflicts: [],
    };
  }

  /**
   * A person's own time from a device (#158): a timer start or stop at the
   * time the phone gives, or time added by hand. Kept as entered, never
   * trimmed. Time that arrives late waits in the review queue (WO rule 18);
   * `late` is an accepted one, filed even on a Closed or Cancelled work
   * order. Otherwise a refusal shows on the phone as Needs review.
   */
  async function timeEntry(
    tx: ActorTx,
    who: Identity,
    change: Change,
    late: boolean,
  ): Promise<Receipt> {
    const {
      work_order_id,
      person_id,
      kind,
      started_at,
      ended_at,
      stop_reason,
    } = change.fields;
    const parsed = parseTimeEntryInput({
      kind,
      ...(kind === "manual" ? { started_at, ended_at } : {}),
      ...(stop_reason === undefined ? {} : { reason: stop_reason }),
      ...("category" in change.fields
        ? { category: change.fields.category }
        : {}),
    });
    const at = kind === "start" ? started_at : ended_at;
    if (
      !parsed ||
      typeof work_order_id !== "string" ||
      (parsed.kind !== "manual" &&
        (typeof at !== "string" || deviceTime(at) === null))
    )
      return refuse(change, "invalid", "bad_request");
    if (person_id !== who.person_id)
      return refuse(change, "invalid", "work_order_time_not_own");
    const result = await applyTimeEntry(
      tx,
      who.person_id,
      work_order_id,
      {
        ...parsed,
        ...(parsed.kind === "manual" ? {} : { at: at as string }),
        id: change.record_id,
      },
      {
        siteId: change.site_id,
        madeAt: deviceTime(change.made_at),
        offline: change.made_offline === true,
        late,
        now,
      },
    );
    if ("error" in result) return commandRefusal(change, result);
    return {
      change_id: change.change_id,
      outcome: "applied",
      record_version: 1,
      field_versions: {},
      conflicts: [],
    };
  }

  /**
   * A checklist result or sign-off from a device (#171, WO rule 22): only
   * ever added, never a clash, judged by `applyChecklistResult` or
   * `applyChecklistSignoff`. One that arrives late waited in the review
   * queue; `late` is an accepted one. Otherwise a refusal shows on the phone
   * as Needs review.
   */
  async function checklistEntry(
    tx: ActorTx,
    who: Identity,
    entry: SyncedTable,
    change: Change,
    late: boolean,
  ): Promise<Receipt> {
    const { work_order_id, ...rest } = change.fields;
    if (typeof work_order_id !== "string" || !UUID_TEXT.test(work_order_id))
      return refuse(change, "invalid", "bad_request");
    const options = {
      siteId: change.site_id,
      madeAt: deviceTime(change.made_at),
      offline: change.made_offline === true,
      late,
    };
    const workOrderId = work_order_id.toLowerCase();
    let result: { error: string } | object;
    if (entry.table === "checklist_result") {
      const input = parseChecklistResultInput(rest);
      if (!input || !UUID_TEXT.test(input.step_id))
        return refuse(change, "invalid", "bad_request");
      result = await applyChecklistResult(
        tx,
        who.person_id,
        { ...input, id: change.record_id, work_order_id: workOrderId },
        options,
      );
    } else if (entry.table === "checkpoint_result") {
      const input = parseCheckpointResultInput(rest);
      if (!input) return refuse(change, "invalid", "bad_request");
      result = await applyCheckpointResult(
        tx,
        who.person_id,
        { ...input, id: change.record_id, work_order_id: workOrderId },
        options,
      );
    } else {
      const input = parseChecklistSignoffInput(rest);
      if (!input) return refuse(change, "invalid", "bad_request");
      result = await applyChecklistSignoff(
        tx,
        who.person_id,
        { ...input, id: change.record_id, work_order_id: workOrderId },
        options,
      );
    }
    if ("error" in result)
      return commandRefusal(change, result as WorkOrderCommandError);
    return {
      change_id: change.change_id,
      outcome: "applied",
      record_version: 1,
      field_versions: {},
      conflicts: [],
    };
  }

  /**
   * An answer to an inspection's finding from a device (#1701), or a recheck
   * of its reading (#1703): only ever added, judged by `applyFindingResponse`
   * or `applyFindingRecheck`. The inspection being finished
   * doesn't make it late. When someone else answered first, it is refused and
   * the phone keeps it under Needs review.
   */
  async function findingEntry(
    tx: ActorTx,
    who: Identity,
    entry: SyncedTable,
    change: Change,
    late: boolean,
  ): Promise<Receipt> {
    const { work_order_id, result_id, ...rest } = change.fields;
    if (
      typeof work_order_id !== "string" ||
      !UUID_TEXT.test(work_order_id) ||
      typeof result_id !== "string" ||
      !UUID_TEXT.test(result_id)
    )
      return refuse(change, "invalid", "bad_request");
    const ids = {
      id: change.record_id,
      work_order_id: work_order_id.toLowerCase(),
      result_id: result_id.toLowerCase(),
    };
    const options = {
      siteId: change.site_id,
      madeAt: deviceTime(change.made_at),
      offline: change.made_offline === true,
      late,
    };
    let result: { error: string } | object;
    if (entry.table === "checklist_finding_recheck") {
      const input = parseFindingRecheckInput(rest);
      if (!input) return refuse(change, "invalid", "bad_request");
      result = await applyFindingRecheck(
        tx,
        who.person_id,
        { ...input, ...ids },
        options,
      );
    } else {
      const input = parseFindingResponseInput(rest);
      if (!input) return refuse(change, "invalid", "bad_request");
      result = await applyFindingResponse(
        tx,
        who.person_id,
        { ...input, ...ids },
        options,
      );
    }
    if ("error" in result)
      return commandRefusal(change, result as WorkOrderCommandError);
    return {
      change_id: change.change_id,
      outcome: "applied",
      record_version: 1,
      field_versions: {},
      conflicts: [],
    };
  }

  /**
   * What a phone says about a temporary fix (#1726): only ever added, judged
   * by `applyTemporaryFix`. `late` is an accepted one, which reopens nothing.
   */
  async function temporaryFixEntry(
    tx: ActorTx,
    change: Change,
    late: boolean,
  ): Promise<Receipt> {
    const command = temporaryFixOf(change);
    if (!command) return refuse(change, "invalid", "bad_request");
    const result = await applyTemporaryFix(tx, change.site_id, command, now, {
      late,
      madeAt: deviceTime(change.made_at),
    });
    if ("error" in result) return commandRefusal(change, result);
    return {
      change_id: change.change_id,
      outcome: "applied",
      record_version: 1,
      field_versions: {},
      conflicts: [],
    };
  }

  /**
   * An other cost from a device (#416, rule 5): only ever added, never a
   * clash, judged by `applyOtherCost`. One that arrives after Close or
   * Cancel waited in the review queue; `late` is an accepted one.
   */
  async function otherCostEntry(
    tx: ActorTx,
    who: Identity,
    change: Change,
    late: boolean,
  ): Promise<Receipt> {
    const { work_order_id, ...rest } = change.fields;
    if (typeof work_order_id !== "string" || !UUID_TEXT.test(work_order_id))
      return refuse(change, "invalid", "bad_request");
    const input = parseOtherCostInput(rest);
    if (!input || "error" in input)
      return refuse(change, "invalid", "bad_request");
    const result = await applyOtherCost(
      tx,
      who.person_id,
      {
        ...input,
        id: change.record_id,
        work_order_id: work_order_id.toLowerCase(),
      },
      {
        siteId: change.site_id,
        madeAt: deviceTime(change.made_at),
        offline: change.made_offline === true,
        late,
      },
    );
    if (result) return commandRefusal(change, { error: result });
    return {
      change_id: change.change_id,
      outcome: "applied",
      record_version: 1,
      field_versions: {},
      conflicts: [],
    };
  }

  /**
   * Close-out fields typed on a phone (#162), judged by `checkCloseOutEdit`
   * and stored as Hum keeps them. The close-out has its work order's id, so
   * the first phone to send it makes it; a create that finds it made is an
   * edit from no version seen, so a field someone else filled clashes in
   * the Conflict Inbox instead of being overwritten (WO rule 19).
   */
  async function closeOutEdit(
    tx: ActorTx,
    who: Identity,
    entry: SyncedTable,
    change: Change,
  ): Promise<Receipt> {
    const changes = parseCloseOutChanges(change.fields);
    if (!changes) return refuse(change, "invalid", "bad_request");
    const checked = await checkCloseOutEdit(
      tx,
      who.person_id,
      change.record_id,
      changes,
      change.site_id,
    );
    if ("error" in checked) return commandRefusal(change, checked);
    const fields = checked.values as Record<string, Json>;
    const found = await tx.client.query<{ row: JsonRow }>(
      "SELECT to_jsonb(t) AS row FROM work_order_closeout t WHERE t.id = $1 FOR NO KEY UPDATE",
      [change.record_id],
    );
    const row = found.rows[0]?.row;
    if (row && change.op === "update")
      return update(tx, who, entry, { ...change, fields }, row);
    if (row) {
      // A create saw no version: a field someone filled when they made it
      // (version 1, which the record's field versions leave unnamed) counts
      // as changed since.
      const versions = { ...row.field_versions };
      for (const field of Object.keys(fields))
        if (row[field] !== null && versions[field] === undefined)
          versions[field] = 1;
      return update(
        tx,
        who,
        entry,
        { ...change, fields, base: {} },
        { ...row, field_versions: versions },
      );
    }
    const created = await createRecord(tx, entry.table, {
      ...forDb(fields),
      id: change.record_id,
      site_id: change.site_id,
    });
    return {
      change_id: change.change_id,
      outcome: "applied",
      record_version: created.version,
      field_versions: created.field_versions,
      conflicts: [],
    };
  }

  function seenOnDevice(
    change: Change,
    deviceId: string,
    personId: string,
  ): SeenOnDevice {
    const seen: SeenOnDevice = { deviceId, versions: change.base };
    // Restored moves check their origin under the row lock.
    // A current cursor can never establish that an older move was safe.
    if (change.before_restore) return seen;
    const origin = change.move_origin;
    const location = change.base.location_id ?? 0;
    const parent = change.base.parent_id ?? 0;
    if (!origin && !location && !parent) return seen;
    seen.sameInstall = async (tx, held) => {
      const { rows } = await tx.client.query<{ id: string }>(
        "SELECT id FROM sync_epoch",
      );
      const install = rows[0]?.id;
      if (!install) return false;
      if (origin === install) return true;
      // An old app may have replaced its cursor *after* queuing this move.
      // A version written since a restore could also belong to lost history.
      // Only the install recorded at enqueue time can disambiguate it.
      if (location || parent) {
        const reused = await tx.client.query(
          `SELECT 1 FROM audit_entry
           WHERE table_name = 'asset' AND record_id = $1 AND action = 'update'
             AND hum_sync_era(sync_seq) > 0
             AND ((after_value ->> 'version')::int = $2::bigint
                  AND before_value -> 'location_id' IS DISTINCT FROM after_value -> 'location_id'
               OR (after_value ->> 'version')::int = $3::bigint
                  AND before_value -> 'parent_id' IS DISTINCT FROM after_value -> 'parent_id')
           LIMIT 1`,
          [change.record_id, location, parent],
        );
        if (reused.rowCount) return false;
      }
      if (!origin) return true;
      // Only an upgrading phone may have just a site cursor. Its epoch
      // includes the permission view. If that view also changed, we can't
      // establish continuity and leave the decision to the person.
      const cursor = decodeCursor(origin);
      if (!cursor) return false;
      const orders =
        params.purchaseOrders && readablePurchaseCommentOrders
          ? await readablePurchaseCommentOrders(
              tx.client,
              personId,
              change.site_id,
            )
          : [];
      return (
        cursor.epoch ===
        siteReaderCursorEpoch(
          install,
          conflictVisibility(held),
          mayDo(held, "handleEquipmentFlag"),
          seesCommentHistory({ roles: heldList(held) }),
          orders,
          await hiddenDraftsAt(
            tx.client,
            change.site_id,
            await drafting(change.site_id, tx.client),
          ),
        )
      );
    };
    return seen;
  }

  /**
   * Only compare field versions within the history the phone actually saw.
   * The export's last audit id excludes migrations and later edits, even if
   * their version numbers repeat ones from the lost branch. Earlier markers
   * survive a second export while restore_completion itself is local.
   */
  async function restoredMoveRefusal(
    tx: ActorTx,
    change: Change,
  ): Promise<Receipt | undefined> {
    const asset = change.table === "asset";
    // Match the asset command's lock order and keep absence stable until it
    // checks the record. Import Undo takes this same site lock.
    if (asset) await lockAssets(tx, change.site_id);
    const move = asset ? parseAssetCommand(change.fields) : null;
    const { rows } = await tx.client.query<JsonRow>(
      asset
        ? `SELECT field_versions, location_id, parent_id FROM asset
           WHERE id=$1 AND site_id=$2 AND deleted_at IS NULL AND undone_at IS NULL
           FOR NO KEY UPDATE`
        : `SELECT field_versions, status FROM work_order
           WHERE id=$1 AND site_id=$2 AND deleted_at IS NULL FOR NO KEY UPDATE`,
      [change.record_id, change.site_id],
    );
    const row = rows[0];
    // Let the normal asset command report missing, hidden or wrong-site rows.
    if (asset && !row) return;
    const unverified = () =>
      refuse(
        change,
        "invalid",
        asset ? undefined : "work_order_status_changed",
      );
    const origin = change.move_origin;
    if (!row || !origin || !UUID_TEXT.test(origin)) return unverified();
    const source = await tx.client.query<{ snapshot: JsonRow }>(
      `SELECT a.after_value AS snapshot FROM audit_entry a
       WHERE a.table_name=$1 AND a.record_id=$2
         AND a.id <= (
           SELECT CASE WHEN marker.record_id=r.restore_id THEN r.restored_audit_id
                  WHEN marker.after_value->>'source_audit_id' ~ '^[0-9]{1,19}$'
                  THEN least((marker.after_value->>'source_audit_id')::numeric, marker.id-1) END
           FROM audit_entry marker CROSS JOIN restore_completion r
           WHERE marker.table_name='restore_completion' AND marker.action='restore'
             AND (marker.record_id=r.restore_id OR marker.id<=r.restored_audit_id)
             AND marker.after_value->>'source_install'=$3
           ORDER BY marker.id LIMIT 1
         ) ORDER BY a.id DESC LIMIT 1`,
      [
        change.table,
        change.record_id,
        createHash("sha256").update(origin).digest("hex"),
      ],
    );
    const snapshot = source.rows[0]?.snapshot;
    if (!snapshot?.field_versions) return unverified();
    // Zero denotes original placement. A missing phone base is never zero.
    const matches = (copy: JsonRow) =>
      asset
        ? move?.kind === "move" &&
          assetPlaceFields.every(
            (field) =>
              copy[field] === move.from[field] &&
              change.base[field] === (copy.field_versions[field] ?? 0),
          )
        : copy.status === change.fields.from &&
          change.seen_status === (copy.field_versions.status ?? 1);
    if (!matches(snapshot)) return unverified();
    if (!matches(row))
      return refuse(
        change,
        "invalid",
        asset ? "asset_moved" : "work_order_status_changed",
      );
  }

  /**
   * A command change: one asset or flag command, applied whole or refused
   * whole. Its receipt carries the record's version after it, so the phone
   * drops it once a pull shows that version.
   */
  async function command(
    tx: ActorTx,
    who: Identity,
    entry: SyncedTable,
    change: Change,
    author: Author,
  ): Promise<Receipt> {
    if (entry.table === "equipment_flag") return flagCommand(tx, who, change);
    const parsed = adapterFor(entry.table).push.command(change.fields, {
      drafting,
      changeId: change.change_id,
      seen: seenOnDevice(change, who.device_id, who.person_id),
    });
    const needs =
      parsed && "commands" in entry ? entry.commands?.[parsed.kind] : undefined;
    if (!parsed || !needs) return refuse(change, "invalid", "bad_request");
    const held = await rolesForChange(tx, who, change);
    if (!mayDo(held, needs)) return refuse(change, "not_allowed");
    if (
      entry.table === "work_order" &&
      (parsePartReservationCommand(change.fields) ||
        parsePartKitCommand(change.fields))
    )
      await lockPartReservations(tx, change.site_id);
    // Before any record: both may rest on what AI proposed (#1800).
    if (
      entry.table === "work_order_closeout"
        ? acceptsDraft(parsed.kind)
        : entry.table === "request" && change.fields.suggestion_id !== undefined
    )
      await holdAiSettings(tx.client, change.site_id);
    const late = await lateness(tx, who, entry, change, author);
    if (late) {
      await actAs(tx, held, needs, {
        siteId: change.site_id,
        madeAt: deviceTime(change.made_at),
      });
      return routeToReview(tx, who, entry, change, late);
    }
    if (change.before_restore) {
      const refusal = await restoredMoveRefusal(tx, change);
      if (refusal) return refusal;
    }
    await tx.client.query("SAVEPOINT apply_change");
    try {
      const result = await parsed.apply(
        tx,
        who.person_id,
        change.record_id,
        change.site_id,
        deviceTime(change.made_at),
        now,
      );
      if ("error" in result) {
        await tx.client.query("ROLLBACK TO SAVEPOINT apply_change");
        return commandRefusal(change, result);
      }
      await tx.client.query("RELEASE SAVEPOINT apply_change");
      return {
        change_id: change.change_id,
        outcome: "applied",
        ...(entry.table === "asset_downtime" &&
          parsed.kind === "downtime_restart" &&
          result.row.id &&
          result.row.id !== change.record_id && { downtime_id: result.row.id }),
        record_version: result.row.version,
        field_versions: result.row.field_versions,
        conflicts: [],
      };
    } catch (err) {
      const why = refusedFor(err);
      if (why === null) throw err;
      await tx.client.query("ROLLBACK TO SAVEPOINT apply_change");
      return refuse(change, "invalid", why);
    }
  }

  /**
   * A flag command (#98), judged by `applyFlagCommand`. Flags never arrive
   * late: a flag is a report of what someone saw, applied on arrival like a
   * label print, and the row lock lets the first handler's action stand.
   */
  async function flagCommand(
    tx: ActorTx,
    who: Identity,
    change: Change,
  ): Promise<Receipt> {
    const parsed: FlagCommand | null = parseFlagCommand(change.fields);
    if (!parsed) return refuse(change, "invalid", "bad_request");
    await tx.client.query("SAVEPOINT apply_change");
    try {
      const result = await applyFlagCommand(
        tx,
        who.person_id,
        change.record_id,
        parsed,
        change.site_id,
        deviceTime(change.made_at),
      );
      if ("error" in result) {
        await tx.client.query("ROLLBACK TO SAVEPOINT apply_change");
        return flagRefusal(change, result);
      }
      await tx.client.query("RELEASE SAVEPOINT apply_change");
      return {
        change_id: change.change_id,
        outcome: "applied",
        record_version: result.flag.version,
        field_versions: (
          await versionOf(tx, "equipment_flag", change.record_id)
        ).field_versions,
        conflicts: [],
      };
    } catch (err) {
      const why = refusedFor(err);
      if (why === null) throw err;
      await tx.client.query("ROLLBACK TO SAVEPOINT apply_change");
      return refuse(change, "invalid", why);
    }
  }

  /** A record's version now, or 0 when it isn't on the server. */
  async function versionOf(
    tx: ActorTx,
    table: string,
    id: string,
  ): Promise<Pick<RecordFields, "version" | "field_versions">> {
    const entry = tables.get(table);
    if (!entry) return { version: 0, field_versions: {} };
    if ("addOnly" in entry && entry.addOnly) {
      const kept = await tx.client.query(
        `SELECT 1 FROM ${ident(table)} WHERE id = $1`,
        [id],
      );
      return { version: (kept.rowCount ?? 0) > 0 ? 1 : 0, field_versions: {} };
    }
    const found = await tx.client.query<
      Pick<RecordFields, "version" | "field_versions">
    >(`SELECT version, field_versions FROM ${ident(table)} WHERE id = $1`, [
      id,
    ]);
    return found.rows[0] ?? { version: 0, field_versions: {} };
  }

  /**
   * The author drops a change Hum did not apply (WO rule 21). Only its
   * author may, Admin included (Foundation rule 14); the trigger on
   * sync_change puts the discard in the audit trail.
   */
  async function discard(
    tx: ActorTx,
    who: Identity,
    change: Change,
    formerSite = false,
  ): Promise<Receipt> {
    const target = change.fields.change_id;
    if (typeof target !== "string" || !UUID_TEXT.test(target))
      return refuse(change, "invalid", "bad_request");
    if (!(await waitingRefusal(tx, who, change, target, formerSite)))
      return refuse(change, "invalid", "not_discardable");
    const now =
      formerSite || change.before_restore
        ? { version: 0, field_versions: {} }
        : await versionOf(tx, change.table, change.record_id);
    return {
      change_id: change.change_id,
      outcome: "applied",
      record_version: now.version,
      field_versions: now.field_versions,
      conflicts: [],
    };
  }

  // The original receipt is unchanged. Its lock serializes decisions by the
  // same person from different devices.
  async function waitingRefusal(
    tx: ActorTx,
    who: Identity,
    change: Change,
    target: string,
    formerSite = false,
  ): Promise<boolean> {
    if (change.before_restore) {
      // A phone may be the only remaining holder of a refusal. Only a
      // person's explicit decision is sent, never the refused edit itself.
      if (!UUID_TEXT.test(target) || target === change.change_id) return false;
      const prior = await storedChange(tx, target);
      if (!prior) return !formerSite;
      if (
        prior.device_id !== who.device_id ||
        prior.person_id !== who.person_id
      )
        return false;
    }
    const original = await tx.client.query<{ op: string; fields: JsonRow }>(
      `SELECT refused.payload ->> 'op' AS op,
              refused.payload -> 'fields' AS fields
       FROM sync_change refused
       WHERE refused.change_id = $1 AND refused.person_id = $2 AND refused.site_id = $3
         AND refused.table_name = $4 AND refused.record_id = $5
         AND refused.outcome = 'refused'
         AND (NOT $6::boolean OR refused.table_name = 'asset_downtime' OR (
           refused.payload ->> 'op' = 'create'
           AND EXISTS (
             SELECT 1 FROM sync_change report
             WHERE report.person_id = refused.person_id AND report.site_id = refused.site_id
               AND report.table_name = 'request' AND report.outcome = 'refused'
               AND report.payload ->> 'op' = 'create'
               AND report.payload -> 'made_offline' = 'true'::jsonb
               AND (report.change_id = refused.change_id OR (
                 refused.table_name = 'media'
                 AND report.record_id::text = refused.payload -> 'fields' ->> 'request_id'
               ))
           )
         ))
       FOR UPDATE OF refused`,
      [
        target,
        who.person_id,
        change.site_id,
        change.table,
        change.record_id,
        formerSite,
      ],
    );
    const refused = original.rows[0];
    if (!refused) return false;
    if (change.op !== "discard" && change.op !== refused.op) return false;
    // A command is answered only by the same command sent again (#1725).
    if (
      change.op === "command" &&
      !sameCommandAgain(change.table, refused.fields, change.fields)
    )
      return false;
    const completed = await tx.client.query(
      `SELECT 1 FROM sync_change ch
       WHERE person_id = $2 AND site_id = $3 AND table_name = $4 AND record_id = $5
         AND hum_refusal_target(ch) = $1
       LIMIT 1`,
      [target, who.person_id, change.site_id, change.table, change.record_id],
    );
    return completed.rowCount === 0;
  }

  /**
   * A choice on a conflict, or undoing one (#76). The conflict row is locked
   * first, so the first choice to reach Hum stands and a later one is
   * refused `settled_first` (Foundation rule 14).
   */
  async function mayReadPurchaseReview(
    tx: ActorTx,
    person: string,
    conflict: ConflictRecord,
  ) {
    if (!adapterFor(conflict.table_name).inbox.purchaseOrderSql) return true;
    const { rows } = await tx.client.query<{ order_id: string | null }>(
      `SELECT ${reviewPurchaseOrderSql("c")} AS order_id
       FROM sync_conflict c WHERE c.id = $1`,
      [conflict.id],
    );
    const order = rows[0]?.order_id;
    return (
      order == null ||
      (UUID_TEXT.test(order) &&
        (await purchaseOrderRead?.(tx.client, person, order)) === true)
    );
  }

  async function conflictCommand(
    tx: ActorTx,
    who: Identity,
    change: Change,
    author: Author,
  ): Promise<Receipt> {
    const { recharge, ...fields } = change.fields;
    const parsed = parseConflictCommand(fields);
    if (!parsed || (recharge !== undefined && parsed.kind !== "reject"))
      return refuse(change, "invalid", "bad_request");
    const held = await rolesAt(tx.client, who.person_id, change.site_id);
    if (!mayDo(held, "settleOwnConflict")) return refuse(change, "not_allowed");
    const found = await tx.client.query<ConflictRecord>(
      "SELECT * FROM sync_conflict WHERE id = $1 FOR UPDATE",
      [change.record_id],
    );
    const conflict = found.rows[0];
    if (!conflict) return refuse(change, "unknown_record");
    if (recharge !== undefined && conflict.table_name !== "part_movement")
      return refuse(change, "invalid", "bad_request");
    if (conflict.site_id !== change.site_id)
      return refuse(change, "wrong_site");
    const anyone = mayDo(held, "settleAnyConflict");
    if (!anyone && conflict.client_person_id !== who.person_id)
      return refuse(change, "not_allowed");
    const reviewing = conflict.route === "review_queue";
    if (
      reviewing &&
      !(await mayReadPurchaseReview(tx, who.person_id, conflict))
    )
      return refuse(change, "unknown_record");
    const table = tables.get(conflict.table_name);
    const entry = table && "needs" in table ? table : undefined;
    if (
      !entry &&
      !(
        reviewing &&
        (conflict.table_name === "document_note" ||
          conflict.table_name === "part_bin_count")
      )
    )
      return refuse(change, "unknown_table");
    if (
      reviewing
        ? parsed.kind === "settle"
        : parsed.kind === "accept" || parsed.kind === "reject"
    )
      return refuse(change, "invalid", "bad_request");
    await actAs(tx, held, anyone ? "settleAnyConflict" : "settleOwnConflict", {
      siteId: change.site_id,
      madeAt: deviceTime(change.made_at),
    });
    if (
      parsed.kind === "settle" &&
      (await choiceIsLate(tx, who, change, author))
    )
      return routeLateChoice(tx, who, conflict, change, parsed);

    await tx.client.query("SAVEPOINT apply_change");
    try {
      const refusal =
        parsed.kind === "settle"
          ? entry
            ? await settle(tx, who, held, entry, conflict, change, parsed)
            : refuse(change, "unknown_table")
          : parsed.kind === "undo"
            ? reviewing
              ? await undoReview(tx, who, held, conflict, change, parsed)
              : entry
                ? await undo(
                    tx,
                    who,
                    held,
                    entry,
                    conflict,
                    change,
                    parsed.change_id,
                  )
                : refuse(change, "unknown_table")
            : await review(tx, who, held, entry, conflict, change, parsed);
      if (refusal) {
        await tx.client.query("ROLLBACK TO SAVEPOINT apply_change");
        return refusal;
      }
      await tx.client.query("RELEASE SAVEPOINT apply_change");
    } catch (err) {
      const why = refusedFor(err);
      if (why === null) throw err;
      await tx.client.query("ROLLBACK TO SAVEPOINT apply_change");
      return refuse(change, "invalid", why);
    }
    const now = await versionOf(tx, "sync_conflict", conflict.id);
    return {
      change_id: change.change_id,
      outcome: "applied",
      record_version: now.version,
      field_versions: now.field_versions,
      conflicts: [],
    };
  }

  /** Writes the kept value (unless it is already Hum's) and settles. A refusal, or null. */
  async function settle(
    tx: ActorTx,
    who: Identity,
    held: HeldRoles,
    entry: WritableTable,
    conflict: ConflictRecord,
    change: Change,
    command: {
      keep: "device" | "server" | "corrected";
      value?: unknown;
      seen: number;
    },
  ): Promise<Receipt | null> {
    if (conflict.status === "resolved") return refuse(change, "settled_first");
    const found = await tx.client.query<{ row: JsonRow }>(
      `SELECT to_jsonb(t) AS row FROM ${ident(conflict.table_name)} t
       WHERE t.id = $1 FOR NO KEY UPDATE`,
      [conflict.record_id],
    );
    const record = found.rows[0]?.row;
    if (!record) return refuse(change, "unknown_record");
    // Nothing is overwritten unseen: the value in Hum must be the one the
    // person chose against.
    if ((record.field_versions[conflict.field] ?? 0) !== command.seen)
      return refuse(change, "invalid", "conflict_changed");
    if (
      command.keep === "corrected" &&
      correctionFor(conflict.table_name, conflict.field) === null
    )
      return refuse(change, "invalid", "not_correctable");
    const kept: Json =
      command.keep === "device"
        ? conflict.client_value
        : command.keep === "server"
          ? (record[conflict.field] ?? null)
          : ((command.value ?? null) as Json);
    if (
      !isDeepStrictEqual(kept, record[conflict.field] ?? null) &&
      entry.needs !== "membership" &&
      !(entry.table === "request"
        ? mayDo(held, "settleAnyConflict")
        : mayDo(held, entry.needs))
    )
      return refuse(change, "not_allowed");
    await settleWith(tx, conflict, record, {
      keep: command.keep,
      kept,
      by: who.person_id,
      changeId: change.change_id,
      undoUntil: null,
    });
    return null;
  }

  async function settleWith(
    tx: ActorTx,
    conflict: ConflictRecord,
    record: JsonRow,
    settled: {
      keep: "device" | "server" | "corrected";
      kept: Json;
      by: string;
      changeId: string;
      undoUntil: Date | null;
    },
  ): Promise<void> {
    if (!isDeepStrictEqual(settled.kept, record[conflict.field] ?? null)) {
      await updateRecord(
        tx,
        conflict.table_name,
        conflict.record_id,
        forDb({ [conflict.field]: settled.kept }),
      );
      if (conflict.table_name === "work_order")
        await askForApproval(tx, conflict.record_id, ruledWorkOf(record));
    }
    const at = new Date(now());
    await updateRecord(tx, "sync_conflict", conflict.id, {
      status: "resolved",
      resolution: settled.keep,
      resolved_value: JSON.stringify(settled.kept),
      resolved_by: settled.by,
      resolved_at: at,
      resolved_change_id: settled.changeId,
      undo_until: settled.undoUntil,
    });
  }

  async function choiceIsLate(
    tx: ActorTx,
    who: Identity,
    change: Change,
    author: Author,
  ): Promise<boolean> {
    if (change.access === undefined && who.client === "web") return false;
    return queuedBeforeAccessEnded(tx, who, change, author);
  }

  async function routeLateChoice(
    tx: ActorTx,
    who: Identity,
    conflict: ConflictRecord,
    change: Change,
    command: Extract<ConflictCommand, { kind: "settle" }>,
  ): Promise<Receipt> {
    if (conflict.status === "resolved") return refuse(change, "settled_first");
    if (
      command.keep === "corrected" &&
      correctionFor(conflict.table_name, conflict.field) === null
    )
      return refuse(change, "invalid", "not_correctable");
    const found = await tx.client.query<{ row: JsonRow }>(
      `SELECT to_jsonb(t) AS row FROM ${ident(conflict.table_name)} t WHERE t.id = $1`,
      [conflict.record_id],
    );
    const record = found.rows[0]?.row;
    if (!record) return refuse(change, "unknown_record");
    const value =
      command.keep === "device"
        ? conflict.client_value
        : command.keep === "corrected"
          ? ((command.value ?? null) as Json)
          : await valueSeen(tx, conflict, record, command.seen);
    if (value === undefined)
      return refuse(change, "invalid", "conflict_changed");
    const review = await createRecord<RecordFields>(tx, "sync_conflict", {
      site_id: conflict.site_id,
      table_name: conflict.table_name,
      record_id: conflict.record_id,
      client_person_id: who.person_id,
      client_device_id: who.device_id,
      change_id: change.change_id,
      route: "review_queue",
      late_reason: "access_ended",
      late_at: await accessEndedAt(tx, who, now),
      late_was: JSON.stringify({
        [conflict.field]: record[conflict.field] ?? null,
      }),
      late_choice: JSON.stringify({
        field: conflict.field,
        keep: command.keep,
        value,
      }),
    });
    await emitEvent(tx, {
      kind: "review_entry_waiting",
      siteId: conflict.site_id,
      recordId: review.id,
    });
    return {
      change_id: change.change_id,
      outcome: "late",
      review_id: review.id,
      record_version: conflict.version,
      field_versions: conflict.field_versions,
      conflicts: [],
    };
  }

  async function valueSeen(
    tx: ActorTx,
    conflict: ConflictRecord,
    record: JsonRow,
    seen: number,
  ): Promise<Json | undefined> {
    if ((record.field_versions[conflict.field] ?? 0) === seen)
      return record[conflict.field] ?? null;
    const then = await history(
      tx,
      conflict.table_name,
      conflict.record_id,
      conflict.field,
      [seen],
    );
    return then.get(seen)?.value;
  }

  /**
   * Takes back the person's own choice within the undo time, while the
   * field still holds what it wrote; the conflict opens again. A refusal,
   * or null.
   */
  async function undo(
    tx: ActorTx,
    who: Identity,
    held: HeldRoles,
    entry: WritableTable,
    conflict: ConflictRecord,
    change: Change,
    settledBy: string,
  ): Promise<Receipt | null> {
    if (
      conflict.status !== "resolved" ||
      conflict.resolved_change_id !== settledBy ||
      conflict.resolved_by !== who.person_id ||
      now() >= undoWindow(conflict).until
    )
      return refuse(change, "invalid", "undo_unavailable");
    const locked = await tx.client.query<{ row: JsonRow }>(
      `SELECT to_jsonb(t) AS row FROM ${ident(conflict.table_name)} t
       WHERE t.id = $1 FOR NO KEY UPDATE`,
      [conflict.record_id],
    );
    const record = locked.rows[0]?.row;
    if (!record) return refuse(change, "unknown_record");
    const writes = await tx.client.query<{
      change_id: string | null;
      before: Json;
    }>(
      `SELECT change_id, before_value -> $3 AS before FROM audit_entry
       WHERE table_name = $1 AND record_id = $2
         AND (after_value -> 'field_versions' ->> $3)::int = (after_value ->> 'version')::int
       ORDER BY id DESC LIMIT 1`,
      [conflict.table_name, conflict.record_id, conflict.field],
    );
    const wrote = await tx.client.query(
      `SELECT 1 FROM audit_entry
       WHERE table_name = $1 AND record_id = $2 AND change_id = $3 LIMIT 1`,
      [conflict.table_name, conflict.record_id, settledBy],
    );
    if (wrote.rows.length > 0) {
      const latest = writes.rows[0];
      if (latest?.change_id !== settledBy)
        return refuse(change, "invalid", "undo_unavailable");
      if (entry.needs !== "membership" && !mayDo(held, entry.needs))
        return refuse(change, "not_allowed");
      await updateRecord(
        tx,
        conflict.table_name,
        conflict.record_id,
        forDb({ [conflict.field]: latest.before ?? null }),
      );
      if (conflict.table_name === "work_order")
        await askForApproval(tx, conflict.record_id, ruledWorkOf(record));
    }
    await updateRecord(tx, "sync_conflict", conflict.id, {
      status: "open",
      resolution: null,
      resolved_value: null,
      resolved_by: null,
      resolved_at: null,
      resolved_change_id: null,
      undo_until: null,
      undo_held_until: null,
    });
    return null;
  }

  /**
   * Why a change is late (WO rule 18), judged when it reached Hum: its asset
   * is Retired (restoring one is the only change a Retired asset takes); an
   * entry's work order is on a Retired asset, Closed or Cancelled, or was
   * marked Complete by someone else after the device last saw its status
   * (#177); or it was queued before the author's access ended. The asset's
   * and the work order's row locks order this against a retire or a move.
   */
  async function lateness(
    tx: ActorTx,
    who: Identity,
    entry: SyncedTable,
    change: Change,
    author: Author,
  ): Promise<Lateness> {
    const adapter = adapterFor(entry.table);
    if (!adapter.review.late) return null;
    if (entry.table === "meter_reading") {
      // A counted reading can move a PM work order: those orders before any other lock.
      const reading = change.fields.meter_id;
      if (
        change.op === "create" &&
        typeof reading === "string" &&
        UUID_TEXT.test(reading)
      )
        await lockPmOrdersOnMeter(tx, change.site_id, reading.toLowerCase());
      // An ended guest's fact stays held even when its asset has retired.
      if (
        (await rolesForChange(tx, who, change)).guest &&
        (await queuedBeforeAccessEnded(tx, who, change, author))
      )
        return {
          reason: "access_ended",
          at: await accessEndedAt(tx, who, now),
        };
      if (!adapter.review.entryWorkOrder(change)) {
        const meter = change.fields.meter_id;
        if (typeof meter === "string" && UUID_TEXT.test(meter)) {
          const asset = await tx.client.query<{ retired_at: Date | null }>(
            `SELECT CASE WHEN a.state='retired' THEN coalesce(
               (SELECT max(e.created_at) FROM asset_event e WHERE e.asset_id=a.id AND e.site_id=a.site_id AND e.to_state='retired'),a.updated_at) END AS retired_at
             FROM meter m JOIN asset a ON a.id=m.asset_id AND a.site_id=m.site_id
             WHERE m.site_id=$1 AND m.id=$2 FOR SHARE OF a`,
            [change.site_id, meter],
          );
          const at = asset.rows[0]?.retired_at;
          if (at) return { reason: "retired", at };
        }
      }
    }
    if (
      entry.table === "asset" &&
      change.op !== "create" &&
      !(change.op === "command" && change.fields.kind === "restore")
    ) {
      if (change.op === "command") {
        await lockAssets(tx, change.site_id);
        await lockPartReservations(tx, change.site_id);
      }
      const asset = await tx.client.query<{ retired_at: Date | null }>(
        `SELECT CASE WHEN a.state = 'retired' THEN coalesce(
                  (SELECT max(e.created_at) FROM asset_event e
                   WHERE e.asset_id = a.id AND e.to_state = 'retired'),
                  a.updated_at) END AS retired_at
         FROM asset a WHERE a.id = $1 AND a.site_id = $2 FOR NO KEY UPDATE OF a`,
        [change.record_id, change.site_id],
      );
      const retiredAt = asset.rows[0]?.retired_at;
      if (retiredAt) return { reason: "retired", at: retiredAt };
    }
    const pmCompletion = adapter.review.completion(change);
    if (pmCompletion) await lockPartReservations(tx, change.site_id);
    const orderId = pmCompletion
      ? change.record_id
      : await adapter.review.reviewOrder(tx, change);
    if (orderId !== null) {
      const order = await tx.client.query<{
        status: string;
        status_since: Date;
        status_version: number;
        asset_id: string | null;
      }>(
        `SELECT status, status_since, asset_id,
                coalesce((field_versions ->> 'status')::int, 1) AS status_version
         FROM work_order
         WHERE id = $1 AND site_id = $2 AND (NOT $3::boolean OR pm_id IS NOT NULL) FOR NO KEY UPDATE`,
        [orderId, change.site_id, pmCompletion],
      );
      const locked = order.rows[0];
      // Its asset Retired wins over Closed (#153): accepting attaches and
      // never reopens. The asset's row is share-locked against a retire. On
      // a route it is the checkpoint's asset (#522).
      const assetId =
        locked &&
        (locked.asset_id ??
          (await routeEntryAsset(
            tx.client,
            entry.table,
            change.fields,
            change.site_id,
          )));
      if (assetId) {
        const asset = await tx.client.query<{ retired_at: Date | null }>(
          `SELECT CASE WHEN a.state = 'retired' THEN coalesce(
                    (SELECT max(e.created_at) FROM asset_event e
                     WHERE e.asset_id = a.id AND e.to_state = 'retired'),
                    a.updated_at) END AS retired_at
           FROM asset a WHERE a.id = $1 FOR SHARE`,
          [assetId],
        );
        const retiredAt = asset.rows[0]?.retired_at;
        if (retiredAt) return { reason: "retired", at: retiredAt };
      }
      if (locked?.status === "cancelled" || locked?.status === "closed")
        return { reason: locked.status, at: locked.status_since };
      // Complete stays editable, so only an entry made before the device
      // saw someone else's Complete is late (WO rule 18).
      if (
        locked?.status === "complete" &&
        (change.before_restore ||
          (change.seen_status !== undefined &&
            change.seen_status !== locked.status_version))
      ) {
        const completed = await tx.client.query<{
          created_by: string;
          created_at: Date;
        }>(
          `SELECT created_by, created_at FROM work_order_event
           WHERE work_order_id = $1 AND to_status = 'complete'
           ORDER BY sync_seq DESC LIMIT 1`,
          [orderId],
        );
        const by = completed.rows[0];
        if (by && by.created_by !== who.person_id)
          return { reason: "completed", at: by.created_at };
      }
      // A result that reaches Hum after the sign-off (WO rule 22); a replay
      // of a result Hum already holds is answered by its authority.
      if (entry.table === "checklist_result" && locked) {
        const signed = await tx.client.query<{ created_at: Date }>(
          `SELECT o.created_at FROM checklist_signoff o
           WHERE o.work_order_id = $1
             AND NOT EXISTS (SELECT 1 FROM checklist_result r WHERE r.id = $2)`,
          [orderId, change.record_id],
        );
        const at = signed.rows[0]?.created_at;
        if (at) return { reason: "signed_off", at };
      }
    }
    if (!(await queuedBeforeAccessEnded(tx, who, change, author))) return null;
    return { reason: "access_ended", at: await accessEndedAt(tx, who, now) };
  }

  /**
   * Keeps the whole change as one late entry with no field clash. Most wait
   * for acceptance before they are written. A physical reading already
   * exists when routed here (WO rule 18).
   */
  async function routeToReview(
    tx: ActorTx,
    who: Identity,
    entry: SyncedTable,
    change: Change,
    late: NonNullable<Lateness>,
  ): Promise<Receipt> {
    const found = await tx.client.query<{ row: JsonRow; scope: string }>(
      `SELECT to_jsonb(t) AS row, t.${scopeColumn(entry)}::text AS scope
       FROM ${ident(entry.table)} t WHERE t.id = $1 FOR NO KEY UPDATE`,
      [change.record_id],
    );
    const record = found.rows[0];
    if (record && record.scope !== change.site_id)
      return refuse(change, "wrong_site");
    const rules = adapterFor(entry.table).review;
    // An order whose import was undone takes no late entry: nobody can open it.
    const order =
      entry.table === "work_order"
        ? change.record_id
        : await rules.reviewOrder(tx, change);
    if (order) {
      const undone = await tx.client.query<{ undone: boolean }>(
        `SELECT undone_at IS NOT NULL AS undone FROM work_order
         WHERE id = $1 AND site_id = $2 FOR KEY SHARE`,
        [order, change.site_id],
      );
      if (undone.rows[0]?.undone) return refuse(change, "unknown_record");
    }
    if (record && change.op === "create" && !rules.createMayExist)
      return refuse(change, "invalid", "record_already_exists");
    const current = record?.row;
    const shown =
      change.op === "command" ? rules.commandShows : Object.keys(change.fields);
    const was =
      current && Object.fromEntries(shown.map((f) => [f, current[f] ?? null]));
    const review = await createRecord<RecordFields>(tx, "sync_conflict", {
      site_id: change.site_id,
      table_name: entry.table,
      record_id: change.record_id,
      client_person_id: who.person_id,
      client_device_id: who.device_id,
      change_id: change.change_id,
      route: "review_queue",
      late_reason: late.reason,
      late_at: late.at,
      late_was: was ? JSON.stringify(was) : null,
    });
    await emitEvent(tx, {
      kind: "review_entry_waiting",
      siteId: change.site_id,
      recordId: review.id,
    });
    return {
      change_id: change.change_id,
      outcome: "late",
      review_id: review.id,
      record_version: current?.version ?? 0,
      field_versions: current?.field_versions ?? {},
      conflicts: [],
    };
  }

  /**
   * A Supervisor, Manager or Admin decides a late entry (WO rule 18,
   * Foundation rule 14). Reject keeps it with a reason its author sees.
   * Accept keeps it as a note when it arrived on a Retired asset or the
   * asset is Retired now (Foundation rule 5); otherwise it applies the
   * change as sent, as its author, through the normal checks, over the
   * record version the reviewer saw. A refusal, or null.
   */
  async function review(
    tx: ActorTx,
    who: Identity,
    held: HeldRoles,
    entry: WritableTable | undefined,
    conflict: ConflictRecord,
    change: Change,
    command: ConflictCommand,
  ): Promise<Receipt | null> {
    if (command.kind !== "accept" && command.kind !== "reject")
      return refuse(change, "invalid", "bad_request");
    if (!mayDo(held, "settleAnyConflict")) return refuse(change, "not_allowed");
    if (conflict.status === "resolved") return refuse(change, "settled_first");
    const original = await tx.client.query<{ payload: Change }>(
      "SELECT payload FROM sync_change WHERE change_id = $1",
      [conflict.change_id],
    );
    const sent = original.rows[0]?.payload;
    if (!sent) return refuse(change, "unknown_record");
    const choice = parseLateChoice(conflict.late_choice);
    let resolution: "accepted" | "noted" | "rejected" = "rejected";
    if (conflict.table_name === "part_bin_count") {
      if (conflict.client_person_id === who.person_id)
        return refuse(change, "not_allowed");
      if (
        command.kind === "accept" &&
        (conflict.late_reason === "count_timing" ||
          conflict.late_reason === "count_replayed")
      ) {
        if (command.seen !== 0)
          return refuse(change, "invalid", "review_changed");
        resolution = "noted";
      } else if (command.kind === "accept") {
        if (command.seen !== 0)
          return refuse(change, "invalid", "review_changed");
        await tx.client.query("SAVEPOINT count_review_check");
        const result = await applyCountReview(
          tx,
          who,
          held,
          conflict,
          sent,
          change,
        );
        await tx.client.query("ROLLBACK TO SAVEPOINT count_review_check");
        await tx.client.query("RELEASE SAVEPOINT count_review_check");
        if (result) return result;
        resolution = "accepted";
      }
    } else if (!entry) {
      if (command.kind === "accept") {
        if (command.seen !== 0)
          return refuse(change, "invalid", "review_changed");
        const problem = await reviewDocumentNote(
          { client: tx.client, actor: conflict.client_person_id },
          sent,
          false,
        );
        if (problem?.error === "not_allowed")
          return refuse(change, "not_allowed", "author_not_allowed");
        if (problem) return refuse(change, "invalid", problem.error);
        resolution = "accepted";
      }
    } else if (entry.table === "part_movement") {
      const pending = await pendingPartMovement(
        tx,
        conflict.site_id,
        conflict.record_id,
      );
      if (!pending) return refuse(change, "unknown_record");
      if (command.kind === "accept") {
        if (command.seen !== pending.version)
          return refuse(change, "invalid", "review_changed");
        resolution = "accepted";
      } else {
        const recharge = parsePartRecharge(change.fields.recharge);
        if (
          !recharge ||
          !(await partRechargeTarget(tx.client, conflict.site_id, recharge))
        )
          return refuse(change, "invalid", "part_recharge_required");
      }
    } else if (entry.table === "meter_reading") {
      // The review queue's own grant decides the late entry. Only finalization
      // releases or voids its physical fact, after the normal Undo period.
      resolution = command.kind === "accept" ? "accepted" : "rejected";
    } else if (command.kind === "accept") {
      await adapterFor(entry.table).review.lockBeforeAccept(tx, conflict, sent);
      const found = await tx.client.query<{ row: JsonRow }>(
        `SELECT to_jsonb(t) AS row FROM ${ident(entry.table)} t
         WHERE t.id = $1 AND t.${scopeColumn(entry)} = $2 FOR NO KEY UPDATE`,
        [conflict.record_id, conflict.site_id],
      );
      const record = found.rows[0]?.row;
      const { state, assetRetired } = await reviewStateOf(
        tx,
        entry,
        sent,
        record,
      );
      const effect = acceptEffect(
        {
          late_reason: conflict.late_reason ?? "retired",
          table_name: conflict.table_name,
        },
        state,
        assetRetired,
      );
      if (
        conflict.late_reason !== "retired" &&
        (record?.version ?? 0) !== command.seen
      )
        return refuse(change, "invalid", "review_changed");
      if (isNoteEffect(effect)) resolution = "noted";
      else {
        // Checked now so the reviewer hears at once, written only when the
        // Undo time is over (`finalize`): an undone accept changed nothing.
        await tx.client.query("SAVEPOINT review_check");
        const refusal = await applyAsAuthor(tx, who, held, entry, conflict, {
          sent: asReviewed(sent, record),
          decision: change,
          effect,
        });
        await tx.client.query("ROLLBACK TO SAVEPOINT review_check");
        if (refusal) return refusal;
        resolution = "accepted";
      }
    }
    const at = now();
    await updateRecord(tx, "sync_conflict", conflict.id, {
      status: "resolved",
      resolution,
      resolved_value: JSON.stringify(
        choice ? { [choice.field]: choice.value } : sent.fields,
      ),
      resolved_by: who.person_id,
      resolved_at: new Date(at),
      resolved_change_id: change.change_id,
      undo_until: new Date(at + REVIEW_UNDO_GRACE_MS),
      ...(command.kind === "reject" ? { reject_reason: command.reason } : {}),
    });
    return null;
  }

  /**
   * Takes back the reviewer's own pending decision within its Undo time
   * (Foundation rule 14). Nothing was written to the record, so the entry
   * simply opens again. A refusal, or null.
   */
  async function undoReview(
    tx: ActorTx,
    who: Identity,
    held: HeldRoles,
    conflict: ConflictRecord,
    change: Change,
    command: Extract<ConflictCommand, { kind: "undo" }>,
  ): Promise<Receipt | null> {
    if (!mayDo(held, "settleAnyConflict")) return refuse(change, "not_allowed");
    if (
      !pendingDecision(conflict) ||
      conflict.resolved_change_id !== command.change_id ||
      conflict.resolved_by !== who.person_id ||
      now() >= undoWindow(conflict).until
    )
      return refuse(change, "invalid", "undo_unavailable");
    await reopen(tx, conflict.id);
    return null;
  }

  /**
   * What an accept is judged on: the record's lifecycle, or for late time
   * its work order's status (#158), locked so a move waits for the decision.
   */
  async function reviewStateOf(
    tx: ActorTx,
    entry: WritableTable,
    sent: Change,
    record: JsonRow | undefined,
  ): Promise<{ state: string | null; assetRetired: boolean }> {
    const rules = adapterFor(entry.table).review;
    const orderId =
      rules.completion(sent) && record?.pm_id
        ? sent.record_id
        : await rules.reviewOrder(tx, sent);
    if (!orderId) return { state: lifecycleOf(record), assetRetired: false };
    const order = await tx.client.query<{
      status: string;
      asset_id: string | null;
    }>(
      "SELECT status, asset_id FROM work_order WHERE id = $1 AND site_id = $2 FOR NO KEY UPDATE",
      [orderId, sent.site_id],
    );
    const current = order.rows[0];
    const assetId =
      current &&
      (current.asset_id ??
        (await routeEntryAsset(
          tx.client,
          entry.table,
          sent.fields,
          sent.site_id,
        )));
    const asset = assetId
      ? await tx.client.query<{ state: string }>(
          "SELECT state FROM asset WHERE id = $1 AND site_id = $2 FOR SHARE",
          [assetId, sent.site_id],
        )
      : null;
    return {
      state: current?.status ?? null,
      assetRetired: asset?.rows[0]?.state === "retired",
    };
  }

  async function reopen(tx: ActorTx, id: string): Promise<void> {
    await updateRecord(tx, "sync_conflict", id, {
      status: "open",
      resolution: null,
      resolved_value: null,
      resolved_by: null,
      resolved_at: null,
      resolved_change_id: null,
      reject_reason: null,
      undo_until: null,
      undo_held_until: null,
    });
  }

  /**
   * Writes an accepted late entry once its Undo time is over, as the
   * reviewer decided it: over the record version they saw, as its author's
   * change, through the same checks as at the decision. False when it no
   * longer applies; the caller opens the entry again.
   */
  async function applyCountReview(
    tx: ActorTx,
    who: Identity,
    held: HeldRoles,
    conflict: ConflictRecord,
    sent: Change,
    decision: Change,
  ) {
    if (
      !mayDo(held, "settleAnyConflict") ||
      who.person_id === conflict.client_person_id
    )
      return refuse(decision, "not_allowed");
    return withAuthorAuditContext(
      tx,
      who,
      held,
      conflict,
      { sent, decision },
      async (author) => {
        if (conflict.late_reason === "access_ended") {
          const input = parseOfflineBinCount(sent);
          const posted =
            input &&
            (await postLiveBinCount(author, conflict.site_id, input, {
              approvedGuest: true,
            }));
          return posted && posted.outcome === "posted"
            ? null
            : refuse(decision, "invalid", "review_changed");
        }
        return (await approveBinCount(
          author,
          conflict.site_id,
          conflict.record_id,
          conflict.change_id,
        ))
          ? null
          : refuse(decision, "invalid", "review_changed");
      },
    );
  }

  async function applyDecision(
    { client }: ActorTx,
    conflict: ConflictRecord,
    reviewer: string,
  ): Promise<boolean> {
    const tx: ActorTx = { actor: reviewer, client };
    const table = tables.get(conflict.table_name);
    const entry = table && "needs" in table ? table : undefined;
    if (
      !entry &&
      conflict.table_name !== "document_note" &&
      conflict.table_name !== "part_bin_count"
    )
      return false;
    const changes = await tx.client.query<{
      change_id: string;
      payload: Change;
      device_id: string;
    }>(
      "SELECT change_id, payload, device_id FROM sync_change WHERE change_id = ANY ($1)",
      [[conflict.change_id, conflict.resolved_change_id]],
    );
    const byId = new Map(changes.rows.map((r) => [r.change_id, r]));
    const sent = byId.get(conflict.change_id)?.payload;
    const decided = byId.get(conflict.resolved_change_id ?? "");
    const command = decided && parseConflictCommand(decided.payload.fields);
    if (!sent || !decided || command?.kind !== "accept") return false;
    if (!(await mayReadPurchaseReview(tx, reviewer, conflict))) return false;
    const who: Identity = {
      person_id: reviewer,
      device_id: decided.device_id,
      client: "web",
    };
    const decision = decided.payload;
    await tx.client.query("SAVEPOINT apply_decision");
    try {
      await tx.client.query("SELECT set_config('hum.actor', $1, true)", [
        reviewer,
      ]);
      await setAuditContext(tx, {
        device: {
          id: decided.device_id,
          changeId: decision.change_id,
          madeAt: deviceTime(decision.made_at),
          madeOffline: decision.made_offline,
        },
      });
      const held = await rolesAt(tx.client, reviewer, conflict.site_id);
      await actAs(tx, held, "settleAnyConflict", {
        siteId: conflict.site_id,
        madeAt: deviceTime(decision.made_at),
      });
      if (conflict.table_name === "part_bin_count") {
        const applied =
          command.seen === 0 &&
          (await applyCountReview(tx, who, held, conflict, sent, decision)) ===
            null;
        if (!applied)
          await tx.client.query("ROLLBACK TO SAVEPOINT apply_decision");
        await tx.client.query("RELEASE SAVEPOINT apply_decision");
        return applied;
      }
      if (!entry) {
        const applied =
          mayDo(held, "settleAnyConflict") &&
          command.seen === 0 &&
          (await withAuthorAuditContext(
            tx,
            who,
            held,
            conflict,
            { sent, decision },
            async (authorTx) => {
              const problem = await reviewDocumentNote(authorTx, sent, true);
              return problem
                ? refuse(decision, "invalid", problem.error)
                : null;
            },
          )) === null;
        if (!applied)
          await tx.client.query("ROLLBACK TO SAVEPOINT apply_decision");
        await tx.client.query("RELEASE SAVEPOINT apply_decision");
        return applied;
      }
      await adapterFor(entry.table).review.lockBeforeAccept(tx, conflict, sent);
      const found = await tx.client.query<{ row: JsonRow }>(
        `SELECT to_jsonb(t) AS row FROM ${ident(entry.table)} t
         WHERE t.id = $1 AND t.${scopeColumn(entry)} = $2 FOR NO KEY UPDATE`,
        [conflict.record_id, conflict.site_id],
      );
      const record = found.rows[0]?.row;
      const { state, assetRetired } = await reviewStateOf(
        tx,
        entry,
        sent,
        record,
      );
      const effect = acceptEffect(
        {
          late_reason: conflict.late_reason ?? "retired",
          table_name: conflict.table_name,
        },
        state,
        assetRetired,
      );
      // The Undo window has elapsed. Serialize the comparison with every
      // answer on this inspection, including an offline link accepted later.
      const inspection =
        conflict.table_name === "checklist_finding_response" &&
        sent.fields.kind === "link"
          ? sent.fields.work_order_id
          : conflict.table_name === "work_order" &&
              sent.fields.follow_up_step_id
            ? sent.fields.follow_up_of
            : null;
      let verified: string | undefined;
      if (typeof inspection === "string" && UUID_TEXT.test(inspection)) {
        await tx.client.query(
          "SELECT id FROM work_order WHERE id=$1 AND site_id=$2 FOR UPDATE",
          [inspection, conflict.site_id],
        );
        const before = await tx.client.query<{ id: string }>(
          `SELECT s.id FROM checklist_step s
          JOIN checklist_finding_recheck r ON r.id=hum_checklist_finding_settled_by(s.id)
          WHERE s.work_order_id=$1 AND s.site_id=$2 AND r.kind='reading'
            AND (s.id::text=$3 OR s.id=(SELECT step_id FROM checklist_result WHERE id::text=$4))`,
          [
            inspection,
            conflict.site_id,
            sent.fields.follow_up_step_id ?? null,
            sent.fields.result_id ?? null,
          ],
        );
        verified = before.rows[0]?.id;
      }
      const applies =
        (record?.version ?? 0) === command.seen &&
        !isNoteEffect(effect) &&
        (await applyAsAuthor(tx, who, held, entry, conflict, {
          sent: asReviewed(sent, record),
          decision,
          effect,
        })) === null;
      if (!applies) {
        await tx.client.query("ROLLBACK TO SAVEPOINT apply_decision");
        return false;
      }
      if (verified && typeof inspection === "string") {
        const after = await tx.client.query<{ lead_id: string }>(
          `SELECT lead_id FROM work_order
            WHERE id=hum_checklist_finding_work($1) AND hum_checklist_finding_settled_by($1) IS NULL
              AND site_id=$2 AND lead_id IS NOT NULL`,
          [verified, conflict.site_id],
        );
        if (after.rows[0])
          await emitEvent(tx, {
            kind: "recheck_reopened",
            siteId: conflict.site_id,
            recordId: inspection,
            payload: { person_ids: [after.rows[0].lead_id], step_id: verified },
          });
      }
      await tx.client.query("RELEASE SAVEPOINT apply_decision");
      return true;
    } catch (err) {
      if (refusedFor(err) === null) throw err;
      await tx.client.query("ROLLBACK TO SAVEPOINT apply_decision");
      return false;
    }
  }

  /**
   * Makes one pending decision final once Hum's clock passes its Undo
   * time, at most once: the row lock orders it against an undo and another
   * finalizer, and a row already final or still undoable is left alone.
   */
  async function finalize(id: string): Promise<boolean> {
    return withActor(pool, REVIEW_ACTOR, async (tx) => {
      const found = await tx.client.query<ConflictRecord>(
        "SELECT * FROM sync_conflict WHERE id = $1 FOR UPDATE SKIP LOCKED",
        [id],
      );
      const conflict = found.rows[0];
      if (
        !conflict ||
        !pendingDecision(conflict) ||
        now() < undoWindow(conflict).until
      )
        return false;
      const reviewer = conflict.resolved_by ?? "";
      if (
        conflict.table_name === "part_bin_count" &&
        (reviewer === conflict.client_person_id ||
          !mayDo(
            await rolesAt(tx.client, reviewer, conflict.site_id),
            "settleAnyConflict",
          ))
      ) {
        await reopen(tx, conflict.id);
        return true;
      }
      if (
        conflict.table_name !== "meter_reading" &&
        conflict.table_name !== "part_movement" &&
        conflict.resolution === "accepted" &&
        !(await applyDecision(tx, conflict, reviewer))
      ) {
        await reopen(tx, conflict.id);
        return true;
      }
      await tx.client.query("SELECT set_config('hum.actor', $1, true)", [
        reviewer,
      ]);
      if (
        conflict.table_name === "part_movement" &&
        !(await finalizePartMovement(
          { client: tx.client, actor: reviewer },
          conflict,
        ))
      ) {
        await reopen(tx, conflict.id);
        return true;
      }
      if (
        conflict.table_name === "part_bin_count" &&
        conflict.late_reason === "count_replayed" &&
        conflict.resolution === "rejected"
      ) {
        const actorTx = { client: tx.client, actor: reviewer };
        const held = await rolesAt(tx.client, reviewer, conflict.site_id);
        await actAs(actorTx, held, "settleAnyConflict", {
          siteId: conflict.site_id,
          madeAt: new Date(now()),
        });
        if (
          !conflict.reject_reason ||
          !(await reverseReplayedCount(
            actorTx,
            conflict.site_id,
            conflict.record_id,
            conflict.change_id,
            conflict.reject_reason,
          ))
        ) {
          await reopen(tx, conflict.id);
          return true;
        }
      }
      if (conflict.table_name === "meter_reading") {
        const actorTx = { client: tx.client, actor: reviewer };
        const held = await rolesAt(tx.client, reviewer, conflict.site_id);
        await actAs(actorTx, held, "settleAnyConflict");
        if (
          !(await settleLateReading(
            actorTx,
            conflict.site_id,
            conflict.record_id,
            conflict.resolution === "rejected" ? conflict.reject_reason : null,
            new Date(now()),
          ))
        ) {
          await reopen(tx, conflict.id);
          return true;
        }
      }
      await updateRecord(tx, "sync_conflict", conflict.id, {
        undo_until: null,
        undo_held_until: null,
      });
      return true;
    });
  }

  async function finalizePartMovement(tx: ActorTx, conflict: ConflictRecord) {
    const held = await rolesAt(tx.client, tx.actor, conflict.site_id);
    if (!mayDo(held, "settleAnyConflict")) return false;
    await actAs(tx, held, "settleAnyConflict", {
      siteId: conflict.site_id,
      madeAt: null,
    });
    const pending = await pendingPartMovement(
      tx,
      conflict.site_id,
      conflict.record_id,
    );
    const decided = (
      await tx.client.query<{ payload: Change; device_id: string }>(
        "SELECT payload, device_id FROM sync_change WHERE change_id = $1",
        [conflict.resolved_change_id],
      )
    ).rows[0];
    if (!pending || !decided) return false;
    const decision = decided.payload;
    if (conflict.resolution === "rejected") {
      const recharge = parsePartRecharge(decision.fields.recharge);
      const target =
        recharge &&
        (await partRechargeTarget(tx.client, conflict.site_id, recharge));
      if (!target) return false;
      await updateRecord(tx, "part_movement", pending.id, {
        ...target,
        pending: false,
      });
      return true;
    }
    const order = pending.work_order_id
      ? (
          await tx.client.query<{ status: string }>(
            "SELECT status FROM work_order WHERE id = $1 AND site_id = $2 FOR NO KEY UPDATE",
            [pending.work_order_id, conflict.site_id],
          )
        ).rows[0]
      : null;
    const asset = pending.asset_id
      ? (
          await tx.client.query<{ state: string }>(
            "SELECT state FROM asset WHERE id = $1 AND site_id = $2 FOR SHARE",
            [pending.asset_id, conflict.site_id],
          )
        ).rows[0]
      : null;
    if (
      pending.work_order_id &&
      order?.status === "closed" &&
      asset?.state !== "retired" &&
      conflict.late_reason !== "retired"
    ) {
      const failure = await reopenForLateEntry(
        tx,
        {
          person_id: tx.actor,
          device_id: decided.device_id,
          client: "web",
        },
        conflict,
        pending.work_order_id,
        decision,
      );
      if (failure) return false;
    }
    await updateRecord(tx, "part_movement", pending.id, { pending: false });
    return true;
  }

  async function finalizeDue(): Promise<number> {
    const due = await pool.query<{ id: string }>(
      `SELECT id FROM sync_conflict
       WHERE route = 'review_queue' AND undo_until IS NOT NULL AND undo_until <= $1
       ORDER BY undo_until LIMIT $2`,
      [new Date(now()), FINALIZE_BATCH],
    );
    let done = 0;
    for (const { id } of due.rows) {
      // A decision that can't be made final now stays pending and is
      // tried again on the next call; it never holds up the sync.
      const final = await finalize(id).catch((err: unknown) => {
        console.error(`could not finalize review decision ${id}:`, err);
        return false;
      });
      if (final) done++;
    }
    return done;
  }

  /**
   * Applies an accepted late entry as its author's change, made when their
   * device made it: their roles now must still allow it, and the record's
   * audit entry names them and their device. The decision's own context is
   * put back after. A refusal, or null.
   */
  async function applyAsAuthor(
    tx: ActorTx,
    who: Identity,
    held: HeldRoles,
    entry: WritableTable,
    conflict: ConflictRecord,
    {
      sent,
      decision,
      effect,
    }: {
      sent: Change;
      decision: Change;
      effect: Exclude<AcceptEffect, "keep_as_note" | "attach_as_note">;
    },
  ): Promise<Receipt | null> {
    // `hum.review_accept` names this entry only while its accept is written
    // (`hum_accepting` in 0053): the database lets an accepted entry through
    // where a bare review row never does, and a guest's entry is judged by
    // their grant on the work order it was made for, even after their access
    // ended (Roles rule 8). A rollback to the caller's savepoint clears it.
    const guest = await tx.client.query<{ guest: boolean }>(
      "SELECT hum_is_guest($1) AS guest",
      [conflict.client_person_id],
    );
    const lateGuest = guest.rows[0]?.guest === true;
    const accepting = (id: string) =>
      tx.client.query("SELECT set_config('hum.review_accept', $1, true)", [id]);
    await accepting(conflict.id);
    const refusal = await applyAsAuthorWith(tx, who, held, entry, conflict, {
      sent,
      decision,
      effect,
      lateGuest,
    });
    await accepting("");
    return refusal;
  }

  async function applyAsAuthorWith(
    tx: ActorTx,
    who: Identity,
    held: HeldRoles,
    entry: WritableTable,
    conflict: ConflictRecord,
    {
      sent,
      decision,
      effect,
      lateGuest,
    }: {
      sent: Change;
      decision: Change;
      effect: Exclude<AcceptEffect, "keep_as_note" | "attach_as_note">;
      lateGuest: boolean;
    },
  ): Promise<Receipt | null> {
    const author = conflict.client_person_id;
    const guestOrder = lateGuest
      ? await guestWorkOrderOf(tx, sent, author)
      : null;
    const authorHeld = guestOrder
      ? await rolesOnWorkOrder(tx.client, author, {
          id: guestOrder,
          site_id: conflict.site_id,
        })
      : await rolesAt(tx.client, author, conflict.site_id);
    const choice = parseLateChoice(conflict.late_choice);
    if (choice)
      return settleAsAuthor(tx, who, held, entry, conflict, choice, {
        sent,
        decision,
        authorHeld,
      });
    const parsed =
      sent.op === "command"
        ? adapterFor(entry.table).push.command(sent.fields, {
            drafting,
            changeId: sent.change_id,
            // `sent` has the versions its reviewer saw here, whatever install
            // the phone made it on.
            seen: { deviceId: conflict.client_device_id, versions: sent.base },
          })
        : null;
    const needs =
      sent.op === "command"
        ? parsed && entry.commands?.[parsed.kind]
        : needsOf(entry, sent);
    if (!needs) return refuse(decision, "invalid", "bad_request");
    if (needs !== "membership" && !mayDo(authorHeld, needs))
      return refuse(decision, "not_allowed", "author_not_allowed");
    if (effect === "reopen_then_apply") {
      const orderId =
        (await adapterFor(entry.table).review.reviewOrder(tx, sent)) ??
        conflict.record_id;
      const reopened = await reopenForLateEntry(
        tx,
        who,
        conflict,
        orderId,
        decision,
      );
      if (reopened) return reopened;
    }
    return withAuthorAuditContext(
      tx,
      who,
      held,
      conflict,
      { sent, decision },
      async (authorTx, madeAt) => {
        if (parsed) {
          const result = await parsed.apply(
            authorTx,
            author,
            sent.record_id,
            sent.site_id,
            madeAt,
            now,
          );
          return "error" in result ? commandRefusal(decision, result) : null;
        }
        if (needs !== "membership")
          await actAs(authorTx, authorHeld, needs, {
            siteId: sent.site_id,
            madeAt,
          });
        const receipt = await apply(
          authorTx,
          { ...who, person_id: author, device_id: conflict.client_device_id },
          entry,
          sent,
          { late: true },
        );
        return receipt.outcome === "refused"
          ? refuse(decision, receipt.reason, receipt.detail)
          : null;
      },
    );
  }

  async function reopenForLateEntry(
    tx: ActorTx,
    who: Identity,
    conflict: ConflictRecord,
    orderId: string,
    decision: Change,
  ): Promise<Receipt | null> {
    await tx.client.query("SELECT set_config('hum.late_reopen', 'true', true)");
    const reopened = await applyWorkOrderCommand(
      tx,
      who.person_id,
      orderId,
      { kind: "reopen", from: "closed", reason: LATE_ENTRY_REOPEN_REASON },
      conflict.site_id,
      deviceTime(decision.made_at),
    );
    await tx.client.query("SELECT set_config('hum.late_reopen', '', true)");
    return "error" in reopened ? commandRefusal(decision, reopened) : null;
  }

  async function settleAsAuthor(
    tx: ActorTx,
    who: Identity,
    held: HeldRoles,
    entry: WritableTable,
    conflict: ConflictRecord,
    choice: NonNullable<ReturnType<typeof parseLateChoice>>,
    {
      sent,
      decision,
      authorHeld,
    }: { sent: Change; decision: Change; authorHeld: HeldRoles },
  ): Promise<Receipt | null> {
    if (!mayDo(held, "settleAnyConflict"))
      return refuse(decision, "not_allowed");
    const author = conflict.client_person_id;
    const found = await tx.client.query<ConflictRecord>(
      "SELECT * FROM sync_conflict WHERE id = $1 FOR UPDATE",
      [sent.record_id],
    );
    const clash = found.rows[0];
    if (
      clash?.route !== "conflict_inbox" ||
      clash.site_id !== conflict.site_id ||
      clash.table_name !== conflict.table_name ||
      clash.record_id !== conflict.record_id ||
      clash.field !== choice.field
    )
      return refuse(decision, "unknown_record");
    if (clash.status === "resolved") return refuse(decision, "settled_first");
    const locked = await tx.client.query<{ row: JsonRow }>(
      `SELECT to_jsonb(t) AS row FROM ${ident(clash.table_name)} t
       WHERE t.id = $1 FOR NO KEY UPDATE`,
      [clash.record_id],
    );
    const record = locked.rows[0]?.row;
    if (!record) return refuse(decision, "unknown_record");
    const settles =
      clash.client_person_id === author
        ? "settleOwnConflict"
        : "settleAnyConflict";
    if (!mayDo(authorHeld, settles))
      return refuse(decision, "not_allowed", "author_not_allowed");
    const kept = (choice.value ?? null) as Json;
    if (
      !isDeepStrictEqual(kept, record[choice.field] ?? null) &&
      entry.needs !== "membership"
    ) {
      if (!mayDo(authorHeld, entry.needs))
        return refuse(decision, "not_allowed", "author_not_allowed");
      if (!mayDo(held, entry.needs)) return refuse(decision, "not_allowed");
    }
    return withAuthorAuditContext(
      tx,
      who,
      held,
      conflict,
      { sent, decision },
      async (authorTx, madeAt) => {
        await actAs(authorTx, authorHeld, settles, {
          siteId: sent.site_id,
          madeAt,
        });
        await settleWith(authorTx, clash, record, {
          keep: choice.keep,
          kept,
          by: author,
          changeId: sent.change_id,
          undoUntil: new Date(now()),
        });
        return null;
      },
    );
  }

  async function withAuthorAuditContext(
    tx: ActorTx,
    who: Identity,
    held: HeldRoles,
    conflict: ConflictRecord,
    { sent, decision }: { sent: Change; decision: Change },
    write: (authorTx: ActorTx, madeAt: Date | null) => Promise<Receipt | null>,
  ): Promise<Receipt | null> {
    const author = conflict.client_person_id;
    const authorTx: ActorTx = { actor: author, client: tx.client };
    const madeAt = deviceTime(sent.made_at);
    const act = (actor: string) =>
      tx.client.query("SELECT set_config('hum.actor', $1, true)", [actor]);
    await act(author);
    await setAuditContext(authorTx, {
      device: {
        id: conflict.client_device_id,
        changeId: sent.change_id,
        madeAt,
        madeOffline: sent.made_offline,
      },
    });
    const refusal = await write(authorTx, madeAt);
    await act(who.person_id);
    await setAuditContext(tx, {
      device: {
        id: who.device_id,
        changeId: decision.change_id,
        madeAt: deviceTime(decision.made_at),
        madeOffline: decision.made_offline,
      },
    });
    await actAs(tx, held, "settleAnyConflict", {
      siteId: conflict.site_id,
      madeAt: deviceTime(decision.made_at),
    });
    return refusal;
  }

  async function applyRequestCreate(
    tx: ActorTx,
    change: Change,
  ): Promise<Receipt> {
    const sent = await sendOfflineRequest(
      tx,
      change.site_id,
      change.record_id,
      change.fields,
    );
    if ("error" in sent)
      return sent.error === "not_allowed"
        ? refuse(change, "not_allowed")
        : refuse(change, "invalid", sent.error);
    return {
      change_id: change.change_id,
      outcome: "applied",
      record_version: sent.record.version,
      field_versions: sent.record.field_versions,
      conflicts: [],
    };
  }

  async function decide(
    tx: ActorTx,
    who: Identity,
    change: Change,
    author: Author,
  ): Promise<Receipt> {
    const visible = await tx.client.query(
      `SELECT 1 FROM site s WHERE s.id = $2::uuid
         AND (${siteVisibleTo("$1")} OR hum_site_guest(s.id, ($1)::text))`,
      [who.person_id, change.site_id],
    );
    const reasonRefused = reasonProblem(change);
    if (visible.rows.length === 0) {
      // A still-signed-in sender can discard their own offline report and its
      // refused photos, without reading anything from the old site (#287), and
      // their own refused stop (#1734).
      if (
        change.op === "discard" &&
        (change.table === "request" ||
          change.table === "media" ||
          change.table === "asset_downtime") &&
        !reasonRefused &&
        change.resends === undefined
      )
        return discard(tx, who, change, true);
      return refuse(change, "not_a_member");
    }
    if (reasonRefused) return refuse(change, "invalid", reasonRefused);
    if (
      change.resends !== undefined &&
      ((change.op !== "create" &&
        change.op !== "update" &&
        change.op !== "command") ||
        !(await waitingRefusal(tx, who, change, change.resends)))
    )
      return refuse(change, "invalid", "not_resendable");
    if (change.op === "discard") return discard(tx, who, change);
    const entry = tables.get(change.table);
    if (!entry) return refuse(change, "unknown_table");
    if (!("needs" in entry) || !entry.ops.includes(change.op))
      return refuse(change, "op_not_allowed");
    // Only these commands carry both the starting values and their versions
    // and are checked against the export before their normal authority runs.
    if (
      change.before_restore &&
      change.op === "command" &&
      !(entry.table === "asset" && change.fields.kind === "move") &&
      !(entry.table === "work_order" && change.fields.kind === "start")
    )
      return refuse(change, "op_not_allowed");
    if (change.op === "command")
      return entry.table === "sync_conflict"
        ? conflictCommand(tx, who, change, author)
        : command(tx, who, entry, change, author);
    const requestCreate = isRequestCreate(change);
    const needs = needsOf(entry, change);
    const requestPhoto =
      entry.table === "media" &&
      change.op === "create" &&
      typeof change.fields.request_id === "string";
    if ((entry.table === "request" && change.op === "update") || requestPhoto) {
      // Hold the request's state through the edit and conflict check. A
      // decided request must refuse even when the edit's base is stale.
      const requestId = requestPhoto
        ? change.fields.request_id
        : change.record_id;
      if (typeof requestId !== "string" || !UUID_TEXT.test(requestId))
        return refuse(change, "invalid", "bad_request");
      const own = await tx.client.query<{ state: string }>(
        `SELECT state FROM request
         WHERE id = $1 AND site_id = $2 AND created_by = $3 AND deleted_at IS NULL
         FOR NO KEY UPDATE`,
        [requestId, change.site_id, who.person_id],
      );
      if (!own.rows[0]) return refuse(change, "not_allowed");
      const requestRoles = await rolesAt(
        tx.client,
        who.person_id,
        change.site_id,
      );
      if (!heldList(requestRoles).some((role) => role !== "Viewer"))
        return refuse(change, "not_allowed");
      if (requestPhoto) {
        if (
          change.fields.work_order_id != null ||
          change.fields.kind !== "photo"
        )
          return refuse(change, "invalid", "media_request_photo");
        // A lost response may turn the original online send into an offline
        // retry. The online transaction registered this photo before triage.
        const registered = await tx.client.query<{
          digest: string;
          byte_size: string;
          part_size: number;
          part_count: number;
          mime_type: string;
        }>(
          `SELECT digest, byte_size::text, part_size, part_count, mime_type
           FROM media WHERE id = $1 AND site_id = $2 AND request_id = $3
           AND created_by = $4 AND kind = 'photo' AND deleted_at IS NULL
           AND purged_at IS NULL`,
          [change.record_id, change.site_id, requestId, who.person_id],
        );
        const photo = registered.rows[0];
        if (
          photo &&
          photo.digest === change.fields.digest &&
          typeof change.fields.byte_size === "number" &&
          photo.byte_size === String(change.fields.byte_size) &&
          photo.part_size === change.fields.part_size &&
          photo.part_count === change.fields.part_count &&
          photo.mime_type === change.fields.mime_type
        ) {
          const now = await versionOf(tx, "media", change.record_id);
          return {
            change_id: change.change_id,
            outcome: "applied",
            record_version: now.version,
            field_versions: now.field_versions,
            conflicts: [],
          };
        }
        if (own.rows[0].state !== "sent")
          return refuse(change, "invalid", "request_decided");
      } else {
        if (own.rows[0].state !== "sent")
          return refuse(change, "invalid", "request_decided");
        const description = change.fields.description;
        if (
          typeof description !== "string" ||
          description !== description.trim() ||
          requestDescriptionProblem(description) !== null
        )
          return refuse(change, "invalid", "request_description_invalid");
      }
    } else if (requestCreate) {
      if (change.made_offline !== true) return refuse(change, "op_not_allowed");
      if (await queuedBeforeAccessEnded(tx, who, change, author))
        return refuse(change, "not_allowed");
    } else if (needs !== "membership" && entry.table !== "part_bin_count") {
      const held = await rolesForChange(tx, who, change);
      if (
        !(held.guest && entry.table === "meter_reading") &&
        !mayDo(held, needs)
      )
        return refuse(change, "not_allowed");
      await actAs(tx, held, needs, {
        siteId: change.site_id,
        madeAt: deviceTime(change.made_at),
      });
    }
    const unwritable = Object.keys(change.fields).find(
      (f) =>
        !entry.writable.includes(f) &&
        !(change.op === "create" && entry.createOnly?.includes(f)) &&
        !(change.op === "update" && entry.updateOnly?.includes(f)),
    );
    if (unwritable) return refuse(change, "field_not_writable", unwritable);
    if (
      entry.table === "work_order" &&
      change.fields.estimated_cost != null &&
      (typeof change.fields.estimated_cost !== "number" ||
        !validEstimatedCost(change.fields.estimated_cost))
    )
      return refuse(change, "invalid", "estimated_cost_invalid");
    if (
      entry.table === "comment" &&
      change.fields.photos !== undefined &&
      (!commentId(change.fields.purchase_order_id) ||
        !commentPhotos(change.fields.photos))
    )
      return refuse(change, "invalid", "bad_comment_photos");
    if (entry.table === "part_movement")
      return syncPartMovement(tx, who, entry, change, author);
    if (entry.table === "temporary_fix_record")
      return syncTemporaryFix(tx, who, entry, change, author);
    if (entry.table === "serial_spare_action") {
      if (change.made_offline !== true) return refuse(change, "op_not_allowed");
      return syncSerialInspection(tx, who, entry, change, author);
    }
    if (entry.table === "serial_spare_repair_cycle") {
      if (change.made_offline !== true) return refuse(change, "op_not_allowed");
      const removal = parseSyncedSerialRemoval(change.fields);
      if (!removal) return refuse(change, "invalid", "bad_request");
      await lockPartReservations(tx, change.site_id);
      const recorded = await tx.client.query(
        "SELECT 1 FROM serial_spare_repair_cycle WHERE id = $1 OR original_issue_id = $2",
        [change.record_id, removal.issueId],
      );
      if (recorded.rowCount) return apply(tx, who, entry, change);
    }
    const late = requestCreate
      ? null
      : await lateness(tx, who, entry, change, author);
    if (entry.table === "meter_reading") {
      const heldGuest =
        late?.reason === "access_ended" &&
        (await rolesForChange(tx, who, change)).guest === true;
      return fileReading(tx, who, entry, change, late, heldGuest);
    }
    if (entry.table === "part_bin_count") {
      if (change.made_offline !== true) return refuse(change, "op_not_allowed");
      if (late) return refuse(change, "not_allowed");
      const input = parseOfflineBinCount(change);
      if (!input) return refuse(change, "invalid", "bad_request");
      const result = await postLiveBinCount(tx, change.site_id, input, {
        deviceId: who.device_id,
        currentGuestAccess: change.access === author.access_generation,
      });
      if (result.outcome === "awaiting_approval")
        return bareLate(change.change_id, result.reviewId);
      if ("error" in result && result.error)
        return refuse(
          change,
          result.error === "role_refused"
            ? "not_allowed"
            : result.error === "not_found"
              ? "unknown_record"
              : "invalid",
          result.error,
        );
      if (result.outcome !== "posted")
        return refuse(change, "invalid", result.outcome);
      // Guests see the outcome on the assigned order, never a Stock record in pull.
      const held = await rolesAt(tx.client, who.person_id, change.site_id);
      if (!mayDo(held, "readSiteRecords"))
        return {
          change_id: change.change_id,
          outcome: "applied",
          record_version: 0,
          field_versions: {},
          conflicts: [],
        };
      const row = await versionOf(tx, entry.table, change.record_id);
      return {
        change_id: change.change_id,
        outcome: "applied",
        record_version: row.version,
        field_versions: row.field_versions,
        conflicts: [],
      };
    }
    if (late) {
      if (entry.table === "comment" || entry.table === "comment_version") {
        const problem = commentProblem(entry.table, change.fields);
        if (problem) return refuse(change, "invalid", problem);
        if (
          entry.table === "comment" &&
          change.fields.purchase_order_id != null
        ) {
          const order = commentId(change.fields.purchase_order_id);
          if (
            !order ||
            !(await purchaseOrderRead?.(tx.client, who.person_id, order))
          )
            return refuse(change, "unknown_record");
          const found = await tx.client.query(
            "SELECT 1 FROM purchase_order WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL",
            [order, change.site_id],
          );
          if (!found.rowCount) return refuse(change, "unknown_record");
        }
        if (entry.table === "comment_version") {
          const parent = await commentOwner(
            tx.client,
            String(change.fields.comment_id),
          );
          if (
            parent?.purchase_order_id &&
            (parent.site_id !== change.site_id ||
              parent.created_by !== who.person_id ||
              !(await purchaseOrderRead?.(
                tx.client,
                who.person_id,
                parent.purchase_order_id,
              )))
          )
            return refuse(change, "unknown_record");
        }
      }
      return routeToReview(tx, who, entry, change, late);
    }

    await tx.client.query("SAVEPOINT apply_change");
    try {
      const receipt = requestCreate
        ? await applyRequestCreate(tx, change)
        : await apply(tx, who, entry, change);
      if (
        receipt.outcome === "refused" &&
        (change.on_the_spot || requestCreate)
      )
        await tx.client.query("ROLLBACK TO SAVEPOINT apply_change");
      await tx.client.query("RELEASE SAVEPOINT apply_change");
      return receipt;
    } catch (err) {
      const why = refusedFor(err);
      if (why === null) throw err;
      await tx.client.query("ROLLBACK TO SAVEPOINT apply_change");
      return refuse(change, "invalid", requestCreate ? "bad_request" : why);
    }
  }

  async function syncSerialInspection(
    tx: ActorTx,
    who: Identity,
    entry: WritableTable,
    change: Change,
    author: Author,
  ): Promise<Receipt> {
    const inspection = parseSyncedSerialInspection(
      change.record_id,
      change.fields,
    );
    if (!inspection) return refuse(change, "invalid", "bad_request");
    await lockPartReservations(tx, change.site_id);

    // An inspection already committed by the online route can replay after
    // the order closes. The writer compares the original author and outcome.
    const recorded = await tx.client.query(
      `SELECT 1 FROM serial_spare_action
       WHERE id = $1 OR (site_id = $2 AND cycle_id = $3 AND kind = 'inspect')`,
      [inspection.id, change.site_id, inspection.cycleId],
    );
    if (recorded.rowCount) return apply(tx, who, entry, change);
    if (!(await serialInspectionOrder(tx, change)))
      return refuse(change, "unknown_record");

    const prior = await tx.client.query<{
      id: string;
      record_id: string;
      client_person_id: string;
      fields: Change["fields"];
    }>(
      `SELECT c.id, c.record_id, c.client_person_id, ch.payload -> 'fields' AS fields
       FROM sync_conflict c JOIN sync_change ch ON ch.change_id = c.change_id
       WHERE c.site_id = $1 AND c.table_name = 'serial_spare_action'
         AND c.route = 'review_queue'
         AND (c.record_id = $2 OR (
           (c.status = 'open' OR c.undo_until IS NOT NULL)
           AND lower(ch.payload -> 'fields' ->> 'cycle_id') = $3
         ))
       ORDER BY (c.record_id = $2) DESC, c.sync_seq LIMIT 1`,
      [change.site_id, change.record_id, inspection.cycleId],
    );
    const kept = prior.rows[0];
    if (kept && kept.record_id !== inspection.id)
      return refuse(change, "invalid", "inspection_under_review");
    if (kept)
      return kept.client_person_id === who.person_id &&
        isDeepStrictEqual(kept.fields, change.fields)
        ? bareLate(change.change_id, kept.id)
        : refuse(change, "change_id_taken");

    const late = await lateness(tx, who, entry, change, author);
    return late
      ? routeToReview(tx, who, entry, change, late)
      : apply(tx, who, entry, change);
  }

  /**
   * A statement about a temporary fix (#1726): kept now, or waiting for a
   * supervisor when it is late. The phone's change has its own receipt under
   * its `change_id`. The statement's is under its record's id, which
   * `arrivalOf` and `applyTemporaryFix` let through once, so one sent in two
   * changes, or by two routes, is one record or one entry.
   */
  async function syncTemporaryFix(
    tx: ActorTx,
    who: Identity,
    entry: SyncedTable,
    change: Change,
    author: Author,
  ): Promise<Receipt> {
    const command = temporaryFixOf(change);
    if (!command) return refuse(change, "invalid", "bad_request");
    const arrival = await arrivalOf(tx, change.site_id, command, now);
    if ("error" in arrival) return commandRefusal(change, arrival);
    if (arrival.arrived === "before")
      return bareLate(change.change_id, arrival.review_id);
    const late =
      arrival.arrived === "kept"
        ? null
        : ((await lateness(tx, who, entry, change, author)) ??
          (arrival.arrived === "late" ? arrival : null));
    return late
      ? routeToReview(tx, who, entry, change, late)
      : apply(tx, who, entry, change);
  }

  async function syncPartMovement(
    tx: ActorTx,
    who: Identity,
    entry: SyncedTable,
    change: Change,
    author: Author,
  ): Promise<Receipt> {
    const input = parsePartMovement(change.record_id, change.fields);
    if (!input) return refuse(change, "invalid", "bad_request");
    const offline = change.made_offline === true;
    const restored = await queuedBeforeAccessEnded(tx, who, change, author);
    await tx.client.query("SAVEPOINT apply_part_movement");
    try {
      const applied = await applyPartMovement(tx, change.site_id, input, {
        offline: offline || restored,
        deviceId: who.device_id,
        madeAt: deviceTime(change.made_at),
        seenStatus: change.seen_status,
        beforeRestore: change.before_restore,
        ...(restored && { accessEndedAt: await accessEndedAt(tx, who, now) }),
      });
      if ("error" in applied) {
        await tx.client.query("RELEASE SAVEPOINT apply_part_movement");
        return refuse(
          change,
          applied.error === "role_refused"
            ? "not_allowed"
            : applied.error === "not_found"
              ? "unknown_record"
              : "invalid",
          applied.error,
        );
      }
      const row = await versionOf(tx, "part_movement", input.id);
      const previousReview =
        !applied.fresh && applied.movement.pending
          ? (
              await tx.client.query<{ id: string }>(
                `SELECT id FROM sync_conflict WHERE site_id = $1 AND table_name = 'part_movement'
             AND record_id = $2 AND route = 'review_queue' AND client_person_id = $3`,
                [change.site_id, input.id, who.person_id],
              )
            ).rows[0]
          : undefined;
      const receipt: Receipt = previousReview
        ? { ...bareLate(change.change_id, previousReview.id), ...row }
        : applied.late
          ? await routeToReview(tx, who, entry, change, applied.late)
          : {
              change_id: change.change_id,
              outcome: "applied",
              record_version: row.version,
              field_versions: row.field_versions,
              conflicts: [],
            };
      if (receipt.outcome === "refused")
        await tx.client.query("ROLLBACK TO SAVEPOINT apply_part_movement");
      await tx.client.query("RELEASE SAVEPOINT apply_part_movement");
      return receipt;
    } catch (err) {
      const why = refusedFor(err);
      if (why === null) throw err;
      await tx.client.query("ROLLBACK TO SAVEPOINT apply_part_movement");
      await tx.client.query("RELEASE SAVEPOINT apply_part_movement");
      return refuse(change, "invalid", why);
    }
  }

  /** Check the whole batch before committing even its first item. An older
   * phone keeps HTTP failures queued but settles individual refusals. */
  async function admitPhone(
    who: Identity,
    changes: Change[],
  ): Promise<Change[]> {
    const {
      rows: [epoch],
    } = await pool.query<{ id: string; restored: boolean }>(
      "SELECT id, base_seq > 0 AS restored FROM sync_epoch",
    );
    if (!epoch) throw new Error("sync_epoch is empty");
    if (epoch.restored) {
      const legacy = changes.filter(
        (c) => !c.before_restore && c.queued_install === undefined,
      );
      if (legacy.length) {
        const missing = await pool.query(
          `SELECT FROM unnest($1::text[]) AS incoming(id)
           WHERE NOT EXISTS (SELECT FROM sync_change
             WHERE change_id=incoming.id AND person_id=$2 AND device_id=$3)
           LIMIT 1`,
          [legacy.map((c) => c.change_id), who.person_id, who.device_id],
        );
        if (missing.rowCount) throw new PhoneUpdateRequired();
      }
    }
    // Keep transport metadata out of exact receipt comparisons. Unknown
    // history takes the same value checks as a known pre-restore change.
    return changes.map(({ queued_install, ...change }) => {
      if (
        !epoch.restored ||
        queued_install === epoch.id ||
        change.before_restore
      )
        return change;
      // An untagged move has no verified export snapshot. #1506 can
      // still recognise a no-op or the original placement on both sides.
      // Force a different history for every other placement, even if the
      // old app already replaced its cursor or both versions coincide.
      if (
        change.table === "asset" &&
        change.op === "command" &&
        change.fields.kind === "move"
      )
        return { ...change, move_origin: "unknown" };
      return { ...change, before_restore: true };
    });
  }

  async function pushOne(who: Identity, change: Change): Promise<Receipt> {
    return withActor(pool, who.person_id, async (tx) => {
      await lockChange(tx, change.change_id);
      // Ending access locks the person row first; holding it shared
      // orders this change before or after that end, never across it.
      const author = await tx.client.query<
        Author & { access_ended_at: Date | null }
      >(
        "SELECT access_generation, access_ended_at FROM person WHERE id = $1 FOR SHARE",
        [who.person_id],
      );
      const person = author.rows[0];
      if (!person || person.access_ended_at) throw new AccessEnded();
      if (who.session_id) {
        const session = await tx.client.query(
          "SELECT 1 FROM auth_session WHERE id = $1 AND deleted_at IS NULL",
          [who.session_id],
        );
        if (!session.rows.length) throw new AccessEnded();
      }

      const stored = await storedChange(tx, change.change_id);
      if (stored)
        return stored.person_id === who.person_id &&
          stored.device_id === who.device_id &&
          (!(exactReplay(change) || exactReplay(stored.payload)) ||
            isDeepStrictEqual(
              replayPayload(change),
              replayPayload(stored.payload),
            ))
          ? {
              ...(await namingKeptWork(
                tx,
                who,
                stored.payload,
                stored.response,
              )),
              replayed: true,
            }
          : refuse(change, "change_id_taken");

      // Who and which device come from the session; only the time made
      // comes from the change (Foundation rule 13).
      await setAuditContext(tx, {
        device: {
          id: who.device_id,
          changeId: change.change_id,
          madeAt: deviceTime(change.made_at),
          madeOffline: change.made_offline,
        },
      });
      const receipt = await decide(tx, who, change, person);
      if (receipt.outcome === "refused" && approvalRefusedStart(receipt.detail))
        await toldOf(tx.client, who.person_id, [change.record_id]);
      await tx.client.query(
        `INSERT INTO sync_change (change_id, site_id, device_id, person_id,
                                  table_name, record_id, outcome, response, payload)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          change.change_id,
          change.site_id,
          who.device_id,
          who.person_id,
          change.table,
          change.record_id,
          receipt.outcome,
          JSON.stringify(receipt),
          storedPayload(change),
        ],
      );
      return namingKeptWork(tx, who, change, receipt);
    });
  }

  /** The answer to a second follow-up from one finding, naming the work Hum kept (#1701). */
  async function namingKeptWork(
    tx: ActorTx,
    who: Identity,
    change: Change,
    receipt: Receipt,
  ): Promise<Receipt> {
    const step = change.fields.follow_up_step_id;
    if (
      receipt.outcome !== "refused" ||
      receipt.detail !== "checklist_finding_linked" ||
      change.table !== "work_order" ||
      typeof step !== "string"
    )
      return receipt;
    const kept = await keptWorkOf(tx, who.person_id, step);
    return kept ? { ...receipt, accepted_id: kept } : receipt;
  }

  /** A late receipt that names the review entry and nothing of the record. */
  function bareLate(changeId: string, reviewId: string): Receipt {
    return {
      change_id: changeId,
      outcome: "late",
      review_id: reviewId,
      record_version: 0,
      field_versions: {},
      conflicts: [],
    };
  }

  /**
   * Whether an ended guest's change is work a guest makes on a work order
   * still assigned to them at their site: a move, a close-out edit or
   * confirm, their own time, or a photo or recording (`guestWorkOrderOf`),
   * with only the fields and the command row a guest's grant allows. A
   * file's create keeps only what Hum stores of it (kind, size, digest,
   * parts); its bytes stay on the phone, and no part is taken until a
   * restore gives the guest a session again (`EndedUploadsNoPart`).
   */
  async function endedGuestMay(
    tx: ActorTx,
    who: EndedGuest,
    change: Change,
  ): Promise<SyncedTable | null> {
    const order =
      (await guestWorkOrderOf(tx, change)) ||
      (await adapterFor(change.table).access.endedGuestWorkOrder(
        tx,
        change,
        who,
      ));
    const entry = tables.get(change.table);
    if (
      !order ||
      change.site_id !== who.site_id ||
      change.resends !== undefined ||
      change.on_the_spot ||
      !entry ||
      !("needs" in entry) ||
      !entry.ops.includes(change.op)
    )
      return null;
    const guest: HeldRoles = { company: null, site: [], guest: true };
    if (change.op === "command") {
      const parsed = adapterFor(entry.table).push.command(change.fields, {
        drafting,
        changeId: change.change_id,
        seen: seenOnDevice(change, who.device_id, who.person_id),
      });
      const needs = parsed && entry.commands?.[parsed.kind];
      if (!needs || !mayDo(guest, needs)) return null;
    } else {
      const needs = needsOf(entry, change);
      if (
        needs === "membership" ||
        (entry.table !== "meter_reading" && !mayDo(guest, needs))
      )
        return null;
      const unwritable = Object.keys(change.fields).some(
        (f) =>
          !entry.writable.includes(f) &&
          !(change.op === "create" && entry.createOnly?.includes(f)),
      );
      if (unwritable) return null;
      if (entry.table === "comment" || entry.table === "comment_version") {
        if (
          commentProblem(entry.table, change.fields) ||
          change.fields.to_requester === true
        )
          return null;
      }
      if (
        entry.table === "work_order_time" &&
        change.fields.person_id !== who.person_id
      )
        return null;
    }
    const assigned = await tx.client.query(
      `SELECT 1 FROM work_order
       WHERE id = $1 AND site_id = $2 AND assignee_ids ? $3::text
       FOR NO KEY UPDATE`,
      [order, who.site_id, who.person_id],
    );
    return assigned.rows.length ? entry : null;
  }

  async function fileReading(
    tx: ActorTx,
    who: Identity,
    entry: SyncedTable,
    change: Change,
    late: Lateness,
    held: boolean,
  ): Promise<Receipt> {
    const input = parseMeterReading(
      change.record_id,
      change.fields,
      deviceTime(change.made_at),
    );
    if (!input) return refuse(change, "invalid", "meter_input_invalid");
    const result = await recordMeterReading(
      tx,
      change.site_id,
      input,
      held,
      undefined,
      new Date(now()),
    );
    if ("error" in result)
      return refuse(
        change,
        result.error === "role_refused"
          ? "not_allowed"
          : result.error === "not_found"
            ? "unknown_record"
            : "invalid",
        result.error,
      );
    if (!result.created) {
      const existing = await tx.client.query<{ id: string }>(
        `SELECT id FROM sync_conflict WHERE site_id=$1 AND table_name='meter_reading' AND record_id=$2
         AND client_person_id=$3 AND route='review_queue'`,
        [change.site_id, input.id, who.person_id],
      );
      if (existing.rows[0])
        return bareLate(change.change_id, existing.rows[0].id);
    } else if (late) return routeToReview(tx, who, entry, change, late);
    return {
      change_id: change.change_id,
      outcome: "applied",
      record_version: 1,
      field_versions: {},
      conflicts: [],
    };
  }

  function parseOfflineBinCount(change: Change) {
    const { part_bin_id, balance_version, quantity, reason } = change.fields;
    const countedAt = deviceTime(change.made_at);
    if (
      change.op !== "create" ||
      change.made_offline !== true ||
      !countedAt ||
      !UUID_TEXT.test(change.record_id) ||
      typeof part_bin_id !== "string" ||
      !UUID_TEXT.test(part_bin_id) ||
      typeof balance_version !== "number" ||
      !Number.isSafeInteger(balance_version) ||
      balance_version < 0 ||
      typeof quantity !== "string" ||
      !/^(?:0|[1-9][0-9]{0,10})(?:[.][0-9]{1,3})?$/.test(quantity) ||
      typeof reason !== "string" ||
      !reason ||
      reason !== reason.trim() ||
      reason.includes("\0") ||
      reason.length > 500
    )
      return null;
    const [whole, fraction = ""] = quantity.split(".");
    return {
      id: change.record_id,
      bin: part_bin_id,
      countedAt,
      balanceVersion: balance_version,
      quantity: BigInt(whole + fraction.padEnd(3, "0")),
      reason,
    };
  }

  async function endedGuestCountEntry(
    tx: ActorTx,
    who: EndedGuest,
    change: Change,
  ): Promise<SyncedTable | null> {
    const input = parseOfflineBinCount(change);
    if (
      !input ||
      change.access === undefined ||
      change.site_id !== who.site_id ||
      change.resends !== undefined ||
      change.on_the_spot ||
      Object.keys(change.fields).length !== 4 ||
      !(await assignedGuestCount(tx, who.site_id, input))
    )
      return null;
    const prior = await tx.client.query(
      `SELECT 1 FROM part_bin_count WHERE site_id = $1 AND id = $2
       UNION ALL SELECT 1 FROM sync_conflict
       WHERE site_id = $1 AND table_name = 'part_bin_count' AND record_id = $2
         AND late_reason IN ('access_ended', 'count_discrepancy')`,
      [who.site_id, input.id],
    );
    return prior.rowCount ? null : (tables.get("part_bin_count") ?? null);
  }

  async function pushEndedOne(
    who: EndedGuest,
    change: Change,
  ): Promise<Receipt | null> {
    return withActor(pool, who.person_id, async (tx) => {
      await lockChange(tx, change.change_id);
      // Their person row shared, as a push holds it: a restore or another
      // end waits for this change. Then the session is judged again under
      // that lock: still closed by the end now in force, at the same site.
      const author = await tx.client.query<{
        access_generation: number;
        access_ended_at: Date | null;
        site_id: string | null;
      }>(
        `SELECT p.access_generation, p.access_ended_at,
                hum_ended_guest_site($2::uuid) AS site_id
         FROM person p JOIN auth_session a ON a.person_id=p.id AND a.id=$2 AND a.device_id=$3 WHERE p.id = $1 FOR SHARE OF p`,
        [who.person_id, who.session_id, who.device_id],
      );
      const person = author.rows[0];
      if (!person?.access_ended_at || person.site_id !== who.site_id)
        return null;
      const stored = await storedChange(tx, change.change_id);
      if (stored) {
        const kept = stored.response;
        return stored.person_id === who.person_id &&
          stored.device_id === who.device_id &&
          kept.outcome === "late" &&
          (change.table !== "part_bin_count" ||
            isDeepStrictEqual(
              replayPayload(change),
              replayPayload(stored.payload),
            ))
          ? { ...bareLate(kept.change_id, kept.review_id), replayed: true }
          : null;
      }
      // Queued before the end: a stamp from the generation the end began
      // can't come from this phone, and a device time clearly past the end
      // is refused. The device's time only refuses; it never makes an
      // entry count, and the trail keeps it apart from Hum's receipt.
      const made = deviceTime(change.made_at);
      if (
        (change.access !== undefined &&
          change.access >= person.access_generation) ||
        made === null ||
        made.getTime() > person.access_ended_at.getTime() + DEVICE_SKEW_MS
      )
        return null;
      if (change.table === "meter_reading") {
        const input = parseMeterReading(change.record_id, change.fields, made);
        if (
          !input ||
          change.access === undefined ||
          +input.recorded_at > +person.access_ended_at + DEVICE_SKEW_MS
        )
          return null;
      }
      const entry =
        change.table === "part_bin_count"
          ? await endedGuestCountEntry(tx, who, change)
          : await endedGuestMay(tx, who, change);
      if (!entry) return null;
      await setAuditContext(tx, {
        device: {
          id: who.device_id,
          changeId: change.change_id,
          madeAt: deviceTime(change.made_at),
          madeOffline: change.made_offline,
        },
      });
      const late = {
        reason: "access_ended",
        at: person.access_ended_at,
      } as const;
      const routed =
        entry.table === "meter_reading"
          ? await fileReading(tx, who, entry, change, late, true)
          : await routeToReview(tx, who, entry, change, late);
      if (routed.outcome !== "late") return null;
      const receipt = bareLate(change.change_id, routed.review_id);
      await tx.client.query(
        `INSERT INTO sync_change (change_id, site_id, device_id, person_id,
                                  table_name, record_id, outcome, response, payload)
         VALUES ($1, $2, $3, $4, $5, $6, 'late', $7, $8)`,
        [
          change.change_id,
          change.site_id,
          who.device_id,
          who.person_id,
          change.table,
          change.record_id,
          JSON.stringify(receipt),
          storedPayload(change),
        ],
      );
      return receipt;
    });
  }

  const projectsConflicts = tables.has("sync_conflict");
  const projectsFlags = registry.some((t) => adapterFor(t.table).pull.raisedBy);
  const projectsPhotos = tables.has(PHOTO_TABLE);
  const projectsComments = tables.has("comment_version");
  const params = (() => {
    let n = 4;
    const person = projectsConflicts || projectsFlags ? `$${++n}` : "";
    const seesAll = projectsConflicts ? `$${++n}` : "";
    const seesDetails = projectsConflicts ? `$${++n}` : "";
    const handles = projectsFlags ? `$${++n}` : "";
    const photos = projectsPhotos ? `$${++n}` : "";
    const commentHistory = projectsComments ? `$${++n}` : "";
    const purchaseOrders =
      tables.has("comment") ||
      projectsComments ||
      tables.has("media") ||
      projectsConflicts
        ? `$${++n}`
        : "";
    return {
      person,
      seesAll,
      seesDetails,
      handles,
      photos,
      commentHistory,
      purchaseOrders,
    };
  })();
  const pullSql: PullSql = {
    ...params,
    conflictView: (viewer) => conflictViewSql("x", viewer, params.seesAll),
    reviewPurchaseVisible: reviewPurchaseVisibleSql("x", params.purchaseOrders),
  };
  /** A table's row as stored, less the columns pull never sends. */
  const stored = (t: SyncedTable) =>
    `(to_jsonb(x) - 'sync_txid'${(t.hidden ?? []).map((c) => ` - '${c}'`).join("")})`;
  /** An add-only row has no version columns: pull gives each version 1 (#171). */
  const addOnlyVersion = (t: SyncedTable) =>
    "addOnly" in t && t.addOnly
      ? `jsonb_build_object('version', 1, 'field_versions', '{}'::jsonb) || `
      : "";
  const pageSql = (() => {
    const where = (t: SyncedTable) => {
      const { pull } = adapterFor(t.table);
      return `WHERE ${inSite(t, "$1")} AND x.sync_txid >= $2::xid8
           AND ($3::bigint IS NULL OR x.sync_seq > $3::bigint)${
             pull.raisedBy
               ? `\n           AND (${params.handles}::boolean OR x.created_by = ${params.person}::text)`
               : ""
           }${pull.where?.(pullSql) ?? ""}`;
    };
    const parts = registry.map((t) => {
      if (t.table === PHOTO_TABLE)
        // Photos are large: only the pull's photo allowance, plus one more
        // with no bytes as the sentinel that ends the page before it.
        return `(SELECT '${t.table}' AS table_name, p.sync_seq,
                CASE WHEN p.n <= ${params.photos}::int
                     THEN to_jsonb(p.x) - 'sync_txid' END AS row
         FROM (SELECT x, x.sync_seq, row_number() OVER (ORDER BY x.sync_seq) AS n
               FROM ${ident(t.table)} x
               ${where(t)}
               ORDER BY x.sync_seq LIMIT ${params.photos}::int + 1) p)`;
      const { pull } = adapterFor(t.table);
      return `SELECT '${t.table}' AS table_name, x.sync_seq,
                ${
                  pull.row?.(pullSql, stored(t)) ??
                  `${addOnlyVersion(t)}${stored(t)}`
                }${pull.more?.(pullSql) ?? ""} AS row
         FROM ${ident(t.table)} x
         ${where(t)}`;
    });
    if (projectsConflicts)
      parts.push(`SELECT 'sync_refusal_ack' AS table_name, ch.sync_seq,
        jsonb_build_object('id', hum_refusal_target(ch), 'version', 1, 'field_versions', '{}'::jsonb) AS row
        FROM sync_change ch
        WHERE ch.site_id = $1 AND ch.person_id = ${params.person} AND ch.sync_txid >= $2::xid8
          AND ($3::bigint IS NULL OR ch.sync_seq > $3::bigint)
          AND hum_refusal_target(ch) IS NOT NULL`);
    // i18n-ignore: SQL keyword
    return `${parts.join("\nUNION ALL\n")}\nORDER BY sync_seq LIMIT $4`;
  })();

  const restrictedPageSql = (
    pick: (pull: PullRules) => RestrictedPull | undefined,
    /** Read-only projections a phone keeps under their own table names. */
    views: readonly RestrictedView[] = [],
  ) => {
    const parts = registry.flatMap((t) => {
      const picked = pick(adapterFor(t.table).pull);
      if (!picked) return [];
      const row = `${addOnlyVersion(t)}${picked.base ?? stored(t)}${picked.row ? ` || ${picked.row}` : ""}`;
      return [
        `SELECT '${t.table}' AS table_name, x.sync_seq, ${row} AS row
         FROM ${ident(t.table)} x
         WHERE ${picked.where} AND x.sync_txid >= $2::xid8
           AND ($3::bigint IS NULL OR x.sync_seq > $3::bigint)`,
      ];
    });
    for (const view of views)
      parts.push(`SELECT '${view.name}' AS table_name, x.sync_seq, ${view.row} AS row
         FROM ${ident(view.from)} x
         WHERE ${view.where} AND x.sync_txid >= $2::xid8
           AND ($3::bigint IS NULL OR x.sync_seq > $3::bigint)`);
    if (projectsConflicts)
      parts.push(`SELECT 'sync_refusal_ack' AS table_name, ch.sync_seq,
        jsonb_build_object('id', hum_refusal_target(ch), 'version', 1, 'field_versions', '{}'::jsonb) AS row
        FROM sync_change ch
        WHERE ch.site_id = $1 AND ch.person_id = $5 AND ch.sync_txid >= $2::xid8
          AND ($3::bigint IS NULL OR ch.sync_seq > $3::bigint)
          AND hum_refusal_target(ch) IS NOT NULL`);
    // i18n-ignore: SQL keyword
    return `${parts.join("\nUNION ALL\n")}\nORDER BY sync_seq LIMIT $4`;
  };

  /**
   * What a guest's phone pulls (#176), table by table: their site and their
   * own guest row, the site's close-out lists, and the work orders assigned
   * to them with what the guest path shows of each. Every other table, and
   * every other row, stays on the server.
   */
  const guestPageSql = restrictedPageSql((pull) => pull.guest);
  // A Requester keeps their own requests and attachment metadata on their phone.
  const requesterPageSql = restrictedPageSql(
    (pull) => pull.requester,
    REQUESTER_VIEWS,
  );

  /** A guest's phone pulls no requests, so its work orders name the programs whose words they hold (#1475). */
  async function nameProgramsForGuest(
    db: PoolClient,
    rows: { table_name: string; row: ServerRow }[],
  ): Promise<void> {
    const orders = rows.filter((r) => r.table_name === "work_order");
    const named = await withRaisedBy(
      db,
      orders.map(
        ({
          row,
        }): Pick<WorkOrder, "id" | "title" | "request_raised_by"> &
          TitleBy => ({ id: row.id, title: String(row.title) }),
      ),
    );
    for (const [at, order] of named.entries()) {
      const { request_raised_by, title_by } = raisedForGuest(order);
      Object.assign(orders[at]?.row ?? {}, {
        ...(request_raised_by && { request_raised_by }),
        ...(title_by && { title_by }),
      });
    }
  }

  /** The next page of a guest's or Requester's restricted site view. */
  async function readRestrictedPage(
    sql: string,
    db: PoolClient,
    epoch: string,
    siteId: string,
    cursor: Cursor,
    baseSeq: bigint,
    xmin: bigint,
    personId: string,
    hiddenDrafts: readonly string[] = [],
  ): Promise<PullPage> {
    const res = await db.query<{
      table_name: string;
      sync_seq: string;
      row: ServerRow;
    }>(sql, [
      siteId,
      String(cursor.txidFloor),
      pageAfter(cursor, baseSeq),
      pageSize + 1,
      personId,
    ]);
    const more = res.rows.length > pageSize;
    const rows = res.rows.slice(0, pageSize);
    if (sql === guestPageSql) await nameProgramsForGuest(db, rows);
    const nextTxidFloor =
      cursor.nextTxidFloor === null || xmin < cursor.nextTxidFloor
        ? xmin
        : cursor.nextTxidFloor;
    const last = rows.at(-1)?.sync_seq ?? cursor.after;
    return {
      site_id: siteId,
      cursor: encodeCursor(
        epoch,
        more
          ? { txidFloor: cursor.txidFloor, after: last, nextTxidFloor }
          : { txidFloor: nextTxidFloor, after: null, nextTxidFloor: null },
      ),
      rows: withoutDrafts(rows, hiddenDrafts).map((r) => ({
        table: r.table_name,
        row: r.row,
      })),
      more,
    };
  }

  /**
   * One site's next page. `photos` is how many flag photos this pull may
   * still carry; a page stops before the first photo past it and says there
   * is more, so one pull never carries more than `photoPageLimit` photos.
   */
  async function readPage(
    db: PoolClient,
    epoch: string,
    siteId: string,
    cursor: Cursor,
    baseSeq: bigint,
    xmin: bigint,
    viewer: {
      personId: string;
      visibility: ReturnType<typeof conflictVisibility>;
      handlesFlags: boolean;
      commentHistory: boolean;
      purchaseOrders: readonly string[];
      hiddenDrafts: readonly string[];
    },
    photos: number,
  ): Promise<{ page: PullPage; photos: number }> {
    const res = await db.query<{
      table_name: string;
      sync_seq: string;
      row: ServerRow | null;
    }>(pageSql, [
      siteId,
      String(cursor.txidFloor),
      pageAfter(cursor, baseSeq),
      pageSize + 1,
      ...(projectsConflicts || projectsFlags ? [viewer.personId] : []),
      ...(projectsConflicts
        ? [viewer.visibility === "everyone", viewer.visibility !== "marker"]
        : []),
      ...(projectsFlags ? [viewer.handlesFlags] : []),
      ...(projectsPhotos ? [photos] : []),
      ...(projectsComments ? [viewer.commentHistory] : []),
      ...(params.purchaseOrders ? [viewer.purchaseOrders] : []),
    ]);
    const sentinel = res.rows.findIndex(
      (r) => r.table_name === PHOTO_TABLE && r.row === null,
    );
    const more = sentinel !== -1 || res.rows.length > pageSize;
    const rows = res.rows.slice(
      0,
      sentinel === -1 ? pageSize : Math.min(sentinel, pageSize),
    ) as { table_name: string; sync_seq: string; row: ServerRow }[];
    const nextTxidFloor =
      cursor.nextTxidFloor === null || xmin < cursor.nextTxidFloor
        ? xmin
        : cursor.nextTxidFloor;
    const last = rows.at(-1)?.sync_seq ?? cursor.after;
    return {
      page: {
        site_id: siteId,
        cursor: encodeCursor(
          epoch,
          !more
            ? { txidFloor: nextTxidFloor, after: null, nextTxidFloor: null }
            : last === null
              ? // Nothing fit before the sentinel: start this site again later.
                cursor
              : { txidFloor: cursor.txidFloor, after: last, nextTxidFloor },
        ),
        rows: withoutDrafts(rows, viewer.hiddenDrafts).map((r) => ({
          table: r.table_name,
          row: r.row,
        })),
        more,
      },
      photos: photos - rows.filter((r) => r.table_name === PHOTO_TABLE).length,
    };
  }

  return {
    finalizeDue,

    holdReviewUndo: (who, reviewId, changeId, hold) =>
      withActor(pool, who.person_id, async (tx) => {
        const found = await tx.client.query<
          ConflictRecord & { device_id: string | null }
        >(
          `SELECT c.*, ch.device_id FROM sync_conflict c
           LEFT JOIN sync_change ch ON ch.change_id = c.resolved_change_id
           WHERE c.id = $1 AND c.route = 'review_queue' FOR UPDATE OF c`,
          [reviewId],
        );
        const c = found.rows[0];
        if (!c) return { error: "not_found" as const };
        const held = await rolesAt(tx.client, who.person_id, c.site_id);
        if (
          !mayDo(held, "readSiteRecords") ||
          !(await mayReadPurchaseReview(tx, who.person_id, c))
        )
          return { error: "not_found" as const };
        const t = now();
        const was = undoWindow(c);
        if (
          !mayDo(held, "settleAnyConflict") ||
          !pendingDecision(c) ||
          c.resolved_change_id !== changeId ||
          c.resolved_by !== who.person_id ||
          c.device_id !== who.device_id ||
          t >= was.until
        )
          return { error: "undo_unavailable" as const };
        const next = hold
          ? holdUndo(was, t, REVIEW_UNDO_TRIP_MS)
          : releaseUndo(was, t);
        if (!next) return { error: "undo_unavailable" as const };
        if (next.until !== was.until || next.heldUntil !== was.heldUntil)
          await updateRecord(tx, "sync_conflict", reviewId, {
            undo_until: new Date(next.until),
            undo_held_until:
              next.heldUntil === null ? null : new Date(next.heldUntil),
          });
        return {
          left_ms: undoLeft(next, t, REVIEW_UNDO_TRIP_MS),
          held: next.heldUntil !== null,
        };
      }),

    async push(who, changes) {
      if (who.client === "phone") changes = await admitPhone(who, changes);
      await finalizeDue();
      const receipts: Receipt[] = [];
      for (const change of changes) receipts.push(await pushOne(who, change));
      return receipts;
    },

    async pushEndedGuest(who, changes) {
      const receipts: Receipt[] = [];
      for (const change of changes) {
        const receipt = await pushEndedOne(who, change);
        if (receipt) receipts.push(receipt);
      }
      return receipts;
    },

    async pull(who, request) {
      const cursors = new Map<string, { epoch: string; cursor: Cursor }>();
      const malformed: string[] = [];
      for (const [site, text] of Object.entries(request.cursors)) {
        const decoded = decodeCursor(text);
        if (decoded) cursors.set(site, decoded);
        else malformed.push(site);
      }
      if (malformed.length > 0) throw new CursorRefused(malformed);
      await finalizeDue();
      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        const install = await client.query<{ id: string; base_seq: string }>(
          "SELECT id::text, base_seq FROM sync_epoch",
        );
        const identity = install.rows[0];
        if (!identity)
          throw new Error("sync_epoch is empty; run the migrations");
        const epoch = identity.id;
        const baseSeq = BigInt(identity.base_seq);
        // A guest pulls only their site and their assigned work (#176).
        // Any change to which work orders are theirs changes the cursor
        // epoch, so the phone downloads the site again: work taken off
        // them leaves the phone, and work given to them arrives whole.
        const guest = await client.query<{ site_id: string; assigned: string }>(
          `SELECT g.site_id,
                  (SELECT coalesce(string_agg(w.id::text, ',' ORDER BY w.id), '')
                   FROM work_order w
                   WHERE w.site_id = g.site_id AND w.assignee_ids ? $1::text) AS assigned
           FROM site_guest g
           WHERE g.person_id::text = $1 AND hum_site_guest(g.site_id, $1::text)`,
          [who.person_id],
        );
        const guestLogin = await client.query(
          "SELECT 1 FROM login WHERE person_id = $1 AND kind = 'guest'",
          [who.person_id],
        );
        if (guestLogin.rowCount) {
          const site = guest.rows[0];
          const drafts = !!site && (await drafting(site.site_id, client));
          // Only their own work's: another draft is nothing to their phone.
          const theirs = new Set(site?.assigned.split(","));
          const hidden = site
            ? (await hiddenDraftsAt(client, site.site_id, drafts)).filter(
                (id) => theirs.has(id),
              )
            : [];
          const guestEpoch = site
            ? guestViewEpoch(epoch, site.assigned, hidden)
            : "";
          const stale = [...cursors]
            .filter(([id, c]) => id !== site?.site_id || c.epoch !== guestEpoch)
            .map(([id]) => id);
          if (stale.length > 0) throw new CursorRefused(stale);
          const snapshot = await client.query<{ xmin: string }>(
            "SELECT pg_snapshot_xmin(pg_current_snapshot())::text AS xmin",
          );
          const xmin = BigInt(snapshot.rows[0]?.xmin ?? "0");
          const pages = site
            ? [
                await readRestrictedPage(
                  guestPageSql,
                  client,
                  guestEpoch,
                  site.site_id,
                  cursors.get(site.site_id)?.cursor ?? START,
                  baseSeq,
                  xmin,
                  who.person_id,
                  hidden,
                ),
              ]
            : [];
          const access = await client.query<Author>(
            "SELECT access_generation FROM person WHERE id = $1",
            [who.person_id],
          );
          await client.query("COMMIT");
          const sites = site ? [site.site_id] : [];
          return {
            sites,
            pages,
            access: access.rows[0]?.access_generation ?? 0,
            close_out_drafting: drafts ? sites : [],
          };
        }
        const roles = await personRoles(client, who.person_id);
        const visibility = (site: string) =>
          conflictVisibility(heldAt(roles, site));
        const handlesFlags = (site: string) =>
          mayDo(heldAt(roles, site), "handleEquipmentFlag");
        const readsSite = (site: string) =>
          mayDo(heldAt(roles, site), "readSiteRecords");
        const requestsOnly = (site: string) =>
          !readsSite(site) && heldAt(roles, site).site.includes("Requester");
        const commentHistory = (site: string) =>
          seesCommentHistory({ roles: heldList(heldAt(roles, site)) });
        // Only a person who holds Requester somewhere needs their linked work.
        const requesterSites = [...roles.sites.keys()].filter(requestsOnly);
        const linkedRes = await client.query<{
          site_id: string;
          linked: string;
        }>(
          `SELECT site_id::text,
                  string_agg(DISTINCT work_order_id::text, ',' ORDER BY work_order_id::text) AS linked
           FROM request
           WHERE site_id = ANY($2::uuid[]) AND created_by = $1
             AND work_order_id IS NOT NULL AND deleted_at IS NULL
           GROUP BY site_id`,
          [who.person_id, requesterSites],
        );
        const linked = new Map(
          linkedRes.rows.map((r) => [r.site_id, r.linked] as const),
        );
        const visible = await client.query<{ site_id: string }>(
          `SELECT s.id::text AS site_id FROM site s
           WHERE ${siteVisibleTo("$1")} ORDER BY s.id`,
          [who.person_id],
        );
        const sites = visible.rows
          .map(({ site_id }) => site_id)
          .filter((site) => readsSite(site) || requestsOnly(site));
        const purchaseOrders = new Map<string, readonly string[]>();
        if (params.purchaseOrders && readablePurchaseCommentOrders) {
          for (const site of sites) {
            if (!readsSite(site)) continue;
            purchaseOrders.set(
              site,
              await readablePurchaseCommentOrders(client, who.person_id, site),
            );
          }
        }
        // In the same snapshot as the rows, so a phone never learns that AI is
        // on or off at a site from another moment than what it holds there.
        const draftsAt = new Set<string>();
        const hiddenDrafts = new Map<string, readonly string[]>();
        for (const site of sites) {
          if (!readsSite(site)) continue;
          const drafts = await drafting(site, client);
          if (drafts) draftsAt.add(site);
          hiddenDrafts.set(site, await hiddenDraftsAt(client, site, drafts));
        }
        const siteEpoch = (site: string) =>
          requestsOnly(site)
            ? requesterViewEpoch(epoch, who.person_id, linked.get(site) ?? "")
            : siteReaderCursorEpoch(
                epoch,
                visibility(site),
                handlesFlags(site),
                commentHistory(site),
                purchaseOrders.get(site) ?? [],
                hiddenDrafts.get(site) ?? [],
              );
        const foreign = [...cursors]
          .filter(([site, c]) => c.epoch !== siteEpoch(site))
          .map(([site]) => site);
        if (foreign.length > 0) throw new CursorRefused(foreign);
        const snapshot = await client.query<{ xmin: string }>(
          "SELECT pg_snapshot_xmin(pg_current_snapshot())::text AS xmin",
        );
        const xmin = BigInt(snapshot.rows[0]?.xmin ?? "0");
        const pages: PullPage[] = [];
        let photos = photoPageLimit;
        for (const site of sites) {
          if (requestsOnly(site)) {
            pages.push(
              await readRestrictedPage(
                requesterPageSql,
                client,
                siteEpoch(site),
                site,
                cursors.get(site)?.cursor ?? START,
                baseSeq,
                xmin,
                who.person_id,
              ),
            );
            continue;
          }
          const read = await readPage(
            client,
            siteEpoch(site),
            site,
            cursors.get(site)?.cursor ?? START,
            baseSeq,
            xmin,
            {
              personId: who.person_id,
              visibility: visibility(site),
              handlesFlags: handlesFlags(site),
              commentHistory: commentHistory(site),
              purchaseOrders: purchaseOrders.get(site) ?? [],
              hiddenDrafts: hiddenDrafts.get(site) ?? [],
            },
            photos,
          );
          pages.push(read.page);
          photos = read.photos;
        }
        const access = await client.query<Author>(
          "SELECT access_generation FROM person WHERE id = $1",
          [who.person_id],
        );
        await client.query("COMMIT");
        return {
          install_id: epoch,
          sites,
          pages,
          access: access.rows[0]?.access_generation ?? 0,
          close_out_drafting: sites.filter((site) => draftsAt.has(site)),
        };
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
  };
}
