import { t } from "@hum/i18n/web";
import {
  type PmCycleOutcome,
  type PmField,
  type PmFieldProblem,
  type PmNext,
  type PmPausedBy,
  type PmStateFilter,
  type PmTolerance,
  pmPercent,
} from "@hum/session";
import { type PmHappened, type PmStateKind, pmDayText } from "./pms-model.ts";

export function countText(count: number) {
  return count === 1
    ? t("web.pms.countOne", { count })
    : t("web.pms.countMany", { count });
}

export function intervalText(days: number) {
  return days === 1
    ? t("web.pms.everyOne", { count: days })
    : t("web.pms.everyMany", { count: days });
}

export function daysText(days: number) {
  return days === 1
    ? t("web.pms.daysOne", { count: days })
    : t("web.pms.daysMany", { count: days });
}

export function filterText(filter: PmStateFilter) {
  switch (filter) {
    case "all":
      return t("web.pms.filter.all");
    case "on":
      return t("web.pms.filter.on");
    case "paused":
      return t("web.pms.filter.paused");
    case "switched_off":
      return t("web.pms.filter.switched_off");
    case "ended":
      return t("web.pms.filter.ended");
  }
}

export function stateText(kind: PmStateKind) {
  switch (kind) {
    case "next_due":
      return t("web.pms.state.next_due");
    case "awaiting_completion":
      return t("web.pms.state.awaiting_completion");
    case "not_scheduled":
      return t("web.pms.state.not_scheduled");
    case "paused":
      return t("web.pms.state.paused");
    case "switched_off":
      return t("web.pms.state.switched_off");
    case "ended":
      return t("web.pms.state.ended");
  }
}

export function outcomeText(outcome: PmCycleOutcome) {
  switch (outcome) {
    case "on_time":
      return t("web.pms.outcome.on_time");
    case "early":
      return t("web.pms.outcome.early");
    case "late":
      return t("web.pms.outcome.late");
    case "overdue":
      return t("web.pms.outcome.overdue");
    case "skipped":
      return t("web.pms.outcome.skipped");
    case "paused":
      return t("web.pms.outcome.paused");
    case "switched_off":
      return t("web.pms.outcome.switched_off");
  }
}

/** The next due point, or why there is none, in words. */
export function nextText(next: PmNext, today: string) {
  switch (next.kind) {
    case "date":
      return pmDayText(next.due_on, today);
    case "after_completion":
      return t("web.pms.next.after_completion");
    case "switched_off":
      return t("web.pms.next.switched_off");
    case "ended":
      return t("web.pms.next.ended");
    case "not_scheduled":
      return t("web.pms.next.not_scheduled");
  }
}

export function withOrder(text: string, code: string | null) {
  return code ? t("web.pms.withOrder", { text, code }) : text;
}

export function happenedText(happened: PmHappened, today: string) {
  switch (happened.kind) {
    case "completed":
      return withOrder(
        t("web.pms.happenedCompleted", {
          date: pmDayText(happened.on, today),
        }),
        happened.order,
      );
    case "skipped": {
      const text = happened.reason ?? t("web.pms.happenedSkipped");
      return happened.order
        ? t("web.pms.happenedCancelled", { text, code: happened.order })
        : text;
    }
    case "paused": {
      const text = happened.reason ?? t("web.pms.happenedPaused");
      return happened.order
        ? t("web.pms.happenedCancelled", { text, code: happened.order })
        : text;
    }
    case "overdue":
      return t("web.pms.happenedOverdue");
    case "switched_off":
      return t("web.pms.happenedSwitchedOff");
  }
}

export function toleranceText(tolerance: PmTolerance) {
  const percent = pmPercent(tolerance.share);
  return tolerance.source === "site"
    ? t("web.pms.toleranceSite", { percent })
    : t("web.pms.tolerancePm", { percent });
}

export function pausedText(by: PmPausedBy) {
  return by === "in_storage"
    ? t("web.pms.pausedInStorage")
    : t("web.pms.pausedOutOfService");
}

export function pausedStateText(by: PmPausedBy) {
  return by === "in_storage"
    ? t("web.pms.skipPausedState.in_storage")
    : t("web.pms.skipPausedState.out_of_service");
}

export function hoursText(hours: number) {
  return t("web.pms.hours", {
    hours: new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(
      hours,
    ),
  });
}

/** An inline field error, in words. */
export function problemText(
  field: PmField,
  problem: PmFieldProblem,
  leadMax: number | null,
) {
  switch (problem) {
    case "blank":
      if (field === "asset_id") return t("web.pms.problem.asset_id");
      if (field === "title") return t("web.pms.problem.title.blank");
      if (field === "start_on") return t("web.pms.problem.not_a_date");
      return t("web.pms.problem.blank_days");
    case "too_long":
      return t("web.pms.problem.title.too_long");
    case "not_whole_days":
      return t("web.pms.problem.not_whole_days");
    case "interval_not_positive":
      return t("web.pms.problem.interval_not_positive");
    case "lead_not_shorter": {
      const count = (leadMax ?? 0) + 1;
      return count === 1
        ? t("web.pms.problem.lead_not_shorterOne", { count })
        : t("web.pms.problem.lead_not_shorterMany", { count });
    }
    case "too_far":
      return t("web.pms.problem.too_far");
    case "not_a_date":
      return t("web.pms.problem.not_a_date");
    case "not_hours":
      return t("web.pms.problem.not_hours");
    case "share_out_of_range":
      return t("web.pms.problem.share_out_of_range");
  }
}
