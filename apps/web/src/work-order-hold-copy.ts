import { t } from "@hum/i18n/web";
import { type WorkOrderStatus, workOrderStatusLabels } from "@hum/session";

export const holdCopy = {
  // Hold panel (DESIGN.md "Hold panel (work order on hold)")
  onHold: t("web.work-order-hold-copy.holdCopy.onHold"),
  holdDurationLabel: t("web.work-order-hold-copy.holdCopy.holdDurationLabel"),
  heldByAt: (name: string, at: string) =>
    t("web.work-order-hold-copy.holdCopy.heldByAt", { name, at }),
  resumeWork: t("web.work-order-hold-copy.holdCopy.resumeWork"),
  resumeConsequence: (from: WorkOrderStatus, personCount: number): string => {
    const target = workOrderStatusLabels[from];
    if (personCount === 2)
      return t("web.work-order-hold-copy.holdCopy.resumeConsequence", {
        target,
      });
    if (personCount === 1)
      return t("web.work-order-hold-copy.holdCopy.resumeConsequence.2", {
        target,
      });
    return t("web.work-order-hold-copy.holdCopy.resumeConsequence.3", {
      target,
    });
  },
  resumeAnnouncement: (from: WorkOrderStatus) =>
    t("web.work-order-hold-copy.holdCopy.resumeAnnouncement", {
      workOrderStatusLabels: workOrderStatusLabels[from],
    }),
  holdAnnouncement: (stoppedMine: boolean) =>
    stoppedMine
      ? t("web.work-order-hold-copy.holdCopy.holdAnnouncement")
      : t("web.work-order-hold-copy.holdCopy.holdAnnouncement.2"),
  timerStartedAnnouncement: t(
    "web.work-order-hold-copy.holdCopy.timerStartedAnnouncement",
  ),
  timerStoppedAnnouncement: t(
    "web.work-order-hold-copy.holdCopy.timerStoppedAnnouncement",
  ),

  // Time worked strip (DESIGN.md "Time worked" strip C)
  timeWorked: t("web.work-order-hold-copy.holdCopy.timeWorked"),
  onHoldLabel: t("web.work-order-hold-copy.holdCopy.onHoldLabel"),
  timersStopped: t("web.work-order-hold-copy.holdCopy.timersStopped"),
  timeSeparateNote: t("web.work-order-hold-copy.holdCopy.timeSeparateNote"),
  noTimeYet: t("web.work-order-hold-copy.holdCopy.noTimeYet"),
  youSuffix: t("web.work-order-hold-copy.holdCopy.youSuffix"),
  running: t("web.work-order-hold-copy.holdCopy.running"),
  stopped: t("web.work-order-hold-copy.holdCopy.stopped"),
  loggedWhileOnHold: t("web.work-order-hold-copy.holdCopy.loggedWhileOnHold"),
  startTimer: t("web.work-order-hold-copy.holdCopy.startTimer"),
  stopTimer: t("web.work-order-hold-copy.holdCopy.stopTimer"),
  addTime: t("web.work-order-hold-copy.holdCopy.addTime"),
  stoppedByHold: (at: string, by: string, reason: string) =>
    t("web.work-order-hold-copy.holdCopy.stoppedByHold", { at, by, reason }),
  lateTimeHeading: t("web.work-order-hold-copy.holdCopy.lateTimeHeading"),
  lateTimeRow: (name: string, detail: string) => `${name} · ${detail}`,
  lateTimeStatus: (
    status: "open" | "resolved",
    resolution: "accepted" | "rejected" | null,
  ) => {
    if (status === "open")
      return t("web.work-order-hold-copy.holdCopy.lateTimeStatus");
    return resolution === "accepted"
      ? t("web.work-order-hold-copy.holdCopy.lateTimeStatus.2")
      : t("web.work-order-hold-copy.holdCopy.lateTimeStatus.3");
  },

  // Put on hold dialog (#144-06)
  putOnHoldAction: t("web.work-order-hold-copy.holdCopy.putOnHoldAction"),
  putOnHoldTitle: (code: string) =>
    t("web.work-order-hold-copy.holdCopy.putOnHoldTitle", { code }),
  putOnHoldIntro: (from: WorkOrderStatus) =>
    t("web.work-order-hold-copy.holdCopy.putOnHoldIntro", {
      workOrderStatusLabels: workOrderStatusLabels[from],
    }),
  reasonLegend: t("web.work-order-hold-copy.holdCopy.reasonLegend"),
  reasonRequired: t("web.work-order-hold-copy.holdCopy.reasonRequired"),
  reasonListNote: (siteName: string) =>
    t("web.work-order-hold-copy.holdCopy.reasonListNote", { siteName }),
  noteLabel: t("web.work-order-hold-copy.holdCopy.noteLabel"),
  notePlaceholder: t("web.work-order-hold-copy.holdCopy.notePlaceholder"),
  noteTooLong: t("web.work-order-hold-copy.holdCopy.noteTooLong"),
  keepStatus: (from: WorkOrderStatus) =>
    t("web.work-order-hold-copy.holdCopy.keepStatus", {
      workOrderStatusLabels: workOrderStatusLabels[from],
    }),
  confirmHold: t("web.work-order-hold-copy.holdCopy.confirmHold"),
  confirmHoldNamed: (reason: string) =>
    t("web.work-order-hold-copy.holdCopy.confirmHoldNamed", { reason }),
  saving: t("web.work-order-hold-copy.holdCopy.saving"),
  retry: t("web.work-order-hold-copy.holdCopy.retry"),
  offlineHoldNote: t("web.work-order-hold-copy.holdCopy.offlineHoldNote"),
  offlineTimeNote: t("web.work-order-hold-copy.holdCopy.offlineTimeNote"),

  // Running timers stop warning (Compass #158 product call)
  stopsYourTimer: (at: string) =>
    t("web.work-order-hold-copy.holdCopy.stopsYourTimer", { at }),
  stopsOtherTimer: (name: string, at: string) =>
    t("web.work-order-hold-copy.holdCopy.stopsOtherTimer", { name, at }),
  stopsYourAndOther: (other: string, at: string) =>
    t("web.work-order-hold-copy.holdCopy.stopsYourAndOther", { other, at }),
  stopsYourAndMany: (othersCount: number, at: string) =>
    t("web.work-order-hold-copy.holdCopy.stopsYourAndMany", {
      othersCount,
      at,
    }),
  stopsManyTimers: (count: number, at: string) =>
    t("web.work-order-hold-copy.holdCopy.stopsManyTimers", {
      countText: count,
      at,
    }),

  // Undo toast (Compass #158 product call: 10s window)
  holdToast: (reason: string, stoppedCount: number, at: string) => {
    if (stoppedCount === 0)
      return t("web.work-order-hold-copy.holdCopy.holdToast", { reason });
    if (stoppedCount === 1)
      return t("web.work-order-hold-copy.holdCopy.holdToast.2", { reason, at });
    return t("web.work-order-hold-copy.holdCopy.holdToast.3", {
      reason,
      stoppedCount,
      at,
    });
  },
  undo: t("web.work-order-hold-copy.holdCopy.undo"),
  undoneToast: (code: string) =>
    t("web.work-order-hold-copy.holdCopy.undoneToast", { code }),
  undoRefusedToast: t("web.work-order-hold-copy.holdCopy.undoRefusedToast"),
  resumedToast: (code: string, from: WorkOrderStatus) =>
    t("web.work-order-hold-copy.holdCopy.resumedToast", {
      code,
      workOrderStatusLabels: workOrderStatusLabels[from],
    }),

  stopTimeTitle: (code: string) =>
    t("web.work-order-hold-copy.holdCopy.stopTimeTitle", { code }),
  stopTimeIntro: t("web.work-order-hold-copy.holdCopy.stopTimeIntro"),
  timeCategory: t("web.work-order-hold-copy.holdCopy.timeCategory"),
  moreTimeCategories: t("web.work-order-hold-copy.holdCopy.moreTimeCategories"),
  timeCategoriesLoading: t(
    "web.work-order-hold-copy.holdCopy.timeCategoriesLoading",
  ),
  timeCategoriesFailed: t(
    "web.work-order-hold-copy.holdCopy.timeCategoriesFailed",
  ),
  timeCategoryUnavailable: t(
    "web.work-order-hold-copy.holdCopy.timeCategoryUnavailable",
  ),
  manualTimeTitle: (code: string) =>
    t("web.work-order-hold-copy.holdCopy.manualTimeTitle", { code }),
  manualTimeIntro: t("web.work-order-hold-copy.holdCopy.manualTimeIntro"),
  hoursLabel: t("web.work-order-hold-copy.holdCopy.hoursLabel"),
  minutesLabel: t("web.work-order-hold-copy.holdCopy.minutesLabel"),
  manualTimeInvalid: t("web.work-order-hold-copy.holdCopy.manualTimeInvalid"),
  manualTimeHoursInvalid: t(
    "web.work-order-hold-copy.holdCopy.manualTimeHoursInvalid",
  ),
  manualTimeMinutesInvalid: t(
    "web.work-order-hold-copy.holdCopy.manualTimeMinutesInvalid",
  ),
  manualTimeSubmit: t("web.work-order-hold-copy.holdCopy.manualTimeSubmit"),
  manualTimeToast: (duration: string) =>
    t("web.work-order-hold-copy.holdCopy.manualTimeToast", { duration }),
  cancel: t("web.work-order-hold-copy.holdCopy.cancel"),

  // Errors
  genericError: t("web.work-order-hold-copy.holdCopy.genericError"),
  statusChangedError: t("web.work-order-hold-copy.holdCopy.statusChangedError"),
  lockedError: t("web.work-order-hold-copy.holdCopy.lockedError"),
  roleRefusedError: t("web.work-order-hold-copy.holdCopy.roleRefusedError"),
  reasonNotOfferedError: t(
    "web.work-order-hold-copy.holdCopy.reasonNotOfferedError",
  ),
  timerAlreadyRunning: t(
    "web.work-order-hold-copy.holdCopy.timerAlreadyRunning",
  ),
  timerNotRunning: t("web.work-order-hold-copy.holdCopy.timerNotRunning"),
} as const;
