import { t } from "@hum/i18n/mobile";
import {
  NO_CREW,
  type PmComplianceAnswer,
  type PmComplianceBreakdownKind,
  type PmComplianceCycle,
  type PmComplianceCycleStatus,
  type PmComplianceFilterField,
  type PmComplianceFilters,
  type PmComplianceNumber,
  type PmComplianceOffPeriod,
  type PmCompliancePerson,
  type PmCompliancePresentation,
  type PmComplianceState,
  type PmComplianceSubset,
  type PmComplianceSwitchedOff,
  type PmComplianceTotals,
  type PmCycleOutcome,
  type PmRecoveryRow,
  pmComplianceBreakdown,
  pmComplianceCycleLine,
  pmComplianceFilterFields,
  pmComplianceGroupCode,
  sitePhotoTime,
} from "@hum/session";
import { numberText, readingText } from "../meters/copy.ts";
import { pmCopy } from "../pms/copy.ts";
import type { PmComplianceGroup, PmComplianceRange } from "./model.ts";

const days = new Map<boolean, Intl.DateTimeFormat>();

export function dayText(day: string, year = true): string {
  let format = days.get(year);
  if (!format) {
    format = new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      // i18n-ignore: an Intl option
      ...(year && { year: "numeric" }),
      timeZone: "UTC",
    });
    days.set(year, format);
  }
  return format.format(new Date(`${day}T00:00:00Z`));
}

export function datesText(from: string, to: string): string {
  if (from === to) return dayText(to);
  return t("mobile.pm-compliance.dates", {
    from: dayText(from, from.slice(0, 4) !== to.slice(0, 4)),
    to: dayText(to),
  });
}

export function rangeText(range: PmComplianceRange): string {
  return range.kind === "days"
    ? t("mobile.pm-compliance.lastDays", { count: range.days })
    : datesText(range.from, range.to);
}

export function groupName(group: PmComplianceSubset): string {
  switch (group.kind) {
    case "crew":
      return group.crew?.name ?? t("mobile.pm-compliance.noCrew");
    case "asset":
      return group.asset.name;
    case "location":
      return group.location?.name ?? t("mobile.pm-compliance.noLocation");
    case "plan":
      return group.plan.name;
  }
}

function groupInline(group: PmComplianceGroup): string {
  if (group.kind === "site")
    return group.part
      ? t("mobile.pm-compliance.partOfSite")
      : t("mobile.pm-compliance.wholeSite");
  const code = pmComplianceGroupCode(group);
  const name = groupName(group);
  return code ? `${name} · ${code}` : name;
}

export function breakdownText(
  kind: PmComplianceBreakdownKind,
  shown: number,
  total: number,
) {
  switch (kind) {
    case "asset":
      return {
        title: t("mobile.pm-compliance.byAsset"),
        find: t("mobile.pm-compliance.findAsset"),
        note: t("mobile.pm-compliance.assetNote", { shown, total }),
        showAll: t("mobile.pm-compliance.showAll", { total }),
      };
    case "location":
      return {
        title: t("mobile.pm-compliance.byLocation"),
        find: t("mobile.pm-compliance.findLocation"),
        note: t("mobile.pm-compliance.locationNote", { shown, total }),
        showAll: t("mobile.pm-compliance.showAllLocations", { total }),
      };
    case "plan":
      return {
        title: t("mobile.pm-compliance.byPm"),
        find: t("mobile.pm-compliance.findPm"),
        note: t("mobile.pm-compliance.pmNote", { shown, total }),
        showAll: t("mobile.pm-compliance.showAllPms", { total }),
      };
  }
}

export function siteText(site: string, part = false): string {
  return part
    ? t("mobile.pm-compliance.partScope", { site })
    : t("mobile.pm-compliance.siteScope", { site });
}

export function filterFieldText(field: PmComplianceFilterField): {
  label: string;
  all: string;
} {
  switch (field) {
    case "crew":
      return {
        label: t("mobile.pm-compliance.filters.crew"),
        all: t("mobile.pm-compliance.filters.allCrews"),
      };
    case "asset":
      return {
        label: t("mobile.pm-compliance.filters.asset"),
        all: t("mobile.pm-compliance.filters.allAssets"),
      };
    case "location":
      return {
        label: t("mobile.pm-compliance.filters.location"),
        all: t("mobile.pm-compliance.filters.allLocations"),
      };
    case "plan":
      return {
        label: t("mobile.pm-compliance.filters.plan"),
        all: t("mobile.pm-compliance.filters.allPlans"),
      };
  }
}

/** What a filter can pick: only what the report already shows this person. */
export function filterChoices(
  field: PmComplianceFilterField,
  answer: PmComplianceAnswer | null,
): { id: string; label: string; detail?: string }[] {
  if (!answer) return [];
  if (field === "crew")
    return answer.crews.map(({ crew }) => ({
      id: crew?.id ?? NO_CREW,
      label: groupName({ kind: field, crew }),
    }));
  return pmComplianceBreakdown(answer, field).map(({ id, code, group }) => ({
    id,
    label: groupName(group),
    ...(code ? { detail: code } : {}),
  }));
}

export function presentationText(
  presentation: PmCompliancePresentation,
): string {
  switch (presentation) {
    case "headline":
      return t("mobile.pm-compliance.showFirst.headline");
    case "timeline":
      return t("mobile.pm-compliance.showFirst.timeline");
    case "comparison":
      return t("mobile.pm-compliance.showFirst.comparison");
  }
}

/** Each filter in use, named from the report it was read with. */
export function filterLines(
  filters: PmComplianceFilters,
  answer: PmComplianceAnswer | null,
): { field: PmComplianceFilterField; label: string; value: string }[] {
  const nameOf = (field: PmComplianceFilterField, id: string) => {
    if (id === "none")
      return field === "crew"
        ? t("mobile.pm-compliance.noCrew")
        : t("mobile.pm-compliance.noLocation");
    if (!answer) return t("mobile.pm-compliance.filters.unread");
    const found =
      field === "crew"
        ? answer.crews.find(({ crew }) => crew?.id === id)?.crew
        : field === "asset"
          ? answer.assets.find(({ asset }) => asset.id === id)?.asset
          : field === "location"
            ? answer.locations?.find(({ location }) => location?.id === id)
                ?.location
            : answer.plans?.find(({ plan }) => plan.id === id)?.plan;
    return found?.name ?? t("mobile.pm-compliance.filters.gone");
  };
  return pmComplianceFilterFields.flatMap((field) => {
    const id = filters[field];
    return id === null
      ? []
      : [
          {
            field,
            label: filterFieldText(field).label,
            value: nameOf(field, id),
          },
        ];
  });
}

export function cyclesText(count: number): string {
  return t("mobile.pm-compliance.cycles", { count });
}

export function rateText(rate: number): string {
  return t("mobile.pm-compliance.rate", { rate });
}

export function targetText(target: number): string {
  return t("mobile.pm-compliance.targetAtLeast", { target });
}

export function stateText(state: PmComplianceState): string | null {
  switch (state) {
    case "below_target":
      return t("mobile.pm-compliance.belowTarget");
    case "on_target":
      return t("mobile.pm-compliance.onTarget");
    case "no_target_set":
      return t("mobile.pm-compliance.noTargetSet");
    case "no_data":
      return null;
  }
}

export function spokenNumber(
  rate: number,
  target: number | null,
  state: PmComplianceState,
  part = false,
): string {
  if (part) return t("mobile.pm-compliance.spokenPart", { rate });
  const words = stateText(state);
  return target === null || words === null
    ? t("mobile.pm-compliance.spokenNoTarget", { rate })
    : t("mobile.pm-compliance.spokenWithState", { rate, target, state: words });
}

export function doneOnTimeText(totals: PmComplianceTotals): string {
  return t("mobile.pm-compliance.doneOnTime", {
    onTime: totals.counts.on_time,
    count: totals.due,
  });
}

export function moreText(count: number): string {
  return t("mobile.pm-compliance.more.summary", { count });
}

export function homeDetail(totals: PmComplianceTotals): string {
  return t("mobile.pm-compliance.home.detail", {
    onTime: totals.counts.on_time,
    count: totals.due,
  });
}

export function nothingDueText(
  totals: PmComplianceTotals,
  range: { from: string; to: string },
): string {
  const { paused, switched_off: off } = totals.counts;
  const left =
    paused > 0 && off > 0
      ? t("mobile.pm-compliance.leftBoth", { count: paused + off })
      : paused > 0
        ? t("mobile.pm-compliance.leftPaused", { count: paused })
        : off > 0
          ? t("mobile.pm-compliance.leftOff", { count: off })
          : null;
  return [
    t("mobile.pm-compliance.nothingDueBody", {
      from: dayText(
        range.from,
        range.from.slice(0, 4) !== range.to.slice(0, 4),
      ),
      to: dayText(range.to),
    }),
    left,
  ]
    .filter((part): part is string => part !== null)
    .join(" ");
}

export function countedNote(due: number): string {
  return t("mobile.pm-compliance.countedNote", { count: due });
}

export function leftOutNote(left: number, due: number): string {
  if (due === 0) return cyclesText(left);
  return t("mobile.pm-compliance.leftOutNote", {
    cycles: cyclesText(left),
    due,
  });
}

export function groupRowText(totals: PmComplianceTotals): string {
  const onTime = t("mobile.pm-compliance.rowOnTime", {
    onTime: totals.counts.on_time,
    due: totals.due,
  });
  return totals.left_out > 0
    ? `${onTime} · ${t("mobile.pm-compliance.rowLeftOut", { count: totals.left_out })}`
    : onTime;
}

export function outcomeText(outcome: PmCycleOutcome): string {
  return pmCopy.outcomes[outcome];
}

export function cyclesTitle(number: PmComplianceNumber): string {
  switch (number) {
    case "due":
      return t("mobile.pm-compliance.cyclesTitle.due");
    case "on_time":
      return t("mobile.pm-compliance.cyclesTitle.on_time");
    case "early":
      return t("mobile.pm-compliance.cyclesTitle.early");
    case "late":
      return t("mobile.pm-compliance.cyclesTitle.late");
    case "overdue":
      return t("mobile.pm-compliance.cyclesTitle.overdue");
    case "skipped":
      return t("mobile.pm-compliance.cyclesTitle.skipped");
    case "paused":
      return t("mobile.pm-compliance.cyclesTitle.paused");
    case "switched_off":
      return t("mobile.pm-compliance.cyclesTitle.switched_off");
  }
}

export function cyclesNote(number: PmComplianceNumber, metric: string): string {
  switch (number) {
    case "due":
      return metric;
    case "late":
      return t("mobile.pm-compliance.lateNote");
    case "on_time":
      return t("mobile.pm-compliance.note.on_time");
    case "early":
      return t("mobile.pm-compliance.note.early");
    case "overdue":
      return t("mobile.pm-compliance.note.overdue");
    case "skipped":
      return t("mobile.pm-compliance.note.skipped");
    case "paused":
      return t("mobile.pm-compliance.note.paused");
    case "switched_off":
      return t("mobile.pm-compliance.note.switched_off");
  }
}

export function cyclesSub(
  count: number,
  group: PmComplianceGroup,
  range: { from: string; to: string },
): string {
  return t("mobile.pm-compliance.cyclesSub", {
    cycles: cyclesText(count),
    group: groupInline(group),
    dates: datesText(range.from, range.to),
  });
}

export function personText(person: PmCompliancePerson): string {
  return person.role
    ? t("mobile.pm-compliance.personRole", {
        name: person.name,
        role: person.role,
      })
    : person.name;
}

export function atText(at: string | number, timeZone: string): string {
  return sitePhotoTime(new Date(at), timeZone);
}

export function quoteText(text: string): string {
  return t("mobile.pm-compliance.quote", { text });
}

export function loadedText(savedAt: number, timeZone: string): string {
  return t("mobile.pm-compliance.loaded", { at: atText(savedAt, timeZone) });
}

export function cycleMeta(c: PmComplianceCycle): string[] {
  const due = pmComplianceCycleLine(c).due;
  return [
    c.pm.number,
    c.asset.name,
    c.crew?.name ?? t("mobile.pm-compliance.noCrew"),
    due === null
      ? null
      : "day" in due
        ? t("mobile.pm-compliance.dueOn", { date: dayText(due.day) })
        : t("mobile.pm-compliance.dueAt", { reading: due.reading }),
  ].filter((part): part is string => part !== null);
}

export function statusText(
  status: PmComplianceCycleStatus,
  timeZone: string,
): string {
  switch (status.kind) {
    case "late_done": {
      const date = dayText(status.done_on, false);
      const after = status.days_after_window;
      return after === null
        ? t("mobile.pm-compliance.status.lateDone", { date })
        : t("mobile.pm-compliance.status.lateDoneAfter", {
            date,
            count: after,
          });
    }
    case "late_open":
      return status.window_closed_on === null
        ? t("mobile.pm-compliance.status.lateOpen")
        : t("mobile.pm-compliance.status.lateOpenClosed", {
            date: dayText(status.window_closed_on, false),
          });
    case "done":
      return t("mobile.pm-compliance.status.done", {
        outcome: outcomeText(status.outcome),
        date: dayText(status.done_on, false),
      });
    case "act":
      return [
        status.imported
          ? t("mobile.pm-compliance.off.imported")
          : outcomeText(status.outcome),
        status.by ? personText(status.by) : null,
        status.at ? atText(status.at, timeZone) : null,
      ]
        .filter((part): part is string => part !== null)
        .join(" · ");
    case "plain":
      return outcomeText(status.outcome);
  }
}

export function floatsText(): string {
  return t("mobile.pm-compliance.status.floats");
}

export function routeText(asset: string): string {
  return t("mobile.pm-compliance.status.route", { asset });
}

export function offNote(pms: number, cycles: number): string {
  return t("mobile.pm-compliance.off.note", {
    pms: t("mobile.pm-compliance.off.pms", { count: pms }),
    cycles: cyclesText(cycles),
  });
}

export function offMeta(row: PmComplianceSwitchedOff): string[] {
  return [
    row.pm.number,
    row.asset?.name ?? null,
    cyclesText(row.cycles),
  ].filter((part): part is string => part !== null);
}

export function offPeriodText(
  period: PmComplianceOffPeriod,
  timeZone: string,
): string {
  const who = period.imported
    ? t("mobile.pm-compliance.off.imported")
    : period.by
      ? personText(period.by)
      : null;
  return [who, atText(period.at, timeZone)]
    .filter((part): part is string => part !== null)
    .join(" · ");
}

const readingIn = (unit: string | null) => (value: number) =>
  unit ? readingText(value, unit) : numberText(value);

export function recoveryStatusText({ status, window: w }: PmRecoveryRow) {
  if (w.kind === "time") {
    const through = { date: dayText(w.through) };
    if (status === "late") return t("mobile.pm-recovery.late", through);
    if (status === "upcoming")
      return t("mobile.pm-recovery.upcoming", { date: dayText(w.from) });
    return t("mobile.pm-recovery.atRisk", through);
  }
  const reading = readingIn(w.unit);
  switch (status) {
    case "late":
      return t("mobile.pm-recovery.lateAt", { reading: reading(w.through) });
    case "at_risk":
      return t("mobile.pm-recovery.atRiskAt", { reading: reading(w.through) });
    case "upcoming":
      return t("mobile.pm-recovery.upcomingAt", { reading: reading(w.from) });
    case null:
      return t("mobile.pm-recovery.readingNeeded", {
        from: numberText(w.from),
        through: reading(w.through),
      });
  }
}

export function recoveryMeta({ pm, window: w }: PmRecoveryRow): string[] {
  const reading = readingIn(w.kind === "meter" ? w.unit : null);
  return [
    pm.number,
    w.kind === "time"
      ? t("mobile.pm-compliance.dueOn", { date: dayText(w.due_on) })
      : t("mobile.pm-recovery.dueAt", { reading: reading(w.due) }),
    w.kind === "meter" && w.reading !== null
      ? t("mobile.pm-recovery.lastConfirmed", { reading: reading(w.reading) })
      : null,
  ].filter((part): part is string => part !== null);
}

export function recoveryMissingText(row: PmRecoveryRow): string | null {
  if (!row.missing_reading) return null;
  return row.window.kind === "meter"
    ? t("mobile.pm-recovery.missingReading")
    : t("mobile.pm-recovery.missingReadingDated");
}

export const recoveryCopy = {
  title: t("mobile.pm-recovery.title"),
  note: t("mobile.pm-recovery.note"),
  noneTitle: t("mobile.pm-recovery.noneTitle"),
  none: t("mobile.pm-recovery.none"),
  failed: t("mobile.pm-recovery.failed"),
  failedBody: t("mobile.pm-recovery.failedBody"),
  offlineBody: t("mobile.pm-recovery.offlineBody"),
};

export const complianceCopy = {
  title: t("mobile.pm-compliance.title"),
  chooseDates: t("mobile.pm-compliance.chooseDates"),
  rangeTitle: t("mobile.pm-compliance.rangeTitle"),
  tryAgain: pmCopy.tryAgain,
  rangeLabel: (range: string) =>
    t("mobile.pm-compliance.rangeLabel", { range }),
  howCounted: t("mobile.pm-compliance.howCounted"),
  nothingDue: t("mobile.pm-compliance.nothingDueTitle"),
  changeRange: t("mobile.pm-compliance.changeRange"),
  counted: t("mobile.pm-compliance.counted"),
  leftOut: t("mobile.pm-compliance.leftOut"),
  byCrew: t("mobile.pm-compliance.byCrew"),
  crewNote: t("mobile.pm-compliance.crewNote"),
  offTitle: t("mobile.pm-compliance.off.title"),
  cyclesFailed: t("mobile.pm-compliance.cyclesFailed"),
  cyclesFailedBody: t("mobile.pm-compliance.cyclesFailedBody"),
  cyclesOffline: t("mobile.pm-compliance.cyclesOffline"),
  cyclesNone: t("mobile.pm-compliance.cyclesNone"),
  loading: t("mobile.pm-compliance.loading"),
  loadFailedPill: t("mobile.pm-compliance.loadFailedPill"),
  loadFailed: t("mobile.pm-compliance.loadFailed"),
  errorBody: (range: string) => t("mobile.pm-compliance.errorBody", { range }),
  offline: t("mobile.pm-compliance.offline"),
  offlineNothing: t("mobile.pm-compliance.offlineNothing"),
  announce: (range: string, rate: number | null) =>
    rate === null
      ? t("mobile.pm-compliance.announceNothing", { range })
      : t("mobile.pm-compliance.announce", { range, rate }),
  accessTitle: t("mobile.pm-compliance.accessTitle"),
  accessBody: t("mobile.pm-compliance.accessBody"),
  first: t("mobile.pm-compliance.choose.first"),
  last: t("mobile.pm-compliance.choose.last"),
  apply: t("mobile.pm-compliance.choose.apply"),
  useDate: t("mobile.pm-compliance.choose.useDate"),
  datesProblem: {
    missing: t("mobile.pm-compliance.choose.missing"),
    after_today: t("mobile.pm-compliance.choose.afterToday"),
    after_to: t("mobile.pm-compliance.choose.afterTo"),
  },
  openOrder: (code: string) => t("mobile.pmHistory.openOrder", { code }),
  openReport: t("mobile.pm-compliance.home.openReport"),
  filters: t("mobile.pm-compliance.filters.title"),
  filtersNote: t("mobile.pm-compliance.filters.note"),
  showFirst: t("mobile.pm-compliance.showFirst"),
  saveView: t("mobile.pm-compliance.views.open"),
  save: t("mobile.pm-compliance.views.save"),
  saves: t("mobile.pm-compliance.views.saves"),
  viewSaved: (name: string) => t("mobile.pm-compliance.views.saved", { name }),
};
