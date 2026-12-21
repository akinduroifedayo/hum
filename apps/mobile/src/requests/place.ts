import { recordText } from "@hum/i18n/session";
import {
  type LabelRef,
  type SiteRequest,
  type WorkOrderStatus,
  workOrderStatuses,
} from "@hum/session";
import type { Json } from "@hum/sync";
import type { DeviceStore, LocalRecord } from "@hum/sync/device";

/**
 * Where a Requester's request points, from what their phone pulled (#287,
 * product lead's calls 3 and 4): the site's labels as `request_label` rows,
 * named as the public form names them, and the status of each work order
 * their requests became as `request_work_order` rows. Nothing here reads a
 * member's `asset`, `location` or `work_order` records, which a Requester
 * never has.
 */

export interface RequestLabel {
  id: string;
  kind: "asset" | "location";
  name: string;
  code: string;
  parent_id: string | null;
  /** An asset's place; null for a location. */
  location_id: string | null;
  paused: boolean;
  deleted: boolean;
}

/** A label as the public form shows it: name, code and the places above it. */
export interface RequestPlace {
  id: string;
  kind: "asset" | "location";
  name: string;
  code: string;
  /** Outermost first: the locations, then any parent assets. */
  path: string[];
}

const text = (v: Json | undefined): string | null =>
  typeof v === "string" ? v : null;

function labelOf(record: LocalRecord): RequestLabel | null {
  const kind = record.data.kind;
  return kind === "asset" || kind === "location"
    ? recordLabel(record, kind)
    : null;
}

/**
 * A record read as a label: a `request_label` row, or a member's own `asset`
 * or `location` record (#905), which carries no `kind` of its own.
 */
export function recordLabel(
  record: LocalRecord,
  kind: RequestLabel["kind"],
): RequestLabel | null {
  const d = record.data;
  const name = text(d.name);
  const code = text(d.code);
  if (name === null || code === null) return null;
  return {
    id: record.id,
    kind,
    name: recordText(text(d.name_message_key), name),
    code,
    parent_id: text(d.parent_id),
    location_id: text(d.location_id),
    paused: d.requests_paused === true,
    deleted: d.deleted_at != null,
  };
}

/** The labels of one site this phone pulled, by id, deleted ones included. */
export function requestLabels(
  store: Pick<DeviceStore, "confirmedRecords">,
  siteId: string,
): Map<string, RequestLabel> {
  const out = new Map<string, RequestLabel>();
  for (const record of store.confirmedRecords("request_label")) {
    if (record.site_id !== siteId) continue;
    const label = labelOf(record);
    if (label) out.set(label.id, label);
  }
  return out;
}

/** A fresh report can only reuse a live label of the right kind at this site. */
export function savedReportPlace(
  store: Pick<DeviceStore, "confirmedRecords">,
  siteId: string,
  ref: LabelRef,
): { place: RequestPlace; paused: boolean } | null {
  const labels = requestLabels(store, siteId);
  const label = labels.get(ref.id);
  if (!label || label.kind !== ref.kind || label.deleted) return null;
  const place = placeOf(labels, ref.id);
  return place ? { place, paused: label.paused } : null;
}

/** Names up a chain of parents, outermost first; stops on a missing or looping link. */
function chain(
  labels: ReadonlyMap<string, RequestLabel>,
  start: string | null,
  kind: RequestLabel["kind"],
  self: string,
): string[] {
  const names: string[] = [];
  const seen = new Set<string>([self]);
  for (let id = start; id && !seen.has(id); ) {
    seen.add(id);
    const label = labels.get(id);
    if (!label || label.kind !== kind) break;
    names.unshift(label.name);
    id = label.parent_id;
  }
  return names;
}

/** A label with its path, as the public form shows it; null if this phone hasn't got it. */
export function placeOf(
  labels: ReadonlyMap<string, RequestLabel>,
  id: string,
): RequestPlace | null {
  const label = labels.get(id);
  if (!label) return null;
  const path =
    label.kind === "asset"
      ? [
          ...chain(labels, label.location_id, "location", label.id),
          ...chain(labels, label.parent_id, "asset", label.id),
        ]
      : chain(labels, label.parent_id, "location", label.id);
  return {
    id: label.id,
    kind: label.kind,
    name: label.name,
    code: label.code,
    path,
  };
}

/**
 * The place a request names: its asset if it has one, else its location.
 * Null shows the `This label` placeholder card.
 */
export function requestPlace(
  labels: ReadonlyMap<string, RequestLabel>,
  request: Pick<SiteRequest, "asset_id" | "location_id">,
): RequestPlace | null {
  return placeOf(labels, request.asset_id ?? request.location_id);
}

const STATUSES: ReadonlySet<string> = new Set(workOrderStatuses);

/** The status of the work order a request became, if this phone has it. */
export function linkedStatus(
  store: Pick<DeviceStore, "confirmedRecords">,
  workOrderId: string | null,
): WorkOrderStatus | null {
  if (!workOrderId) return null;
  const row = store
    .confirmedRecords("request_work_order")
    .find((r) => r.id === workOrderId);
  const status = row && !row.data.deleted_at ? text(row.data.status) : null;
  return status && STATUSES.has(status) ? (status as WorkOrderStatus) : null;
}
