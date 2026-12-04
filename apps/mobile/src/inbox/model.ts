import {
  type ConflictDetail,
  can,
  correctionFor,
  type Keep,
  parseConflictCommand,
  parseConflictRow,
  type Role,
  UNDO_MS,
} from "@hum/session";
import type { Json } from "@hum/sync";
import type { DeviceStore, OutboxState, RefusedChange } from "@hum/sync/device";

/** What the Inbox needs of the phone's sync store. */
export type InboxStore = Pick<
  DeviceStore,
  "records" | "record" | "outbox" | "notApplied"
>;

export interface RecordRef {
  table: string;
  id: string;
  code: string | null;
  name: string;
}

/** A choice saved on this phone that Hum hasn't settled yet. */
export interface Choice {
  change_id: string;
  conflict_id: string;
  keep: Keep;
  value: unknown;
  state: OutboxState;
  /** When the person chose, by this phone's clock. */
  made_at: string;
}

export type InboxItem =
  | {
      kind: "clash";
      id: string;
      conflict: ConflictDetail;
      record: RecordRef;
      /** Hum's value now, as this phone last pulled it, and its field version. */
      now: { value: unknown; version: number };
      choice: Choice | null;
    }
  | {
      kind: "not_applied";
      id: string;
      refusal: RefusedChange;
      record: RecordRef | null;
    }
  | {
      kind: "settled_first";
      id: string;
      attempt: RefusedChange;
      conflict: ConflictDetail | null;
      record: RecordRef | null;
    };

export interface Inbox {
  items: InboxItem[];
  /** The tab badge: items still waiting for this person to choose. */
  needsReview: number;
}

const EMPTY: Inbox = { items: [], needsReview: 0 };

function recordRef(
  store: InboxStore,
  table: string,
  id: string,
): RecordRef | null {
  const record = store.record(table, id);
  if (!record) return null;
  return {
    table,
    id,
    code: typeof record.data.code === "string" ? record.data.code : null,
    name: typeof record.data.name === "string" ? record.data.name : "",
  };
}

/** Each conflict's latest choice on this phone, unless it was undone or refused. */
function choices(store: InboxStore): Map<string, Choice> {
  const latest = new Map<string, Choice | null>();
  for (const { change, state, receipt } of store.outbox()) {
    if (change.table !== "sync_conflict" || change.op !== "command") continue;
    if (receipt?.outcome === "refused") continue;
    const command = parseConflictCommand(change.fields);
    if (command?.kind === "settle")
      latest.set(change.record_id, {
        change_id: change.change_id,
        conflict_id: change.record_id,
        keep: command.keep,
        value: command.value,
        state,
        made_at: change.made_at,
      });
    else if (command?.kind === "undo") latest.set(change.record_id, null);
  }
  return new Map(
    [...latest].filter((e): e is [string, Choice] => e[1] !== null),
  );
}

/**
 * The Conflict Inbox on this phone for one site (Foundation rule 14).
 * Requesters and Viewers have none. Clashes are the conflict rows this
 * person may see in full (their own, or everyone's for a Supervisor,
 * Manager or Admin); not applied items are this phone's own refused changes.
 */
export function inboxOf(
  store: InboxStore,
  siteId: string,
  held: readonly Role[],
): Inbox {
  if (!held.some((r) => can(r, "settleOwnConflict"))) return EMPTY;
  const chosen = choices(store);
  const items: InboxItem[] = [];
  for (const record of store.records("sync_conflict")) {
    const conflict = parseConflictRow(record.data);
    if (
      !conflict?.detail ||
      conflict.status !== "open" ||
      conflict.site_id !== siteId
    )
      continue;
    const target = store.record(conflict.table_name, conflict.record_id);
    const ref = recordRef(store, conflict.table_name, conflict.record_id);
    if (!target || !ref) continue;
    items.push({
      kind: "clash",
      id: conflict.id,
      conflict,
      record: ref,
      now: {
        value: target.data[conflict.field] ?? null,
        version: target.field_versions[conflict.field] ?? 0,
      },
      choice: chosen.get(conflict.id) ?? null,
    });
  }
  for (const refusal of store.notApplied()) {
    const { change } = refusal;
    if (change.site_id !== siteId) continue;
    if (
      change.table === "sync_conflict" &&
      refusal.reason === "settled_first"
    ) {
      const row = store.record("sync_conflict", change.record_id);
      const conflict = row ? parseConflictRow(row.data) : null;
      items.push({
        kind: "settled_first",
        id: change.change_id,
        attempt: refusal,
        conflict: conflict?.detail ? conflict : null,
        record: conflict
          ? recordRef(store, conflict.table_name, conflict.record_id)
          : null,
      });
      continue;
    }
    const conflict =
      change.table === "sync_conflict"
        ? parseConflictRow(
            store.record("sync_conflict", change.record_id)?.data,
          )
        : null;
    items.push({
      kind: "not_applied",
      id: change.change_id,
      refusal,
      record: conflict
        ? recordRef(store, conflict.table_name, conflict.record_id)
        : recordRef(store, change.table, change.record_id),
    });
  }
  return {
    items,
    needsReview: items.filter(
      (i) =>
        (i.kind === "clash" && i.choice === null) || i.kind === "not_applied",
    ).length,
  };
}

/** What a not applied item offers (DESIGN.md, Work sheet, not applied). */
export type NotAppliedChoices =
  | { correct: true; fields: string[] }
  | { correct: false };

/**
 * A value that wasn't valid can be corrected and resent: the fields the
 * person entered that the Inbox can edit as text. Anything else (a field
 * they may not change, a record that's gone, a refused command or choice)
 * can only be discarded.
 */
export function notAppliedChoices(refusal: RefusedChange): NotAppliedChoices {
  const { change } = refusal;
  if (
    refusal.reason !== "invalid" ||
    (change.op !== "create" && change.op !== "update")
  )
    return { correct: false };
  const fields = Object.keys(change.fields).filter((f) => {
    const kind = correctionFor(change.table, f);
    return kind === "text" || kind === "date";
  });
  return fields.length > 0 ? { correct: true, fields } : { correct: false };
}

/**
 * The time a device says it made a change, honestly: never later than when
 * Hum received it (Foundation rule 13).
 */
export function madeAt(
  made: string | null,
  received: string,
): { at: string; clockAhead: boolean } {
  if (!made || Number.isNaN(Date.parse(made)))
    return { at: received, clockAhead: false };
  return Date.parse(made) > Date.parse(received)
    ? { at: received, clockAhead: true }
    : { at: made, clockAhead: false };
}

/** Undo shows for 10 seconds after a choice, and while a choice made offline waits to send. */
export function mayUndo(choice: Choice, now: number): boolean {
  return (
    choice.state === "saved_on_device" ||
    choice.state === "queued" ||
    now - Date.parse(choice.made_at) < UNDO_MS
  );
}

/** The command a choice sends: what it keeps, and the version of Hum's value the person saw. */
export function settleFields(
  item: Extract<InboxItem, { kind: "clash" }>,
  keep: Keep,
  value?: Json,
): Record<string, Json> {
  return keep === "corrected"
    ? { kind: "settle", keep, value: value ?? null, seen: item.now.version }
    : { kind: "settle", keep, seen: item.now.version };
}

/**
 * What a record page shows while it needs review (DESIGN.md, On a record):
 * the fields with an open clash, which anyone who reads the record sees,
 * and the Inbox item this person may settle, if any. Null when nothing is
 * waiting on it.
 */
export function reviewOf(
  store: Pick<InboxStore, "records">,
  inbox: Inbox,
  table: string,
  id: string,
): { fields: string[]; itemId: string | null } | null {
  const fields = store
    .records("sync_conflict")
    .map((r) => parseConflictRow(r.data))
    .filter(
      (c) =>
        c !== null &&
        c.status === "open" &&
        c.table_name === table &&
        c.record_id === id,
    )
    .map((c) => c?.field ?? "");
  const item = inbox.items.find(
    (i) =>
      i.record?.table === table &&
      i.record.id === id &&
      ((i.kind === "clash" && i.choice === null) || i.kind === "not_applied"),
  );
  if (fields.length === 0 && !item) return null;
  return { fields: [...new Set(fields)], itemId: item?.id ?? null };
}
