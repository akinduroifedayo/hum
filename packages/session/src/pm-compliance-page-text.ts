import { t } from "@hum/i18n/session";
import type { CriticalityLevel } from "./asset-types.ts";
import type { PmComplianceCycle } from "./pm-compliance.ts";
import type {
  PmCoverageAnswer,
  PmCoverageException,
  PmCoverageMachine,
} from "./pm-coverage.ts";
import type { PmExceptionNotice } from "./pm-coverage-exception.ts";
import {
  type PmCoverageTab,
  type PmGapReason,
  pmGapReason,
} from "./pm-coverage-view.ts";
import {
  type PmDueFacts,
  type PmDueTab,
  type PmMarkKind,
  type PmMissedKind,
  type PmWeek,
  pmMarkDue,
  pmMarkKind,
} from "./pm-due-work.ts";
import { siteToday } from "./schedule.ts";
import { siteClock } from "./sites.ts";

/** The words of the PM compliance page that web and phone share (#1709). */

const formats = new Map<boolean, Intl.DateTimeFormat>();
/** `24 Dec`, or `24 Dec 2025` away from `today`'s year. */
export function pmPageDay(day: string, today?: string): string {
  const year = today !== undefined && day.slice(0, 4) !== today.slice(0, 4);
  let format = formats.get(year);
  if (!format) {
    format = new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      // i18n-ignore: an Intl option
      ...(year && { year: "numeric" }),
      timeZone: "UTC",
    });
    formats.set(year, format);
  }
  return format.format(new Date(`${day}T00:00:00Z`));
}

/** `7 to 13 Dec`, `30 Nov to 6 Dec`, or one day. */
export function pmPageDays(
  { from, to }: { from: string; to: string },
  today?: string,
): string {
  if (from === to) return pmPageDay(to, today);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  return t("session.pm-page.days", {
    from: sameMonth ? String(Number(from.slice(8))) : pmPageDay(from, today),
    to: pmPageDay(to, today),
  });
}

/** The range's days in full, `30 Nov to 29 Dec`. */
export const pmPageRange = (range: {
  from: string;
  to: string;
  today: string;
}): string =>
  range.from === range.to
    ? pmPageDay(range.to, range.today)
    : t("session.pm-page.days", {
        from: pmPageDay(range.from, range.today),
        to: pmPageDay(range.to, range.today),
      });

const moment = (at: string, zone: string, today?: string): string =>
  t("session.pm-page.moment", {
    day: pmPageDay(siteToday(new Date(at), zone), today),
    time: siteClock(at, zone),
  });

const count = (n: number, one: () => string, many: () => string) =>
  n === 1 ? one() : many();

export const pmPageText = {
  dueTitle: () => t("session.pm-page.due.title"),
  dueDates: (dates: string) => t("session.pm-page.due.dates", { dates }),
  coverTitle: () => t("session.pm-page.cover.title"),
  coverNow: ({ as_of }: Pick<PmCoverageAnswer, "as_of">) =>
    t("session.pm-page.cover.now", {
      moment: moment(as_of.at, as_of.time_zone),
    }),
  coverLive: () => t("session.pm-page.cover.live"),
  bothFilter: () => t("session.pm-page.bothFilter"),
  search: () => t("session.pm-page.search"),
  crewAndPm: () => t("session.pm-page.crewAndPm"),
  onTime: () => t("session.pm-page.onTime"),
  onTimeBeside: () => t("session.pm-page.onTimeBeside"),
  notOnTime: () => t("session.pm-page.notOnTime"),
  cyclesUnder: (due: number) =>
    count(
      due,
      () => t("session.pm-page.cycleUnder"),
      () => t("session.pm-page.cyclesUnder"),
    ),
  ofInService: (n: number) =>
    t("session.pm-page.cover.ofInService", { count: n }),
  atA: (n: number) => t("session.pm-page.cover.atA", { count: n }),
  allCovered: () => t("session.pm-page.cover.allCovered"),
  noMachines: () => t("session.pm-page.cover.noMachines"),
  coverFoot: ({ counts }: Pick<PmCoverageAnswer, "counts">) =>
    `${t("session.pm-page.cover.covered", { count: counts.covered })} · ${count(
      counts.excepted,
      () => t("session.pm-page.cover.exception"),
      () => t("session.pm-page.cover.exceptions", { count: counts.excepted }),
    )}`,
  showMissed: (n: number) => t("session.pm-page.showMissed", { count: n }),
  showGaps: (n: number) => t("session.pm-page.showGaps", { count: n }),
  noneMissed: () => t("session.pm-page.noneMissed"),
  /** Said when `Show the N` has landed. */
  shownMissed: (n: number) =>
    count(
      n,
      () => t("session.pm-page.shownMissedOne"),
      () => t("session.pm-page.shownMissed", { count: n }),
    ),
  shownGaps: (n: number) =>
    count(
      n,
      () => t("session.pm-page.shownGapsOne"),
      () => t("session.pm-page.shownGaps", { count: n }),
    ),
  machinesTitle: () => t("session.pm-page.machines.title"),
  dueWorkTitle: () => t("session.pm-page.work.title"),
  byDate: () => t("session.pm-page.byDate"),
  byWeek: () => t("session.pm-page.byWeek"),
  view: () => t("session.pm-page.view"),
  soFar: () => t("session.pm-page.soFar"),
  allOnTime: () => t("session.pm-page.allOnTime"),
  onTimeOf: (on_time: number, due: number) =>
    due === 0
      ? t("session.pm-page.noneDue")
      : t("session.pm-page.onTimeOf", { onTime: on_time, due }),
  more: () => t("session.pm-page.more"),
  how: () => t("session.pm-page.how"),
  cycles: () => t("session.pm-page.cycles"),
  byCrew: () => t("session.pm-page.byCrew"),
  byAsset: () => t("session.pm-page.byAsset"),
  switchedOff: () => t("session.pm-page.switchedOff"),
  attention: () => t("session.pm-page.attention"),
  noneHere: () => t("session.pm-page.noneHere"),
  noMatch: (query: string) =>
    t("session.pm-page.noMatch", { query: query.trim() }),
  scope: () => t("session.pm-page.scope.title"),
  /** `All assets · All locations · applies to both sections`. */
  scopeLine: (asset: string | null, location: string | null) =>
    [
      asset ?? t("session.pm-page.scope.allAssets"),
      location ?? t("session.pm-page.scope.allLocations"),
      t("session.pm-page.scope.both"),
    ].join(" · "),
  weekStarting: () => t("session.pm-page.weekStarting"),
  earlierWeeks: () => t("session.pm-page.earlierWeeks"),
  laterWeeks: () => t("session.pm-page.laterWeeks"),
  ofDue: (due: number) => t("session.pm-page.ofDue", { due }),
  needsConnection: () => t("session.pm-page.needsConnection"),
  target: (target: number) => t("session.pm-page.target", { target }),
  showAllMachines: (n: number) =>
    t("session.pm-page.showAllMachines", { count: n }),
  showAllWork: (n: number) => t("session.pm-page.showAllWork", { count: n }),
  shownOf: (shown: number, total: number) =>
    t("session.pm-page.shownOf", { shown, total }),
  openMachine: (machine: string) =>
    t("session.pm-page.openMachine", { machine }),
  openOrder: (code: string) => t("session.pm-page.openOrder", { code }),
  noLocation: () => t("session.pm-page.noLocation"),
  moreActions: () => t("session.pm-page.moreActions"),
  /** The doughnut in words, for a screen reader. */
  summary: ({ totals, missed }: Pick<PmDueFacts, "totals" | "missed">) =>
    t("session.pm-page.summary", {
      onTime: totals.counts.on_time,
      due: totals.due,
      rate: totals.rate ?? 0,
      missed,
    }),
  coverFailed: () => t("session.pm-page.coverFailed"),
  coverFailedBody: () => t("session.pm-page.coverFailedBody"),
  workFailed: () => t("session.pm-page.workFailed"),
  coverLoading: () => t("session.pm-page.coverLoading"),
  workLoading: () => t("session.pm-page.workLoading"),
};

export const pmScopeText = {
  assets: () => t("session.pm-page.scope.assets"),
  locations: () => t("session.pm-page.scope.locations"),
  crew: () => t("session.pm-page.scope.crew"),
  pm: () => t("session.pm-page.scope.pm"),
  all: () => t("session.pm-page.scope.all"),
  clear: () => t("session.pm-page.scope.clear"),
};

/** The tables' column heads. */
export const pmColumnText = {
  machine: () => t("session.pm-page.col.machine"),
  code: () => t("session.pm-page.col.code"),
  criticality: () => t("session.pm-page.col.criticality"),
  location: () => t("session.pm-page.col.location"),
  due: () => t("session.pm-page.col.due"),
  pm: () => t("session.pm-page.col.pm"),
  outcome: () => t("session.pm-page.col.outcome"),
  order: () => t("session.pm-page.col.order"),
};

export function pmLevelText(level: CriticalityLevel | null): string {
  return level === null
    ? t("session.pm-page.level.none")
    : t("session.pm-page.level.at", { level });
}

/** `3 machines with no active PM at criticality A`, for a screen reader. */
export const pmBarText = (level: CriticalityLevel | null, n: number): string =>
  t("session.pm-page.level.spoken", { level: pmLevelText(level), count: n });

export function pmCoverageTabText(tab: PmCoverageTab): string {
  switch (tab) {
    case "gap":
      return t("session.pm-page.tab.gap");
    case "excepted":
      return t("session.pm-page.tab.excepted");
    case "covered":
      return t("session.pm-page.tab.covered");
    case "all":
      return t("session.pm-page.tab.all");
  }
}

/** The head of the column that says why, for the tab it is in. */
export function pmCoverageWhyText(tab: PmCoverageTab): string {
  switch (tab) {
    case "gap":
      return t("session.pm-page.why.gap");
    case "excepted":
      return t("session.pm-page.why.excepted");
    case "covered":
      return t("session.pm-page.why.covered");
    case "all":
      return t("session.pm-page.why.all");
  }
}

export function pmDueTabText(tab: PmDueTab): string {
  switch (tab) {
    case "missed":
      return t("session.pm-page.tab.missed");
    case "on_time":
      return t("session.pm-page.tab.on_time");
    case "left_out":
      return t("session.pm-page.tab.left_out");
    case "all":
      return t("session.pm-page.tab.all");
  }
}

/** `Not counted: 1 in storage, 1 out of service`, or null with neither. */
export function pmNotCountedText({
  counts: { in_storage, out_of_service },
}: Pick<PmCoverageAnswer, "counts">): string | null {
  const parts = [
    in_storage > 0
      ? t("session.pm-page.inStorage", { count: in_storage })
      : null,
    out_of_service > 0
      ? t("session.pm-page.outOfService", { count: out_of_service })
      : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0
    ? t("session.pm-page.notCounted", { parts: parts.join(", ") })
    : null;
}

function gapWords(reason: PmGapReason): string {
  switch (reason) {
    case "paused":
      return t("session.pm-page.gap.paused");
    case "import":
      return t("session.pm-page.gap.import");
    case "switched_off":
      return t("session.pm-page.gap.switched_off");
    case "type_default":
      return t("session.pm-page.gap.type_default");
    case "ended":
      return t("session.pm-page.gap.ended");
    case "none":
      return t("session.pm-page.gap.none");
  }
}

/** Why nothing looks after it: `PM switched off · 1 more PM`. */
export function pmGapText(machine: Pick<PmCoverageMachine, "plans">): string {
  const { reason, others } = pmGapReason(machine);
  const words = gapWords(reason);
  if (others === 0) return words;
  return `${words} · ${count(
    others,
    () => t("session.pm-page.morePm"),
    () => t("session.pm-page.morePms", { count: others }),
  )}`;
}

/** What looks after it: `Weekly pump check · PM-0012 · 1 more PM`. */
export function pmCoveredText({
  plans,
}: Pick<PmCoverageMachine, "plans">): string {
  const on = plans.filter((p) => p.covers);
  const [first] = on;
  if (!first) return "";
  const more = on.length - 1;
  return [
    first.name,
    first.number,
    more === 0
      ? null
      : count(
          more,
          () => t("session.pm-page.morePm"),
          () => t("session.pm-page.morePms", { count: more }),
        ),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** `Sam Kim, 4 Dec 09:12`. */
export const pmExceptionByText = (
  e: Pick<PmCoverageException, "by_name" | "at">,
  { day, time_zone }: PmCoverageAnswer["as_of"],
): string =>
  t("session.pm-page.exception.by", {
    name: e.by_name,
    moment: moment(e.at, time_zone, day),
  });

const splitWords: Record<
  PmMissedKind,
  (n: { count: number }, short: boolean) => string
> = {
  still_open: (n, short) =>
    short
      ? t("session.pm-page.split.openShort", n)
      : t("session.pm-page.split.open", n),
  overdue: (n) => t("session.pm-page.split.overdue", n),
  late_done: (n, short) =>
    short
      ? t("session.pm-page.split.lateShort", n)
      : t("session.pm-page.split.late", n),
  early: (n) => t("session.pm-page.split.early", n),
  skipped: (n) => t("session.pm-page.split.skipped", n),
};

/** The misses: `2 still open · 3 done late · 1 skipped`, shorter on a phone. */
export const pmSplitText = (
  { split }: Pick<PmDueFacts, "split">,
  short = false,
): string =>
  split
    .map(({ kind, count }) => splitWords[kind]({ count }, short))
    .join(" · ");

/** What a mark means, in the words of the phone's legend. */
export function pmMarkWord(kind: PmMarkKind): string {
  switch (kind) {
    case "on_time":
      return t("session.pm-page.mark.on_time");
    case "early":
      return t("session.pm-page.mark.early");
    case "late_done":
      return t("session.pm-page.mark.late_done");
    case "still_open":
      return t("session.pm-page.mark.still_open");
    case "overdue":
      return t("session.pm-page.mark.overdue");
    case "skipped":
      return t("session.pm-page.mark.skipped");
    case "paused":
      return t("session.pm-page.mark.paused");
    case "switched_off":
      return t("session.pm-page.mark.switched_off");
  }
}

/** An outcome as its word and what follows it: `Late`, `done 27 Dec`. */
export function pmOutcomeWords(
  c: PmComplianceCycle,
  today: string,
): { word: string; rest: string | null } {
  const kind = pmMarkKind(c);
  const done = c.done_on
    ? t("session.pm-page.doneOn", { day: pmPageDay(c.done_on, today) })
    : null;
  switch (kind) {
    case "late_done":
      return {
        word: t("session.pm-page.late"),
        rest: done ?? t("session.pm-page.done"),
      };
    case "still_open":
      return {
        word: t("session.pm-page.late"),
        rest: t("session.pm-page.stillOpen"),
      };
    case "on_time":
    case "early":
      return { word: pmMarkWord(kind), rest: done };
    case "overdue":
      return { word: pmMarkWord(kind), rest: t("session.pm-page.before") };
    case "skipped":
    case "paused":
    case "switched_off":
      return {
        word: pmMarkWord(kind),
        rest: c.imported === true ? t("session.pm-page.fromImport") : c.reason,
      };
  }
}

/** The outcome in one line, `Late · still open`. */
export function pmOutcomeLine(c: PmComplianceCycle, today: string): string {
  const { word, rest } = pmOutcomeWords(c, today);
  return rest === null ? word : `${word} · ${rest}`;
}

/**
 * A phone row's lines under the machine: `Nozzle check · late, done 27 Dec`,
 * or the PM and then its outcome when that has a reason to give.
 */
export function pmRowLines(c: PmComplianceCycle, today: string): string[] {
  const kind = pmMarkKind(c);
  const day = c.done_on ? pmPageDay(c.done_on, today) : null;
  const beside = (outcome: string) => [`${c.pm.name} · ${outcome}`];
  switch (kind) {
    case "on_time":
      return beside(
        day === null
          ? t("session.pm-page.row.onTime")
          : t("session.pm-page.row.onTimeOn", { day }),
      );
    case "early":
      return beside(
        day === null
          ? t("session.pm-page.row.early")
          : t("session.pm-page.row.earlyOn", { day }),
      );
    case "late_done":
      return beside(
        day === null
          ? t("session.pm-page.row.late")
          : t("session.pm-page.row.lateOn", { day }),
      );
    case "still_open":
      return beside(t("session.pm-page.stillOpen"));
    case "overdue":
    case "skipped":
    case "paused":
    case "switched_off":
      return [c.pm.name, pmOutcomeLine(c, today)];
  }
}

/** Its due day, or its reading and the day it ended when a meter governs it. */
export function pmDueText(c: PmComplianceCycle, today: string): string {
  const { day, reading } = pmMarkDue(c);
  return reading === null
    ? pmPageDay(day, today)
    : t("session.pm-page.atReading", {
        reading: new Intl.NumberFormat("en-GB").format(reading),
        day: pmPageDay(day, today),
      });
}

/** A mark in a week: `Late`, `Still open`, `Skipped`, with its day beside it. */
export const pmWeekMarkWord = (kind: PmMarkKind): string =>
  kind === "late_done" ? t("session.pm-page.late") : pmMarkWord(kind);

/** A mark's whole name: `Filler, Nozzle check, late, done 27 Dec, due 24 Dec`. */
export const pmMarkName = (c: PmComplianceCycle, today: string): string =>
  t("session.pm-page.markName", {
    machine: c.asset.name,
    pm: c.pm.name,
    outcome: pmOutcomeLine(c, today).replaceAll(" · ", ", "),
    due: pmDueText(c, today),
  });

/** One of a machine's marks in its row's spoken name. */
export const pmMarkBrief = (c: PmComplianceCycle, today: string): string =>
  t("session.pm-page.markBrief", {
    pm: c.pm.name,
    outcome: pmOutcomeLine(c, today).replaceAll(" · ", ", "),
    due: pmDueText(c, today),
  });

const monthFormat = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  timeZone: "UTC",
});
/**
 * A week's narrow head: the day it starts and its month. A week cut short
 * names both its ends, `2-6`; one with today in it says `so far` instead.
 */
export function pmWeekHead(week: PmWeek): { day: string; under: string } {
  if (week.so_far)
    return { day: pmPageDay(week.from), under: t("session.pm-page.soFar") };
  const number = (day: string) => String(Number(day.slice(8)));
  const days = (Date.parse(week.to) - Date.parse(week.from)) / 86_400_000 + 1;
  return {
    day:
      days === 7 || days === 1
        ? number(week.from)
        : `${number(week.from)}-${number(week.to)}`,
    under: monthFormat.format(
      new Date(`${days === 7 ? week.from : week.to}T00:00:00Z`),
    ),
  };
}

/** A week's total, spoken: `30 Nov to 6 Dec, 30 of 30`. */
export const pmWeekTotalText = (
  week: PmWeek,
  { on_time, due }: { on_time: number; due: number },
  today: string,
): string => `${pmWeekText(week, today)}, ${pmPageText.onTimeOf(on_time, due)}`;

export const pmWeekText = (week: PmWeek, today: string): string =>
  week.so_far
    ? `${pmPageDays(week, today)}, ${t("session.pm-page.soFar")}`
    : pmPageDays(week, today);

export const pmExceptionText = {
  document: () => t("session.pm-page.exception.document"),
  documentFor: (machine: string) =>
    t("session.pm-page.exception.documentFor", { machine }),
  edit: () => t("session.pm-page.exception.edit"),
  editTitle: () => t("session.pm-page.exception.editTitle"),
  editFor: (machine: string) =>
    t("session.pm-page.exception.editFor", { machine }),
  withdraw: () => t("session.pm-page.exception.withdraw"),
  withdrawFor: (machine: string) =>
    t("session.pm-page.exception.withdrawFor", { machine }),
  withdrawTitle: () => t("session.pm-page.exception.withdrawTitle"),
  withdrawBody: () => t("session.pm-page.exception.withdrawBody"),
  onlyWords: () => t("session.pm-page.exception.onlyWords"),
  help: () => t("session.pm-page.exception.help"),
  save: () => t("session.pm-page.exception.save"),
  saved: (machine: string) => t("session.pm-page.exception.saved", { machine }),
  withdrawn: (machine: string) =>
    t("session.pm-page.exception.withdrawn", { machine }),
  onFile: () => t("session.pm-page.exception.onFile"),
  offline: () => t("session.pm-page.exception.offline"),
  close: () => t("session.pm-page.exception.close"),
};

export function pmExceptionNoticeText(
  notice: Exclude<PmExceptionNotice, { kind: "field" }>,
  timeZone: string,
  /** What the button does: takes the exception back, rather than saves it. */
  withdrawing = false,
): string {
  switch (notice.kind) {
    case "changed": {
      const changed = t("session.pm-page.exception.changed", {
        name: notice.by_name,
        moment: moment(notice.at, timeZone),
      });
      if (notice.theirs === null) return changed;
      const reason = { reason: notice.theirs };
      // A reason that ends its own sentence ends this one too.
      const now = /[.!?…]$/.test(notice.theirs)
        ? withdrawing
          ? t("session.pm-page.exception.theirsEndedWithdraw", reason)
          : t("session.pm-page.exception.theirsEnded", reason)
        : withdrawing
          ? t("session.pm-page.exception.theirsWithdraw", reason)
          : t("session.pm-page.exception.theirs", reason);
      return `${changed} ${now}`;
    }
    case "saved_before":
      return t("session.pm-page.exception.savedBefore");
    case "withdrawn":
      return t("session.pm-page.exception.alreadyWithdrawn");
    case "covered":
      return t("session.pm-page.exception.covered");
    case "not_in_service":
      return t("session.pm-page.exception.notInService");
    case "gone":
      return t("session.pm-page.exception.gone");
    case "role":
      return t("session.pm-page.exception.role");
    case "retry":
      return withdrawing
        ? t("session.pm-page.exception.retryWithdraw")
        : t("session.pm-page.exception.retry");
  }
}
