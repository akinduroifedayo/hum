import {
  type ChecklistState,
  isLocked,
  type Readiness,
  readinessCheckLabels,
  type StartReadiness,
  startReadiness,
  type WorkOrderStatus,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { recordPageCopy as words } from "./record-page-copy.ts";
import type { MoveOption, WorkOrderView } from "./work-orders-model.ts";

// The open work order and the open asset as a full page (#819, DESIGN.md
// "Record page anatomy" › "Web record page").

export type RecordKind = "workOrder" | "asset";

/** Reading and tab order; a part with nothing to say is left out. */
export const RECORD_PAGE_ORDER = [
  "crumbs",
  "pager",
  "actions",
  "nameplate",
  "exceptions",
  "lead",
  "status",
  "strip",
  "left",
  "right",
] as const;

export type RecordPagePart = (typeof RECORD_PAGE_ORDER)[number];

export function recordPartsOf({
  kind,
  layout,
  lead,
  pager,
  strip,
}: {
  kind: RecordKind;
  layout: RecordLayout;
  lead: boolean;
  /** `pagerOf` gave a pager: opened from the list. */
  pager: boolean;
  strip: boolean;
}): RecordPagePart[] {
  const shown: Record<RecordPagePart, boolean> = {
    crumbs: true,
    pager: kind === "workOrder" && pager && layout.pager,
    actions: true,
    nameplate: true,
    exceptions: true,
    lead: kind === "workOrder" && lead,
    status: kind === "workOrder",
    strip,
    left: true,
    right: true,
  };
  return RECORD_PAGE_ORDER.filter((part) => shown[part]);
}

export type RecordWidth = "wide" | "mid" | "single" | "narrow" | "phone";

/** Lower bound of each tier in CSS px, widest first. */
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
  /** The lead slot sits beside the nameplate, else under it. */
  leadBeside: boolean;
  /** `Details | Activity · N` in the right column, or underline tabs in the one column. */
  tabs: "column" | "underline";
  stripMax: 4 | 2;
  /** Record actions at the end of the breadcrumb row, or their own row under the title (#320). */
  actionsRow: "crumbs" | "own";
  pager: boolean;
  /** Below 600px the lead action is the pinned bar's primary. */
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

/** DESIGN.md "Web record page" › Step-down. */
export const RECORD_LAYOUTS: Record<RecordWidth, RecordLayout> = {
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

export type OverflowAction = "followUp" | "printLabels" | "edit";

/**
 * Record actions moved into `⋯`, in menu order. At 1024-1279 the design
 * lead's fit call; below 1024 what the build does today (compact moves
 * Follow-up; the pinned bar also moves Edit). `Change status`, `Resume work`,
 * `+ Add child asset`, `Flag equipment` and the pager never move.
 */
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

/**
 * `Flag equipment` is a secondary on the open asset at every width, so the
 * asset page holds no Marigold of its own; it stays the primary on a
 * selected location. `+ Add child asset` is always a secondary.
 */
export function flagWeight(on: "asset" | "location"): Weight {
  return on === "asset" ? "secondary" : "primary";
}

interface NextChecklistStep {
  number: number;
  total: number;
  text: string;
}

export type LeadState =
  | { kind: "onHold" }
  | { kind: "notStarted"; readiness: StartReadiness }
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
  /** `moveOptions(...)` for this person. */
  moves: readonly Pick<MoveOption, "kind">[];
  /** The person may put it on hold (a move in `Change status ▾`). */
  canHold: boolean;
  /** `timeStrip.myTimer`; null before the time strip is known. */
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

/**
 * First match wins (DESIGN.md "Work order lead slot"). "Not started" is a
 * work order this person may move to In progress: the rule that offers
 * `Start work`. In progress counts for a person who may act on it.
 */
export function leadStateOf(input: LeadInput): LeadState {
  if (input.status === "on_hold") return { kind: "onHold" };
  const kinds = input.moves.map((move) => move.kind);
  if (kinds.includes("start"))
    return { kind: "notStarted", readiness: startReadiness(input.readiness) };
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
  /** Under a disabled `Start work`: why it can't start. */
  blockedReason: string | null;
  /** The page's one lifted card: only while your own timer runs here. */
  lifted: boolean;
}

/** The button the lead state offers, wherever it is drawn. */
function leadButtonOf(
  lead: LeadState,
  timer: MyTimer | null,
): LeadButton | null {
  switch (lead.kind) {
    case "notStarted":
      return lead.readiness.kind === "blocked" ? "startBlocked" : "start";
    case "inProgress":
      return timer?.canStart && !timer.running ? "startTimer" : null;
    default:
      return null;
  }
}

/**
 * The `Next step` block, or null for no block (the nameplate takes the full
 * width). While the close-out form or its confirm panel is open the block
 * keeps its sentence and hides its button; below 600px the button is the
 * pinned bar's (`barPrimaryOf`).
 */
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
  const others =
    lead.kind === "notStarted" && lead.readiness.kind === "blocked"
      ? lead.readiness.unmet.filter((check) => check !== "permit_or_lockout")
      : [];
  return {
    sentence,
    button,
    blockedReason:
      button === "startBlocked"
        ? words.startHeld(
            others.length
              ? others.map((check) => readinessCheckLabels[check]).join(", ")
              : null,
          )
        : null,
    lifted: lead.kind === "inProgress" && myTimer?.running === true,
  };
}

export type BarPrimary = "resume" | LeadButton;

/**
 * Below 600px the pinned bar's primary, as the phone's `recordBarOf`:
 * `Resume work` on hold for who may resume, else the lead's button. The bar
 * hides its actions while the close-out is open, as built.
 */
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

/**
 * The Checklist's `Add its steps` is a secondary whenever the lead (block or
 * pinned bar) shows a button, so the page keeps one Marigold.
 */
export function templateWeight(
  block: LeadBlock | null,
  barPrimary: BarPrimary | null = null,
): Weight {
  return block?.button || barPrimary ? "secondary" : "primary";
}

/**
 * After `Resume work`: the block's button when it can take focus, otherwise
 * `Change status ▾` (DESIGN.md "Web record page" › Keyboard).
 */
export function focusAfterResume(
  block: LeadBlock | null,
): "leadButton" | "changeStatus" {
  return block?.button === "start" || block?.button === "startTimer"
    ? "leadButton"
    : "changeStatus";
}

export interface RecordHeader {
  lead: "shown" | "none" | "skeleton";
  nameplateFull: boolean;
  /** The lead button; offline disables it with the standard offline note. */
  buttonDisabled: boolean;
  changeStatus: "shown" | "disabled" | "none";
  offlineNote: boolean;
}

/** DESIGN.md "Web record page" › States (web). */
export function headerOf({
  block,
  mayAct,
  online,
  loading,
}: {
  block: LeadBlock | null;
  /** The person has a status move, Reopen or Resume. False: may only read. */
  mayAct: boolean;
  online: boolean;
  /** The first online load, once its skeleton shows. */
  loading: boolean;
}): RecordHeader {
  if (loading)
    return {
      lead: "skeleton",
      nameplateFull: false,
      buttonDisabled: true,
      changeStatus: "none",
      offlineNote: false,
    };
  const lead = mayAct && block ? "shown" : "none";
  return {
    lead,
    nameplateFull: lead === "none",
    buttonDisabled: !online,
    changeStatus: !mayAct ? "none" : online ? "shown" : "disabled",
    offlineNote: !online && mayAct,
  };
}

/** The amount's size in a strip cell, in px (cost.css `.cost-tile-amount`). */
export const STRIP_AMOUNT_PX = 15;
export const STRIP_CELL_PADDING = spacing.md;
const HAIRLINE = 1;
// Mono tabular figures run close to 0.6 em. Kept on the wide side so an
// amount near the edge steps down rather than clipping.
const MONO_DIGIT_EM = 0.6;

/** Amounts never truncate: four cells, then 2 × 2, then one column. */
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
    MONO_DIGIT_EM *
    STRIP_AMOUNT_PX;
  const fits = (n: number) =>
    (widthPx - (n - 1) * HAIRLINE) / n - STRIP_CELL_PADDING * 2 >= widest;
  return ([4, 2] as const).find((n) => n <= max && fits(n)) ?? 1;
}

export type OpenedFrom = "list" | "elsewhere";

/**
 * The middle crumb. From the list, the view the person came from; from
 * anywhere else, the view that holds it by status. The build has no
 * `On hold` view, so a held work order is in `Open`.
 */
export function crumbOf({
  from,
  view,
  counts,
  status,
}: {
  from: OpenedFrom;
  view: WorkOrderView;
  counts: Record<WorkOrderView, number>;
  status: WorkOrderStatus;
}): { view: WorkOrderView; label: string } {
  const shown: WorkOrderView =
    from === "list" ? view : isLocked(status) ? "closed" : "open";
  return {
    view: shown,
    label: words.crumbView(words.views[shown], counts[shown]),
  };
}

/** Previous and Next in the list's current order; none when not opened from the list. */
export function pagerOf(
  rows: readonly { id: string }[],
  id: string,
  from: OpenedFrom,
): { prev: string | null; next: string | null } | null {
  if (from !== "list") return null;
  const at = rows.findIndex((row) => row.id === id);
  if (at < 0) return null;
  return {
    prev: rows[at - 1]?.id ?? null,
    next: rows[at + 1]?.id ?? null,
  };
}
