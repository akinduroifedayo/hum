import type {
  Change,
  Json,
  Op,
  PullResponse,
  Receipt,
  ServerRow,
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
CREATE TABLE IF NOT EXISTS outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  change_id TEXT NOT NULL UNIQUE,
  table_name TEXT NOT NULL,
  record_id TEXT NOT NULL,
  change TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('saved_on_device', 'queued', 'uploading', 'sent')),
  receipt TEXT,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS outbox_record ON outbox (table_name, record_id, seq);
CREATE INDEX IF NOT EXISTS outbox_state ON outbox (state, seq);
CREATE TABLE IF NOT EXISTS sync_cursor (
  site_id TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

const PENDING_STATES_MOST_BEHIND_FIRST: readonly (OutboxState & SyncState)[] = [
  "saved_on_device",
  "queued",
  "uploading",
];

type OutboxRow = {
  seq: number;
  change: string;
  state: OutboxState;
  receipt: string | null;
  attempts: number;
};
type ServerRecordRow = { site_id: string; version: number; row: string };
type ServerRecord = { site_id: string; version: number; row: ServerRow };

function requeueInterruptedUploads(db: SqlDriver): void {
  db.run("UPDATE outbox SET state = 'queued' WHERE state = 'uploading'");
}

function toEntry(row: OutboxRow): OutboxEntry {
  return {
    seq: row.seq,
    change: JSON.parse(row.change) as Change,
    state: row.state,
    receipt: row.receipt === null ? null : (JSON.parse(row.receipt) as Receipt),
    attempts: row.attempts,
  };
}

function writtenFields(change: Change, receipt: Receipt): Record<string, Json> {
  if (receipt.outcome !== "applied" && receipt.outcome !== "merged") return {};
  const conflicted = new Set(receipt.conflicts.map((c) => c.field));
  return Object.fromEntries(
    Object.entries(change.fields).filter(([f]) => !conflicted.has(f)),
  );
}

function visibleFields(
  entry: OutboxEntry,
  serverVersion: number,
): Record<string, Json> | null {
  if (entry.state !== "sent") return entry.change.fields;
  const receipt = entry.receipt;
  if (receipt?.outcome !== "applied" && receipt?.outcome !== "merged")
    return null;
  if (serverVersion >= receipt.record_version) return null;
  return writtenFields(entry.change, receipt);
}

export class DeviceStore {
  private readonly db: SqlDriver;
  private closed = false;

  private constructor(db: SqlDriver) {
    this.db = db;
  }

  /** Opens (or creates) the store. Call once per app start. */
  static open(db: SqlDriver): DeviceStore {
    db.exec(SCHEMA);
    requeueInterruptedUploads(db);
    return new DeviceStore(db);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }

  /** Creates a record on the device. It is stored before this returns. */
  create(
    table: string,
    siteId: string,
    fields: Record<string, Json>,
  ): { change_id: string; record_id: string } {
    const recordId = this.newId();
    const changeId = this.enqueue(
      "create",
      table,
      recordId,
      siteId,
      fields,
      {},
    );
    return { change_id: changeId, record_id: recordId };
  }

  /** Changes fields of a record on the device. Stored before this returns. */
  update(table: string, id: string, fields: Record<string, Json>): string {
    return this.db.transaction(() => {
      const record = this.record(table, id);
      if (!record) throw new Error(`${table} ${id} is not on this device`);
      const server = this.serverRecord(table, id);
      const entries = this.entries(table, id);
      const base = Object.fromEntries(
        Object.keys(fields).map((f) => [
          f,
          this.fieldVersionSeen(f, entries, server),
        ]),
      );
      return this.enqueue("update", table, id, record.site_id, fields, base);
    });
  }

  /** Removes a record on the device. Stored before this returns. */
  remove(table: string, id: string): string {
    return this.db.transaction(() => {
      const record = this.record(table, id);
      if (!record) throw new Error(`${table} ${id} is not on this device`);
      return this.enqueue("remove", table, id, record.site_id, {}, {});
    });
  }

  record(table: string, id: string): LocalRecord | undefined {
    const server = this.serverRecord(table, id);
    let data: Record<string, Json> | undefined = server && { ...server.row };
    let siteId = server?.site_id;
    for (const entry of this.entries(table, id)) {
      const fields = visibleFields(entry, server?.version ?? 0);
      if (!fields) continue;
      if (entry.change.op === "create" && !data) {
        data = { id, site_id: entry.change.site_id };
        siteId = entry.change.site_id;
      }
      if (!data) continue;
      if (entry.change.op === "remove") data.deleted_at = entry.change.made_at;
      else Object.assign(data, fields);
    }
    if (!data || !siteId) return undefined;
    return {
      table,
      id,
      site_id: siteId,
      version: server?.version ?? 0,
      field_versions: server?.row.field_versions ?? {},
      data,
    };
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

  recordSyncState(table: string, id: string): SyncState | undefined {
    if (!this.record(table, id)) return undefined;
    const entries = this.entries(table, id);
    if (this.hasOpenConflict(table, id, entries)) return "needs_review";
    for (const state of PENDING_STATES_MOST_BEHIND_FIRST)
      if (entries.some((e) => e.state === state)) return state;
    return "synced";
  }

  outbox(): OutboxEntry[] {
    return this.db
      .all<OutboxRow>("SELECT * FROM outbox ORDER BY seq")
      .map(toEntry);
  }

  pendingCount(): number {
    return (
      this.db.get<{ n: number }>(
        "SELECT count(*) AS n FROM outbox WHERE state <> 'sent'",
      )?.n ?? 0
    );
  }

  queueSaved(): void {
    this.db.run(
      "UPDATE outbox SET state = 'queued' WHERE state = 'saved_on_device'",
    );
  }

  oldestQueuedPerRecord(limit: number): Change[] {
    return this.db
      .all<{ change: string }>(
        `SELECT o.change FROM outbox o
         WHERE o.state = 'queued' AND NOT EXISTS (
           SELECT 1 FROM outbox p
           WHERE p.table_name = o.table_name AND p.record_id = o.record_id
             AND p.state <> 'sent' AND p.seq < o.seq)
         ORDER BY o.seq LIMIT ?`,
        [limit],
      )
      .map((r) => JSON.parse(r.change) as Change);
  }

  markUploading(changeIds: string[]): void {
    this.db.transaction(() => {
      for (const id of changeIds)
        this.db.run(
          "UPDATE outbox SET state = 'uploading', attempts = attempts + 1 WHERE change_id = ? AND state = 'queued'",
          [id],
        );
    });
  }

  markQueued(changeIds: string[]): void {
    this.db.transaction(() => {
      for (const id of changeIds)
        this.db.run(
          "UPDATE outbox SET state = 'queued' WHERE change_id = ? AND state = 'uploading'",
          [id],
        );
    });
  }

  applyReceipts(receipts: Receipt[]): void {
    this.db.transaction(() => {
      for (const receipt of receipts) {
        const row = this.db.get<OutboxRow>(
          "SELECT * FROM outbox WHERE change_id = ? AND state <> 'sent'",
          [receipt.change_id],
        );
        if (!row) continue;
        const entry = toEntry(row);
        this.db.run(
          "UPDATE outbox SET state = 'sent', receipt = ? WHERE seq = ?",
          [JSON.stringify(receipt), entry.seq],
        );
        this.rebaseLaterEdits(entry, receipt);
      }
    });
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

  applyPull(response: PullResponse): void {
    this.db.transaction(() => {
      this.dropSitesNoLongerMember(response.sites);
      for (const page of response.pages) {
        for (const { table, row } of page.rows)
          this.db.run(
            `INSERT INTO server_record (table_name, id, site_id, version, row)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (table_name, id) DO UPDATE
               SET site_id = excluded.site_id, version = excluded.version, row = excluded.row
               WHERE excluded.version > server_record.version`,
            [table, row.id, page.site_id, row.version, JSON.stringify(row)],
          );
        this.db.run(
          "INSERT OR REPLACE INTO sync_cursor (site_id, value) VALUES (?, ?)",
          [page.site_id, page.cursor],
        );
      }
    });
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
      "SELECT site_id FROM sync_cursor UNION SELECT site_id FROM server_record",
    );
    for (const { site_id } of held) {
      if (member.has(site_id)) continue;
      this.db.run("DELETE FROM server_record WHERE site_id = ?", [site_id]);
      this.db.run("DELETE FROM sync_cursor WHERE site_id = ?", [site_id]);
    }
  }

  private enqueue(
    op: Op,
    table: string,
    recordId: string,
    siteId: string,
    fields: Record<string, Json>,
    base: Record<string, number>,
  ): string {
    const change: Change = {
      change_id: this.newId(),
      table,
      record_id: recordId,
      site_id: siteId,
      op,
      fields,
      base,
      made_at: new Date().toISOString(),
    };
    this.db.run(
      `INSERT INTO outbox (change_id, table_name, record_id, change, state)
       VALUES (?, ?, ?, ?, 'saved_on_device')`,
      [change.change_id, table, recordId, JSON.stringify(change)],
    );
    return change.change_id;
  }

  private fieldVersionSeen(
    field: string,
    entries: OutboxEntry[],
    server: ServerRecord | undefined,
  ): number {
    let latest: OutboxEntry | undefined;
    for (const e of entries) if (field in e.change.fields) latest = e;
    if (latest && latest.state !== "sent")
      return latest.change.base[field] ?? 0;
    const receipt = latest?.receipt;
    if (
      latest &&
      (receipt?.outcome === "applied" || receipt?.outcome === "merged") &&
      field in (visibleFields(latest, server?.version ?? 0) ?? {})
    )
      return receipt.field_versions[field] ?? 0;
    return server?.row.field_versions[field] ?? 0;
  }

  private hasOpenConflict(
    table: string,
    id: string,
    entries: OutboxEntry[],
  ): boolean {
    const open = this.db.get(
      `SELECT 1 FROM server_record
       WHERE table_name = 'sync_conflict'
         AND json_extract(row, '$.table_name') = ?
         AND json_extract(row, '$.record_id') = ?
         AND json_extract(row, '$.status') = 'open'
       LIMIT 1`,
      [table, id],
    );
    return open !== undefined || this.hasConflictNotYetPulled(entries);
  }

  private hasConflictNotYetPulled(entries: OutboxEntry[]): boolean {
    return entries.some(
      (e) =>
        e.receipt !== null &&
        e.receipt.outcome !== "refused" &&
        e.receipt.conflicts.some(
          (c) => this.serverRecord("sync_conflict", c.id) === undefined,
        ),
    );
  }

  private entries(table: string, id: string): OutboxEntry[] {
    return this.db
      .all<OutboxRow>(
        "SELECT * FROM outbox WHERE table_name = ? AND record_id = ? ORDER BY seq",
        [table, id],
      )
      .map(toEntry);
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
