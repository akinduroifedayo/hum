import { recordText } from "@hum/i18n/session";
import {
  containsRecordText,
  type LabelLookup,
  type LabelRecord,
  type LabelRef,
  type LabelScanOutcome,
  labelLookupOutcome,
  mayReadSite,
  normaliseCode,
  readScannedLabel,
  type Session,
  scanOutcomeFor,
} from "@hum/session";
import type { DeviceStore, LocalRecord } from "@hum/sync/device";
import { labelCopy } from "./copy.ts";

export type SavedRecords = Pick<
  DeviceStore,
  "record" | "records" | "refusedChanges"
>;

export type PhoneLabelOutcome = LabelScanOutcome | { outcome: "needs_review" };

/** How a record was found: a camera scan or `Type code` on saved records. */
export type LabelVia = "scan" | "code";

export interface OpenedLabel {
  record: LabelRecord;
  offline: boolean;
  via: LabelVia;
}

/** The strip on the record a label lookup opened. */
export function openedLine({ record, offline, via }: OpenedLabel): string {
  if (offline) return labelCopy.openedOffline;
  return via === "scan"
    ? labelCopy.opened(record.code)
    : labelCopy.openedTyped(record.code);
}

export type PhoneScan =
  | PhoneLabelOutcome
  | { outcome: "ask_server"; ref: LabelRef };

interface Found {
  site_id: string;
  record: LabelRecord;
}

function saved(ref: LabelRef, row: LocalRecord | undefined): Found | null {
  if (!row || row.data.deleted_at != null || typeof row.data.name !== "string")
    return null;
  return {
    site_id: row.site_id,
    record: {
      kind: ref.kind,
      id: ref.id,
      name: recordText(row.data.name_message_key, row.data.name),
      code: typeof row.data.code === "string" ? row.data.code : null,
    },
  };
}

function isRefusedCreate(store: SavedRecords, row: LocalRecord): boolean {
  return (
    row.version === 0 &&
    store
      .refusedChanges(row.table, row.id)
      .some(({ change }) => change.op === "create")
  );
}

/**
 * A scanned QR code on this phone. Only a link to this Hum server counts.
 * A saved record opens at once, offline too, but only at a site the
 * session's roles let the person read now; anything else asks Hum when
 * there's a connection, and says so plainly when there isn't. A queued
 * record made on this phone is saved here, so its label opens.
 */
export function scanOnPhone({
  text,
  server,
  session,
  store,
  openSiteId,
  online,
}: {
  text: string;
  server: string;
  session: Session;
  store: SavedRecords;
  openSiteId: string;
  online: boolean;
}): PhoneScan {
  const ref = readScannedLabel(text, server);
  if (!ref) return { outcome: "not_hum", text };
  const row = store.record(ref.kind, ref.id);
  if (row && mayReadSite(session, row.site_id)) {
    if (isRefusedCreate(store, row)) return { outcome: "needs_review" };
    const found = saved(ref, row);
    if (found)
      return scanOutcomeFor(found, openSiteId, (site) =>
        mayReadSite(session, site),
      );
  }
  return online ? { outcome: "ask_server", ref } : { outcome: "offline_miss" };
}

export function serverScan(
  lookup: LabelLookup,
  session: Session,
  openSiteId: string,
): LabelScanOutcome {
  return labelLookupOutcome(lookup, session, openSiteId);
}

/**
 * Type code also accepts a missing separator or the full numeric suffix
 * on a label. Match only saved records at sites the person may read now.
 * Works offline; a record not on this phone isn't offered.
 */
export function savedMatches({
  query,
  session,
  store,
  openSiteId,
  limit = 20,
}: {
  query: string;
  session: Session;
  store: SavedRecords;
  openSiteId: string;
  limit?: number;
}): Found[] {
  const code = normaliseCode(query);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const compact = code.replace(/[-\s]/g, "");
  const numberOnly = /^\d{3,}$/.test(code);
  if (compact === "") return [];
  const out: Found[] = [];
  for (const kind of ["asset", "location", "part"] as const)
    for (const row of store.records(kind)) {
      if (!mayReadSite(session, row.site_id) || isRefusedCreate(store, row))
        continue;
      const found = saved({ kind, id: row.id }, row);
      if (!found) continue;
      const { name, code: recordCode } = found.record;
      if (
        recordCode?.startsWith(code) ||
        recordCode?.replaceAll("-", "").startsWith(compact) ||
        (numberOnly && recordCode?.endsWith(`-${code}`)) ||
        words.every((w) => containsRecordText(name, w))
      )
        out.push(found);
    }
  const exact = (f: Found) => (f.record.code === code ? 0 : 1);
  const here = (f: Found) => (f.site_id === openSiteId ? 0 : 1);
  return out
    .sort(
      (a, b) =>
        exact(a) - exact(b) ||
        here(a) - here(b) ||
        (a.record.code ?? "").localeCompare(b.record.code ?? "") ||
        a.record.name.localeCompare(b.record.name),
    )
    .slice(0, limit);
}

export function matchOutcome(
  found: Found,
  session: Session,
  openSiteId: string,
): LabelScanOutcome {
  return scanOutcomeFor(found, openSiteId, (site) =>
    mayReadSite(session, site),
  );
}
