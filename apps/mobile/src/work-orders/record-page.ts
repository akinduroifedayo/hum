import {
  type ChecklistState,
  type Readiness,
  readinessCheckLabels,
  type StartReadiness,
  startReadiness,
  type WorkOrderStatus,
} from "@hum/session";
import type { NativePlatform } from "@hum/tokens";
import { look } from "../auth/look.ts";
import { recordPageCopy as words } from "./copy.ts";

/**
 * The phone work order record's anatomy (DESIGN.md *Record page anatomy
 * (#819)*): the fixed order of its parts, the `Next step` lead slot and the
 * pinned bar per state. The page renders its parts by mapping over
 * `WORK_ORDER_PAGE`, so this table is the screen's order.
 */
export const WORK_ORDER_PAGE = [
  "nameplate",
  "exceptions",
  "lead",
  "status",
  "strip",
  "checklist",
  "history",
  "rest",
] as const;

export type WorkOrderPagePart = (typeof WORK_ORDER_PAGE)[number];

/** The checklist step the lead slot names: the first with no counted result. */
export interface NextChecklistStep {
  number: number;
  total: number;
  text: string;
}

/** What leads the page under the nameplate (first match wins). */
export type LeadState =
  | { kind: "onHold" }
  | { kind: "notStarted"; readiness: StartReadiness }
  | { kind: "inProgress"; step: NextChecklistStep | null }
  | { kind: "closeOut" }
  | { kind: "none" };

export interface LeadInput {
  status: WorkOrderStatus;
  readiness: Readiness;
  /** The person's status move kinds (`moveRows`, WO rule 8 applied). */
  moveKinds: readonly string[];
  /** The person may close it: an offered `close` move, or the close-waits note. */
  mayClose: boolean;
  /** The person's own timer on this work order. */
  myTimer: { canStart: boolean; running: boolean };
  /** Any status move, the close-waits note, or Put on hold. */
  hasStatusMoves: boolean;
  checklist: Pick<ChecklistState, "sections" | "total"> | null;
}

/** The first checklist step with no counted result, or null when none is left. */
export function nextChecklistStep(
  checklist: LeadInput["checklist"],
): NextChecklistStep | null {
  if (!checklist) return null;
  const step = checklist.sections
    .flatMap((section) => section.steps)
    .find((row) => row.counted === null);
  return step
    ? { number: step.number, total: checklist.total, text: step.step.title }
    : null;
}

/**
 * The lead slot's state, per the table in *Work order lead slot*. "Not
 * started" is a work order this person may move to In progress: the same
 * rule that offers `Start work`.
 */
export function leadStateOf(input: LeadInput): LeadState {
  if (input.status === "on_hold") return { kind: "onHold" };
  if (input.moveKinds.includes("start"))
    return { kind: "notStarted", readiness: startReadiness(input.readiness) };
  if (
    input.status === "in_progress" &&
    (input.myTimer.canStart || input.myTimer.running || input.hasStatusMoves)
  )
    return { kind: "inProgress", step: nextChecklistStep(input.checklist) };
  if (input.status === "complete" && input.mayClose)
    return { kind: "closeOut" };
  return { kind: "none" };
}

/** The `Next step` sentence, or null for no group (on hold, or nothing next). */
export function nextStepSentence(lead: LeadState): string | null {
  switch (lead.kind) {
    case "notStarted": {
      const r = lead.readiness;
      if (r.kind === "blocked") return words.startBlocked;
      if (r.kind === "ready") return words.readyToStart;
      const [first] = r.unmet;
      return r.unmet.length === 1 && first
        ? words.notReadyOne(readinessCheckLabels[first])
        : words.notReadyMany(r.unmet.length);
    }
    case "inProgress":
      return lead.step
        ? words.step(lead.step.number, lead.step.total, lead.step.text)
        : words.completeWhenDone;
    case "closeOut":
      return words.checkCloseOut;
    default:
      return null;
  }
}

export type BarPrimary = "resume" | "start" | "startBlocked" | "startTimer";
export type BarSecondary = "changeStatus" | "reopen";

export interface RecordBar {
  primary: BarPrimary | null;
  secondary: BarSecondary | null;
  /** The `Activity · N` link at the bar's leading end. */
  activity: boolean;
}

export interface BarInput {
  myTimer: { canStart: boolean; running: boolean };
  hasStatusMoves: boolean;
  reopenable: boolean;
  mayResume: boolean;
  showActivity: boolean;
}

/**
 * The pinned bar per lead state. `Change status` and `Reopen…` are the
 * standard secondary, never the Marigold; the primary is the one Marigold.
 */
export function recordBarOf(lead: LeadState, input: BarInput): RecordBar {
  const status: BarSecondary | null = input.hasStatusMoves
    ? "changeStatus"
    : null;
  const bar = (
    primary: BarPrimary | null,
    secondary: BarSecondary | null,
  ): RecordBar => ({ primary, secondary, activity: input.showActivity });
  switch (lead.kind) {
    case "onHold":
      return input.mayResume ? bar("resume", null) : bar(null, status);
    case "notStarted":
      return bar(
        lead.readiness.kind === "blocked" ? "startBlocked" : "start",
        status,
      );
    case "inProgress":
      return bar(
        input.myTimer.canStart && !input.myTimer.running ? "startTimer" : null,
        status,
      );
    case "closeOut":
      return bar(null, status);
    case "none":
      return bar(null, input.reopenable ? "reopen" : status);
  }
}

/** How the bar draws: its row of controls, one full-width action, or none. */
export type PinnedLayout =
  | { kind: "row"; bar: RecordBar }
  | { kind: "one"; action: BarPrimary | BarSecondary }
  | { kind: "none" };

/**
 * At large text the bar pins one full-width action: the primary, else the
 * secondary. The rest (a secondary beside a primary, Activity, the lines
 * under the bar) move into the scrolling content. A read-only record has no
 * bar at large text, and no bar at all when it has no activity either.
 */
export function pinnedAt(bar: RecordBar, large: boolean): PinnedLayout {
  if (large) {
    const action = bar.primary ?? bar.secondary;
    return action ? { kind: "one", action } : { kind: "none" };
  }
  return bar.primary || bar.secondary || bar.activity
    ? { kind: "row", bar }
    : { kind: "none" };
}

/** The bar's secondary height: `48dp` on Android, the bar's own on iOS. */
export function barSecondaryHeight(platform: NativePlatform): number {
  return look[platform].primary;
}
