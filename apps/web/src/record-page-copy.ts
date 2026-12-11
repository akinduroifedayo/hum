// Every word the web record page adds (#819, DESIGN.md "Record page anatomy").
import { t } from "@hum/i18n/web";
import { readinessCopy } from "./readiness-copy.ts";
import { holdCopy } from "./work-order-hold-copy.ts";
import { workOrdersCopy } from "./work-orders-copy.ts";

export const recordPageCopy = {
  nextStep: t("web.record-page.nextStep"),
  startBlocked: t("web.record-page.startBlocked"),
  notReadyOne: (check: string) => t("web.record-page.notReadyOne", { check }),
  notReadyMany: (n: number) => t("web.record-page.notReadyMany", { n }),
  readyToStart: t("web.record-page.readyToStart"),
  step: (number: number, total: number, text: string) =>
    t("web.record-page.step", { number, total, text }),
  completeWhenDone: t("web.record-page.completeWhenDone"),
  checkCloseOut: t("web.record-page.checkCloseOut"),
  startWork: t("web.record-page.startWork"),
  startTimer: holdCopy.startTimer,
  /** The reason under a held `Start work`: the start dialog's own words. */
  startHeld: readinessCopy.startHeld,
  views: {
    open: workOrdersCopy.open,
    closed: workOrdersCopy.closedAndCancelled,
  },
  crumbView: (view: string, n: number) =>
    t("web.record-page.crumbView", { view, n }),
  previous: t("web.record-page.previous"),
  next: t("web.record-page.next"),
} as const;
