import { t } from "@hum/i18n/web";
/** Words for readiness on the work order page (#159). Never a status, and never "Blocked". */
export const readinessCopy = {
  heading: t("web.readiness-copy.readinessCopy.heading"),
  ready: t("web.readiness-copy.readinessCopy.ready"),
  notReady: t("web.readiness-copy.readinessCopy.notReady"),
  notChecked: t("web.readiness-copy.readinessCopy.notChecked"),
  none: t("web.readiness-copy.readinessCopy.none"),
  met: t("web.readiness-copy.readinessCopy.met"),
  notMet: t("web.readiness-copy.readinessCopy.notMet"),
  metBy: (name: string, role: string, time: string) =>
    t("web.readiness-copy.readinessCopy.metBy", { name, role, time }),
  setBackBy: (name: string, role: string, time: string) =>
    t("web.readiness-copy.readinessCopy.setBackBy", { name, role, time }),
  addedBy: (name: string, role: string, time: string) =>
    t("web.readiness-copy.readinessCopy.addedBy", { name, role, time }),
  quoted: (note: string) => `“${note}”`,
  markMet: t("web.readiness-copy.readinessCopy.markMet"),
  setBack: t("web.readiness-copy.readinessCopy.setBack"),
  choose: t("web.readiness-copy.readinessCopy.choose"),

  chooseTitle: (code: string) =>
    t("web.readiness-copy.readinessCopy.chooseTitle", { code }),
  chooseIntro: t("web.readiness-copy.readinessCopy.chooseIntro"),
  chooseLegend: t("web.readiness-copy.readinessCopy.chooseLegend"),
  saveChecks: t("web.readiness-copy.readinessCopy.saveChecks"),
  saving: t("web.readiness-copy.readinessCopy.saving"),
  cancel: t("web.readiness-copy.readinessCopy.cancel"),
  checksSaved: (code: string) =>
    t("web.readiness-copy.readinessCopy.checksSaved", { code }),

  setBackTitle: (check: string) =>
    t("web.readiness-copy.readinessCopy.setBackTitle", { check }),
  setBackIntro: (code: string) =>
    t("web.readiness-copy.readinessCopy.setBackIntro", { code }),
  note: t("web.readiness-copy.readinessCopy.note"),
  noteHelp: t("web.readiness-copy.readinessCopy.noteHelp"),
  noteLong: t("web.readiness-copy.readinessCopy.noteLong"),
  confirmSetBack: t("web.readiness-copy.readinessCopy.confirmSetBack"),
  markedMet: (check: string) =>
    t("web.readiness-copy.readinessCopy.markedMet", { check }),
  setBackDone: (check: string) =>
    t("web.readiness-copy.readinessCopy.setBackDone", { check }),

  startTitle: (code: string) =>
    t("web.readiness-copy.readinessCopy.startTitle", { code }),
  startWarn: (checks: string) =>
    t("web.readiness-copy.readinessCopy.startWarn", { checks }),
  startAnyway: t("web.readiness-copy.readinessCopy.startAnyway"),
  dontStart: t("web.readiness-copy.readinessCopy.dontStart"),
  startHeldTitle: (code: string) =>
    t("web.readiness-copy.readinessCopy.startHeldTitle", { code }),
  startHeld: (others: string | null) =>
    t("web.readiness-copy.readinessCopy.startHeld.2", {
      value: others
        ? t("web.readiness-copy.readinessCopy.startHeld", { others })
        : "",
    }),
  close: t("web.readiness-copy.readinessCopy.close"),
  started: (code: string) =>
    t("web.readiness-copy.readinessCopy.started", { code }),

  refused: {
    work_order_permit_not_met: (code: string) =>
      t("web.readiness-copy.readinessCopy.refused.work_order_permit_not_met", {
        code,
      }),
    work_order_readiness_not_applicable: (code: string) =>
      t(
        "web.readiness-copy.readinessCopy.refused.work_order_readiness_not_applicable",
        { code },
      ),
    work_order_readiness_choice_status: (code: string) =>
      t(
        "web.readiness-copy.readinessCopy.refused.work_order_readiness_choice_status",
        { code },
      ),
    work_order_readiness_not_assigned: (code: string) =>
      t(
        "web.readiness-copy.readinessCopy.refused.work_order_readiness_not_assigned",
        { code },
      ),
  },
  noConnection: t("web.readiness-copy.readinessCopy.noConnection"),
} as const;
