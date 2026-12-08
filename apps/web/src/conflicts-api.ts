import {
  type ConflictDetail,
  type ConflictMarker,
  parseConflictRow,
  parseReviewRow,
  type ReviewRow,
  SessionViewError,
  UNDO_HOLD_MS,
} from "@hum/session";
import * as api from "./api-call.ts";

/** The one sync change the web sends: a choice, an undo or an OK (`@hum/sync` `Change`). */
export interface InboxChange {
  table: string;
  record_id: string;
  site_id: string;
  op: "create" | "update" | "command" | "discard";
  fields: Record<string, unknown>;
  base: Record<string, number>;
  resends?: string;
}

/** Hum's answer to it (`@hum/sync` `Receipt`). */
export type InboxReceipt =
  | { change_id: string; outcome: "applied" | "merged" | "conflict" }
  | { change_id: string; outcome: "refused"; reason: string; detail?: string };

/** An open conflict at the site: its marker, or its details where Foundation rule 14 allows. */
export interface OpenConflict {
  conflict: ConflictMarker | ConflictDetail;
  detail: boolean;
  record: {
    code: string | null;
    name: string | null;
    value: unknown;
    /** What a choice sends as `seen`. */
    field_version: number;
  } | null;
}

/** This browser's choice that reached Hum after someone settled first. */
export interface SettledFirst {
  conflict: ConflictDetail;
  record: { code: string | null; name: string | null } | null;
  change_id: string;
  fields: Record<string, unknown>;
  made_at: string;
  made_offline: boolean;
  received_at: string;
}

export interface ReviewEntry {
  entry: ReviewRow;
  retirement?: { actor: string; reason: string | null } | null;
  record: {
    code: string | null;
    name: string | null;
    state: string | null;
    location_id?: string | null;
    current_fields?: Record<string, unknown>;
    /** What an accept sends as `seen`. */
    version: number;
    /** The work order an entry belongs to (#177): it shows on that work order. */
    work_order_id?: string | null;
    asset_retired?: boolean;
  } | null;
}

export interface ConflictsView {
  open: OpenConflict[];
  /** Open late entries, and this person's own decided ones. */
  review: ReviewEntry[];
  refused: InboxRefusal[];
  settled_first: SettledFirst[];
  may_settle_own: boolean;
  sees_all: boolean;
}

export interface InboxRefusal {
  change_id: string;
  site_id: string;
  table_name: "asset" | "location";
  record_id: string;
  op: "create" | "update" | "command";
  fields: Record<string, unknown>;
  base: Record<string, number>;
  reason: string;
  received_at: string;
  record: {
    code: string | null;
    name: string | null;
    field_versions: Record<string, number>;
  } | null;
}

type ConflictsError = {
  error: "not_found" | "signed_out" | "session_ended" | "undo_unavailable";
};

export type ConflictsResult<T> = api.Result<T, ConflictsError>;

export interface ConflictsApi {
  list(siteId: string): Promise<ConflictsResult<ConflictsView>>;
  /**
   * Sends one choice, undo or OK through `POST /api/sync/push`, the phone's
   * path, so Hum applies it the same way (#76).
   */
  send(change: InboxChange): Promise<ConflictsResult<InboxReceipt>>;
  /** Pauses (`hold`) or resumes the Undo time of this browser's choice; Hum answers the time left. */
  holdUndo(
    conflictId: string,
    changeId: string,
    hold: boolean,
  ): Promise<ConflictsResult<{ left_ms: number; held: boolean }>>;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function parseOpen(value: unknown): OpenConflict {
  if (!isObject(value)) throw new SessionViewError("conflict is not an object");
  const conflict = parseConflictRow(value.row);
  if (!conflict) throw new SessionViewError("conflict row is malformed");
  const { detail: _, ...shape } = conflict;
  const record = isObject(value.record)
    ? {
        code: typeof value.record.code === "string" ? value.record.code : null,
        name: typeof value.record.name === "string" ? value.record.name : null,
        value: value.record.value ?? null,
        field_version: Number(value.record.field_version ?? 0),
      }
    : null;
  return { conflict: shape, detail: conflict.detail, record };
}

function parseLate(value: unknown): SettledFirst | null {
  if (!isObject(value)) return null;
  const conflict = parseConflictRow(value.row);
  if (!conflict?.detail || typeof value.change_id !== "string") return null;
  const { detail: _, ...shape } = conflict;
  return {
    conflict: shape,
    record: isObject(value.record)
      ? {
          code:
            typeof value.record.code === "string" ? value.record.code : null,
          name:
            typeof value.record.name === "string" ? value.record.name : null,
        }
      : null,
    change_id: value.change_id,
    fields: isObject(value.fields) ? value.fields : {},
    made_at: String(value.made_at ?? ""),
    made_offline: value.made_offline === true,
    received_at: String(value.received_at ?? ""),
  };
}

function parseReview(value: unknown): ReviewEntry | null {
  if (!isObject(value)) return null;
  const entry = parseReviewRow(value.row);
  if (!entry) return null;
  const record = isObject(value.record) ? value.record : null;
  const retirement = isObject(value.retirement) ? value.retirement : null;
  return {
    entry,
    retirement:
      retirement && typeof retirement.actor === "string"
        ? {
            actor: retirement.actor,
            reason:
              typeof retirement.reason === "string" ? retirement.reason : null,
          }
        : null,
    record: record && {
      code: typeof record.code === "string" ? record.code : null,
      name: typeof record.name === "string" ? record.name : null,
      state: typeof record.state === "string" ? record.state : null,
      location_id:
        typeof record.location_id === "string" ? record.location_id : null,
      current_fields: isObject(record.current_fields)
        ? record.current_fields
        : {},
      version: Number(record.version ?? 0),
      asset_retired: record.asset_retired === true,
      work_order_id:
        typeof record.work_order_id === "string" ? record.work_order_id : null,
    },
  };
}

function fieldVersions(value: unknown): Record<string, number> {
  return isObject(value)
    ? Object.fromEntries(
        Object.entries(value).filter(
          (entry): entry is [string, number] => typeof entry[1] === "number",
        ),
      )
    : {};
}

function parseRefusal(value: unknown): InboxRefusal | null {
  if (!isObject(value)) return null;
  const {
    change_id,
    site_id,
    table_name,
    record_id,
    op,
    fields,
    reason,
    received_at,
    record,
  } = value;
  if (
    typeof change_id !== "string" ||
    typeof site_id !== "string" ||
    (table_name !== "asset" && table_name !== "location") ||
    typeof record_id !== "string" ||
    (op !== "create" && op !== "update" && op !== "command") ||
    !isObject(fields) ||
    typeof reason !== "string" ||
    typeof received_at !== "string" ||
    !Number.isFinite(Date.parse(received_at))
  )
    return null;
  return {
    change_id,
    site_id,
    table_name,
    record_id,
    op,
    fields,
    base: fieldVersions(value.base),
    reason,
    received_at,
    record: isObject(record)
      ? {
          code: typeof record.code === "string" ? record.code : null,
          name: typeof record.name === "string" ? record.name : null,
          field_versions: fieldVersions(record.field_versions),
        }
      : null,
  };
}

export function parseConflictsView(body: unknown): ConflictsView {
  if (!isObject(body) || !Array.isArray(body.open))
    throw new SessionViewError("conflicts answer is malformed");
  return {
    open: body.open.map(parseOpen),
    review: Array.isArray(body.review)
      ? body.review.map(parseReview).filter((r) => r !== null)
      : [],
    refused: Array.isArray(body.refused)
      ? body.refused.map(parseRefusal).filter((refusal) => refusal !== null)
      : [],
    settled_first: Array.isArray(body.settled_first)
      ? body.settled_first
          .map(parseLate)
          .filter((s): s is SettledFirst => s !== null)
      : [],
    may_settle_own: body.may_settle_own === true,
    sees_all: body.sees_all === true,
  };
}

function parseReceipt(body: unknown): InboxReceipt {
  const receipt =
    isObject(body) && Array.isArray(body.receipts) ? body.receipts[0] : null;
  if (!isObject(receipt) || typeof receipt.change_id !== "string")
    throw new SessionViewError("push answer has no receipt");
  switch (receipt.outcome) {
    case "refused":
      return {
        change_id: receipt.change_id,
        outcome: "refused",
        reason: String(receipt.reason ?? ""),
        ...(typeof receipt.detail === "string"
          ? { detail: receipt.detail }
          : {}),
      };
    case "applied":
    case "merged":
    case "conflict":
      return {
        change_id: receipt.change_id,
        outcome: receipt.outcome,
      };
    default:
      throw new SessionViewError("push answer has an unknown outcome");
  }
}

function parseError(body: unknown): ConflictsError | null {
  if (!isObject(body)) return null;
  return body.error === "not_found" ||
    body.error === "signed_out" ||
    body.error === "session_ended" ||
    body.error === "undo_unavailable"
    ? { error: body.error }
    : null;
}

export function createConflictsApi(
  fetchImpl: api.Fetch = api.humFetch,
  newId: () => string = () => crypto.randomUUID(),
): ConflictsApi {
  const call = api.createCaller(fetchImpl, parseError);
  return {
    list: (siteId) =>
      call(
        `/api/sites/${encodeURIComponent(siteId)}/conflicts`,
        { method: "GET" },
        parseConflictsView,
      ),
    send: (change) =>
      call(
        "/api/sync/push",
        {
          method: "POST",
          body: {
            changes: [
              {
                ...change,
                change_id: newId(),
                made_at: new Date().toISOString(),
              },
            ],
          },
        },
        parseReceipt,
      ),
    holdUndo: (conflictId, changeId, hold) =>
      call(
        `/api/conflicts/${encodeURIComponent(conflictId)}/undo-hold`,
        {
          method: "POST",
          body: { change_id: changeId, hold },
          signal: AbortSignal.timeout(UNDO_HOLD_MS / 3),
        },
        (body) => {
          if (
            !isObject(body) ||
            typeof body.left_ms !== "number" ||
            typeof body.held !== "boolean"
          )
            throw new SessionViewError("undo hold answer is malformed");
          return { left_ms: body.left_ms, held: body.held };
        },
      ),
  };
}
