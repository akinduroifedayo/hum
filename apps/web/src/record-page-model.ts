import {
  type ChecklistState,
  checkList,
  type ImportedWork,
  knownSince,
  type Readiness,
  readinessCheckLabels,
  type StartReadiness,
  startReadiness,
  type WorkOrderStatus,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { recordPageCopy as words } from "./record-page-copy.ts";
import type { MoveOption } from "./work-orders-model.ts";

type RecordKind = "workOrder" | "asset";

export type RecordWidth = "wide" | "mid" | "single" | "narrow" | "phone";

const WIDTH_FLOORS: readonly [RecordWidth, number][] = [
  ["wide", 1280],
  ["mid", 1024],
  ["single", 768],
  ["narrow", 600],
  ["phone", 0],
];

export function recordWidthOf(px: number): RecordWidth {
  return WIDTH_FLOORS.find(([, floor]) => px >= floor)?.[0] ?? "phone";
}

export interface RecordLayout {
  columns: 1 | 2;
  leadBeside: boolean;
  tabs: "column" | "underline";
  stripMax: 4 | 2;
  actionsRow: "crumbs" | "own";
  pager: boolean;
  leadButton: "block" | "bar";
  picture: { px: 88 | 72; side: "leading" | "trailing" };
  padding: 32 | 24 | 16;
}

const TWO_COLUMNS = {
  columns: 2,
  leadBeside: true,
  tabs: "column",
  stripMax: 4,
  actionsRow: "crumbs",
  pager: true,
  leadButton: "block",
  picture: { px: 88, side: "leading" },
  padding: 24,
} as const satisfies RecordLayout;

const ONE_COLUMN = {
  ...TWO_COLUMNS,
  columns: 1,
  leadBeside: false,
  tabs: "underline",
} as const satisfies RecordLayout;

const NARROW = {
  ...ONE_COLUMN,
  stripMax: 2,
  actionsRow: "own",
  padding: 16,
} as const satisfies RecordLayout;

const RECORD_LAYOUTS: Record<RecordWidth, RecordLayout> = {
  wide: { ...TWO_COLUMNS, padding: 32 },
  mid: TWO_COLUMNS,
  single: ONE_COLUMN,
  narrow: NARROW,
  phone: {
    ...NARROW,
    pager: false,
    leadButton: "bar",
    picture: { px: 72, side: "trailing" },
  },
};

export function recordLayoutOf(width: RecordWidth): RecordLayout {
  return RECORD_LAYOUTS[width];
}

type OverflowAction = "followUp" | "printLabels" | "edit";

const OVERFLOW: Record<
  RecordKind,
  Record<RecordWidth, readonly OverflowAction[]>
> = {
  workOrder: {
    wide: [],
    mid: ["followUp", "edit"],
    single: ["followUp"],
    narrow: ["followUp"],
    phone: ["followUp", "edit"],
  },
  asset: {
    wide: [],
    mid: ["printLabels", "edit"],
    single: [],
    narrow: [],
    phone: [],
  },
};

export function overflowActions(
  kind: RecordKind,
  width: RecordWidth,
): readonly OverflowAction[] {
  return OVERFLOW[kind][width];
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
      /** Why an approval locks the start, which it does before any check. */
      approvalHeld?: string;
    }
  | { kind: "inProgress"; step: NextChecklistStep | null }
  | { kind: "closeOut" }
  | { kind: "none" };

interface MyTimer {
  canStart: boolean;
  running: boolean;
}

export interface LeadInput {
  status: WorkOrderStatus;
  readiness: Readiness;
  approvalHeld?: string | null;
  moves: readonly Pick<MoveOption, "kind">[];
  canHold: boolean;
  myTimer: MyTimer | null;
  checklist: Pick<ChecklistState, "sections" | "total"> | null;
}

function nextChecklistStep(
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

export function leadStateOf(input: LeadInput): LeadState {
  if (input.status === "on_hold") return { kind: "onHold" };
  const kinds = input.moves.map((move) => move.kind);
  if (kinds.includes("start"))
    return {
      kind: "notStarted",
      readiness: startReadiness(input.readiness),
      ...(input.approvalHeld && { approvalHeld: input.approvalHeld }),
    };
  const timer = input.myTimer;
  if (
    input.status === "in_progress" &&
    (timer?.canStart || timer?.running || kinds.length > 0 || input.canHold)
  )
    return { kind: "inProgress", step: nextChecklistStep(input.checklist) };
  if (input.status === "complete" && kinds.includes("close"))
    return { kind: "closeOut" };
  return { kind: "none" };
}

export function nextStepSentence(lead: LeadState): string | null {
  switch (lead.kind) {
    case "notStarted": {
      const r = lead.readiness;
      if (lead.approvalHeld) return lead.approvalHeld;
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
    case "onHold":
    case "none":
      return null;
  }
}

export type LeadButton = "start" | "startBlocked" | "startTimer";

export interface LeadBlock {
  sentence: string;
  button: LeadButton | null;
  blockedReason: string | null;
}

function leadButtonOf(
  lead: LeadState,
  timer: MyTimer | null,
): LeadButton | null {
  switch (lead.kind) {
    case "notStarted":
      return lead.approvalHeld || lead.readiness.kind === "blocked"
        ? "startBlocked"
        : "start";
    case "inProgress":
      return timer?.canStart && !timer.running ? "startTimer" : null;
    default:
      return null;
  }
}

export function leadBlockOf(
  lead: LeadState,
  {
    myTimer,
    closing,
    width,
  }: { myTimer: MyTimer | null; closing: boolean; width: RecordWidth },
): LeadBlock | null {
  const sentence = nextStepSentence(lead);
  if (sentence === null) return null;
  const button =
    closing || recordLayoutOf(width).leadButton === "bar"
      ? null
      : leadButtonOf(lead, myTimer);
  return {
    sentence,
    button,
    blockedReason: button === "startBlocked" ? blockedReasonOf(lead) : null,
  };
}

/** What the `Next step` row shows of the person's running timer. */
export function leadTimerOf(
  row: LeadBlock | null,
  timer: { runningFor: string | null; canStop: boolean } | null,
): { runningFor: string; canStop: boolean } | null {
  return row && timer?.runningFor
    ? { runningFor: timer.runningFor, canStop: timer.canStop }
    : null;
}

export function blockedReasonOf(lead: LeadState): string | null {
  if (lead.kind === "notStarted" && lead.approvalHeld) return lead.approvalHeld;
  if (lead.kind !== "notStarted" || lead.readiness.kind !== "blocked")
    return null;
  const others = lead.readiness.unmet.filter(
    (check) => check !== "permit_or_lockout",
  );
  return words.startHeld(others.length ? checkList(others) : null);
}

type BarPrimary = "resume" | LeadButton;

export function barPrimaryOf(
  lead: LeadState,
  {
    myTimer,
    mayResume,
    closing,
  }: { myTimer: MyTimer | null; mayResume: boolean; closing: boolean },
): BarPrimary | null {
  if (closing) return null;
  if (lead.kind === "onHold") return mayResume ? "resume" : null;
  return leadButtonOf(lead, myTimer);
}

export type Weight = "primary" | "secondary";

export function templateWeight(
  block: LeadBlock | null,
  barPrimary: BarPrimary | null = null,
): Weight {
  return block?.button || barPrimary ? "secondary" : "primary";
}

export function focusAfterResume(
  button: LeadButton | null,
): "leadButton" | "changeStatus" {
  return button === "start" || button === "startTimer"
    ? "leadButton"
    : "changeStatus";
}

interface RecordHeader {
  lead: "shown" | "none" | "skeleton";
  buttonDisabled: boolean;
  changeStatus: "shown" | "disabled" | "none";
}

export function headerOf({
  block,
  mayAct,
  online,
  loading,
}: {
  block: LeadBlock | null;
  mayAct: boolean;
  online: boolean;
  loading: boolean;
}): RecordHeader {
  if (loading)
    return {
      lead: "skeleton",
      buttonDisabled: true,
      changeStatus: "shown",
    };
  return {
    lead: mayAct && block ? "shown" : "none",
    buttonDisabled: !online,
    changeStatus: !mayAct ? "none" : online ? "shown" : "disabled",
  };
}

const STRIP_AMOUNT_PX = 15;
const STRIP_CELL_PADDING = spacing.md;
const HAIRLINE = 1;
const MONO_DIGIT_EM_ROUNDED_UP = 0.6;

export function stripColumnsOf({
  widthPx,
  amounts,
  max,
}: {
  widthPx: number;
  amounts: readonly string[];
  max: 4 | 2;
}): 4 | 2 | 1 {
  const widest =
    Math.max(0, ...amounts.map((a) => a.length)) *
    MONO_DIGIT_EM_ROUNDED_UP *
    STRIP_AMOUNT_PX;
  const fits = (n: number) =>
    (widthPx - (n - 1) * HAIRLINE) / n - STRIP_CELL_PADDING * 2 >= widest;
  return ([4, 2] as const).find((n) => n <= max && fits(n)) ?? 1;
}

export type OpenedFrom = "list" | "elsewhere";

/**
 * Whether Hum settled a late entry on the open work order since the last look.
 * An accept can reopen it after its page was read, so the page reads it again.
 */
export function lateSettled(
  was: { id: string; open: number } | null,
  now: { id: string; open: number },
): boolean {
  return was?.id === now.id && now.open < was.open;
}

/**
 * The rows on show either side of a record. `all` is the same list with its
 * folded rows, so a record in a folded group still has neighbours.
 */
export function pagerOf(
  rows: readonly { id: string }[],
  id: string,
  from: OpenedFrom,
  all: readonly { id: string }[] = rows,
): { prev: string | null; next: string | null } | null {
  if (from !== "list") return null;
  const at = all.findIndex((row) => row.id === id);
  if (at < 0) return null;
  const visible = new Set(rows.map((row) => row.id));
  const shown = (row: { id: string }) => visible.has(row.id);
  return {
    prev: all.slice(0, at).findLast(shown)?.id ?? null,
    next: all.slice(at + 1).find(shown)?.id ?? null,
  };
}

export type RecordSection =
  | "problem"
  | "checks"
  | "nextStep"
  | "machine"
  | "similar"
  | "checklist"
  | "parts"
  | "details"
  | "plan"
  | "bin"
  | "time"
  | "closeOut"
  | "cost"
  | "documents"
  | "media";

/** The order of a work order's panels, by what the job needs next. */
export function recordSectionsOf({
  status,
  closing,
  checks,
  unmet,
}: {
  status: WorkOrderStatus;
  closing: boolean;
  /** How many readiness checks apply. */
  checks: number;
  unmet: number;
}): readonly RecordSection[] {
  if (closing)
    return ["closeOut", "checklist", "machine", "similar", "details"];
  const work = ["machine", "similar", "checklist", "parts", "details"] as const;
  const rest = ["plan", "bin", "time"] as const;
  const end = ["documents", "media"] as const;
  if (status === "complete" || status === "closed")
    return [
      "nextStep",
      "closeOut",
      "cost",
      "problem",
      ...work,
      "checks",
      ...rest,
      ...end,
    ];
  const last = [...rest, "closeOut", "cost", ...end] as const;
  if (status === "cancelled") return ["problem", ...work, "checks", ...last];
  if (status === "in_progress" || status === "on_hold") {
    const lead =
      status === "on_hold"
        ? (["problem"] as const)
        : (["problem", "nextStep"] as const);
    return unmet > 0
      ? [...lead, "checks", ...work, ...last]
      : [...lead, ...work, "checks", ...last];
  }
  return checks > 0
    ? ["problem", "checks", ...work, ...last]
    : ["problem", "nextStep", "checks", ...work, ...last];
}

/** The machine's latest finished work order, from the ones already loaded. */
export function lastOrderOn<
  T extends {
    id: string;
    asset_id: string | null;
    status: WorkOrderStatus;
    status_since: string;
    imported?: ImportedWork;
  },
>(orders: readonly T[], order: Pick<T, "id" | "asset_id">): T | null {
  if (order.asset_id === null) return null;
  let last: T | null = null;
  for (const other of orders) {
    if (
      other.id === order.id ||
      other.asset_id !== order.asset_id ||
      (other.status !== "complete" && other.status !== "closed")
    )
      continue;
    if (last === null || knownSince(other).localeCompare(knownSince(last)) > 0)
      last = other;
  }
  return last;
}

/** The one check that may be the filled button: the first a person can mark. */
export function firstToMark<T extends { action: "mark" | "unmark" | null }>(
  rows: readonly T[],
  startIsFilled: boolean,
): T | null {
  return startIsFilled
    ? null
    : (rows.find((row) => row.action === "mark") ?? null);
}

/** The step whose answer is open: the one chosen, else the next without a result. */
export function stepToAnswer(
  rows: readonly { id: string; result: unknown }[],
  chosen: string | null,
): string | null {
  const from = Math.max(
    0,
    rows.findIndex((row) => row.id === chosen),
  );
  const open = (row: { result: unknown }) => !row.result;
  return (rows.slice(from).find(open) ?? rows.find(open))?.id ?? null;
}
