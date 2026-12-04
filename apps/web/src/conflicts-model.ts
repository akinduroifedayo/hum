import {
  type ConflictDetail,
  conflictFieldLabel,
  type Keep,
  parseConflictCommand,
  UNDO_MS,
} from "@hum/session";
import type {
  ConflictsView,
  InboxChange,
  InboxRefusal,
  OpenConflict,
} from "./conflicts-api.ts";
import { conflictsCopy as copy } from "./conflicts-copy.ts";

export type InboxItem =
  | {
      kind: "clash";
      id: string;
      conflict: ConflictDetail;
      record: NonNullable<OpenConflict["record"]>;
      mine: boolean;
    }
  | {
      kind: "settled_first";
      id: string;
      conflict: ConflictDetail;
      record: { code: string | null; name: string | null } | null;
      change_id: string;
      keep: Keep;
      value: unknown;
      made_at: string;
    }
  | {
      kind: "not_applied";
      id: string;
      refusal: InboxRefusal;
    };

export type Scope = "everyone" | "mine";

export function refusalName(refusal: InboxRefusal): string {
  return (
    refusal.record?.name ??
    (typeof refusal.fields.name === "string"
      ? refusal.fields.name
      : copy.wasntChanged)
  );
}

export function refusalReason(refusal: InboxRefusal): string {
  switch (refusal.reason) {
    case "not_allowed":
    case "field_not_writable":
      return copy.refusedPermission;
    case "unknown_record":
    case "wrong_site":
      return copy.refusedMissing;
    default:
      return copy.refusedInvalid;
  }
}

export interface Queue {
  items: InboxItem[];
  /** Clashes waiting for a choice: the status bar's `N need review`. */
  needsReview: number;
  everyone: number;
  mine: number;
}

/**
 * The queue this person sees (Foundation rule 14). Supervisors, Managers and
 * Admins pick Everyone's clashes or Mine; everyone else sees only their own.
 */
export function queueOf(
  view: ConflictsView,
  personId: string,
  scope: Scope,
): Queue {
  const clashes: InboxItem[] = view.open.flatMap(
    ({ conflict, detail, record }) =>
      detail && record && "client_person_id" in conflict
        ? [
            {
              kind: "clash" as const,
              id: conflict.id,
              conflict,
              record,
              mine: conflict.client_person_id === personId,
            },
          ]
        : [],
  );
  const late: InboxItem[] = view.settled_first.map((s) => {
    const command = parseConflictCommand(s.fields);
    return {
      kind: "settled_first",
      id: s.change_id,
      conflict: s.conflict,
      record: s.record,
      change_id: s.change_id,
      keep: command?.kind === "settle" ? command.keep : "device",
      value: command?.kind === "settle" ? command.value : undefined,
      made_at: s.made_at,
    };
  });
  const mine = clashes.filter((c) => c.kind === "clash" && c.mine);
  const refused: InboxItem[] = (view.refused ?? []).map((refusal) => ({
    kind: "not_applied",
    id: refusal.change_id,
    refusal,
  }));
  const shown =
    view.sees_all && scope === "everyone"
      ? clashes
      : [...mine, ...refused, ...late];
  return {
    items: shown,
    needsReview: (view.sees_all ? clashes : mine).length + refused.length,
    everyone: clashes.length,
    mine: mine.length + refused.length + late.length,
  };
}

/** A record's `<Field> needs review` banner, and the item this person may open for it. */
export function reviewOf(
  view: ConflictsView | null,
  personId: string,
  table: string,
  id: string,
): { title: string; itemId: string | null } | null {
  if (!view) return null;
  const open = view.open.filter(
    (o) => o.conflict.table_name === table && o.conflict.record_id === id,
  );
  if (open.length === 0) {
    const refusal = view.refused?.find(
      (row) => row.table_name === table && row.record_id === id,
    );
    return refusal
      ? { title: copy.wasntChanged, itemId: refusal.change_id }
      : null;
  }
  const fields = [...new Set(open.map((o) => o.conflict.field))];
  const [first] = fields;
  const visible = queueOf(view, personId, "everyone").items.find(
    (i) => i.kind === "clash" && i.conflict.record_id === id,
  );
  return {
    title:
      fields.length === 1 && first
        ? copy.recordNeedsReview(conflictFieldLabel(table, first))
        : copy.fieldsNeedReview(fields.length),
    itemId: visible?.id ?? null,
  };
}

/** The device a value was entered on, in the record's words. */
export function deviceLabel(c: ConflictDetail, thisDevice: string): string {
  if (c.client_device_id === thisDevice) return copy.onThisBrowser;
  const name = c.client_name ?? copy.someone;
  return c.client_device === "web" ? copy.onWeb(name) : copy.onPhone(name);
}

/** A device's time, never later than Hum received it (Foundation rule 13). */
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

export function settleChange(
  item: Extract<InboxItem, { kind: "clash" }>,
  keep: Keep,
  value?: unknown,
): InboxChange {
  return {
    table: "sync_conflict",
    record_id: item.conflict.id,
    site_id: item.conflict.site_id,
    op: "command",
    fields:
      keep === "corrected"
        ? {
            kind: "settle",
            keep,
            value: value ?? null,
            seen: item.record.field_version,
          }
        : { kind: "settle", keep, seen: item.record.field_version },
    base: {},
  };
}

export function undoChange(
  conflict: ConflictDetail,
  settledBy: string,
): InboxChange {
  return {
    table: "sync_conflict",
    record_id: conflict.id,
    site_id: conflict.site_id,
    op: "command",
    fields: { kind: "undo", change_id: settledBy },
    base: {},
  };
}

/** OK on a choice someone settled first: drops it, and the drop is audited. */
export function okChange(
  item: Extract<InboxItem, { kind: "settled_first" }>,
): InboxChange {
  return {
    table: "sync_conflict",
    record_id: item.conflict.id,
    site_id: item.conflict.site_id,
    op: "discard",
    fields: { change_id: item.change_id },
    base: {},
  };
}

/** A settled row's countdown: Undo for 10 seconds, paused while the toast has hover or focus. */
export interface Settled {
  itemId: string;
  changeId: string;
  conflict: ConflictDetail;
  text: string;
  /** Milliseconds of Undo left when last paused or started. */
  left: number;
  startedAt: number | null;
}

export function startSettled(
  itemId: string,
  changeId: string,
  conflict: ConflictDetail,
  text: string,
  now: number,
): Settled {
  return { itemId, changeId, conflict, text, left: UNDO_MS, startedAt: now };
}

export function pauseSettled(s: Settled, now: number): Settled {
  return s.startedAt === null
    ? s
    : {
        ...s,
        left: Math.max(0, s.left - (now - s.startedAt)),
        startedAt: null,
      };
}

export function resumeSettled(s: Settled, now: number): Settled {
  return s.startedAt === null ? { ...s, startedAt: now } : s;
}

export function settledLeft(s: Settled, now: number): number {
  return s.startedAt === null
    ? s.left
    : Math.max(0, s.left - (now - s.startedAt));
}

/** The keys of the work sheet (DESIGN.md, Rail › Keys). */
export type InboxKey =
  | "keep_device"
  | "keep_server"
  | "enter"
  | "next"
  | "previous"
  | "undo";

export function inboxKey(e: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  target: { tagName: string; isContentEditable: boolean } | null;
}): InboxKey | null {
  const tag = e.target?.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || e.target?.isContentEditable)
    return null;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") return "undo";
  if (e.metaKey || e.ctrlKey) return null;
  switch (e.key.toLowerCase()) {
    case "1":
      return "keep_device";
    case "2":
      return "keep_server";
    case "3":
      return "enter";
    case "j":
      return "next";
    case "k":
      return "previous";
    default:
      return null;
  }
}

/** What a refused choice says, in one plain sentence. */
export function refusalText(reason: string, detail?: string): string {
  if (detail === "conflict_changed") return copy.changed;
  if (detail === "undo_unavailable") return copy.tooLateToUndo;
  return reason === "settled_first" ? copy.settledFirstPill : copy.failed;
}
