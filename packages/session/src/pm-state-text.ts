import { t } from "@hum/i18n/session";
import { assetStateLabels } from "./assets.ts";
import type {
  PmControlRefusal,
  PmSwitchedOff,
  PmSwitchMove,
} from "./pm-state-controls.ts";
import type { PmPausedBy, PmRow } from "./pms.ts";
import {
  type WorkOrderStatus,
  workOrderStatusLabels,
} from "./work-order-lifecycle.ts";

/** The words web and phone share for a PM's state and its controls (#520). */
export interface PmWords {
  title: string;
  body: string;
}

/** `lubricate coupling · PM-0007`: how a confirm names its PM. */
export const pmNamed = (pm: Pick<PmRow, "title" | "code">) =>
  pm.code
    ? t("session.pm-state.named", { title: pm.title, code: pm.code })
    : pm.title;

/** The switch-off as a note; `at` is the client's site-local date and time. */
export function pmSwitchedOffText(
  off: PmSwitchedOff,
  at: string | null,
): PmWords {
  if (off.kind === "import")
    return {
      title: t("session.pm-state.importTitle"),
      body: t("session.pm-state.offEffect"),
    };
  if (off.kind === "copied")
    return {
      title: t("session.pm-state.offTitle"),
      body: off.type
        ? t("session.pm-state.copied", { type: off.type })
        : t("session.pm-state.notYet"),
    };
  const why = [at, off.reason].filter(Boolean).join(" · ");
  return {
    title: off.name
      ? t("session.pm-state.offBy", { name: off.name })
      : t("session.pm-state.offTitle"),
    body: why
      ? t("session.pm-state.offWhy", {
          why,
          effect: t("session.pm-state.offEffect"),
        })
      : t("session.pm-state.offEffect"),
  };
}

export const pmPausedText = (by: PmPausedBy): PmWords => ({
  title: t("session.pm-state.paused", { state: assetStateLabels[by] }),
  body: t("session.pm-state.pausedBody"),
});

/** The flag on the PM: its open order waits on a paused asset. */
export const pmFlagText = (code: string | null): PmWords => ({
  title: code
    ? t("session.pm-state.flag", { code })
    : t("session.pm-state.flagNoCode"),
  body: t("session.pm-state.flagBody"),
});

/** The flag on the order itself. `by` is null when the client doesn't hold the asset's state. */
export const pmOrderFlagText = (by: PmPausedBy | null): PmWords => ({
  title: by
    ? t("session.pm-state.orderFlag", { state: assetStateLabels[by] })
    : t("session.pm-state.orderFlagNoState"),
  body: t("session.pm-state.orderFlagBody"),
});

/** The short flag under a PM's title in the list. */
export const pmRowFlagText = (code: string | null) =>
  code
    ? t("session.pm-state.rowFlag", { code })
    : t("session.pm-state.rowFlagNoCode");

export const pmSwitchLabel = (move: PmSwitchMove) =>
  move === "off"
    ? t("session.pm-state.switchOff")
    : t("session.pm-state.switchOn");

export interface PmSwitchOrder {
  code: string | null;
  status: WorkOrderStatus | null;
  /** The due point in the client's words. */
  due: string;
}

/** What the confirm says, one paragraph each. */
export function pmSwitchConfirm(
  move: PmSwitchMove,
  at: {
    order: PmSwitchOrder | null;
    pausedBy: PmPausedBy | null;
    /** A copy from the type's defaults that has no start date of its own yet. */
    startsToday: boolean;
  },
): { title: string; body: string[] } {
  if (move === "off") {
    const facts = at.order
      ? [
          at.order.status && workOrderStatusLabels[at.order.status],
          t("session.pm-state.due", { due: at.order.due }),
        ]
          .filter(Boolean)
          .join(" · ")
      : "";
    return {
      title: t("session.pm-state.offConfirm"),
      body: [
        ...(at.order
          ? [
              at.order.code
                ? t("session.pm-state.orderStays", {
                    code: at.order.code,
                    facts,
                  })
                : t("session.pm-state.orderStaysNoCode", { facts }),
            ]
          : []),
        t("session.pm-state.offConfirmEffect"),
      ],
    };
  }
  return {
    title: t("session.pm-state.onConfirm"),
    body: [
      t("session.pm-state.onConfirmEffect"),
      ...(at.startsToday ? [t("session.pm-state.onStartsToday")] : []),
      ...(at.pausedBy
        ? [
            t("session.pm-state.onStillPaused", {
              state: assetStateLabels[at.pausedBy],
            }),
          ]
        : []),
    ],
  };
}

/** What the server answered. `next` is the next due point in the client's words, or null. */
export function pmSwitchedText(
  move: PmSwitchMove,
  at: { pausedBy: PmPausedBy | null; next: string | null },
): string {
  if (move === "off") return t("session.pm-state.nowOff");
  if (at.pausedBy)
    return t("session.pm-state.nowOnPaused", {
      state: assetStateLabels[at.pausedBy],
    });
  return at.next
    ? t("session.pm-state.nowOnDue", { due: at.next })
    : t("session.pm-state.nowOn");
}

export function pmControlRefusalText(refusal: PmControlRefusal): string {
  switch (refusal) {
    case "open_order":
      return t("session.pm-state.refused.open_order");
    case "paused":
      return t("session.pm-state.refused.paused");
    case "switched_off":
      return t("session.pm-state.refused.switched_off");
    case "not_overdue":
      return t("session.pm-state.refused.not_overdue");
    case "already_off":
      return t("session.pm-state.refused.already_off");
    case "already_on":
      return t("session.pm-state.refused.already_on");
    case "retired":
      return t("session.pm-state.refused.retired");
  }
}

export const pmStaleText = {
  entry: () => t("session.pm-state.stale.entry"),
  title: () => t("session.pm-state.stale.title"),
  intro: () => t("session.pm-state.stale.intro"),
  lastDone: (day: string) => t("session.pm-state.stale.lastDone", { day }),
  openOrder: (code: string) => t("session.pm-state.stale.openOrder", { code }),
  openOrderNoCode: () => t("session.pm-state.stale.openOrderNoCode"),
  raise: () => t("session.pm-state.stale.raise"),
  raiseFor: (pm: string) => t("session.pm-state.stale.raiseFor", { pm }),
  raiseTitle: () => t("session.pm-state.stale.raiseTitle"),
  raiseBody: () => t("session.pm-state.stale.raiseBody"),
  raised: (code: string | null) =>
    code
      ? t("session.pm-state.stale.raised", { code })
      : t("session.pm-state.stale.raisedNoCode"),
  emptyTitle: () => t("session.pm-state.stale.emptyTitle"),
  emptyBody: () => t("session.pm-state.stale.emptyBody"),
  back: () => t("session.pm-state.stale.back"),
};

export const pmControlText = {
  on: () => t("session.pm-state.on"),
  reason: () => t("session.pm-state.reason"),
  reasonHelp: () => t("session.pm-state.reasonHelp"),
  reasonBlank: () => t("session.pm-state.reasonBlank"),
  reasonTooLong: () => t("session.pm-state.reasonTooLong"),
  cancel: () => t("session.pm-state.cancel"),
  openOrder: (code: string | null) =>
    code
      ? t("session.pm-state.openOrder", { code })
      : t("session.pm-state.openOrderNoCode"),
  offline: (move: PmSwitchMove | "raise") =>
    move === "off"
      ? t("session.pm-state.offlineOff")
      : move === "on"
        ? t("session.pm-state.offlineOn")
        : t("session.pm-state.offlineRaise"),
  /** No answer came back, so it may or may not have happened. */
  uncertain: () => t("session.pm-state.uncertain"),
  failed: () => t("session.pm-state.failed"),
};
