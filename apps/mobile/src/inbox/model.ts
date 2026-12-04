import {
  type ConflictDetail,
  can,
  correctionFor,
  type FieldReview,
  fieldReviewsOf,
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

/**
 * This phone's recent choices, by the change that carried each: when it was
 * made. Hum's settled conflict names that change, so a choice keeps its Undo
 * after the sync drops it from the outbox. One per open store.
 */
export type RecentChoices = Map<string, string>;

/** Notes a choice just made, and forgets those past their Undo time. */
export function rememberChoice(
  recent: RecentChoices,
  changeId: string,
  now: number,
): void {
  for (const [id, at] of recent)
    if (now - Date.parse(at) >= UNDO_MS) recent.delete(id);
  recent.set(changeId, new Date(now).toISOString());
}

/**
 * Each conflict's latest choice on this phone, unless it was undone or
 * refused, and the choices an undo waiting on this phone takes back.
 */
function choices(store: InboxStore): {
  chosen: Map<string, Choice>;
  undone: Set<string>;
} {
  const latest = new Map<string, Choice | null>();
  const undone = new Set<string>();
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
    else if (command?.kind === "undo") {
      latest.set(change.record_id, null);
      undone.add(command.change_id);
    }
  }
  return {
    chosen: new Map(
      [...latest].filter((e): e is [string, Choice] => e[1] !== null),
    ),
    undone,
  };
}

/**
 * The choice shown on a conflict Hum settled with this phone's choice: that
 * choice, a later one, or none while an undo waits to open it again.
 * Undefined when another person or device chose, or this phone forgot it.
 */
function settledHere(
  conflict: ConflictDetail,
  { chosen, undone }: ReturnType<typeof choices>,
  recent: ReadonlyMap<string, string>,
): Choice | null | undefined {
  const by = conflict.resolved_change_id;
  if (!by || !conflict.resolution) return undefined;
  const latest = chosen.get(conflict.id);
  if (latest?.change_id === by || undone.has(by)) return latest ?? null;
  const madeAt = recent.get(by);
  return madeAt === undefined
    ? undefined
    : {
        change_id: by,
        conflict_id: conflict.id,
        keep: conflict.resolution,
        value: conflict.resolved_value,
        state: "sent",
        made_at: madeAt,
      };
}

/**
 * The Conflict Inbox on this phone for one site (Foundation rule 14).
 * Requesters and Viewers have none. Clashes are the conflict rows this
 * person may see in full (their own, or everyone's for a Supervisor,
 * Manager or Admin); not applied items are this phone's own refused changes.
 * A clash Hum settled with one of `recent` stays, so its Undo can show.
 */
export function inboxOf(
  store: InboxStore,
  siteId: string,
  held: readonly Role[],
  recent: ReadonlyMap<string, string> = new Map(),
): Inbox {
  if (!held.some((r) => can(r, "settleOwnConflict"))) return EMPTY;
  const local = choices(store);
  const items: InboxItem[] = [];
  for (const record of store.records("sync_conflict")) {
    const conflict = parseConflictRow(record.data);
    if (!conflict?.detail || conflict.site_id !== siteId) continue;
    const choice =
      conflict.status === "open"
        ? (local.chosen.get(conflict.id) ?? null)
        : settledHere(conflict, local, recent);
    if (choice === undefined) continue;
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
      choice,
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

/** A clash Hum settled shows while its Undo does, or while an undo opens it again. */
export function shownAt(item: InboxItem, now: number): boolean {
  return (
    item.kind !== "clash" ||
    item.conflict.status === "open" ||
    item.choice === null ||
    mayUndo(item.choice, now)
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

export function clashesOf(
  store: Pick<InboxStore, "records">,
  inbox: Inbox,
  table: string,
  id: string,
): FieldReview[] {
  const settleable = new Set(
    inbox.items.flatMap((i) =>
      i.kind === "clash" && i.choice === null ? [i.id] : [],
    ),
  );
  const rows = store
    .records("sync_conflict")
    .map((r) => parseConflictRow(r.data))
    .filter((c) => c !== null);
  return fieldReviewsOf(rows, table, id, settleable);
}
