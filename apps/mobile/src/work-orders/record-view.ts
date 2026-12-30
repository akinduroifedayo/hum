import { t } from "@hum/i18n/mobile";
import {
  conflictFieldLabel,
  estimatedCostText,
  isLocked,
  siteDayTime,
  spokenText,
  type WorkOrderEvent,
  workOrderStatusLabels,
} from "@hum/session";
import {
  type NativePlatform,
  phoneSizes,
  phoneType,
  spacing,
} from "@hum/tokens";
import { askTriggerSize } from "../ask/session.ts";
import type { IconName } from "../shell/icons";
import {
  androidScreenBar,
  androidTopBar,
  frostedBack,
  largeTextScale,
  type PillFit,
  syncPillWidth,
} from "../shell/layout.ts";
import { workOrderCopy as words } from "./copy.ts";
import { oldClosing, oldDue } from "./imported-days.ts";
import { isLate } from "./list.ts";
import { type planViewOf, statusLine, unbroken } from "./model.ts";
import type { WorkOrderNode } from "./store.ts";

/** Space kept between the ID and whatever is beside it. */
const idGap = spacing.sm;
/** How far a mono letter advances, as a part of its size. */
const monoAdvance = 0.6;

/** The record's bar controls, in the widths it draws them at. */
export const recordBarControls = {
  gap: spacing.sm,
  sections: 48,
  ios: {
    padX: phoneSizes.sidePadding,
    endPad: 0,
    back: frostedBack.height,
    more: frostedBack.height,
  },
  android: {
    padX: androidScreenBar.padX,
    endPad: androidScreenBar.endPad,
    back: androidTopBar.target,
    more: androidTopBar.target,
  },
} as const;

/**
 * Where the ID goes: in the bar, centred on iPhone and beside Back on
 * Android, or on the line above the title when the bar can't hold it whole.
 * It is worked out rather than measured, so it never moves after the first
 * frame. The sync pill gives up its details before the ID leaves the bar.
 */
export function recordBarFit({
  platform,
  fontScale,
  width,
  code,
  pill,
  ask,
  sections = true,
  more,
}: {
  platform: NativePlatform;
  fontScale: number;
  /** The width between the safe areas. */
  width: number;
  /** Null until Hum has given the record its ID. */
  code: string | null;
  pill: { label: string; word: string } | null;
  ask: boolean;
  /** False where the page has no sections to go to. */
  sections?: boolean;
  more: boolean;
}): { id: "bar" | "title"; pill: PillFit } {
  const at = recordBarControls[platform];
  const { gap } = recordBarControls;
  const row = width - at.padX * 2 - at.endPad;
  const controls =
    (ask ? askTriggerSize : 0) +
    (sections ? recordBarControls.sections : 0) +
    (more ? at.more : 0);
  const end = (fit: PillFit) =>
    pill === null
      ? controls
      : syncPillWidth(
          platform,
          fontScale,
          fit === "full" ? pill.label : pill.word,
        ) +
        gap +
        controls;
  const id =
    code === null || fontScale >= largeTextScale
      ? Number.POSITIVE_INFINITY
      : code.length *
        phoneType[platform].status.fontSize *
        monoAdvance *
        fontScale;
  const holdsId = (fit: PillFit) =>
    platform === "ios"
      ? id / 2 + idGap + Math.max(at.back, end(fit)) <= row / 2
      : at.back + id + idGap * 2 + end(fit) <= row;
  for (const fit of ["full", "word"] as const)
    if (holdsId(fit)) return { id: "bar", pill: fit };
  return {
    id: "title",
    pill: at.back + gap + end("full") <= row ? "full" : "word",
  };
}

/** What follows the status word under the title: priority, then place. */
export function statusNoteOf(
  order: Pick<WorkOrderNode, "priority">,
  place: string | null,
): string {
  return [
    "",
    unbroken(words.priority(order.priority)),
    ...(place ? [place] : []),
  ]
    .join(" · ")
    .trimStart();
}

export interface RecordFact {
  id:
    | "where"
    | "priority"
    | "finish"
    | "day"
    | "lead"
    | "type"
    | "since"
    | "estimate";
  icon: IconName;
  text: string;
  sub: string | null;
  tone: "plain" | "late" | "warn";
  spoken: string;
  /** What a tap opens: a change screen, or the Plan section below. */
  opens: "priority" | "plan" | "planSection" | "estimate" | null;
}

/** The facts under the lead, in `DESIGN.md`'s order. */
export function recordFactsOf({
  order,
  events,
  timeZone,
  now,
  where,
  plan,
  route,
  typeLine,
  breakIn,
  actions,
  currency,
}: {
  order: WorkOrderNode;
  events: readonly WorkOrderEvent[];
  timeZone: string;
  now: number;
  /** The path of the place the work is at. */
  where: string | null;
  plan: ReturnType<typeof planViewOf>;
  /** A route run says who it is assigned to on its own card. */
  route: boolean;
  typeLine: string;
  breakIn: boolean;
  /** What this person may change, from `pageActions`. */
  actions: readonly string[];
  currency: string;
}): RecordFact[] {
  const due = oldDue(order);
  const when = due ?? siteDayTime(order.finish_by, timeZone);
  const late = isLate(order, now);
  const finish = late
    ? t("mobile.work-orders.record.late", { when })
    : words.finishBy(when);
  const opensPlan = actions.includes("plan") ? "plan" : "planSection";
  const together = order.assignee_ids.length > 0 || order.crew_id !== null;
  const withThem = together
    ? t("mobile.work-orders.record.with", { names: plan.with })
    : null;
  const type = [
    typeLine,
    order.unplanned ? t("mobile.work-orders.record.unplanned") : null,
    breakIn ? t("mobile.work-orders.record.breakIn") : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const said = (label: string, value: string) =>
    spokenText(`${label}, ${value}`);
  const cost =
    order.estimated_cost == null
      ? t("mobile.estimate.none")
      : estimatedCostText(currency, order.estimated_cost);
  const estimate = conflictFieldLabel("work_order", "estimated_cost");
  const closing = oldClosing(order);
  const since = [
    workOrderStatusLabels[order.status],
    statusLine(order, events, timeZone),
  ].join(closing && "text" in closing ? " · " : " ");
  const facts: (RecordFact | null)[] = [
    where
      ? {
          id: "where",
          icon: "pin",
          text: where,
          sub: null,
          tone: "plain",
          spoken: said(words.location, where),
          opens: null,
        }
      : null,
    {
      id: "priority",
      icon: "flag",
      text: words.priority(order.priority),
      sub: null,
      tone: "plain",
      spoken: words.priority(order.priority),
      opens: actions.includes("priority") ? "priority" : null,
    },
    due === null
      ? null
      : {
          id: "finish",
          icon: "clock",
          text: finish,
          sub: null,
          tone: late ? "late" : "plain",
          spoken: spokenText(finish),
          opens: null,
        },
    route || isLocked(order.status)
      ? null
      : {
          id: "day",
          icon: plan.needsDayAndShift ? "warning" : "calendar",
          text: plan.dayShift,
          sub: null,
          tone: plan.needsDayAndShift ? "warn" : "plain",
          spoken: plan.daySpoken,
          opens: opensPlan,
        },
    route
      ? null
      : {
          id: "lead",
          icon: "person",
          text: plan.lead,
          sub: withThem,
          tone: "plain",
          spoken: [said(words.lead, plan.lead), withThem]
            .filter(Boolean)
            .join(". "),
          opens: opensPlan,
        },
    {
      id: "type",
      icon: "work",
      text: type,
      sub: null,
      tone: "plain",
      spoken: said(words.workType, type),
      opens: null,
    },
    {
      id: "estimate",
      icon: "receipt",
      text: estimate,
      sub: cost,
      tone: "plain",
      spoken: said(estimate, cost),
      opens: actions.includes("edit") ? "estimate" : null,
    },
    order.status === "cancelled"
      ? null
      : {
          id: "since",
          icon: "history",
          text: since,
          sub: null,
          tone: "plain",
          spoken: spokenText(since),
          opens: null,
        },
  ];
  return facts.filter((fact) => fact !== null);
}
