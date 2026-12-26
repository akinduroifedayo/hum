import { t } from "@hum/i18n/web";
import {
  dayLabel,
  isoWeekday,
  type ReadinessCheckName,
  WEEKDAY_SHORT,
  workOrderStatusLabels,
} from "@hum/session";
import type { FinishMark, QueueGroupKey } from "./queue-groups.ts";
import type { RowState } from "./row-state.ts";

export function groupWord(key: QueueGroupKey): string {
  switch (key) {
    case "late":
      return t("web.orderPage.group.late");
    case "today":
      return t("web.orderPage.group.today");
    case "thisWeek":
      return t("web.orderPage.group.thisWeek");
    case "nextWeek":
      return t("web.orderPage.group.nextWeek");
    case "later":
      return t("web.orderPage.group.later");
  }
}

/** `14 h late`, `14:30`, `Tue 29`, or `Tue 12 Jan` when the month is needed. */
export function finishWords(mark: FinishMark): string {
  switch (mark.kind) {
    case "late":
      return mark.hours === 0
        ? t("web.orderPage.justLate")
        : t("web.orderPage.hoursLate", { hours: mark.hours });
    case "clock":
      return mark.clock;
    case "day":
      return mark.far
        ? dayLabel(mark.day)
        : `${WEEKDAY_SHORT[isoWeekday(mark.day) - 1]} ${Number(mark.day.slice(8))}`;
  }
}

function checkWord(check: ReadinessCheckName): string {
  switch (check) {
    case "parts_kitted":
      return t("web.register.kit");
    case "machine_available":
      return t("web.register.machine");
    case "permit_or_lockout":
      return t("web.register.permit");
    case "tools_or_contractor_booked":
      return t("web.register.tools");
  }
}

export function rowStateWord(state: RowState): string {
  switch (state.kind) {
    case "status":
      return workOrderStatusLabels[state.status];
    case "approval":
      return state.mark.text;
    case "needsDay":
      return t("web.orderPage.needsDay");
    case "checks":
      return t("web.orderPage.checks", { count: state.count });
    case "check":
      return checkWord(state.check);
    case "breakIn":
      return t("web.orderPage.breakIn");
  }
}
