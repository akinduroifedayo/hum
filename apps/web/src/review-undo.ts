import { t } from "@hum/i18n/web";
import { type ReviewDetail, UNDO_MS } from "@hum/session";
import type { InboxChange } from "./conflicts-api.ts";
import type { Hold, UndoAnswer } from "./conflicts-model.ts";

/** The words of a decided late entry's collapsed row (#77, DESIGN.md #57). */
export const reviewUndoCopy = {
  note: t("web.review-undo.reviewUndoCopy.note"),
  accepted: (author: string) =>
    t("web.review-undo.reviewUndoCopy.accepted", { author }),
  rejected: (reason: string) =>
    t("web.review-undo.reviewUndoCopy.rejected", { reason }),
} as const;

export function decidedText(
  decision:
    | { kind: "accept"; asNote: boolean }
    | { kind: "reject"; reason: string },
  author: string,
): string {
  if (decision.kind === "reject")
    return reviewUndoCopy.rejected(decision.reason.trim());
  return decision.asNote
    ? reviewUndoCopy.note
    : reviewUndoCopy.accepted(author);
}

/**
 * A late entry decision this browser just made, while its Undo shows: 10
 * seconds, paused while the collapsed row or toast has hover or focus.
 * Hum holds the decision unwritten for the same time on its own clock
 * (`POST /api/conflicts/:id/undo-hold` keeps the two in step) and makes
 * it final after.
 */
export interface Decided {
  entryId: string;
  siteId: string;
  changeId: string;
  text: string;
  /** Milliseconds of Undo left when last paused, started or answered. */
  left: number;
  /** Null while held. */
  startedAt: number | null;
  holds: Readonly<Record<Hold, boolean>>;
}

export function startDecided(
  entry: Pick<ReviewDetail, "id" | "site_id">,
  changeId: string,
  text: string,
  now: number,
): Decided {
  return {
    entryId: entry.id,
    siteId: entry.site_id,
    changeId,
    text,
    left: UNDO_MS,
    startedAt: now,
    holds: { hover: false, focus: false },
  };
}

/** The timing part of an Undo, shared by agent proposals (#572). */
export type UndoTimer = Pick<Decided, "left" | "startedAt" | "holds">;

export function decidedHeld(d: UndoTimer): boolean {
  return d.holds.hover || d.holds.focus;
}

export function decidedLeft(d: UndoTimer, now: number): number {
  return d.startedAt === null
    ? d.left
    : Math.max(0, d.left - (now - d.startedAt));
}

/** Hover or focus starts or ends; the time runs only while neither holds it. */
export function holdDecided<D extends UndoTimer>(
  d: D,
  hold: Hold,
  on: boolean,
  now: number,
): D {
  if (d.holds[hold] === on) return d;
  const holds = { ...d.holds, [hold]: on };
  const held = holds.hover || holds.focus;
  if (held === decidedHeld(d)) return { ...d, holds };
  return {
    ...d,
    holds,
    left: decidedLeft(d, now),
    startedAt: held ? null : now,
  };
}

/** Takes Hum's time; null once Hum no longer takes the undo. */
export function answerDecided<D extends UndoTimer>(
  d: D,
  answer: UndoAnswer,
  now: number,
): D | null {
  if (answer === "no_answer") return decidedHeld(d) ? null : d;
  if (answer === "unavailable" || answer.left_ms <= 0) return null;
  return {
    ...d,
    left: answer.left_ms,
    startedAt: decidedHeld(d) ? null : now,
  };
}

/** Takes the decision back; the entry opens again and nothing was written. */
export function undoDecisionChange(d: Decided): InboxChange {
  return {
    table: "sync_conflict",
    record_id: d.entryId,
    site_id: d.siteId,
    op: "command",
    fields: { kind: "undo", change_id: d.changeId },
    base: {},
  };
}
