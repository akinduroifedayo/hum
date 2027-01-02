import type {
  CommentMention,
  NameplateInput,
  NewRequest,
  OnTheSpotWork,
  PmStatusReceipt,
} from "@hum/session";
import { type MediaMissing, mediaMissingOf } from "@hum/session";
import {
  type Change,
  type Json,
  type OnTheSpotStart,
  type Op,
  type PullResponse,
  type Receipt,
  type RefusalReason,
  reasonProblem,
  type ServerRow,
  sameCommandAgain,
} from "../protocol.ts";
import type { SqlDriver } from "./driver.ts";

export type SyncState =
  | "saved_on_device"
  | "queued"
  | "uploading"
  | "synced"
  | "needs_review";

export type OutboxState = "saved_on_device" | "queued" | "uploading" | "sent";

export interface OutboxEntry {
  seq: number;
  change: Change;
  state: OutboxState;
  receipt: Receipt | null;
  attempts: number;
  /** Hum applied it, but the pulled copy doesn't hold its version yet: it still shows Uploading. */
  awaitingCopy: boolean;
}

/** A record as the person sees it: the server's copy with their unsent changes on top. */
export interface LocalRecord {
  table: string;
  id: string;
  site_id: string;
  /** The server version this view is built on; 0 for a record not yet on the server. */
  version: number;
  field_versions: Record<string, number>;
  data: Record<string, Json>;
}

export interface RefusedChange {
  change: Change;
  reason: RefusalReason;
  detail?: string | undefined;
}

/**
 * What a person recorded on a follow-up Hum refused because the step was
 * answered already (#1701), kept until each entry reaches a job they choose.
 */
export interface FollowUpRecovery {
  /** The refused follow-up, as this phone made it. */
  order_id: string;
  site_id: string;
  /** The inspection and the step both follow-ups were raised from. */
  source_id: string | null;
  step_id: string;
  /** What answered the step first: other work, or a reason it needs none. */
  answer: "linked" | "decided";
  /** The job Hum named, when the person could read it. */
  accepted_id: string | null;
  /** Refused entries waiting to move, oldest first. */
  entries: RefusedChange[];
}

/** The refusals that say a follow-up's step was answered already. */
const FOLLOW_UP_ANSWERED: Readonly<
  Record<string, FollowUpRecovery["answer"] | undefined>
> = {
  checklist_finding_linked: "linked",
  checklist_finding_decided: "decided",
};

type StoredRecovery = Omit<FollowUpRecovery, "entries" | "answer"> & {
  /** Missing in a record from before a reason could refuse a follow-up: other work did. */
  answer?: FollowUpRecovery["answer"];
  /** Entries already sent on to another job, by record. */
  moved: string[];
  /** The job each move went to, by its change, until Hum takes it there. */
  moves?: Record<string, string>;
  /** The job that has each entry, by record, since Hum took it. */
  taken?: Record<string, string>;
  /** Something recorded on it was discarded, so not all of it can have moved. */
  dropped?: boolean;
};

const landed = (receipt: Receipt | null) =>
  receipt?.outcome === "applied" || receipt?.outcome === "merged";

const RECOVERY = "follow-up:";

/** The entries a phone hangs on a work order, or on another of these. */
const MOVES_WITH_WORK = new Set([
  "work_order_time",
  "media",
  "comment",
  "comment_version",
  "work_order_other_cost",
  "part_movement",
  "asset_downtime",
  "serial_spare_repair_cycle",
  "serial_spare_action",
]);
const WORK_FIELDS = ["work_order_id", "repair_work_order_id"] as const;
const ENTRY_FIELDS = [
  "comment_id",
  "issue_id",
  "original_issue_id",
  "cycle_id",
] as const;

/** The changes that belong to a refused follow-up, sent or not. */
function hangingOn(
  outbox: readonly OutboxEntry[],
  { order_id, moved }: Pick<StoredRecovery, "order_id" | "moved">,
): OutboxEntry[] {
  const changes = outbox.filter(
    ({ change: { op, table } }) =>
      MOVES_WITH_WORK.has(table) && (op === "create" || op === "update"),
  );
  const ids = new Set(moved);
  for (let before = -1; before !== ids.size; ) {
    before = ids.size;
    for (const { change } of changes)
      if (
        WORK_FIELDS.some((f) => change.fields[f] === order_id) ||
        ENTRY_FIELDS.some((f) => ids.has(String(change.fields[f])))
      )
        ids.add(change.record_id);
  }
  return changes.filter(({ change }) => ids.has(change.record_id));
}

export interface RecordWithSync {
  record: LocalRecord;
  sync: SyncState;
  refusal: RefusedChange | null;
  /** Its live photos and recordings, and how many Hum has verified; null with none (#160). */
  media: { verified: number; total: number } | null;
}

/**
 * Where a file waits on this device (#160): `sending` until Hum verifies it,
 * `failed` when its bytes can't make the file it described (Needs review),
 * `gone` when Hum no longer keeps it.
 */
export type MediaFileState = "sending" | "verified" | "failed" | "gone";

export interface MediaFile {
  media_id: string;
  site_id: string;
  record_table: string;
  record_id: string;
  path: string;
  byte_size: number;
  part_size: number;
  part_count: number;
  digest: string;
  /** Parts Hum said it holds, at its last answer. */
  acked: number;
  state: MediaFileState;
  failure: string | null;
}

/** One photo or recording on a record as the person sees it. */
export interface MediaItem {
  id: string;
  /** The `media` row: Hum's copy, or what the phone sent. */
  data: Record<string, Json>;
  verified: boolean;
  sync: SyncState;
  /** The file on this device, if it was taken here and Hum hasn't verified it yet. */
  path: string | null;
  acked: number;
  refusal: RefusedChange | null;
  failure: string | null;
  /** WO rule 20: a Supervisor, Manager or Admin marked it Missing; cleared when it arrives. */
  missing: MediaMissing | null;
}

/** The field a media row names its record by, per record table. */
const MEDIA_PARENT: Readonly<Record<string, string>> = {
  work_order: "work_order_id",
  request: "request_id",
  comment: "comment_id",
};

export interface NewMedia {
  siteId: string;
  recordTable: keyof typeof MEDIA_PARENT;
  recordId: string;
  workOrderId?: string;
  path: string;
  fields: {
    kind: "photo" | "recording";
    mime_type: string;
    byte_size: number;
    part_size: number;
    part_count: number;
    duration_ms: number | null;
    digest: string;
    /** A recording's waveform (#282); Hum never sends it back in pull. */
    peaks?: number[];
  };
}

interface RequestPhotoCopy extends Pick<NewMedia, "path" | "fields"> {
  id?: string;
}

interface RequestCopy {
  id: string;
  site_id: string;
  label_token: string;
  description: string;
  made_at: string;
  awaiting_receipt: number;
  refusal: string | null;
  paths: string[];
}

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = FULL;
CREATE TABLE IF NOT EXISTS server_record (
  table_name TEXT NOT NULL,
  id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  row TEXT NOT NULL,
  PRIMARY KEY (table_name, id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS server_record_site ON server_record (site_id);
CREATE TABLE IF NOT EXISTS pm_status_pending (
  site_id TEXT NOT NULL,
  id TEXT NOT NULL,
  install_id TEXT NOT NULL,
  token TEXT NOT NULL,
  PRIMARY KEY (site_id, id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS pm_status (
  site_id TEXT NOT NULL,
  id TEXT NOT NULL,
  install_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  switched_off INTEGER NOT NULL,
  PRIMARY KEY (site_id, id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  change_id TEXT NOT NULL UNIQUE,
  table_name TEXT NOT NULL,
  record_id TEXT NOT NULL,
  change TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('saved_on_device', 'queued', 'uploading', 'sent')),
  receipt TEXT,
  stop_start TEXT,
  reported_stop TEXT,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS outbox_record ON outbox (table_name, record_id, seq);
CREATE INDEX IF NOT EXISTS outbox_state ON outbox (state, seq);
CREATE TABLE IF NOT EXISTS sync_cursor (
  site_id TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sync_redownload (
  site_id TEXT PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS redownload_record (
  table_name TEXT NOT NULL,
  id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  row TEXT NOT NULL,
  PRIMARY KEY (table_name, id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS redownload_record_site ON redownload_record (site_id);
CREATE TABLE IF NOT EXISTS sync_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS stock_count_copy (
  site_id TEXT PRIMARY KEY,
  projection TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS assigned_bin_count_copy (
  work_order_id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  projection TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS request_copy (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  label_token TEXT NOT NULL,
  description TEXT NOT NULL,
  made_at TEXT NOT NULL,
  awaiting_receipt INTEGER NOT NULL DEFAULT 1,
  photo_ids TEXT NOT NULL DEFAULT '[]',
  refusal TEXT
);
CREATE TABLE IF NOT EXISTS media_file (
  media_id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  record_table TEXT NOT NULL,
  record_id TEXT NOT NULL,
  path TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  part_size INTEGER NOT NULL,
  part_count INTEGER NOT NULL,
  digest TEXT NOT NULL,
  acked INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'sending'
    CHECK (state IN ('sending', 'verified', 'failed', 'gone')),
  failure TEXT
);
CREATE INDEX IF NOT EXISTS media_file_record ON media_file (record_table, record_id);
`;

const PENDING_STATES_MOST_BEHIND_FIRST: readonly (OutboxState & SyncState)[] = [
  "saved_on_device",
  "queued",
  "uploading",
];

/** A record Hum said isn't available, as this phone keeps it: ids, and 1 once a page brought it. */
const REFUSED_RECORD = "refused:";
/** What a comment can be on. */
const COMMENTED = {
  work_order_id: "work_order",
  request_id: "request",
  asset_id: "asset",
  purchase_order_id: "purchase_order",
} as const;
const refusedKey = (siteId: string, table: string, id: string) =>
  `${REFUSED_RECORD}${siteId}:${table}:${id}`;

interface RefusedRecord {
  siteId: string;
  table: string;
  id: string;
  /** When it was said, among this process's refusals. */
  order: number;
  /** A page asked for since brought it, in the download still under way. */
  received: boolean;
}

type OutboxRow = {
  seq: number;
  change: string;
  state: OutboxState;
  receipt: string | null;
  attempts: number;
  held: number | null;
};
type ServerRecordRow = { site_id: string; version: number; row: string };
type ServerRecord = { site_id: string; version: number; row: ServerRow };

/**
 * Keep the version-only app's cursor before a first push or pull. Midway
 * through a redownload the old cursor is already gone and any new one
 * belongs to the hidden copy. Mark that uncertainty for review.
 */
function rememberMoveOrigins(db: SqlDriver): void {
  db.transaction(() => {
    for (const { site_id, value } of db.all<{
      site_id: string;
      value: string;
    }>(
      `SELECT site_id, value FROM (
           SELECT site_id, value FROM sync_cursor
           WHERE site_id NOT IN (SELECT site_id FROM sync_redownload)
           UNION ALL SELECT site_id, 'unknown' FROM sync_redownload
         ) WHERE NOT EXISTS (SELECT 1 FROM sync_meta WHERE key = 'move:' || site_id)`,
    )) {
      const origin = value && value.length <= 200 ? value : "unknown";
      db.run("INSERT INTO sync_meta (key, value) VALUES (?, ?)", [
        `move:${site_id}`,
        origin,
      ]);
      db.run(
        `UPDATE outbox SET change = json_set(change, '$.move_origin', ?)
           WHERE table_name = 'asset' AND state <> 'sent'
             AND json_extract(change, '$.site_id') = ?
             AND json_extract(change, '$.op') = 'command'
             AND json_extract(change, '$.fields.kind') = 'move'
             AND json_extract(change, '$.move_origin') IS NULL`,
        [origin, site_id],
      );
    }
  });
}

function requeueInterruptedUploads(db: SqlDriver): void {
  db.run("UPDATE outbox SET state = 'queued' WHERE state = 'uploading'");
}

/** Outbox rows with the version of the record's pulled copy (`held`). */
const OUTBOX = `SELECT outbox.*, server_record.version AS held FROM outbox
  LEFT JOIN server_record ON server_record.table_name = outbox.table_name
    AND server_record.id = outbox.record_id`;

function toEntry(row: OutboxRow): OutboxEntry {
  const receipt =
    row.receipt === null ? null : (JSON.parse(row.receipt) as Receipt);
  return {
    seq: row.seq,
    change: JSON.parse(row.change) as Change,
    state: row.state,
    receipt,
    attempts: row.attempts,
    awaitingCopy:
      receipt?.outcome === "applied" &&
      receipt.record_version > (row.held ?? 0),
  };
}

/**
 * A command's fields are the command, not the record's: it shows through
 * `commandsShown`. A discard changes no field.
 */
function enteredFields(change: Change): Record<string, Json> {
  if (change.op === "command" || change.op === "discard") return {};
  return change.op === "remove"
    ? { deleted_at: change.made_at }
    : change.fields;
}

function writtenFields(change: Change, receipt: Receipt): Record<string, Json> {
  if (receipt.outcome !== "applied" && receipt.outcome !== "merged") return {};
  const conflicted = new Set(receipt.conflicts.map((c) => c.field));
  return Object.fromEntries(
    Object.entries(enteredFields(change)).filter(([f]) => !conflicted.has(f)),
  );
}

/** Unsent, or refused and waiting for a person (WO rule 21): the device shows what was entered. */
function shownAsEntered(entry: OutboxEntry): boolean {
  return entry.state !== "sent" || entry.receipt?.outcome === "refused";
}

/**
 * Refused changes a later discard or corrected resend on the same record
 * takes care of (WO rule 21). They stop showing at once, and go when the
 * server answers the discard or resend.
 */
function settledRefusals(entries: OutboxEntry[]): Set<string> {
  const settled = new Set<string>();
  for (const { change, receipt } of entries) {
    if (
      change.op === "discard" &&
      typeof change.fields.change_id === "string" &&
      receipt?.outcome !== "refused"
    )
      settled.add(change.fields.change_id);
    if (change.resends) settled.add(change.resends);
  }
  return settled;
}

function withoutSettledRefusals(entries: OutboxEntry[]): OutboxEntry[] {
  const settled = settledRefusals(entries);
  return settled.size === 0
    ? entries
    : entries.filter((e) => !settled.has(e.change.change_id));
}

type RecordView = {
  site_id: string;
  data: Record<string, Json>;
  /** Per field, the base a new edit carries. */
  base: Record<string, number>;
};

/**
 * Two layers over the server's copy. First what the device knows the server
 * accepted after that copy. Then, per field, the person's latest entry if it
 * is still shown as entered. A refused entry a later edit replaced no longer
 * shows, and an accepted version is never hidden behind a refused one.
 */
function viewOf(
  server: ServerRecord | undefined,
  entries: OutboxEntry[],
): RecordView | undefined {
  let siteId = server?.site_id;
  const data: Record<string, Json> = { ...server?.row };
  const base: Record<string, number> = { ...server?.row.field_versions };
  const layer = (
    change: Change,
    fields: [string, Json][],
    version: (field: string) => number,
  ) => {
    if (change.op === "create" && !siteId) {
      siteId = change.site_id;
      Object.assign(data, { id: change.record_id, site_id: change.site_id });
    }
    for (const [f, value] of fields) {
      // A pending rename replaces the migration-owned location label immediately.
      if (
        f === "name" &&
        change.table === "location" &&
        data.name_message_key
      ) {
        data.name_message_key = null;
      }
      data[f] = value;
      base[f] = version(f);
    }
  };

  for (const { change, receipt } of entries)
    if (
      (receipt?.outcome === "applied" || receipt?.outcome === "merged") &&
      receipt.record_version > (server?.version ?? 0)
    )
      layer(
        change,
        Object.entries(writtenFields(change, receipt)),
        (f) => receipt.field_versions[f] ?? 0,
      );

  const latest = new Map<string, OutboxEntry>();
  for (const entry of entries)
    for (const f of Object.keys(enteredFields(entry.change)))
      latest.set(f, entry);
  for (const entry of entries.filter(shownAsEntered))
    layer(
      entry.change,
      Object.entries(enteredFields(entry.change)).filter(
        ([f]) => latest.get(f) === entry,
      ),
      (f) => entry.change.base[f] ?? 0,
    );

  return siteId === undefined ? undefined : { site_id: siteId, data, base };
}

function localRecord(
  table: string,
  id: string,
  server: ServerRecord | undefined,
  entries: OutboxEntry[],
): LocalRecord | undefined {
  const view = viewOf(server, entries);
  if (!view) return undefined;
  return {
    table,
    id,
    site_id: view.site_id,
    version: server?.version ?? 0,
    field_versions: server?.row.field_versions ?? {},
    data: view.data,
  };
}

function syncStateOf(entries: OutboxEntry[], openConflict: boolean): SyncState {
  if (openConflict || entries.some((e) => e.receipt?.outcome === "refused"))
    return "needs_review";
  for (const state of PENDING_STATES_MOST_BEHIND_FIRST)
    if (entries.some((e) => e.state === state)) return state;
  return entries.some((e) => e.awaitingCopy) ? "uploading" : "synced";
}

const MOST_BEHIND_FIRST: readonly SyncState[] = [
  "needs_review",
  ...PENDING_STATES_MOST_BEHIND_FIRST,
  "synced",
];

/**
 * WO rule 20: a record shows the state of its own changes, or of a photo or
 * recording on it further behind: Uploading until Hum verifies every one.
 */
function withMedia(own: SyncState, media: readonly MediaItem[]): SyncState {
  return MOST_BEHIND_FIRST.find(
    (state) => own === state || media.some((m) => m.sync === state),
  ) as SyncState;
}

/**
 * WO rule 20: an unverified file marked Missing counts no more, except on
 * the phone still sending it, where it stays Uploading until it arrives.
 */
function mediaCounts(media: readonly MediaItem[]): RecordWithSync["media"] {
  const counted = media.filter(
    (m) => m.missing === null || m.sync !== "synced",
  );
  return counted.length === 0
    ? null
    : {
        verified: counted.filter((m) => m.verified).length,
        total: counted.length,
      };
}

type MediaFileRow = Omit<MediaFile, "state"> & { state: MediaFileState };

/** A record's live media from Hum's copies, its outbox and its local files. */
function mediaItems(
  rows: readonly Record<string, Json>[],
  outbox: ReadonlyMap<string, OutboxEntry[]>,
  files: ReadonlyMap<string, MediaFileRow>,
): MediaItem[] {
  const items: MediaItem[] = [];
  for (const row of rows) {
    const id = String(row.id);
    const entries = outbox.get(id) ?? [];
    const file = files.get(id);
    if (row.deleted_at || row.purged_at || file?.state === "gone") continue;
    const refused = entries.findLast((e) => e.receipt?.outcome === "refused");
    const verified = Boolean(row.verified_at) || file?.state === "verified";
    const missing = verified ? null : mediaMissingOf(row);
    const own = syncStateOf(
      entries,
      !verified && entries.some((e) => e.receipt?.outcome === "late"),
    );
    items.push({
      id,
      data: row,
      verified,
      sync:
        refused || file?.state === "failed"
          ? "needs_review"
          : own !== "synced"
            ? own
            : verified || (missing && file?.state !== "sending")
              ? "synced"
              : "uploading",
      // An empty path: Hum verified it and this device deleted its copy (#282).
      path: file?.path || null,
      acked: file?.acked ?? 0,
      refusal: refused ? refusalOf(refused) : null,
      failure: file?.state === "failed" ? file.failure : null,
      missing,
    });
  }
  return items;
}

function refusalOf({ change, receipt }: OutboxEntry): RefusedChange | null {
  return receipt?.outcome === "refused"
    ? { change, reason: receipt.reason, detail: receipt.detail }
    : null;
}

function hasConflictNotYetPulled(
  entries: OutboxEntry[],
  hasConflict: (id: string) => boolean,
): boolean {
  return entries.some(
    (e) =>
      e.receipt !== null &&
      e.receipt.outcome !== "refused" &&
      e.receipt.conflicts.some((c) => !hasConflict(c.id)),
  );
}

function hasReviewNotYetPulled(
  entries: OutboxEntry[],
  hasReview: (id: string) => boolean,
): boolean {
  return entries.some(
    (e) => e.receipt?.outcome === "late" && !hasReview(e.receipt.review_id),
  );
}

const CLASH_ROW = "json_extract(row, '$.route') IS NOT 'review_queue'";

const COMPANY_WIDE = "";

function isCompanyWide(table: string, row: ServerRow): boolean {
  return (
    table !== "site" &&
    typeof row.organisation_id === "string" &&
    row.site_id === undefined
  );
}

export class DeviceStore {
  private readonly db: SqlDriver;
  private readonly isOffline: (() => boolean) | undefined;
  private requestSender?: string;
  /** Changes out in a try Hum hasn't answered; a restart forgets them. */
  private readonly sending = new Set<string>();
  private closed = false;
  // While the POST can still commit, a concurrent read cannot settle it.
  // A cold start retains the SQLite hold, with no live request callbacks.
  private readonly approving = new Set<string>();
  /**
   * Records Hum said aren't available (#1701), each with the order it was
   * said in while this store is open. Those from before count as first: no
   * pull outlives the app that asked for it.
   */
  private readonly refusedRecords = new Map<string, RefusedRecord>();
  private refusals = 0;

  private constructor(db: SqlDriver, isOffline?: () => boolean) {
    this.db = db;
    this.isOffline = isOffline;
  }

  /** Opens (or creates) the store. Call once per app start. */
  static open(db: SqlDriver, isOffline?: () => boolean): DeviceStore {
    db.exec(SCHEMA);
    if (
      !db.get(
        "SELECT 1 FROM pragma_table_info('outbox') WHERE name = 'stop_start'",
      )
    )
      db.exec("ALTER TABLE outbox ADD COLUMN stop_start TEXT");
    if (
      !db.get(
        "SELECT 1 FROM pragma_table_info('outbox') WHERE name = 'reported_stop'",
      )
    )
      db.exec("ALTER TABLE outbox ADD COLUMN reported_stop TEXT");
    if (
      !db.get(
        "SELECT 1 FROM pragma_table_info('request_copy') WHERE name = 'refusal'",
      )
    )
      db.transaction(() => {
        db.exec(`ALTER TABLE request_copy ADD COLUMN refusal TEXT;
          ALTER TABLE request_copy ADD COLUMN photo_ids TEXT NOT NULL DEFAULT '[]';
          UPDATE request_copy SET photo_ids = (
            SELECT json_group_array(media_id) FROM (
              SELECT f.media_id FROM media_file f
              WHERE f.record_table = 'request' AND f.record_id = request_copy.id
              AND f.site_id = request_copy.site_id AND f.failure IS NOT 'request_discarded'
              AND NOT EXISTS (SELECT 1 FROM outbox o WHERE o.table_name = 'media' AND o.record_id = f.media_id)
              ORDER BY f.rowid
            )
          );`);
      });
    rememberMoveOrigins(db);
    requeueInterruptedUploads(db);
    const store = new DeviceStore(db, isOffline);
    store.rememberEarlierRefusals();
    for (const row of db.all<OutboxRow>(
      `${OUTBOX} WHERE outbox.table_name = 'asset_downtime' AND state = 'sent' ORDER BY seq`,
    )) {
      const entry = toEntry(row);
      if (entry.receipt) store.moveToSharedStop(entry, entry.receipt);
    }
    for (const { key, value } of db.all<{ key: string; value: string }>(
      `SELECT key, value FROM sync_meta WHERE key LIKE '${REFUSED_RECORD}%'`,
    )) {
      const [table, id, received] = JSON.parse(value) as [string, string, 1?];
      const siteId = key.slice(
        REFUSED_RECORD.length,
        -`:${table}:${id}`.length,
      );
      store.refusedRecords.set(key, {
        siteId,
        table,
        id,
        order: 0,
        received: received === 1,
      });
    }
    return store;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }

  /**
   * Creates a record on the device. It is stored before this returns. `id`
   * is for a record whose id is given, such as a work order's close-out
   * (#162), which shares the work order's. The linked order from a Stock
   * inspection result is local context for stamping, never a writable field.
   */
  create(
    table: string,
    siteId: string,
    fields: Record<string, Json>,
    nameplate?: NameplateInput,
    id?: string,
    linkedWorkOrderId?: string,
  ): { change_id: string; record_id: string } {
    const recordId = id ?? this.newId();
    const changeId = this.enqueue(
      "create",
      table,
      recordId,
      siteId,
      fields,
      {},
      {
        nameplate,
        linkedWorkOrderId,
      },
    );
    return { change_id: changeId, record_id: recordId };
  }

  createAndStart(
    siteId: string,
    fields: Omit<OnTheSpotWork, "machine_stopped">,
    start: OnTheSpotStart,
  ): string {
    const id = this.newId();
    this.enqueue(
      "create",
      "work_order",
      id,
      siteId,
      fields,
      {},
      { on_the_spot: start },
    );
    return id;
  }

  /**
   * Changes fields of a record on the device. Stored before this returns.
   * `reason` goes with a move of a work order's placement, for a locked
   * week's change record (#175); `reasonProblem` says when one fits.
   */
  update(
    table: string,
    id: string,
    fields: Record<string, Json>,
    reason?: string,
  ): string {
    const problem = reasonProblem({ op: "update", table, fields, reason });
    if (problem) throw new Error(`${table} ${id}: ${problem}`);
    return this.db.transaction(() => {
      const view = viewOf(
        this.serverRecord(table, id),
        this.entries(table, id),
      );
      if (!view) throw new Error(`${table} ${id} is not on this device`);
      const base = Object.fromEntries(
        Object.keys(fields).map((f) => [f, view.base[f] ?? 0]),
      );
      return this.enqueue("update", table, id, view.site_id, fields, base, {
        reason,
      });
    });
  }

  /**
   * Queues one whole command on a record (#71). It never changes the record's
   * fields here; `commandsShown` lists it until the server's copy holds it.
   */
  /**
   * Queues a whole command on a record. `siteId` names the site of one the
   * device doesn't hold, which Hum makes when it applies the command (a
   * close-out confirmed from Hum's draft before anyone typed one, #165).
   * `seen` lists the record's fields the command was decided on, whose
   * versions go with it.
   */
  command(
    table: string,
    id: string,
    fields: Record<string, Json>,
    siteId?: string,
    seen: readonly string[] = [],
  ): string {
    return this.db.transaction(() => {
      const site = this.record(table, id)?.site_id ?? siteId;
      if (!site) throw new Error(`${table} ${id} is not on this device`);
      const versions = this.serverRecord(table, id)?.row.field_versions ?? {};
      const base = Object.fromEntries(seen.map((f) => [f, versions[f] ?? 0]));
      // Keep the stop the author saw separate from any time they corrected.
      // This phone-only value never travels with the command or its retries.
      const subject =
        table === "asset_downtime" &&
        (fields.kind === "downtime_classify" ||
          fields.kind === "downtime_correct")
          ? this.stopSubject(id)
          : null;
      const start =
        subject &&
        (this.record(table, subject.id)?.data.stopped_at ?? subject.start);
      const change = this.enqueue("command", table, id, site, fields, base);
      if (typeof start === "string")
        this.db.run("UPDATE outbox SET stop_start = ? WHERE change_id = ?", [
          start,
          change,
        ]);
      return change;
    });
  }

  /**
   * The commands on a table that the server's copy doesn't show yet, oldest
   * first: unsent ones, and applied ones until a pull brings their version.
   * Refused ones are left out; their record shows Needs review instead.
   */
  commandsShown(table: string): Change[] {
    return this.db
      .all<OutboxRow>(
        `${OUTBOX} WHERE outbox.table_name = ?
           AND json_extract(change, '$.op') = 'command' ORDER BY seq`,
        [table],
      )
      .map(toEntry)
      .filter(({ state, awaitingCopy }) => state !== "sent" || awaitingCopy)
      .map((entry) => entry.change);
  }

  /** Removes a record on the device. Stored before this returns. */
  remove(table: string, id: string): string {
    return this.db.transaction(() => {
      const record = this.record(table, id);
      if (!record) throw new Error(`${table} ${id} is not on this device`);
      return this.enqueue("remove", table, id, record.site_id, {}, {});
    });
  }

  /** True while `withdraw` would succeed: the change waits on the phone and no try has it. */
  mayWithdraw(changeId: string): boolean {
    return (
      !this.sending.has(changeId) &&
      this.db.get(
        "SELECT 1 FROM outbox WHERE change_id = ? AND state IN ('saved_on_device', 'queued')",
        [changeId],
      ) !== undefined
    );
  }

  /**
   * Takes back a change that hasn't started uploading (Undo, Foundation rule
   * 14). False once it is on its way: then it can only be undone on Hum.
   */
  withdraw(changeId: string): boolean {
    return this.db.transaction(() => {
      const waiting = this.mayWithdraw(changeId);
      if (waiting)
        this.db.run("DELETE FROM outbox WHERE change_id = ?", [changeId]);
      return waiting;
    });
  }

  /**
   * Drops a refused change (WO rule 21). It stops showing at once; the
   * server records the discard in the audit trail when it is sent.
   */
  discard(changeId: string): string {
    return this.db.transaction(() => {
      const { change } = this.refusedEntry(changeId);
      if (
        change.table === "request" &&
        change.op === "create" &&
        change.made_offline
      ) {
        this.db.run(
          `UPDATE media_file SET state = 'gone', failure = 'request_discarded'
           WHERE record_table = 'request' AND record_id = ? AND site_id = ?
             AND state IN ('sending', 'failed')`,
          [change.record_id, change.site_id],
        );
      }
      this.rememberDropped(changeId);
      return this.enqueue(
        "discard",
        change.table,
        change.record_id,
        change.site_id,
        { change_id: changeId },
        {},
        {
          before_restore: change.before_restore,
          queued_install: change.queued_install ?? null,
        },
      );
    });
  }

  /**
   * Sends a refused create or update again, whole, with the person's
   * corrections (WO rule 21). A create keeps its record id, so changes
   * queued under it still belong to it. Only corrected fields use the
   * server's current versions. Untouched fields keep their original bases.
   * An update keeps its reason.
   */
  resend(changeId: string, fields: Record<string, Json>): string {
    return this.db.transaction(() => {
      const entry = this.refusedEntry(changeId);
      const { table, record_id } = entry.change;
      return this.enqueueResend(
        entry,
        fields,
        this.serverRecord(table, record_id)?.row.field_versions ?? {},
      );
    });
  }

  /**
   * Sends every refused create and update on a record again with `fields`
   * over them, all or none (#1725). A person who corrects one field hasn't
   * seen what others saved since, so each field keeps the version it was
   * typed against, a corrected one too: Hum then finds a clash rather than
   * overwriting. A field a later entry replaced goes as it shows now.
   * Returns the last change queued.
   */
  resendRefused(
    table: string,
    id: string,
    fields: Record<string, Json>,
  ): string {
    return this.db.transaction(() => {
      const entries = this.entries(table, id);
      const view = viewOf(this.serverRecord(table, id), entries);
      const refused = entries.filter(
        ({ change, receipt }) =>
          receipt?.outcome === "refused" &&
          (change.op === "create" || change.op === "update"),
      );
      if (!view || refused.length === 0)
        throw new Error(`${table} ${id} has no refused edit on this device`);
      const left = { ...fields };
      let queued = "";
      for (const entry of refused) {
        const corrected: Record<string, Json> = {};
        for (const [field, entered] of Object.entries(entry.change.fields)) {
          const now =
            (field in fields ? fields[field] : view.data[field]) ?? null;
          if (JSON.stringify(now) !== JSON.stringify(entered))
            corrected[field] = now;
          delete left[field];
        }
        queued = this.enqueueResend(entry, corrected, view.base);
      }
      if (Object.keys(left).length === 0) return queued;
      return this.enqueue(
        "update",
        table,
        id,
        view.site_id,
        left,
        Object.fromEntries(
          Object.keys(left).map((field) => [field, view.base[field] ?? 0]),
        ),
        {},
      );
    });
  }

  /**
   * Sends a refused command again as the person now decides it (WO rule 21,
   * #1725): the same command on the same record, with `fields` as they stand.
   * It names the refused one, which Hum keeps with what it held. The refusal
   * stops showing while this waits and goes when Hum answers it; refused
   * again, this one shows in its place.
   */
  resendCommand(changeId: string, fields: Record<string, Json>): string {
    return this.db.transaction(() => {
      const { change } = this.refusedEntry(changeId);
      if (
        change.op !== "command" ||
        !sameCommandAgain(change.table, change.fields, fields)
      )
        throw new Error("only the same command answers a refused one");
      return this.enqueue(
        "command",
        change.table,
        change.record_id,
        change.site_id,
        fields,
        {},
        { resends: changeId },
      );
    });
  }

  /** Queues a refused create or update again; `versions` are the bases its corrected fields carry. */
  private enqueueResend(
    { change, receipt }: OutboxEntry,
    fields: Record<string, Json>,
    versions: Record<string, number>,
  ): string {
    const resent = { ...change.fields, ...fields };
    if (change.op === "create")
      return this.enqueue(
        "create",
        change.table,
        change.record_id,
        change.site_id,
        resent,
        {},
        {
          before_restore: change.before_restore,
          queued_install: change.queued_install ?? null,
          resends: change.change_id,
          on_the_spot: change.on_the_spot,
          nameplate:
            receipt?.outcome === "refused" &&
            receipt.detail === "nameplate_read_not_found"
              ? undefined
              : change.nameplate,
        },
      );
    if (change.op !== "update")
      throw new Error(`a refused ${change.op} can't be resent`);
    return this.enqueue(
      "update",
      change.table,
      change.record_id,
      change.site_id,
      resent,
      Object.fromEntries(
        Object.entries(resent).map(([field, value]) => [
          field,
          (Object.is(value, change.fields[field]) ? change.base : versions)[
            field
          ] ?? 0,
        ]),
      ),
      {
        before_restore: change.before_restore,
        queued_install: change.queued_install ?? null,
        resends: change.change_id,
        reason: change.reason,
      },
    );
  }

  /** Refused follow-ups with entries this person can still move to another job (#1701). */
  recoveries(): FollowUpRecovery[] {
    const stored = this.storedRecoveries();
    if (stored.length === 0) return [];
    const outbox = this.outbox();
    const settled = settledRefusals(outbox);
    return stored.flatMap((recovery) => {
      const entries = hangingOn(outbox, recovery).flatMap((entry) => {
        const refusal = refusalOf(entry);
        return refusal && !settled.has(entry.change.change_id) ? [refusal] : [];
      });
      const { order_id, site_id, source_id, step_id, accepted_id } = recovery;
      return entries.length > 0
        ? [
            {
              order_id,
              site_id,
              source_id,
              step_id,
              answer: recovery.answer ?? "linked",
              accepted_id,
              entries,
            },
          ]
        : [];
    });
  }

  /**
   * The one job that has everything recorded on a refused follow-up (#1701).
   * Null while Hum hasn't taken all of it there, photos' bytes included, and
   * for good once some of it was discarded or went to another job.
   */
  followUpMovedTo(orderId: string): string | null {
    const recovery = this.storedRecoveries().find(
      (r) => r.order_id === orderId,
    );
    const { moved = [], moves = {}, taken = {}, dropped } = recovery ?? {};
    const [job, another] = new Set(Object.values(taken));
    if (
      !recovery ||
      !job ||
      another ||
      dropped ||
      Object.keys(moves).length > 0 ||
      moved.some((id) => !(id in taken)) ||
      hangingOn(this.outbox(), recovery).some((e) => !landed(e.receipt)) ||
      this.db.get(
        `SELECT 1 FROM media_file WHERE state <> 'verified'
           AND media_id IN (SELECT value FROM json_each(?))`,
        [JSON.stringify(moved)],
      )
    )
      return null;
    return job;
  }

  /**
   * Sends refused entries of a refused follow-up again on `orderId`, the job
   * the person chose. Each keeps its id, the time it was made and whether it
   * was made offline, and the refused one goes only when Hum answers the new
   * one. An entry already on its way is left alone, so a second press does
   * nothing.
   */
  moveEntries(changeIds: readonly string[], orderId: string): string[] {
    return this.db.transaction(() => {
      const asked = new Set(changeIds);
      return this.recoveries().flatMap((recovery) => {
        // Comments wait here while the job they'd move to isn't available.
        const held = new Set<unknown>();
        const moving = recovery.entries.filter(({ change }) => {
          if (!asked.has(change.change_id)) return false;
          const { table, site_id, record_id } = change;
          const fields = { work_order_id: orderId };
          if (
            table === "comment" &&
            this.holdsComment({ table, site_id, fields })
          )
            held.add(record_id);
          return !held.has(record_id) && !held.has(change.fields.comment_id);
        });
        if (moving.length === 0) return [];
        const sent = moving.map(({ change }) => {
          const fields = { ...change.fields };
          for (const field of WORK_FIELDS)
            if (typeof fields[field] === "string") fields[field] = orderId;
          if (change.table === "media")
            this.db.run(
              "UPDATE media_file SET record_id = ? WHERE media_id = ? AND record_table = 'work_order'",
              [orderId, change.record_id],
            );
          return this.enqueue(
            change.op,
            change.table,
            change.record_id,
            change.site_id,
            fields,
            change.base,
            {
              before_restore: change.before_restore,
              queued_install: change.queued_install ?? null,
              resends: change.change_id,
              reason: change.reason,
              made_at: change.made_at,
              made_offline: change.made_offline ?? false,
            },
          );
        });
        this.rememberMoved(
          recovery.order_id,
          moving.map(({ change }, i) => ({ change, by: sent[i] as string })),
          orderId,
        );
        return sent;
      });
    });
  }

  private storedRecoveries(): StoredRecovery[] {
    return this.db
      .all<{ value: string }>(
        "SELECT value FROM sync_meta WHERE key LIKE ? ORDER BY rowid",
        [`${RECOVERY}%`],
      )
      .map(({ value }) => JSON.parse(value) as StoredRecovery);
  }

  private saveRecovery(recovery: StoredRecovery): void {
    this.db.run("INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)", [
      RECOVERY + recovery.order_id,
      JSON.stringify(recovery),
    ]);
  }

  /** Keeps what a refused follow-up was for, so its entries outlast its Discard. */
  private rememberRefusedFollowUp(change: Change, receipt: Receipt): void {
    const { follow_up_step_id: step, follow_up_of: source } = change.fields;
    if (
      change.table !== "work_order" ||
      change.op !== "create" ||
      typeof step !== "string" ||
      receipt.outcome !== "refused"
    )
      return;
    const answer = FOLLOW_UP_ANSWERED[receipt.detail ?? ""];
    if (!answer) return;
    this.saveRecovery({
      order_id: change.record_id,
      site_id: change.site_id,
      source_id: typeof source === "string" ? source : null,
      step_id: step,
      answer,
      accepted_id: receipt.accepted_id ?? null,
      moved: [],
    });
  }

  /** Finds the follow-ups a build that kept fewer of these refusals left in the queue. */
  private rememberEarlierRefusals(): void {
    const known = new Set(this.storedRecoveries().map((r) => r.order_id));
    for (const row of this.db.all<OutboxRow>(
      `${OUTBOX} WHERE outbox.table_name = 'work_order'
         AND json_extract(outbox.receipt, '$.outcome') = 'refused'
         AND json_extract(outbox.receipt, '$.detail') IN (SELECT value FROM json_each(?))
       ORDER BY seq`,
      [JSON.stringify(Object.keys(FOLLOW_UP_ANSWERED))],
    )) {
      const { change, receipt } = toEntry(row);
      if (receipt && !known.has(change.record_id))
        this.rememberRefusedFollowUp(change, receipt);
    }
  }

  private rememberMoved(
    orderId: string,
    entries: readonly { change: Change; by: string }[],
    to: string,
  ): void {
    const stored = this.storedRecoveries().find((r) => r.order_id === orderId);
    if (!stored) return;
    const moves = { ...stored.moves };
    for (const { change, by } of entries) {
      delete moves[change.change_id];
      moves[by] = to;
    }
    this.saveRecovery({
      ...stored,
      moved: [
        ...new Set([
          ...stored.moved,
          ...entries.map(({ change }) => change.record_id),
        ]),
      ],
      moves,
    });
  }

  /** Hum took a moved entry on its new job. One held for review isn't there yet. */
  private rememberTaken(change: Change, receipt: Receipt): void {
    if (!change.resends || !landed(receipt)) return;
    for (const recovery of this.storedRecoveries()) {
      const { [change.change_id]: job, ...moves } = recovery.moves ?? {};
      if (job)
        this.saveRecovery({
          ...recovery,
          moves,
          taken: { ...recovery.taken, [change.record_id]: job },
        });
    }
  }

  private rememberDropped(changeId: string): void {
    const stored = this.storedRecoveries();
    if (stored.length === 0) return;
    const outbox = this.outbox();
    for (const recovery of stored)
      if (
        hangingOn(outbox, recovery).some((e) => e.change.change_id === changeId)
      )
        this.saveRecovery({ ...recovery, dropped: true });
  }

  /** Forgets a refused follow-up once it and every entry on it are settled. */
  private forgetSettledRecoveries(): void {
    const stored = this.storedRecoveries();
    if (stored.length === 0) return;
    const outbox = this.outbox();
    for (const recovery of stored)
      if (
        !outbox.some(
          (e) =>
            e.change.table === "work_order" &&
            e.change.record_id === recovery.order_id,
        ) &&
        !hangingOn(outbox, recovery).some(
          (e) => e.state !== "sent" || e.receipt?.outcome === "refused",
        )
      )
        this.db.run("DELETE FROM sync_meta WHERE key = ?", [
          RECOVERY + recovery.order_id,
        ]);
  }

  /** Changes of a refused follow-up that stay here even after the person loses its site. */
  private heldForRecovery(): string[] {
    const stored = this.storedRecoveries();
    if (stored.length === 0) return [];
    const outbox = this.outbox();
    return stored.flatMap((recovery) =>
      [
        ...outbox.filter(
          (e) =>
            e.change.table === "work_order" &&
            e.change.record_id === recovery.order_id,
        ),
        ...hangingOn(outbox, recovery),
      ]
        .filter((e) => e.receipt?.outcome === "refused")
        .map((e) => e.change.change_id),
    );
  }

  /** Changes the server refused and nothing has discarded or resent yet, oldest first. */
  notApplied(): Array<RefusedChange & { seq: number }> {
    const entries = this.outbox();
    const settled = settledRefusals(entries);
    return entries.flatMap((entry) => {
      const refusal = refusalOf(entry);
      return refusal && !settled.has(entry.change.change_id)
        ? [{ ...refusal, seq: entry.seq }]
        : [];
    });
  }

  queueStaffBinCount(
    site: string,
    id: string,
    countedAt: string,
    fields: Record<string, Json>,
  ): void {
    this.enqueue(
      "create",
      "part_bin_count",
      id,
      site,
      fields,
      {},
      {
        made_at: countedAt,
        made_offline: true,
      },
    );
  }

  stockCountCopy(site: string): unknown {
    const copy = this.db.get<{ projection: string }>(
      "SELECT projection FROM stock_count_copy WHERE site_id = ?",
      [site],
    );
    return copy ? JSON.parse(copy.projection) : null;
  }

  saveStockCountCopy(site: string, projection: string | null): void {
    if (projection === null) {
      this.db.run("DELETE FROM stock_count_copy WHERE site_id = ?", [site]);
      return;
    }
    this.db.run(
      "INSERT OR REPLACE INTO stock_count_copy (site_id, projection) VALUES (?, ?)",
      [site, projection],
    );
  }

  assignedBinCountCopy(order: string, site: string, person: string): unknown {
    const copy = this.db.get<{ projection: string }>(
      `SELECT projection FROM assigned_bin_count_copy
       WHERE work_order_id = ? AND site_id = ? AND person_id = ?`,
      [order, site, person],
    );
    return copy ? JSON.parse(copy.projection) : null;
  }

  saveAssignedBinCountCopy(
    order: string,
    site: string,
    person: string,
    projection: Json,
  ): void {
    if (projection === null) {
      this.db.run(
        `DELETE FROM assigned_bin_count_copy
         WHERE work_order_id = ? AND site_id = ? AND person_id = ?`,
        [order, site, person],
      );
      return;
    }
    this.db.run(
      `INSERT OR REPLACE INTO assigned_bin_count_copy
       (work_order_id, site_id, person_id, projection) VALUES (?, ?, ?, ?)`,
      [order, site, person, JSON.stringify(projection)],
    );
  }

  /** Install of the visible site copy, also used to scope offline moves and starts. */
  siteOrigin(siteId: string): string | undefined {
    return this.db.get<{ value: string }>(
      "SELECT value FROM sync_meta WHERE key = ?",
      [`move:${siteId}`],
    )?.value;
  }

  /** A legacy approval proves no PM revision. Each new uncertainty invalidates
   * reads already in flight, even a second approval of the same document. */
  awaitPmStatus(
    site: string,
    id: string,
    origin: string,
    seen?: number,
    target?: { document: string; id: string },
  ) {
    if (this.siteOrigin(site) !== origin) return;
    // Keep the actual pre-dispatch revision with the nonce. A replay of
    // that row is not new evidence, even when SQLite was behind detail.
    return this.db.get<{ token: string }>(
      `INSERT OR REPLACE INTO pm_status_pending
       SELECT site_id,id,?,json_object('op',hex(randomblob(16)),'seen',max(version,?),
         'document',?, 'file',?) FROM server_record
       WHERE table_name='pm' AND site_id=? AND id=?
       AND NOT EXISTS (SELECT 1 FROM pm_status WHERE site_id=? AND id=? AND version>?) RETURNING token`,
      [
        origin,
        seen ?? 0,
        target?.document ?? null,
        target?.id ?? null,
        site,
        id,
        site,
        id,
        seen ?? 0,
      ],
    )?.token;
  }

  beginPmApproval(
    site: string,
    id: string,
    origin: string,
    seen = 0,
    target?: { document: string; id: string },
  ) {
    if (this.siteOrigin(site) !== origin) return;
    const previous = this.pendingPmStatuses().find(
      (p) => p.site_id === site && p.id === id,
    );
    // A retry for this exact version is idempotent. Another version could
    // commit independently, so it cannot take over the unresolved intent.
    if (
      previous?.file &&
      (previous.file !== target?.id || previous.document !== target.document)
    )
      return;
    const token = this.awaitPmStatus(
      site,
      id,
      origin,
      Math.max(seen, this.pmStatuses(site).get(id)?.version ?? 0),
      target,
    );
    if (!token) return;
    this.approving.add(token);
    return (
      result: "ambiguous" | "pending" | "unchanged" | PmStatusReceipt,
    ) => {
      if (
        !this.approving.delete(token) ||
        this.closed ||
        !this.db.get("SELECT 1 FROM pm_status_pending WHERE token=?", [token])
      )
        return false;
      const status = typeof result === "string" ? undefined : result;
      const receipt =
        status?.site_id === site &&
        status.id === id &&
        status.install_id === origin;
      // A refusal cancels only this attempt. Never uncover an earlier
      // uncertain approval on a refused retry. A newer switch beats a receipt.
      if (result === "ambiguous") return true;
      if (result === "pending") this.confirmPmApproval(token);
      else if (receipt || !previous)
        this.db.transaction(() => {
          if (receipt) this.writePmStatus(status, true);
          this.db.run("DELETE FROM pm_status_pending WHERE token=?", [token]);
        });
      else if (!previous.file) this.confirmPmApproval(token);
      return true;
    };
  }

  /** Issuance is known but a legacy answer lacks the switch position.
   * Retire the target and invalidate every read started before this proof. */
  confirmPmApproval(token: string) {
    return this.db.get<{ token: string }>(
      `UPDATE pm_status_pending SET token=json_remove(token,'$.document','$.file')
       WHERE token=? AND substr(token,1,1)='{' RETURNING token`,
      [token],
    )?.token;
  }

  readablePmStatuses() {
    return this.pendingPmStatuses().filter((p) => !this.approving.has(p.token));
  }

  pendingPmStatuses() {
    return this.db.all<{
      site_id: string;
      id: string;
      token: string;
      file: string | null;
      document: string | null;
    }>(
      `SELECT site_id,id,token,
        CASE WHEN substr(token,1,1)='{' THEN json_extract(token,'$.file') END AS file,
        CASE WHEN substr(token,1,1)='{' THEN json_extract(token,'$.document') END AS document
       FROM pm_status_pending`,
    );
  }

  private acceptsPmRead(
    site: string,
    id: string,
    token: string,
    version: number,
    source: "detail" | "pull",
  ) {
    // Even an unrelated newer revision can precede a blocked POST.
    if (this.approving.has(token)) return false;
    // Older phones stored just a hex nonce. Use the held copy as their
    // baseline. Never regress either a pulled row or a confirmed switch.
    const baseline = this.db.get<{ seen: number }>(
      `SELECT CASE WHEN substr(p.token,1,1)='{' THEN json_extract(p.token,'$.seen')
                   ELSE r.version END AS seen
       FROM pm_status_pending p JOIN server_record r
       ON r.table_name='pm' AND r.site_id=p.site_id AND r.id=p.id
       WHERE p.token=? AND p.site_id=? AND p.id=? AND r.version<=?
       AND CASE WHEN substr(p.token,1,1)='{' THEN json_extract(p.token,'$.file') END IS NULL
       AND NOT EXISTS (SELECT 1 FROM pm_status s WHERE s.site_id=p.site_id AND s.id=p.id AND s.version>?)`,
      [token, site, id, version, version],
    );
    // A delta can replay a pre-approval row. A fresh detail can also
    // resolve an idempotent approval which made no new revision.
    return (
      !!baseline &&
      (source === "detail" ? version >= baseline.seen : version > baseline.seen)
    );
  }

  settlePmStatus(status: PmStatusReceipt, token: string): boolean {
    if (
      this.siteOrigin(status.site_id) !== status.install_id ||
      !this.acceptsPmRead(
        status.site_id,
        status.id,
        token,
        status.version,
        "detail",
      )
    )
      return false;
    this.db.transaction(() => {
      this.writePmStatus(status, true);
      this.db.run("DELETE FROM pm_status_pending WHERE token=?", [token]);
    });
    return true;
  }

  /** A REST receipt is only a status, never a pulled row or cursor.
   * A replacement or manual switch starts tracking. A read can advance it. */
  rememberPmStatus(
    status: PmStatusReceipt,
    command: boolean,
    pending?: string,
  ): void {
    if (pending && this.settlePmStatus(status, pending)) return;
    this.writePmStatus(status, command);
  }

  private writePmStatus(status: PmStatusReceipt, command: boolean) {
    const { site_id, id, install_id, version, switched_off } = status;
    if (this.siteOrigin(site_id) !== install_id) return;
    this.db.run(
      `INSERT INTO pm_status (site_id,id,install_id,version,switched_off)
       SELECT site_id,id,?,?,? FROM server_record AS r
       WHERE table_name = 'pm' AND site_id = ? AND id = ? AND version < ?
         AND (? OR EXISTS (SELECT 1 FROM pm_status s WHERE s.site_id = r.site_id AND s.id = r.id))
       ON CONFLICT(site_id,id) DO UPDATE SET version=excluded.version, switched_off=excluded.switched_off
       WHERE excluded.version > pm_status.version`,
      [
        install_id,
        version,
        Number(switched_off),
        site_id,
        id,
        version,
        Number(command),
      ],
    );
  }

  pmStatuses(site: string): Map<string, PmStatusReceipt> {
    const rows = this.db.all<
      Omit<PmStatusReceipt, "switched_off"> & { switched_off: number }
    >("SELECT * FROM pm_status WHERE site_id = ?", [site]);
    return new Map(
      rows.map((row) => [row.id, { ...row, switched_off: !!row.switched_off }]),
    );
  }

  /** A phone can address an answer by its own report or on-the-spot order. */
  stopSubject(id: string, answerId?: string) {
    if (answerId) {
      const stop = this.db.get<{ reported_stop: string }>(
        `SELECT reported_stop FROM outbox WHERE change_id = ? AND record_id = ?
         AND reported_stop IS NOT NULL`,
        [answerId, id],
      )?.reported_stop;
      if (stop) return { id: stop, start: null };
    }
    const shared = this.stopReported(id, Number.MAX_SAFE_INTEGER);
    if (shared) return { id: shared, start: null };
    const order = this.onTheSpotStarts().find(
      (c) => c.record_id === id && c.on_the_spot.machine_stopped,
    );
    return { id, start: order?.made_at };
  }

  stopStartAtEntry(changeId: string): string | null {
    return (
      this.db.get<{ stop_start: string | null }>(
        "SELECT stop_start FROM outbox WHERE change_id = ?",
        [changeId],
      )?.stop_start ?? null
    );
  }

  /** The last pulled value, without pending or refused changes on top. */
  confirmedRecord(table: string, id: string): LocalRecord | undefined {
    const record = localRecord(table, id, this.serverRecord(table, id), []);
    return record && !record.data.deleted_at ? record : undefined;
  }

  record(table: string, id: string): LocalRecord | undefined {
    return localRecord(
      table,
      id,
      this.serverRecord(table, id),
      this.entries(table, id),
    );
  }

  records(table: string): LocalRecord[] {
    return this.db
      .all<{ id: string }>(
        `SELECT id FROM server_record WHERE table_name = ?
         UNION SELECT record_id FROM outbox WHERE table_name = ?
         ORDER BY 1`,
        [table, table],
      )
      .map(({ id }) => this.record(table, id))
      .filter((r): r is LocalRecord => r !== undefined);
  }

  /**
   * Hum said this record isn't available to this person (#1701). It holds, in
   * the store's own file too, until `confirmRecord`, or until a pull asked for
   * after it brought the record and its site's whole copy shows. It hides and
   * deletes nothing here.
   */
  refuseRecord(siteId: string, table: string, id: string): void {
    // Held here first, so a write that fails still holds until the app ends.
    this.refusedRecords.set(refusedKey(siteId, table, id), {
      siteId,
      table,
      id,
      order: ++this.refusals,
      received: false,
    });
    // Saved with no copy here too: a page already asked for can bring one.
    this.saveRefused(siteId, table, id, false);
  }

  private saveRefused(
    siteId: string,
    table: string,
    id: string,
    received: boolean,
  ): void {
    this.db.run("INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)", [
      refusedKey(siteId, table, id),
      JSON.stringify(received ? [table, id, 1] : [table, id]),
    ]);
  }

  /** The download that brought these records was thrown away. */
  private forgetReceived(siteId?: string): void {
    for (const [key, mark] of this.refusedRecords)
      if (siteId === undefined || mark.siteId === siteId)
        this.refusedRecords.set(key, { ...mark, received: false });
  }

  /** Hum gave the record again. */
  confirmRecord(siteId: string, table: string, id: string): void {
    const key = refusedKey(siteId, table, id);
    if (!this.refusedRecords.delete(key)) return;
    this.db.run("DELETE FROM sync_meta WHERE key = ?", [key]);
  }

  /** Whether Hum's last word on this record is that it isn't available. */
  isRefusedRecord(siteId: string, table: string, id: string): boolean {
    return this.refusedRecords.has(refusedKey(siteId, table, id));
  }

  /**
   * Whether this is a comment, its edit or its photo on a record Hum said
   * isn't available: nothing more is queued for it. Other work is never held.
   */
  holdsComment({
    table,
    site_id,
    fields,
  }: Pick<Change, "table" | "site_id" | "fields">): boolean {
    const comment = fields.comment_id;
    const on = (of: Record<string, unknown> | undefined) =>
      Object.entries(COMMENTED).some(([field, parent]) => {
        const id = of?.[field];
        return (
          typeof id === "string" && this.isRefusedRecord(site_id, parent, id)
        );
      });
    if (table === "comment") return on(fields);
    if (
      (table !== "comment_version" && table !== "media") ||
      typeof comment !== "string"
    )
      return false;
    return on(fields) || on(this.record("comment", comment)?.data);
  }

  /** The refusals that stand as a pull is asked for: only it can end them. */
  refusedRecordsNow(): ReadonlyMap<string, number> {
    return new Map(
      [...this.refusedRecords].map(([key, { order }]) => [key, order]),
    );
  }

  /**
   * The refusals a site's copy ends, now that all of it shows: the record
   * came since, and is in it. Call it once the copy is the one screens read.
   */
  private refusalsEndedBy(
    siteId: string,
    received: ReadonlySet<string>,
  ): string[] {
    return [...this.refusedRecords]
      .filter(
        ([key, mark]) =>
          mark.siteId === siteId &&
          (mark.received || received.has(key)) &&
          this.db.get(
            `SELECT 1 FROM server_record WHERE table_name = ? AND id = ?
             AND site_id IN (?, ?) AND json_extract(row, '$.deleted_at') IS NULL`,
            [mark.table, mark.id, siteId, COMPANY_WIDE],
          ),
      )
      .map(([key]) => key);
  }

  /** A mark goes with this phone's copy of its record, once its site's is whole. */
  private forgetRefusedRecordsNotHere(
    sites: readonly string[],
    completeSites: ReadonlySet<string>,
  ): void {
    for (const [key, { siteId, table, id }] of this.refusedRecords)
      if (completeSites.has(siteId) || !sites.includes(siteId))
        this.db.run(
          `DELETE FROM sync_meta WHERE key = ? AND NOT EXISTS (
             SELECT 1 FROM server_record WHERE table_name = ? AND id = ?)`,
          [key, table, id],
        );
  }

  /** The last pulled copy, without any device edits or unpulled receipts. */
  confirmedRecords(table: string): LocalRecord[] {
    return this.db
      .all<ServerRecordRow & { id: string }>(
        "SELECT id, site_id, version, row FROM server_record WHERE table_name = ? ORDER BY id",
        [table],
      )
      .map(({ id, ...server }) =>
        localRecord(
          table,
          id,
          { ...server, row: JSON.parse(server.row) as ServerRow },
          [],
        ),
      )
      .filter((r): r is LocalRecord => r !== undefined && !r.data.deleted_at);
  }

  /** A table's device views, with sync state and latest refusal, read in batches. */
  recordsWithSync(table: string): RecordWithSync[] {
    const server = new Map(
      this.db
        .all<ServerRecordRow & { id: string }>(
          "SELECT id, site_id, version, row FROM server_record WHERE table_name = ?",
          [table],
        )
        .map((r) => [r.id, { ...r, row: JSON.parse(r.row) as ServerRow }]),
    );
    const entries = new Map<string, OutboxEntry[]>();
    for (const row of this.db.all<OutboxRow & { record_id: string }>(
      `${OUTBOX} WHERE outbox.table_name = ? ORDER BY seq`,
      [table],
    )) {
      const group = entries.get(row.record_id);
      if (group) group.push(toEntry(row));
      else entries.set(row.record_id, [toEntry(row)]);
    }
    for (const [id, group] of entries)
      entries.set(id, withoutSettledRefusals(group));
    const knownConflicts = new Set<string>();
    const openConflicts = new Set<string>();
    const decided = this.decidedConflicts();
    for (const conflict of this.db.all<{
      id: string;
      open_record: string | null;
    }>(
      `SELECT id, CASE WHEN json_extract(row, '$.table_name') = ?
                         AND json_extract(row, '$.status') = 'open'
                         AND ${CLASH_ROW}
                      THEN json_extract(row, '$.record_id') END AS open_record
       FROM server_record WHERE table_name = 'sync_conflict'`,
      [table],
    )) {
      knownConflicts.add(conflict.id);
      if (conflict.open_record !== null && !decided.has(conflict.id))
        openConflicts.add(conflict.open_record);
    }

    const media = this.mediaByRecord(table);
    const views: RecordWithSync[] = [];
    for (const id of new Set([...server.keys(), ...entries.keys()])) {
      const outbox = entries.get(id) ?? [];
      const record = localRecord(table, id, server.get(id), outbox);
      if (!record) continue;
      const openConflict =
        openConflicts.has(id) ||
        hasConflictNotYetPulled(outbox, (id) => knownConflicts.has(id));
      const latestRefusal = outbox.findLast(
        (e) => e.receipt?.outcome === "refused",
      );
      const attached = media.get(id) ?? [];
      views.push({
        record,
        sync: withMedia(syncStateOf(outbox, openConflict), attached),
        refusal: latestRefusal ? refusalOf(latestRefusal) : null,
        media: mediaCounts(attached),
      });
    }
    return views;
  }

  recordSyncState(table: string, id: string): SyncState | undefined {
    const entries = this.entries(table, id);
    if (!localRecord(table, id, this.serverRecord(table, id), entries))
      return undefined;
    return withMedia(
      syncStateOf(entries, this.hasOpenConflict(table, id, entries)),
      this.mediaOn(table, id),
    );
  }

  /**
   * Attaches a photo or recording taken on this device (#160): its details
   * go in the outbox as a `media` create, and the file waits to upload once
   * Hum has them. Both are stored before this returns.
   */
  attachMedia(media: NewMedia): { media_id: string; change_id: string } {
    return this.db.transaction(() => this.insertMedia(media));
  }

  /** Queues the comment and keeps its captured attachment until Hum verifies it. */
  savePurchaseCommentPhoto(
    siteId: string,
    orderId: string,
    body: string,
    photo: Pick<NewMedia, "path"> & {
      id: string;
      fields: Pick<
        NewMedia["fields"],
        "byte_size" | "part_size" | "part_count" | "digest"
      > & { duration_ms?: number };
    },
    mentions: readonly CommentMention[] = [],
  ) {
    const recording = photo.fields.duration_ms !== undefined;
    const mime_type = recording ? "audio/mp4" : "image/jpeg";
    return this.db.transaction(() => {
      const saved = this.create("comment", siteId, {
        purchase_order_id: orderId,
        body,
        ...(mentions.length
          ? { mentions: mentions.map((mention) => ({ ...mention })) }
          : {}),
        photos: [{ id: photo.id, mime_type, ...photo.fields }],
      });
      this.insertMediaCopy(photo.id, {
        siteId,
        recordTable: "comment",
        recordId: saved.record_id,
        path: photo.path,
        fields: {
          ...photo.fields,
          kind: recording ? "recording" : "photo",
          mime_type,
          duration_ms: photo.fields.duration_ms ?? null,
        },
      });
      return saved;
    });
  }

  /** Saves the report and original photos before the first online send. */
  keepRequestCopy(
    siteId: string,
    requestId: string,
    report: { label_token: string; description: string },
    photos: readonly (RequestPhotoCopy & { id: string })[],
  ): void {
    this.db.transaction(() => {
      // An explicit resubmission from the open sheet replaces its refused draft atomically.
      if (this.requestCopyRefused(requestId)) this.removeRequestCopy(requestId);
      this.db.run(
        `INSERT INTO request_copy (id, site_id, label_token, description, made_at, photo_ids)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          requestId,
          siteId,
          report.label_token,
          report.description,
          new Date().toISOString(),
          JSON.stringify(photos.map((photo) => photo.id)),
        ],
      );
      for (const photo of photos)
        this.insertMediaCopy(photo.id, {
          ...photo,
          siteId,
          recordTable: "request",
          recordId: requestId,
        });
    });
  }

  requestCopies(): RequestCopy[] {
    return this.db
      .all<Omit<RequestCopy, "paths"> & { photo_ids: string }>(
        `SELECT c.* FROM request_copy c
       WHERE c.awaiting_receipt = 1 OR EXISTS (
         SELECT 1 FROM media_file f WHERE f.record_table = 'request'
         AND f.record_id = c.id AND f.site_id = c.site_id
         AND f.media_id IN (SELECT value FROM json_each(c.photo_ids))
         AND f.path <> '' AND f.state <> 'verified'
         AND f.failure IS NOT 'request_discarded')`,
      )
      .map(({ photo_ids, ...copy }) => ({
        ...copy,
        paths: this.db
          .all<{ path: string }>(
            `SELECT path FROM media_file WHERE record_table = 'request'
         AND record_id = ? AND site_id = ? AND path <> '' AND state <> 'verified'
         AND media_id IN (SELECT value FROM json_each(?))
         AND failure IS NOT 'request_discarded' ORDER BY rowid`,
            [copy.id, copy.site_id, photo_ids],
          )
          .map(({ path }) => path),
      }));
  }

  /** Rebuilds the online POST from the saved submission, including each original photo ID. */
  pendingRequest(id: string): NewRequest | undefined {
    const copy = this.db.get<Omit<NewRequest, "photos">>(
      `SELECT id, label_token AS label, description FROM request_copy
       WHERE id = ? AND awaiting_receipt = 1 AND refusal IS NULL`,
      [id],
    );
    if (!copy) return undefined;
    const photos = this.db.all<NewRequest["photos"][number]>(
      `SELECT f.media_id AS id, f.byte_size, f.part_size, f.digest FROM request_copy c,
       json_each(c.photo_ids) p JOIN media_file f ON f.media_id = p.value
       WHERE c.id = ? AND f.record_table = 'request' AND f.record_id = c.id AND f.site_id = c.site_id
       ORDER BY p.key`,
      [id],
    );
    return { ...copy, photos };
  }

  /** Called on opening the sender's store, before a new form can start a send. */
  interruptedRequestIds(personId: string): string[] {
    this.requestSender = personId;
    // An earlier version may have pulled the request and already advanced its cursor.
    this.db.transaction(() => this.reconcilePulledRequestCopies());
    return this.db
      .all<{ id: string }>(
        "SELECT id FROM request_copy WHERE awaiting_receipt = 1 AND refusal IS NULL ORDER BY made_at",
      )
      .map(({ id }) => id);
  }

  refuseRequestCopy(id: string, reason: string): void {
    this.db.run(
      "UPDATE request_copy SET refusal = ? WHERE id = ? AND awaiting_receipt = 1",
      [reason, id],
    );
  }

  requestCopyRefused(id: string): boolean {
    return !!this.db.get(
      "SELECT 1 FROM request_copy WHERE id = ? AND refusal IS NOT NULL",
      [id],
    );
  }

  requestCopyReceived(requestId: string): void {
    this.db.transaction(() => {
      this.db.run(
        "UPDATE request_copy SET awaiting_receipt = 0, refusal = NULL WHERE id = ?",
        [requestId],
      );
      this.pruneReceivedRequestCopies();
    });
  }

  discardRequestCopy(requestId: string): void {
    this.db.transaction(() => this.removeRequestCopy(requestId));
  }

  private removeRequestCopy(requestId: string): void {
    // Photo details not yet on their way are taken back with the copy.
    const waiting = this.db.all<{ change_id: string }>(
      `SELECT change_id FROM outbox WHERE table_name = 'media'
         AND state IN ('saved_on_device', 'queued')
         AND record_id IN (SELECT value FROM json_each(
           (SELECT photo_ids FROM request_copy WHERE id = ?)))`,
      [requestId],
    );
    for (const { change_id } of waiting)
      if (!this.sending.has(change_id))
        this.db.run("DELETE FROM outbox WHERE change_id = ?", [change_id]);
    this.db.run(
      `UPDATE media_file SET state = 'gone', failure = 'request_discarded'
         WHERE record_table = 'request' AND record_id = ?
         AND state <> 'verified'
         AND EXISTS (SELECT 1 FROM request_copy c WHERE c.id = media_file.record_id
           AND c.site_id = media_file.site_id
           AND media_file.media_id IN (SELECT value FROM json_each(c.photo_ids)))`,
      [requestId],
    );
    this.db.run("DELETE FROM request_copy WHERE id = ?", [requestId]);
  }

  /** Saves an offline report and its prepared photos together. */
  saveRequest(
    siteId: string,
    requestId: string,
    photos: readonly RequestPhotoCopy[],
    offlineReport: { label_token: string; description: string },
  ): void {
    this.db.transaction(() => {
      this.db.run("DELETE FROM request_copy WHERE id = ? AND site_id = ?", [
        requestId,
        siteId,
      ]);
      this.enqueue(
        "create",
        "request",
        requestId,
        siteId,
        offlineReport,
        {},
        { made_offline: true },
      );
      for (const photo of photos) {
        if (photo.id)
          this.db.run(
            `DELETE FROM media_file WHERE media_id = ? AND record_table = 'request'
             AND record_id = ? AND site_id = ? AND path = ?`,
            [photo.id, requestId, siteId, photo.path],
          );
        this.insertMedia(
          {
            ...photo,
            siteId,
            recordTable: "request",
            recordId: requestId,
          },
          photo.id,
        );
      }
    });
  }

  private insertMedia(
    media: NewMedia,
    mediaId = this.newId(),
  ): {
    media_id: string;
    change_id: string;
  } {
    const parent = MEDIA_PARENT[media.recordTable];
    if (!parent) throw new Error(`${media.recordTable} takes no media`);
    if (
      media.recordTable === "comment" &&
      (!media.workOrderId || media.fields.kind !== "photo")
    )
      throw new Error("A comment attachment needs a work order and a photo");
    const changeId = this.enqueue(
      "create",
      "media",
      mediaId,
      media.siteId,
      {
        ...media.fields,
        [parent]: media.recordId,
        ...(media.recordTable === "comment"
          ? { work_order_id: media.workOrderId ?? null }
          : {}),
      },
      {},
    );
    this.insertMediaCopy(mediaId, media);
    return { media_id: mediaId, change_id: changeId };
  }

  private insertMediaCopy(mediaId: string, media: NewMedia): void {
    this.db.run(
      `INSERT INTO media_file (media_id, site_id, record_table, record_id, path,
         byte_size, part_size, part_count, digest)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        mediaId,
        media.siteId,
        media.recordTable,
        media.recordId,
        media.path,
        media.fields.byte_size,
        media.fields.part_size,
        media.fields.part_count,
        media.fields.digest,
      ],
    );
  }

  /** A record's live photos and recordings, oldest first. */
  mediaOn(table: string, id: string): MediaItem[] {
    return this.mediaByRecord(table, id).get(id) ?? [];
  }

  /**
   * Files Hum holds the details of and hasn't verified: the uploader's work.
   * A file whose create is unsent, or refused, waits.
   */
  mediaToUpload(): MediaFile[] {
    return this.db.all<MediaFileRow>(
      `SELECT f.* FROM media_file f
         WHERE f.state = 'sending'
           AND NOT EXISTS (SELECT 1 FROM server_record r
                           WHERE r.table_name = 'media' AND r.id = f.media_id
                             AND (json_extract(r.row, '$.deleted_at') IS NOT NULL
                                  OR json_extract(r.row, '$.purged_at') IS NOT NULL))
           AND (EXISTS (SELECT 1 FROM server_record r
                        WHERE r.table_name = 'media' AND r.id = f.media_id)
                OR EXISTS (SELECT 1 FROM outbox o
                           WHERE o.table_name = 'media' AND o.record_id = f.media_id
                             AND json_extract(o.receipt, '$.outcome') IN ('applied', 'merged')))
         ORDER BY f.rowid`,
    );
  }

  /** Files on their way: taken here, not yet verified, and not refused or gone. */
  mediaInFlight(): number {
    return (
      this.db.get<{ n: number }>(
        `SELECT count(*) AS n FROM media_file f
         WHERE f.state = 'sending'
           AND NOT EXISTS (SELECT 1 FROM server_record r
                           WHERE r.table_name = 'media' AND r.id = f.media_id
                             AND (json_extract(r.row, '$.verified_at') IS NOT NULL
                                  OR json_extract(r.row, '$.deleted_at') IS NOT NULL
                                  OR json_extract(r.row, '$.purged_at') IS NOT NULL))
           AND NOT EXISTS (SELECT 1 FROM outbox o
                           WHERE o.table_name = 'media' AND o.record_id = f.media_id
                             AND json_extract(o.receipt, '$.outcome') = 'refused')
           AND (EXISTS (SELECT 1 FROM server_record r
                        WHERE r.table_name = 'media' AND r.id = f.media_id)
                OR EXISTS (SELECT 1 FROM outbox o
                           WHERE o.table_name = 'media' AND o.record_id = f.media_id
                             AND json_extract(o.receipt, '$.outcome') IS NOT 'late'))`,
      )?.n ?? 0
    );
  }

  /** Records what Hum last said of a file: how many parts it holds, and whether it verified it. */
  mediaAnswered(
    mediaId: string,
    answer: { received: number; verified: boolean },
  ): void {
    this.heardFromHum();
    this.db.run(
      `UPDATE media_file SET acked = ?,
         state = CASE WHEN ? THEN 'verified' ELSE state END
       WHERE media_id = ? AND state = 'sending'`,
      [answer.received, answer.verified ? 1 : 0, mediaId],
    );
    if (answer.verified) this.pruneReceivedRequestCopies();
  }

  /**
   * Saves where each local file is now. `locate` gives a file's new path once
   * it has found the file there, or null to leave it. A file an upload couldn't
   * find at its old path waits to upload again.
   */
  relocateMedia(locate: (path: string) => string | null): void {
    this.db.transaction(() => {
      for (const { media_id, path } of this.db.all<{
        media_id: string;
        path: string;
      }>("SELECT media_id, path FROM media_file WHERE path <> ''")) {
        const found = locate(path);
        if (found === null) continue;
        this.db.run(
          `UPDATE media_file SET path = ?,
             state = CASE WHEN failure = 'file_missing' THEN 'sending' ELSE state END,
             failure = NULLIF(failure, 'file_missing')
           WHERE media_id = ?`,
          [found, media_id],
        );
      }
    });
  }

  /** Files Hum verified whose copy is still on this device (#282). */
  verifiedCopies(): { media_id: string; path: string }[] {
    return this.db.all<{ media_id: string; path: string }>(
      "SELECT media_id, path FROM media_file WHERE state = 'verified' AND path <> '' ORDER BY rowid",
    );
  }

  discardedReportCopies(): { media_id: string; path: string }[] {
    return this.db.all<{ media_id: string; path: string }>(
      "SELECT media_id, path FROM media_file WHERE failure = 'request_discarded' AND path <> '' ORDER BY rowid",
    );
  }

  /** Forgets a local copy once the file was deleted; a verified file reads from Hum from now on (#282). */
  copyDeleted(mediaId: string): void {
    this.db.transaction(() => {
      this.db.run(
        `UPDATE outbox SET change = json_remove(change, '$.fields.peaks')
         WHERE table_name = 'media' AND record_id = ? AND state = 'sent'
           AND json_type(change, '$.fields.peaks') IS NOT NULL
           AND EXISTS (SELECT 1 FROM media_file WHERE media_id = ? AND state = 'verified')`,
        [mediaId, mediaId],
      );
      this.db.run(
        "UPDATE media_file SET path = '' WHERE media_id = ? AND (state = 'verified' OR failure = 'request_discarded')",
        [mediaId],
      );
    });
  }

  private pruneReceivedRequestCopies(): void {
    this.db.run(
      `DELETE FROM request_copy WHERE awaiting_receipt = 0 AND NOT EXISTS (
         SELECT 1 FROM media_file
         WHERE record_table = 'request' AND record_id = request_copy.id
         AND site_id = request_copy.site_id AND path <> '' AND state <> 'verified'
         AND media_id IN (SELECT value FROM json_each(request_copy.photo_ids))
         AND failure IS NOT 'request_discarded'
       )`,
    );
  }

  private reconcilePulledRequestCopies(): void {
    // The per-account store can receive the request before it receives the POST receipt.
    this.db.run(
      `UPDATE request_copy SET awaiting_receipt = 0, refusal = NULL
       WHERE awaiting_receipt = 1 AND EXISTS (
         SELECT 1 FROM server_record r WHERE r.table_name = 'request'
         AND r.id = request_copy.id AND r.site_id = request_copy.site_id
         AND (? IS NULL OR json_extract(r.row, '$.created_by') = ?)
       )`,
      [this.requestSender ?? null, this.requestSender ?? null],
    );
    this.pruneReceivedRequestCopies();
  }

  /** Ends a file's upload: `failed` shows Needs review with the reason; `gone`, Hum no longer keeps it. */
  mediaEnded(mediaId: string, state: "failed" | "gone", failure: string): void {
    this.db.run(
      "UPDATE media_file SET state = ?, failure = ? WHERE media_id = ? AND state = 'sending'",
      [state, failure, mediaId],
    );
  }

  private mediaByRecord(
    table: string,
    only?: string,
  ): Map<string, MediaItem[]> {
    const parent = MEDIA_PARENT[table];
    const byRecord = new Map<string, MediaItem[]>();
    if (!parent) return byRecord;
    const path = `$.${parent}`;
    const rows = new Map<string, Record<string, Json>>();
    for (const r of this.db.all<{ row: string }>(
      `SELECT row FROM server_record WHERE table_name = 'media'
         AND (? IS NULL OR json_extract(row, ?) = ?)`,
      [only ?? null, path, only ?? null],
    )) {
      const row = JSON.parse(r.row) as Record<string, Json>;
      rows.set(String(row.id), row);
    }
    const outbox = new Map<string, OutboxEntry[]>();
    for (const row of this.db.all<OutboxRow & { record_id: string }>(
      `${OUTBOX} WHERE outbox.table_name = 'media'
         AND (? IS NULL OR json_extract(change, ?) = ?)
         AND NOT EXISTS (SELECT 1 FROM outbox later
           WHERE later.table_name = 'media' AND later.record_id = outbox.record_id
             AND json_extract(later.change, '$.resends') = outbox.change_id)
       ORDER BY seq`,
      [only ?? null, `$.fields.${parent}`, only ?? null],
    )) {
      const entry = toEntry(row);
      const group = outbox.get(row.record_id);
      if (group) group.push(entry);
      else outbox.set(row.record_id, [entry]);
      const { change } = entry;
      if (change.op === "create" && !rows.has(change.record_id))
        rows.set(change.record_id, {
          ...change.fields,
          id: change.record_id,
          site_id: change.site_id,
          verified_at: null,
          purged_at: null,
          deleted_at: null,
          created_at: change.made_at,
        });
    }
    for (const [id, group] of outbox)
      outbox.set(id, withoutSettledRefusals(group));
    const files = new Map(
      this.db
        .all<MediaFileRow>(
          "SELECT * FROM media_file WHERE record_table = ? AND (? IS NULL OR record_id = ?)",
          [table, only ?? null, only ?? null],
        )
        .map((f) => [f.media_id, f]),
    );
    const sorted = [...rows.values()].sort((a, b) =>
      String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")),
    );
    for (const item of mediaItems(sorted, outbox, files)) {
      if (table === "work_order" && item.data.comment_id) continue;
      const record = String(item.data[parent]);
      const group = byRecord.get(record);
      if (group) group.push(item);
      else byRecord.set(record, [item]);
    }
    return byRecord;
  }

  /** Changes the server refused for this record, oldest first. They stay until a person resends or discards them (#76). */
  refusedChanges(table: string, id: string): RefusedChange[] {
    return this.entries(table, id)
      .map(refusalOf)
      .filter((refusal) => refusal !== null);
  }

  outbox(): OutboxEntry[] {
    return this.db.all<OutboxRow>(`${OUTBOX} ORDER BY seq`).map(toEntry);
  }

  /** Keep projecting a start's timer and downtime until the site finishes pulling all of that write. */
  onTheSpotStarts(): (Change & {
    on_the_spot: OnTheSpotStart;
    shared_downtime_id: string | null;
  })[] {
    return this.db
      .all<{ change: string; shared_downtime_id: string | null }>(
        `SELECT change, json_extract(receipt,'$.downtime_id') AS shared_downtime_id FROM outbox
       WHERE table_name = 'work_order' AND json_type(change, '$.on_the_spot') = 'object'
       AND (state <> 'sent' OR json_extract(receipt, '$.outcome') = 'applied')
       ORDER BY seq`,
      )
      .map((row) => ({
        ...(JSON.parse(row.change) as Change & { on_the_spot: OnTheSpotStart }),
        shared_downtime_id: row.shared_downtime_id,
      }));
  }

  /**
   * Stops this device recorded that Hum filed under one it already held: the
   * device's own ID for each, the stop to show and act on, and the work order
   * this person's own report named (#1734).
   */
  sharedStops(): Map<string, { stop: string; work_order_id: string | null }> {
    return new Map(
      this.db
        .all<{
          record_id: string;
          stop: string;
          work_order_id: string | null;
        }>(
          `SELECT record_id, json_extract(receipt, '$.downtime_id') AS stop,
             json_extract(change, '$.fields.work_order_id') AS work_order_id
           FROM outbox WHERE table_name = 'asset_downtime' AND state = 'sent'
             AND json_extract(change, '$.op') = 'create'
             AND json_extract(receipt, '$.downtime_id') IS NOT NULL`,
        )
        // One that is a stop of its own by now shows as itself (#1736).
        .filter(
          ({ record_id }) =>
            !this.serverRecord("asset_downtime", record_id) &&
            !this.namedAsItself(record_id),
        )
        .map(({ record_id, ...shared }) => [record_id, shared]),
    );
  }

  /**
   * Hum holds this report as a stop of its own. A restart can make it one
   * after Hum filed it with another; one that ended that other stop moved to it.
   */
  isOwnStop(report: string, before = Number.MAX_SAFE_INTEGER): boolean {
    return (
      this.serverRecord("asset_downtime", report) !== undefined ||
      this.namedAsItself(report) ||
      this.db.get(
        `SELECT 1 FROM outbox WHERE table_name = 'asset_downtime'
           AND record_id = ? AND seq < ? AND state = 'sent'
           AND json_extract(receipt, '$.outcome') = 'applied'
           AND json_extract(change, '$.fields.kind') = 'downtime_restart'`,
        [report, before],
      ) !== undefined
    );
  }

  /** Hum's receipt for an answer named this report as the stop that took it. */
  private namedAsItself(report: string): boolean {
    return (
      this.db.get(
        `SELECT 1 FROM outbox WHERE table_name = 'asset_downtime'
           AND record_id = ? AND state = 'sent'
           AND json_extract(receipt, '$.outcome') = 'applied'
           AND json_extract(receipt, '$.downtime_id') = record_id
           AND json_extract(change, '$.fields.kind') = 'downtime_classify'`,
        [report],
      ) !== undefined
    );
  }

  pendingCount(state?: Exclude<OutboxState, "sent">): number {
    return (
      this.db.get<{ n: number }>(
        state
          ? "SELECT count(*) AS n FROM outbox WHERE state = ?"
          : "SELECT count(*) AS n FROM outbox WHERE state <> 'sent'",
        state ? [state] : [],
      )?.n ?? 0
    );
  }

  queueSaved(): void {
    this.db.run(
      "UPDATE outbox SET state = 'queued' WHERE state = 'saved_on_device'",
    );
  }

  /**
   * The next batch: each record's oldest unsent change, in order. A command
   * waiting behind an earlier change on its record holds back everything
   * after it too, since later changes may rest on it (a child added under
   * an asset the command moved).
   */
  oldestQueuedPerRecord(limit: number): Change[] {
    const batch: Change[] = [];
    const pending = new Set<string>();
    for (const row of this.db.all<{
      change_id: string;
      table_name: string;
      record_id: string;
      change: string;
    }>(
      `SELECT change_id, table_name, record_id, change FROM outbox
       WHERE state <> 'sent' ORDER BY seq`,
    )) {
      const key = JSON.stringify([row.table_name, row.record_id]);
      const behind = pending.has(key);
      pending.add(key);
      if (this.sending.has(row.change_id)) continue;
      const change = JSON.parse(row.change) as Change;
      if (behind) {
        if (change.op === "command") break;
        continue;
      }
      batch.push(change);
      if (batch.length >= limit) break;
    }
    return batch;
  }

  /**
   * Starts a try for these changes: they stay out of the next batch and
   * can't be withdrawn until `markQueued`. Only rows in `shown` move to
   * Uploading; the rest keep their state, so a save stays Saved on device
   * until Hum answers (#263).
   */
  markUploading(
    changeIds: string[],
    shown: readonly ("saved_on_device" | "queued")[] = ["queued"],
  ): void {
    this.db.transaction(() => {
      for (const id of changeIds) {
        const state = this.db.get<{ state: "saved_on_device" | "queued" }>(
          "SELECT state FROM outbox WHERE change_id = ? AND state IN ('saved_on_device', 'queued')",
          [id],
        )?.state;
        if (!state) continue;
        this.sending.add(id);
        this.db.run(
          "UPDATE outbox SET state = ?, attempts = attempts + 1 WHERE change_id = ?",
          [shown.includes(state) ? "uploading" : state, id],
        );
      }
    });
  }

  /**
   * Ends a try: rows still Uploading go back to Queued. A try that found no
   * connection marks made offline every unsent change made since Hum last
   * answered (#396): the phone heard nothing from Hum between making it and
   * this try. A lost reply looks the same, so it errs toward offline. A store
   * whose build never heard Hum keeps the earlier rule: only this try's
   * first-try changes.
   */
  markQueued(
    changeIds: string[],
    reason: "retry" | "offline-on-first-attempt" = "retry",
  ): void {
    this.db.transaction(() => {
      const heard = this.db.get<{ value: string }>(
        "SELECT value FROM sync_meta WHERE key = 'answered_seq'",
      );
      const offline = reason === "offline-on-first-attempt";
      if (offline && heard)
        this.db.run(
          `UPDATE outbox SET change = json_set(change, '$.made_offline', json('true'))
           WHERE state <> 'sent' AND seq > CAST(? AS INTEGER)
             AND json_type(change, '$.made_offline') = 'false'`,
          [heard.value],
        );
      for (const id of changeIds) {
        this.sending.delete(id);
        this.db.run(
          `UPDATE outbox SET
             state = CASE state WHEN 'uploading' THEN 'queued' ELSE state END,
             change = CASE
               WHEN ? AND attempts = 1
                 AND json_type(change, '$.made_offline') = 'false'
               THEN json_set(change, '$.made_offline', json('true'))
               ELSE change
             END
           WHERE change_id = ? AND state <> 'sent'`,
          [offline && !heard ? 1 : 0, id],
        );
      }
    });
  }

  /**
   * Hum replied (receipts, a pull, a file part, or any HTTP status): keeps
   * the last outbox seq issued, for `markQueued`. AUTOINCREMENT never reuses
   * a seq, and no clock is read.
   */
  heardFromHum(): void {
    this.db.run(
      `INSERT OR REPLACE INTO sync_meta (key, value)
       SELECT 'answered_seq', CAST(COALESCE(
         (SELECT seq FROM sqlite_sequence WHERE name = 'outbox'), 0) AS TEXT)`,
    );
  }

  /** Releases in-memory claims after the sync lane cancels its requests. */
  releaseInterruptedUploads(): void {
    this.sending.clear();
  }

  /**
   * Changes Hum hasn't answered, oldest first, leaving out any in a try:
   * what a guest's phone hands to the review queue once their access ended
   * (#177, `keepForReview`).
   */
  unansweredChanges(limit: number): Change[] {
    return this.db
      .all<{ change_id: string; change: string }>(
        "SELECT change_id, change FROM outbox WHERE state <> 'sent' ORDER BY seq",
      )
      .filter((row) => !this.sending.has(row.change_id))
      .slice(0, limit)
      .map((row) => JSON.parse(row.change) as Change);
  }

  applyReceipts(receipts: Receipt[]): void {
    this.db.transaction(() => {
      this.heardFromHum();
      for (const receipt of receipts) {
        const row = this.db.get<OutboxRow>(
          `${OUTBOX} WHERE change_id = ? AND state <> 'sent'`,
          [receipt.change_id],
        );
        if (!row) continue;
        const entry = toEntry(row);
        this.db.run(
          "UPDATE outbox SET state = 'sent', receipt = ? WHERE seq = ?",
          [JSON.stringify(receipt), entry.seq],
        );
        this.moveToSharedStop(entry, receipt);
        if (entry.change.table === "part_bin_count") {
          const params = [entry.change.site_id, entry.change.record_id];
          if (receipt.outcome === "applied" || receipt.outcome === "late") {
            this.db.run(
              `UPDATE assigned_bin_count_copy
               SET projection = json_set(projection, '$.state', ?)
               WHERE site_id = ? AND json_extract(projection, '$.id') = ?`,
              [
                receipt.outcome === "applied" ? "recorded" : "review",
                ...params,
              ],
            );
          } else if (receipt.outcome === "refused") {
            this.db.run(
              `DELETE FROM assigned_bin_count_copy
               WHERE site_id = ? AND json_extract(projection, '$.id') = ?`,
              params,
            );
          }
        }
        this.rebaseLaterEdits(entry, receipt);
        this.keepAcceptedReportCopy(entry.change, receipt);
        this.dropSettledRefusal(entry.change, receipt);
        this.rememberRefusedFollowUp(entry.change, receipt);
        this.rememberTaken(entry.change, receipt);
      }
      this.forgetSettledRecoveries();
    });
  }

  /** A new server copy invalidates even company-wide rows and higher versions.
   * Keep the queue and files, including their original ids and access stamps. */
  beginSession(identity: string): void {
    let reset = false;
    this.db.transaction(() => {
      const prior = this.db.get<{ value: string }>(
        "SELECT value FROM sync_meta WHERE key = 'identity'",
      );
      if (prior?.value === identity) return;
      this.db.run(
        "INSERT OR REPLACE INTO sync_meta (key,value) VALUES ('identity',?)",
        [identity],
      );
      if (!prior) {
        // Upgrade from a phone without an identity. A still-valid cursor
        // proves continuity without turning ordinary edits into conflicts.
        if (this.db.get("SELECT 1 FROM sync_cursor LIMIT 1")) {
          this.db.run(
            "INSERT OR IGNORE INTO sync_meta (key,value) VALUES ('restore_pending','check')",
          );
          return;
        }
        if (
          !this.db.get(
            "SELECT 1 FROM server_record UNION ALL SELECT 1 FROM outbox LIMIT 1",
          )
        )
          return;
      }
      this.resetForRestore();
      reset = true;
    });
    if (reset) this.forgetReceived();
  }

  private resetForRestore(): void {
    this.db.exec(`DELETE FROM sync_cursor;
        DELETE FROM sync_meta WHERE key LIKE 'move:%' OR key LIKE 'install:%' OR key LIKE 'pm-page:%';
        DELETE FROM redownload_record;
        DELETE FROM sync_redownload;
        DELETE FROM server_record;
        DELETE FROM stock_count_copy;
        DELETE FROM assigned_bin_count_copy;
        UPDATE outbox SET state = 'queued', receipt = NULL
          WHERE table_name = 'media' AND state = 'sent'
            AND json_extract(change, '$.op') = 'create'
            AND json_extract(receipt, '$.outcome') IN ('applied','merged','late')
            AND record_id IN (SELECT media_id FROM media_file WHERE state = 'sending');
        DELETE FROM sync_meta WHERE key = 'close_out_drafting';
        UPDATE sync_meta SET value = json_remove(value, '$[2]') WHERE key LIKE '${REFUSED_RECORD}%';
        UPDATE sync_meta SET value = json_remove(value, '$.taken') WHERE key LIKE '${RECOVERY}%';
        DELETE FROM outbox WHERE state = 'sent' AND json_extract(receipt, '$.outcome') <> 'refused';
        UPDATE outbox SET change = json_set(change, '$.before_restore', json('true'));
        UPDATE media_file SET acked = 0 WHERE state = 'sending';
        DELETE FROM media_file WHERE state = 'verified' AND path = '';
        INSERT OR REPLACE INTO sync_meta (key,value) VALUES ('restore_pending','download');`);
  }

  restorePending(): boolean {
    return !!this.db.get(
      "SELECT 1 FROM sync_meta WHERE key = 'restore_pending'",
    );
  }

  cursors(): Record<string, string> {
    return Object.fromEntries(
      this.db
        .all<{ site_id: string; value: string }>(
          "SELECT site_id, value FROM sync_cursor",
        )
        .map((r) => [r.site_id, r.value]),
    );
  }

  /**
   * Downloads `site` again from the start, after the server refused its
   * cursor. The old copy stays shown until the whole new copy is in. Then the
   * new copy replaces it and what accepted changes showed on it (Restore rule
   * 8). Refused and unsent changes stay as they are.
   */
  startRedownload(siteId: string): void {
    let reset = false;
    this.db.transaction(() => {
      if (
        this.db.get(
          "SELECT 1 FROM sync_meta WHERE key = 'restore_pending' AND value = 'check'",
        )
      ) {
        this.resetForRestore();
        reset = true;
        return;
      }
      this.db.run(
        `UPDATE sync_meta SET value = json_remove(value, '$[2]')
         WHERE key LIKE '${REFUSED_RECORD}%' AND substr(key, 1, ?) = ?`,
        [`${REFUSED_RECORD}${siteId}:`.length, `${REFUSED_RECORD}${siteId}:`],
      );
      this.db.run("DELETE FROM sync_meta WHERE key=?", [`pm-page:${siteId}`]);
      this.db.run("DELETE FROM sync_cursor WHERE site_id = ?", [siteId]);
      this.db.run("DELETE FROM redownload_record WHERE site_id = ?", [siteId]);
      this.db.run(
        "INSERT OR IGNORE INTO sync_redownload (site_id) VALUES (?)",
        [siteId],
      );
    });
    this.forgetReceived(reset ? undefined : siteId);
  }

  /** Remember only PM rows requested after this operation. Evidence travels
   * with the site cursor, including across a restart between pages. */
  private pmPageEvidence(
    page: PullResponse["pages"][number],
    response: PullResponse,
    pending: readonly { site_id: string; id: string; token: string }[],
  ) {
    const site = page.site_id;
    const key = `pm-page:${site}`;
    const { install_id, access } = response;
    const previous = this.db.get<{ value: string }>(
      "SELECT value FROM sync_meta WHERE key=?",
      [key],
    );
    const seen:
      | { install_id: string; access?: number; tokens: string[] }
      | undefined = previous && JSON.parse(previous.value);
    const tokens = new Set(
      seen && seen.install_id === install_id && seen.access === access
        ? seen.tokens
        : [],
    );
    for (const p of pending) {
      if (
        p.site_id !== site ||
        !response.install_id ||
        this.siteOrigin(site) !== response.install_id
      )
        continue;
      const pm = page.rows.find(
        (item) => item.table === "pm" && item.row.id === p.id,
      )?.row;
      if (
        pm?.site_id === site &&
        this.acceptsPmRead(site, p.id, p.token, pm.version, "pull")
      )
        tokens.add(p.token);
    }
    if (page.more && tokens.size)
      this.db.run("INSERT OR REPLACE INTO sync_meta (key,value) VALUES (?,?)", [
        key,
        JSON.stringify({ install_id, access, tokens: [...tokens] }),
      ]);
    else if (previous) this.db.run("DELETE FROM sync_meta WHERE key=?", [key]);
    if (!page.more)
      for (const p of pending)
        if (p.site_id === site && tokens.has(p.token))
          this.db.run("DELETE FROM pm_status_pending WHERE token=?", [p.token]);
  }

  applyPull(
    response: PullResponse,
    pending: readonly { site_id: string; id: string; token: string }[] = [],
    refused: ReadonlyMap<string, number> = new Map(),
  ): void {
    /** Refused before this pull was asked for, and brought by it. */
    const received = new Set<string>();
    /** Refusals that end here: applied in memory once all of this is saved. */
    const ended = new Set<string>();
    const complete = new Set(
      response.pages.filter((page) => !page.more).map((page) => page.site_id),
    );
    this.db.transaction(() => {
      this.heardFromHum();
      if (response.access !== undefined)
        this.db.run(
          "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('access', ?)",
          [String(response.access)],
        );
      if (response.close_out_drafting !== undefined)
        this.db.run(
          "INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('close_out_drafting', ?)",
          [JSON.stringify(response.close_out_drafting)],
        );
      this.dropSitesNoLongerMember(response.sites);
      const redownloading = new Set(
        this.db
          .all<{ site_id: string }>("SELECT site_id FROM sync_redownload")
          .map((r) => r.site_id),
      );
      for (const page of response.pages) {
        if (pending.length) this.pmPageEvidence(page, response, pending);
        const into = redownloading.has(page.site_id)
          ? "redownload_record"
          : "server_record";
        for (const { table, row } of page.rows) {
          if (table === "sync_refusal_ack") {
            this.db.run(
              `DELETE FROM outbox WHERE change_id = ? AND state = 'sent'
               AND json_extract(receipt, '$.outcome') = 'refused'
               AND json_extract(change, '$.site_id') = ?`,
              [row.id, page.site_id],
            );
            continue;
          }
          const mark = refusedKey(page.site_id, table, row.id);
          if (
            refused.has(mark) &&
            refused.get(mark) === this.refusedRecords.get(mark)?.order &&
            row.deleted_at == null
          ) {
            // Kept with the cursor: a resumed download doesn't send it again.
            received.add(mark);
            this.saveRefused(page.site_id, table, row.id, true);
          }
          const companyWide = isCompanyWide(table, row);
          const target = companyWide ? "server_record" : into;
          if (
            table === "comment_version" &&
            row.comment_current === true &&
            typeof row.comment_id === "string" &&
            typeof row.number === "number"
          ) {
            // The server sent only the current version. Forget any earlier
            // body this device pulled while it was still current.
            const where = `table_name = 'comment_version' AND site_id = ?
              AND json_extract(row, '$.comment_id') = ?`;
            const params = [page.site_id, row.comment_id, row.number];
            if (
              this.db.get(
                `SELECT 1 FROM ${target} WHERE ${where}
              AND json_extract(row, '$.number') > ?`,
                params,
              )
            )
              continue;
            this.db.run(
              `DELETE FROM ${target} WHERE ${where}
              AND json_extract(row, '$.number') < ?`,
              params,
            );
          }
          this.db.run(
            `INSERT INTO ${target} (table_name, id, site_id, version, row)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (table_name, id) DO UPDATE
               SET site_id = excluded.site_id, version = excluded.version, row = excluded.row
               WHERE excluded.version > ${target}.version`,
            [
              table,
              row.id,
              companyWide ? COMPANY_WIDE : page.site_id,
              row.version,
              JSON.stringify(row),
            ],
          );
        }
        this.db.run(
          "INSERT OR REPLACE INTO sync_cursor (site_id, value) VALUES (?, ?)",
          [page.site_id, page.cursor],
        );
        // A partial redownload still shows the old copy, including its origin.
        if (into === "server_record" || !page.more) {
          this.db.run(
            "INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)",
            [`move:${page.site_id}`, response.install_id ?? page.cursor],
          );
          // Keep this separate from the legacy move cursor. Only an actual
          // install ID can identify the copy displayed at enqueue time.
          this.db.run(
            "INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)",
            [`install:${page.site_id}`, response.install_id ?? ""],
          );
        }
        if (into === "redownload_record" && !page.more)
          this.finishRedownload(page.site_id);
        // Until its last page, a screen reads the old copy or part of the new.
        if (!page.more)
          for (const mark of this.refusalsEndedBy(page.site_id, received)) {
            ended.add(mark);
            this.db.run("DELETE FROM sync_meta WHERE key = ?", [mark]);
          }
      }
      this.db.run(
        `DELETE FROM assigned_bin_count_copy AS c
         WHERE NOT EXISTS (
           SELECT 1 FROM server_record r
           WHERE r.table_name = 'work_order' AND r.id = c.work_order_id
             AND r.site_id = c.site_id
             AND json_extract(r.row, '$.deleted_at') IS NULL
             AND json_extract(r.row, '$.status') NOT IN ('closed', 'cancelled')
             AND EXISTS (
               SELECT 1 FROM json_each(r.row, '$.assignee_ids')
               WHERE value = c.person_id
             )
         )`,
      );
      if (this.restorePending() && !response.pages.some((page) => page.more))
        this.db.run("DELETE FROM sync_meta WHERE key = 'restore_pending'");
      this.reconcilePulledRequestCopies();
      this.db.run(
        `UPDATE request_copy SET refusal = 'no_access' WHERE awaiting_receipt = 1
         AND refusal IS NULL AND site_id NOT IN (SELECT value FROM json_each(?))`,
        [JSON.stringify(response.sites)],
      );
      // A fresh download can bring the PM's row on a later page.
      this.db.run(
        `DELETE FROM pm_status_pending AS s WHERE NOT EXISTS (
          SELECT 1 FROM sync_meta WHERE key = 'move:' || s.site_id AND value = s.install_id
        ) OR (
          NOT EXISTS (SELECT 1 FROM sync_meta WHERE key = 'restore_pending') AND NOT EXISTS (
            SELECT 1 FROM server_record r WHERE r.table_name = 'pm' AND r.site_id = s.site_id AND r.id = s.id
          )
        )`,
      );
      // A completed restore changes the visible site's origin. Partial
      // redownloads still show the original copy and its status.
      this.db.run(
        `DELETE FROM pm_status AS s WHERE NOT EXISTS (
          SELECT 1 FROM sync_meta WHERE key = 'move:' || s.site_id AND value = s.install_id
        ) OR NOT EXISTS (
          SELECT 1 FROM server_record r WHERE r.table_name = 'pm' AND r.site_id = s.site_id
            AND r.id = s.id AND r.version < s.version
        )`,
      );
      this.dropChangesThePulledCopyShows(complete);
      this.forgetRefusedRecordsNotHere(response.sites, complete);
    });
    for (const key of received) {
      const mark = this.refusedRecords.get(key);
      if (mark) this.refusedRecords.set(key, { ...mark, received: true });
    }
    for (const key of ended) this.refusedRecords.delete(key);
  }

  private finishRedownload(siteId: string): void {
    this.db.run("DELETE FROM server_record WHERE site_id = ?", [siteId]);
    this.db.run(
      `INSERT OR REPLACE INTO server_record (table_name, id, site_id, version, row)
       SELECT table_name, id, site_id, version, row FROM redownload_record
       WHERE site_id = ?`,
      [siteId],
    );
    this.db.run("DELETE FROM redownload_record WHERE site_id = ?", [siteId]);
    this.db.run("DELETE FROM sync_redownload WHERE site_id = ?", [siteId]);
    this.letTheNewCopyStandForAcceptedChanges(siteId);
  }

  private letTheNewCopyStandForAcceptedChanges(siteId: string): void {
    this.db.run(
      `UPDATE outbox
       SET receipt = json_set(receipt, '$.record_version', 0, '$.conflicts', json('[]'))
       WHERE state = 'sent' AND json_extract(change, '$.site_id') = ?
         AND json_extract(receipt, '$.outcome') <> 'refused'`,
      [siteId],
    );
  }

  /**
   * A restart or an answer sent under a report Hum filed with another stop
   * belongs to that stop from here on: its pulled copy is what shows it. A
   * refused one stays under the ID Hum refused, which a resend or discard names.
   */
  private moveToSharedStop({ seq, change }: OutboxEntry, receipt: Receipt) {
    const { kind } = change.fields;
    if (
      receipt.outcome !== "applied" ||
      change.table !== "asset_downtime" ||
      (kind !== "downtime_restart" && kind !== "downtime_classify")
    )
      return;
    const stop =
      receipt.downtime_id ??
      (kind === "downtime_classify"
        ? this.stopReported(change.record_id, seq)
        : undefined);
    if (stop)
      this.db.run(
        "UPDATE outbox SET record_id = ?, change = json_set(change, '$.record_id', ?) WHERE seq = ?",
        [stop, stop, seq],
      );
  }

  /** The stop Hum filed this report with, for an answer whose receipt doesn't name it. */
  private stopReported(id: string, before: number): string | undefined {
    if (this.isOwnStop(id, before)) return undefined;
    return this.db.get<{ stop: string }>(
      `SELECT json_extract(receipt, '$.downtime_id') AS stop FROM outbox
       WHERE record_id = ? AND table_name IN ('asset_downtime', 'work_order')
         AND state = 'sent' AND json_extract(change, '$.op') = 'create'
         AND json_extract(receipt, '$.downtime_id') IS NOT NULL`,
      [id],
    )?.stop;
  }

  private dropChangesThePulledCopyShows(
    completeSites: ReadonlySet<string>,
  ): void {
    const recordsWithAShownChange = new Set<string>();
    for (const entry of this.outbox()) {
      const key = JSON.stringify([entry.change.table, entry.change.record_id]);
      if (shownAsEntered(entry)) recordsWithAShownChange.add(key);
      else if (
        (!entry.change.on_the_spot ||
          completeSites.has(entry.change.site_id)) &&
        !recordsWithAShownChange.has(key) &&
        this.serverCopyHolds(entry)
      ) {
        const { change, receipt } = entry;
        // A pulled on-the-spot order can leave the queue before its answer.
        // Keep only the stop reference on that answer until it too leaves.
        if (
          change.table === "work_order" &&
          change.on_the_spot?.machine_stopped &&
          receipt?.outcome === "applied" &&
          receipt.downtime_id
        )
          this.db.run(
            `UPDATE outbox SET reported_stop = ?
             WHERE table_name = 'asset_downtime' AND record_id = ? AND seq > ?
               AND json_extract(change, '$.site_id') = ?
               AND json_extract(change, '$.fields.kind') = 'downtime_classify'
               AND (state <> 'sent' OR json_extract(receipt, '$.outcome') = 'refused')`,
            [receipt.downtime_id, change.record_id, entry.seq, change.site_id],
          );
        this.db.run("DELETE FROM outbox WHERE seq = ?", [entry.seq]);
      }
    }
  }

  private serverCopyHolds(entry: OutboxEntry): boolean {
    const { change, receipt } = entry;
    if (
      change.table === "comment_version" &&
      receipt?.outcome === "applied" &&
      typeof receipt.field_versions.number === "number" &&
      typeof change.fields.comment_id === "string" &&
      this.db.get(
        `SELECT 1 FROM server_record WHERE table_name = 'comment_version'
          AND site_id = ? AND json_extract(row, '$.comment_id') = ?
          AND json_extract(row, '$.comment_current') = 1
          AND json_extract(row, '$.number') >= ?`,
        [
          change.site_id,
          change.fields.comment_id,
          receipt.field_versions.number,
        ],
      )
    )
      return true;
    // Until the bytes verify a restore may still need the original create.
    if (
      change.table === "media" &&
      change.op === "create" &&
      this.db.get(
        "SELECT 1 FROM media_file WHERE media_id = ? AND state = 'sending'",
        [change.record_id],
      )
    )
      return false;
    if (change.table === "media" && receipt?.outcome === "late") {
      const review = this.serverRecord("sync_conflict", receipt.review_id);
      const resolution = review?.row.resolution;
      return (
        Boolean(
          resolution && resolution !== "accepted" && !review?.row.undo_until,
        ) || this.serverRecord("media", change.record_id) !== undefined
      );
    }
    // A stop filed under another is held once that one is here. This person's
    // report of it stays while the stop runs: it is what lets them end it. One
    // that became a stop of its own shows as Hum holds it (#1736).
    const shared =
      (change.table === "asset_downtime" &&
        receipt?.outcome === "applied" &&
        receipt.downtime_id) ||
      null;
    const held = shared ?? change.record_id;
    if (
      shared &&
      change.op === "create" &&
      !this.serverRecord(change.table, change.record_id) &&
      (this.serverRecord(change.table, shared)?.row.restarted_at == null ||
        // What names the machine of an answer that waits or was refused.
        this.entries(change.table, change.record_id).some(
          (e) =>
            shownAsEntered(e) && e.change.fields.kind === "downtime_classify",
        ))
    )
      return false;
    return (
      receipt !== null &&
      receipt.outcome !== "refused" &&
      receipt.record_version <=
        (this.serverRecord(change.table, held)?.version ?? 0) &&
      !this.hasConflictNotYetPulled([entry]) &&
      !hasReviewNotYetPulled(
        [entry],
        (id) => this.serverRecord("sync_conflict", id) !== undefined,
      )
    );
  }

  /** A sent resend, or an accepted discard, ends the refused change it names. */
  private dropSettledRefusal(change: Change, receipt: Receipt): void {
    const target =
      change.op === "discard"
        ? receipt.outcome === "refused"
          ? undefined
          : change.fields.change_id
        : change.resends;
    if (typeof target === "string")
      this.db.run("DELETE FROM outbox WHERE change_id = ?", [target]);
  }

  /**
   * An accepted offline report keeps its unsent photos as a report copy, as an
   * online report does, so they stay listed with Discard if the sender loses
   * the site before they upload. The copy goes once they verify.
   */
  private keepAcceptedReportCopy(change: Change, receipt: Receipt): void {
    const { label_token, description } = change.fields;
    if (
      change.table !== "request" ||
      change.op !== "create" ||
      !change.made_offline ||
      (receipt.outcome !== "applied" && receipt.outcome !== "merged") ||
      typeof label_token !== "string" ||
      typeof description !== "string"
    )
      return;
    this.db.run(
      `INSERT OR IGNORE INTO request_copy
         (id, site_id, label_token, description, made_at, awaiting_receipt, photo_ids)
       SELECT ?, ?, ?, ?, ?, 0, json_group_array(media_id) FROM media_file
       WHERE record_table = 'request' AND record_id = ? AND site_id = ?
         AND path <> '' AND state <> 'verified' AND failure IS NOT 'request_discarded'
       HAVING count(*) > 0`,
      [
        change.record_id,
        change.site_id,
        label_token,
        description,
        change.made_at,
        change.record_id,
        change.site_id,
      ],
    );
  }

  private rebaseLaterEdits(entry: OutboxEntry, receipt: Receipt): void {
    if (receipt.outcome !== "applied" && receipt.outcome !== "merged") return;
    const written = Object.keys(writtenFields(entry.change, receipt));
    const later = this.entries(
      entry.change.table,
      entry.change.record_id,
    ).filter((e) => e.seq > entry.seq && e.state !== "sent");
    for (const next of later) {
      if (next.change.op !== "update") continue;
      for (const f of written)
        if (f in next.change.fields)
          next.change.base[f] = receipt.field_versions[f] ?? 0;
      this.db.run("UPDATE outbox SET change = ? WHERE seq = ?", [
        JSON.stringify(next.change),
        next.seq,
      ]);
    }
  }

  private dropSitesNoLongerMember(sites: string[]): void {
    const member = new Set(sites);
    const held = this.db.all<{ site_id: string }>(
      `SELECT site_id FROM sync_cursor UNION SELECT site_id FROM server_record
       UNION SELECT site_id FROM sync_redownload
       UNION SELECT site_id FROM assigned_bin_count_copy
       UNION SELECT site_id FROM stock_count_copy`,
    );
    for (const { site_id } of held) {
      if (member.has(site_id) || site_id === COMPANY_WIDE) continue;
      // Keep Hum's last verification before the site's pulled records go away.
      this.db.run(
        `UPDATE media_file AS f SET state = 'verified', acked = part_count, failure = NULL
         WHERE f.site_id = ? AND f.record_table = 'request' AND f.state <> 'verified'
         AND f.failure IS NOT 'request_discarded' AND EXISTS (
           SELECT 1 FROM server_record r WHERE r.table_name = 'media' AND r.id = f.media_id
           AND r.site_id = f.site_id AND json_extract(r.row, '$.request_id') = f.record_id
           AND json_extract(r.row, '$.digest') = f.digest
           AND json_extract(r.row, '$.byte_size') = f.byte_size
           AND json_extract(r.row, '$.part_size') = f.part_size
           AND json_extract(r.row, '$.verified_at') IS NOT NULL
         )`,
        [site_id],
      );
      this.db.run("DELETE FROM assigned_bin_count_copy WHERE site_id = ?", [
        site_id,
      ]);
      this.saveStockCountCopy(site_id, null);
      this.db.run("DELETE FROM server_record WHERE site_id = ?", [site_id]);
      this.db.run("DELETE FROM sync_meta WHERE key IN (?, ?, ?)", [
        `move:${site_id}`,
        `install:${site_id}`,
        `pm-page:${site_id}`,
      ]);
      this.db.run("DELETE FROM sync_cursor WHERE site_id = ?", [site_id]);
      this.db.run("DELETE FROM redownload_record WHERE site_id = ?", [site_id]);
      this.db.run("DELETE FROM sync_redownload WHERE site_id = ?", [site_id]);
    }
    // A refused offline report and its photos stay on this phone until the
    // sender discards them, even after they lose the site (#287). So does a
    // refused stop or restart (#1734): nobody else has it. So does what was
    // recorded on a refused follow-up (#1701).
    this.db.run(
      `DELETE FROM outbox AS detached
       WHERE state = 'sent' AND json_extract(change, '$.site_id')
         NOT IN (SELECT value FROM json_each(?))
       AND change_id NOT IN (SELECT value FROM json_each(?))
       AND NOT (table_name = 'asset_downtime'
         AND json_extract(receipt, '$.outcome') = 'refused')
       AND NOT EXISTS (
         SELECT 1 FROM outbox AS report
         WHERE report.table_name = 'request'
           AND json_extract(report.change, '$.op') = 'create'
           AND json_extract(report.change, '$.made_offline') = 1
           AND json_extract(report.receipt, '$.outcome') = 'refused'
           AND (
             detached.seq = report.seq
             OR (detached.table_name = 'media'
               AND json_extract(detached.receipt, '$.outcome') = 'refused'
               AND json_extract(detached.change, '$.fields.request_id') = report.record_id
               AND json_extract(detached.change, '$.site_id') = json_extract(report.change, '$.site_id'))
           )
       )`,
      [JSON.stringify(sites), JSON.stringify(this.heldForRecovery())],
    );
  }

  private enqueue(
    op: Op,
    table: string,
    recordId: string,
    siteId: string,
    fields: Record<string, Json>,
    base: Record<string, number>,
    {
      before_restore,
      queued_install,
      resends,
      nameplate,
      on_the_spot,
      reason,
      linkedWorkOrderId,
      made_at = new Date().toISOString(),
      made_offline = this.isOffline?.(),
    }: Pick<
      Change,
      | "before_restore"
      | "queued_install"
      | "resends"
      | "nameplate"
      | "on_the_spot"
      | "reason"
      | "made_offline"
    > & {
      linkedWorkOrderId?: string | undefined;
      made_at?: string;
    } = {},
  ): string {
    if (
      (op === "create" || op === "update") &&
      this.holdsComment({ table, site_id: siteId, fields })
    )
      throw new Error("the record this comment is on isn't available");
    const install = this.db.get<{ value: string }>(
      "SELECT value FROM sync_meta WHERE key = ?",
      [`install:${siteId}`],
    )?.value;
    const origin =
      op === "command" &&
      ((table === "asset" && fields.kind === "move") ||
        (table === "work_order" && fields.kind === "start"))
        ? this.siteOrigin(siteId)
        : undefined;
    const change: Change = {
      // Corrections can carry untouched fields with their original bases.
      queued_install:
        queued_install === undefined ? install || null : queued_install,
      ...(origin && { move_origin: origin }),
      change_id: this.newId(),
      table,
      record_id: recordId,
      site_id: siteId,
      op,
      fields,
      base,
      made_at,
      ...(made_offline === undefined ? {} : { made_offline }),
      ...(before_restore ? { before_restore } : {}),
      ...(resends ? { resends } : {}),
      ...(nameplate ? { nameplate } : {}),
      ...(on_the_spot ? { on_the_spot } : {}),
      ...(reason === undefined ? {} : { reason }),
      ...this.access(),
      ...this.seenStatus(op, table, recordId, fields, linkedWorkOrderId),
    };
    this.db.run(
      `INSERT INTO outbox (change_id, table_name, record_id, change, state)
       VALUES (?, ?, ?, ?, 'saved_on_device')`,
      [change.change_id, table, recordId, JSON.stringify(change)],
    );
    return change.change_id;
  }

  /**
   * Whether the site is being downloaded again and its whole new copy isn't
   * in yet: what shows is still the old copy, which Hum may have changed or
   * taken away since.
   */
  redownloading(siteId: string): boolean {
    return !!this.db.get("SELECT 1 FROM sync_redownload WHERE site_id = ?", [
      siteId,
    ]);
  }

  /**
   * Whether the site drafted close-outs at the last pull (#165), or null
   * before a pull from a Hum that says so: the phone can't tell, so Hum
   * decides.
   */
  closeOutDrafting(siteId: string): boolean | null {
    const row = this.db.get<{ value: string }>(
      "SELECT value FROM sync_meta WHERE key = 'close_out_drafting'",
    );
    if (!row) return null;
    const sites: unknown = JSON.parse(row.value);
    return Array.isArray(sites) && sites.includes(siteId);
  }

  /**
   * For an entry on a work order (its field edits and close-out, and time,
   * checklist entries and files made for it), the field version of the
   * work order's status this device holds (#177). Hum compares it with its
   * own to tell whether someone else's Complete reached this device first.
   */
  private seenStatus(
    op: Op,
    table: string,
    recordId: string,
    fields: Record<string, Json>,
    linkedWorkOrderId?: string,
  ): { seen_status?: number } {
    const original =
      table === "part_movement" && typeof fields.issue_id === "string"
        ? this.record("part_movement", fields.issue_id)?.data
        : undefined;
    const repairCycle =
      table === "serial_spare_action" && typeof fields.cycle_id === "string"
        ? this.record("serial_spare_repair_cycle", fields.cycle_id)?.data
        : undefined;
    const movedFor =
      table === "serial_spare_repair_cycle"
        ? fields.repair_work_order_id
        : table === "serial_spare_action"
          ? (repairCycle?.repair_work_order_id ?? linkedWorkOrderId)
          : (original?.work_order_id ?? fields.work_order_id);
    const order =
      table === "work_order" || table === "work_order_closeout"
        ? op === "create" && table === "work_order"
          ? null
          : recordId
        : typeof movedFor === "string"
          ? movedFor
          : null;
    if (order === null) return {};
    const row = this.db.get<{ row: string }>(
      "SELECT row FROM server_record WHERE table_name = 'work_order' AND id = ?",
      [order],
    );
    if (!row) return {};
    const versions = (JSON.parse(row.row) as ServerRow).field_versions ?? {};
    if (
      versions.status === undefined &&
      (table === "serial_spare_action" || table === "serial_spare_repair_cycle")
    )
      return {};
    return { seen_status: versions.status ?? 1 };
  }

  /** The last pulled generation, available synchronously when a draft is made. */
  access(): { access?: number } {
    const row = this.db.get<{ value: string }>(
      "SELECT value FROM sync_meta WHERE key = 'access'",
    );
    return row ? { access: Number(row.value) } : {};
  }

  private hasOpenConflict(
    table: string,
    id: string,
    entries: OutboxEntry[],
  ): boolean {
    const decided = this.decidedConflicts();
    const open = this.db
      .all<{ id: string }>(
        `SELECT id FROM server_record
         WHERE table_name = 'sync_conflict'
           AND json_extract(row, '$.table_name') = ?
           AND json_extract(row, '$.record_id') = ?
           AND json_extract(row, '$.status') = 'open'
           AND ${CLASH_ROW}`,
        [table, id],
      )
      .some((c) => !decided.has(c.id));
    return open || this.hasConflictNotYetPulled(entries);
  }

  private hasConflictNotYetPulled(entries: OutboxEntry[]): boolean {
    return hasConflictNotYetPulled(
      entries,
      (id) => this.serverRecord("sync_conflict", id) !== undefined,
    );
  }

  private entries(table: string, id: string): OutboxEntry[] {
    return withoutSettledRefusals(
      this.db
        .all<OutboxRow>(
          `${OUTBOX} WHERE outbox.table_name = ? AND record_id = ? ORDER BY seq`,
          [table, id],
        )
        .map(toEntry),
    );
  }

  /**
   * Conflicts the person chose on that Hum hasn't settled yet: a choice
   * waiting to send, or sent and not yet pulled back. They show as chosen,
   * not as Needs review (DESIGN.md "After a choice").
   */
  private decidedConflicts(): Set<string> {
    const decided = new Set<string>();
    for (const change of this.commandsShown("sync_conflict"))
      if (change.fields.kind === "settle") decided.add(change.record_id);
      else decided.delete(change.record_id);
    return decided;
  }

  private refusedEntry(changeId: string): OutboxEntry {
    const row = this.db.get<OutboxRow>(
      `${OUTBOX} WHERE change_id = ? AND state = 'sent'`,
      [changeId],
    );
    const entry = row && toEntry(row);
    if (entry?.receipt?.outcome !== "refused")
      throw new Error(`${changeId} is not a refused change on this device`);
    return entry;
  }

  private serverRecord(table: string, id: string): ServerRecord | undefined {
    const row = this.db.get<ServerRecordRow>(
      "SELECT site_id, version, row FROM server_record WHERE table_name = ? AND id = ?",
      [table, id],
    );
    return row && { ...row, row: JSON.parse(row.row) as ServerRow };
  }

  /** A v4 uuid from SQLite's randomblob, which reads the OS random source on every platform. */
  private newId(): string {
    const hex =
      this.db.get<{ h: string }>("SELECT lower(hex(randomblob(16))) AS h")?.h ??
      "";
    const variant = ((Number.parseInt(hex.charAt(16), 16) & 0x3) | 0x8)
      .toString(16)
      .toLowerCase();
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  }
}
