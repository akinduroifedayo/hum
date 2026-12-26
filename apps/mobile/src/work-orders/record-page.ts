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
import { tabLabels } from "../shell/copy.ts";
import { recordPageCopy as words, workOrderCopy } from "./copy.ts";

/** The place the page's Back returns to, as it was opened from. */
export function backLabelOf({
  fromToday,
  fromInbox,
  fromPm,
  returnLabel,
}: {
  fromToday?: true;
  fromInbox?: true;
  /** The code of the PM page it was opened over (#518). */
  fromPm?: string;
  returnLabel?: string;
}): string {
  if (returnLabel) return returnLabel;
  if (fromPm) return fromPm;
  if (fromToday) return tabLabels.home;
  return fromInbox ? tabLabels.inbox : workOrderCopy.back;
}

export type PagePart =
  | "title"
  | "cancelled"
  | "exceptions"
  | "machine"
  | "hold"
  | "nextStep"
  /** Why emergency work goes on, or what still works with no signal. */
  | "approval"
  | "route"
  /** The checks panel, while one isn't met. */
  | "readiness"
  /** One row in its place once every check is met, or none was chosen. */
  | "ready"
  | "facts"
  | "problem"
  | "proposals"
  | "checklist"
  | "documents"
  | "closeOut"
  /** What the pinned bar has no room for at large text. */
  | "barRest"
  | "time"
  /** The checks where today's page keeps them, once the work is over. */
  | "checks"
  | "parts"
  | "cost"
  | "history"
  | "rest";

/**
 * The record's page, top to bottom (`DESIGN.md`, *Phones*, "Record,
 * order"). A hold leads whether or not the work had started.
 */
export function pageOrder({
  status,
  lateRejection = false,
  unmet,
}: {
  status: WorkOrderStatus;
  lateRejection?: boolean;
  /** How many checks aren't met, an approval that stops the start included. */
  unmet: number;
}): PagePart[] {
  const cancelled = status === "cancelled";
  const done = status === "complete" || status === "closed";
  const over = done || cancelled;
  const checks: PagePart = unmet > 0 ? "readiness" : "ready";
  const complete = status === "complete";
  const lead: PagePart[] = over
    ? lateRejection
      ? ["nextStep", "approval", "route"]
      : ["nextStep", "route"]
    : status === "on_hold"
      ? ["hold", "approval", "route", checks]
      : status !== "in_progress" && unmet > 0
        ? ["readiness", "approval", "route"]
        : ["nextStep", "approval", "route", checks];
  return [
    "title",
    ...(cancelled ? (["cancelled"] as const) : []),
    "exceptions",
    "machine",
    ...(complete ? lead : []),
    ...(done ? (["closeOut", "cost"] as const) : []),
    ...(complete ? [] : lead),
    "facts",
    "problem",
    "proposals",
    "checklist",
    "documents",
    ...(done ? [] : (["closeOut"] as const)),
    "barRest",
    "time",
    ...(over ? (["checks"] as const) : []),
    "parts",
    ...(done ? [] : (["cost"] as const)),
    "history",
    "rest",
  ];
}

interface NextChecklistStep {
  number: number;
  total: number;
  text: string;
}

export type LeadState =
  | { kind: "onHold" }
  | {
      kind: "notStarted";
      readiness: StartReadiness;
      /** Why its approval stops the start, or null. It goes before the checks. */
      approval: string | null;
    }
  | { kind: "inProgress"; step: NextChecklistStep | null }
  | { kind: "closeOut" }
  | { kind: "none" };

export interface LeadInput {
  status: WorkOrderStatus;
  readiness: Readiness;
  /** From `approvalStopOf`. */
  approval: string | null;
  /** From `moveRows`, with WO rule 8 applied. */
  moveKinds: readonly string[];
  /** The person may close it: an offered `close` move, or the close-waits note. */
  mayClose: boolean;
  myTimer: { canStart: boolean; running: boolean };
  /** Any status move, the close-waits note, or Put on hold. */
  hasStatusMoves: boolean;
  checklist: Pick<ChecklistState, "sections" | "total"> | null;
}

export function firstUnrecordedStep(checklist: LeadInput["checklist"]) {
  return (
    checklist?.sections
      .flatMap((section) => section.steps)
      .find((row) => row.counted === null) ?? null
  );
}

function nextChecklistStep(
  checklist: LeadInput["checklist"],
): NextChecklistStep | null {
  if (!checklist) return null;
  const step = firstUnrecordedStep(checklist);
  return step
    ? { number: step.number, total: checklist.total, text: step.step.title }
    : null;
}

/**
 * "Not started" is a work order this person may move to In progress: the
 * same rule that offers `Start work`.
 */
export function leadStateOf(input: LeadInput): LeadState {
  if (input.status === "on_hold") return { kind: "onHold" };
  if (input.moveKinds.includes("start"))
    return {
      kind: "notStarted",
      readiness: startReadiness(input.readiness),
      approval: input.approval,
    };
  if (
    input.status === "in_progress" &&
    (input.myTimer.canStart || input.myTimer.running || input.hasStatusMoves)
  )
    return { kind: "inProgress", step: nextChecklistStep(input.checklist) };
  if (input.status === "complete" && input.mayClose)
    return { kind: "closeOut" };
  return { kind: "none" };
}

export function nextStepSentence(lead: LeadState): string | null {
  switch (lead.kind) {
    case "notStarted": {
      if (lead.approval) return lead.approval;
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

export type BarPrimary =
  | "resume"
  | "resumeBlocked"
  | "start"
  | "startBlocked"
  | "startTimer"
  | "continueRoute"
  | "completeRoute";
export type BarSecondary = "changeStatus" | "reopen";

export interface RecordBar {
  primary: BarPrimary | null;
  secondary: BarSecondary | null;
  activity: boolean;
}

export interface BarInput {
  myTimer: { canStart: boolean; running: boolean };
  hasStatusMoves: boolean;
  reopenable: boolean;
  mayResume: boolean;
  /** Its approval stops the start, so work held before it began waits too. */
  approvalStops: boolean;
  showActivity: boolean;
  /** On a route, what its filled action does while it is in progress (#522). */
  route?: "continueRoute" | "completeRoute" | null;
}

/**
 * `Change status` and `Reopen…` are the standard secondary, never filled;
 * the primary is the one filled button.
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
      return input.mayResume
        ? bar(input.approvalStops ? "resumeBlocked" : "resume", null)
        : bar(null, status);
    case "notStarted":
      return bar(
        lead.approval || lead.readiness.kind === "blocked"
          ? "startBlocked"
          : "start",
        status,
      );
    case "inProgress":
      return bar(
        input.route ??
          (input.myTimer.canStart && !input.myTimer.running
            ? "startTimer"
            : null),
        status,
      );
    case "closeOut":
      return bar(null, status);
    case "none":
      return bar(null, input.reopenable ? "reopen" : status);
  }
}

type PinnedLayout =
  | { kind: "row"; bar: RecordBar }
  | { kind: "one"; action: BarPrimary | BarSecondary }
  | { kind: "none" };

/**
 * At large text only one full-width action stays pinned. The rest (a
 * secondary beside a primary, Activity, the lines under the bar) move into
 * the scrolling content.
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

/** The secondary matches the primary's height. */
export function barSecondaryHeight(platform: NativePlatform): number {
  return look[platform].primary;
}
