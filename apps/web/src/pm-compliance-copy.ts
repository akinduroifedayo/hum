import { t } from "@hum/i18n/web";
import {
  type PmComplianceBreakdownKind,
  type PmComplianceCycle,
  type PmComplianceCycleStatus,
  type PmComplianceNumber,
  type PmComplianceOffPeriod,
  type PmCompliancePerson,
  type PmCompliancePresentation,
  type PmComplianceState,
  type PmComplianceSwitchedOff,
  type PmCycleOutcome,
  pmComplianceCycleLine,
  pmComplianceGroupCode,
  siteClock,
  siteToday,
} from "@hum/session";
import type {
  PmComplianceDatesProblem,
  PmComplianceGroup,
  PmComplianceRange,
} from "./pm-compliance-model.ts";
import { outcomeText } from "./pms-copy.ts";
import { pmDayText } from "./pms-model.ts";

const many = (count: number, one: string, other: string) =>
  count === 1 ? one : other;

/** `13 Nov to 12 Dec 2026`: the first day's year shows only when it differs. */
export function pmComplianceDatesText(from: string, to: string) {
  if (from === to) return pmDayText(to, undefined, true);
  return t("web.pm-compliance.dates", {
    from: pmDayText(from, undefined, from.slice(0, 4) !== to.slice(0, 4)),
    to: pmDayText(to, undefined, true),
  });
}

/** The range button's words: `Last 30 days`, or the chosen dates. */
export function pmComplianceRangeText(range: PmComplianceRange) {
  return range.kind === "days"
    ? t("web.pm-compliance.lastDays", { count: range.days })
    : pmComplianceDatesText(range.from, range.to);
}

/** The card's eyebrow names the range the way the button does, in lower case. */
export function pmComplianceEyebrow(range: PmComplianceRange, part = false) {
  if (range.kind === "days")
    return part
      ? t("web.pm-compliance.part.eyebrowDays", { count: range.days })
      : t("web.pm-compliance.eyebrowDays", { count: range.days });
  const dates = pmComplianceDatesText(range.from, range.to);
  return part
    ? t("web.pm-compliance.part.eyebrowDates", { dates })
    : t("web.pm-compliance.eyebrowDates", { dates });
}

export function pmCompliancePresentationText(
  presentation: PmCompliancePresentation,
) {
  switch (presentation) {
    case "headline":
      return t("web.report-library.pm.headline");
    case "timeline":
      return t("web.report-library.pm.timeline");
    case "comparison":
      return t("web.report-library.pm.comparison");
  }
}

/** Whose numbers, as the head and a sheet name them. */
export function pmComplianceGroupText(group: PmComplianceGroup) {
  switch (group.kind) {
    case "site":
      return group.part
        ? t("web.pm-compliance.part.name")
        : t("web.pm-compliance.wholeSite");
    case "crew":
      return group.crew?.name ?? t("web.pm-compliance.noCrew");
    case "asset":
      return group.asset.name;
    case "location":
      return group.location?.name ?? t("web.pm-compliance.noLocation");
    case "plan":
      return group.plan.name;
  }
}

/** The same, inside a sentence: `whole site` in lower case. */
export function pmComplianceGroupInline(group: PmComplianceGroup) {
  if (group.kind === "site")
    return group.part
      ? t("web.pm-compliance.part.inline")
      : t("web.pm-compliance.wholeSiteInline");
  const code = pmComplianceGroupCode(group);
  const name = pmComplianceGroupText(group);
  return code ? `${name} · ${code}` : name;
}

export function pmComplianceTargetText(target: number) {
  return t("web.pm-compliance.targetAtLeast", { target });
}

/** The whole site's state words; a crew or asset never has one. */
export function pmComplianceStateText(state: PmComplianceState) {
  switch (state) {
    case "below_target":
      return t("web.pm-compliance.belowTarget");
    case "on_target":
      return t("web.pm-compliance.onTarget");
    case "no_target_set":
      return t("web.pm-compliance.noTargetSet");
    case "no_data":
      return null;
  }
}

/**
 * The card's target and state words. `No target set` shows with or without
 * cycles; with a target and nothing due, the target shows and no state.
 */
export function pmComplianceJudgement(
  target: number | null,
  state: PmComplianceState,
) {
  return {
    target:
      target !== null && state !== "no_target_set"
        ? pmComplianceTargetText(target)
        : null,
    state: pmComplianceStateText(state),
  };
}

export function pmComplianceDoneText(onTime: number, due: number) {
  return many(
    due,
    t("web.pm-compliance.doneOnTimeOne", { onTime, due }),
    t("web.pm-compliance.doneOnTimeMany", { onTime, due }),
  );
}

export function pmComplianceMoreText(count: number) {
  return many(
    count,
    t("web.pm-compliance.moreOne"),
    t("web.pm-compliance.moreMany", { count }),
  );
}

/** The lifted number, its target and its state, read as one sentence. */
export function pmComplianceSpokenCard(
  rate: number,
  target: number | null,
  state: PmComplianceState,
) {
  const said = pmComplianceStateText(state);
  return target === null || said === null || state === "no_target_set"
    ? t("web.pm-compliance.spokenNoTarget", { rate })
    : t("web.pm-compliance.spokenWithState", { rate, target, state: said });
}

/** `No PM cycles fell due`'s sentence, with what was left out and why. */
export function pmComplianceNothingDueText(paused: number, off: number) {
  const lead = t("web.pm-compliance.nothingDueBody");
  const left = paused + off;
  if (left === 0) return lead;
  const why =
    off === 0
      ? many(
          paused,
          t("web.pm-compliance.leftPausedOne"),
          t("web.pm-compliance.leftPausedMany", { count: paused }),
        )
      : paused === 0
        ? many(
            off,
            t("web.pm-compliance.leftOffOne"),
            t("web.pm-compliance.leftOffMany", { count: off }),
          )
        : t("web.pm-compliance.leftBoth", { count: left });
  return `${lead} ${why}`;
}

export function pmComplianceCyclesText(count: number) {
  return many(
    count,
    t("web.pm-compliance.cyclesOne"),
    t("web.pm-compliance.cyclesMany", { count }),
  );
}

export function pmComplianceInRangeNote(count: number) {
  return t("web.pm-compliance.inRangeNote", {
    cycles: pmComplianceCyclesText(count),
  });
}

export function pmComplianceCountedNote(due: number) {
  return many(
    due,
    t("web.pm-compliance.countedNoteOne"),
    t("web.pm-compliance.countedNoteMany", { count: due }),
  );
}

export function pmComplianceLeftOutNote(left: number, due: number) {
  if (due === 0) return pmComplianceCyclesText(left);
  return t("web.pm-compliance.leftOutNote", {
    cycles: pmComplianceCyclesText(left),
    due,
  });
}

/** What each outcome means, as the counted list and its sheet say it. */
export function pmComplianceOutcomeNote(
  outcome: PmCycleOutcome,
  offPlace: "right" | "below" | null = null,
) {
  switch (outcome) {
    case "on_time":
      return t("web.pm-compliance.note.on_time");
    case "early":
      return t("web.pm-compliance.note.early");
    case "late":
      return t("web.pm-compliance.note.late");
    case "overdue":
      return t("web.pm-compliance.note.overdue");
    case "skipped":
      return t("web.pm-compliance.note.skipped");
    case "paused":
      return t("web.pm-compliance.note.paused");
    case "switched_off":
      return offPlace === "right"
        ? t("web.pm-compliance.note.switched_off_right")
        : offPlace === "below"
          ? t("web.pm-compliance.note.switched_off_below")
          : t("web.pm-compliance.note.switched_off");
  }
}

export function pmComplianceShareText(share: number, wide: boolean) {
  return wide
    ? t("web.pm-compliance.shareWide", { share })
    : t("web.pm-compliance.shareShort", { share });
}

export function pmComplianceRateText(rate: number) {
  return t("web.pm-compliance.rate", { rate });
}

/** A linked number, named in full: `4 late cycles, Packaging crew`. */
export function pmComplianceNumberName(
  number: PmComplianceNumber,
  count: number,
  group: PmComplianceGroup,
) {
  const p = { count, group: pmComplianceGroupInline(group) };
  const one = count === 1;
  switch (number) {
    case "due":
      return one
        ? t("web.pm-compliance.named.dueOne", p)
        : t("web.pm-compliance.named.dueMany", p);
    case "on_time":
      return one
        ? t("web.pm-compliance.named.on_timeOne", p)
        : t("web.pm-compliance.named.on_timeMany", p);
    case "early":
      return one
        ? t("web.pm-compliance.named.earlyOne", p)
        : t("web.pm-compliance.named.earlyMany", p);
    case "late":
      return one
        ? t("web.pm-compliance.named.lateOne", p)
        : t("web.pm-compliance.named.lateMany", p);
    case "overdue":
      return one
        ? t("web.pm-compliance.named.overdueOne", p)
        : t("web.pm-compliance.named.overdueMany", p);
    case "skipped":
      return one
        ? t("web.pm-compliance.named.skippedOne", p)
        : t("web.pm-compliance.named.skippedMany", p);
    case "paused":
      return one
        ? t("web.pm-compliance.named.pausedOne", p)
        : t("web.pm-compliance.named.pausedMany", p);
    case "switched_off":
      return one
        ? t("web.pm-compliance.named.switched_offOne", p)
        : t("web.pm-compliance.named.switched_offMany", p);
  }
}

/** A linked rate: it opens every due cycle behind it. */
export function pmComplianceRateName(rate: number, group: PmComplianceGroup) {
  return t("web.pm-compliance.named.rate", {
    rate,
    group: pmComplianceGroupInline(group),
  });
}

/** The sheet's title: `Late cycles`; `Due cycles` behind Due and the rate. */
export function pmComplianceSheetTitle(number: PmComplianceNumber) {
  switch (number) {
    case "due":
      return t("web.pm-compliance.sheet.due");
    case "on_time":
      return t("web.pm-compliance.sheet.on_time");
    case "early":
      return t("web.pm-compliance.sheet.early");
    case "late":
      return t("web.pm-compliance.sheet.late");
    case "overdue":
      return t("web.pm-compliance.sheet.overdue");
    case "skipped":
      return t("web.pm-compliance.sheet.skipped");
    case "paused":
      return t("web.pm-compliance.sheet.paused");
    case "switched_off":
      return t("web.pm-compliance.sheet.switched_off");
  }
}

/** The sheet's note: Late has its own; Due uses the API's definition. */
export function pmComplianceSheetNote(
  number: PmComplianceNumber,
  metric: string,
) {
  if (number === "due") return metric;
  if (number === "late") return t("web.pm-compliance.sheet.lateNote");
  return pmComplianceOutcomeNote(number);
}

export function pmComplianceSheetSub(
  count: number,
  group: PmComplianceGroup,
  range: { from: string; to: string },
) {
  return t("web.pm-compliance.sheet.sub", {
    cycles: pmComplianceCyclesText(count),
    group: pmComplianceGroupInline(group),
    dates: pmComplianceDatesText(range.from, range.to),
  });
}

/** `Sam Kim, Supervisor`, or the name alone. */
export function pmCompliancePersonText(person: PmCompliancePerson) {
  return person.role
    ? t("web.pm-compliance.personRole", {
        name: person.name,
        role: person.role,
      })
    : person.name;
}

/** `30 Nov 2026, 14:10` in the site's calendar and clock. */
export function pmComplianceAtText(at: string, timeZone: string) {
  return t("web.pm-compliance.at", {
    date: pmDayText(siteToday(new Date(at), timeZone), undefined, true),
    time: siteClock(at, timeZone),
  });
}

export function pmComplianceQuote(text: string) {
  return t("web.pm-compliance.quote", { text });
}

/** A cycle row's second line: `Case Sealer CS-3 · Packaging crew · due 20 Nov 2026`. */
export function pmComplianceCycleMeta(c: PmComplianceCycle) {
  const due = pmComplianceCycleLine(c).due;
  return [
    c.asset.name,
    c.crew?.name ?? t("web.pm-compliance.noCrew"),
    due === null
      ? null
      : "day" in due
        ? t("web.pm-compliance.dueOn", {
            date: pmDayText(due.day, undefined, true),
          })
        : t("web.pm-compliance.dueAt", { reading: due.reading }),
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");
}

/** The status line under a cycle, and what it adds below. */
export function pmComplianceStatusText(
  status: PmComplianceCycleStatus,
  timeZone: string,
) {
  switch (status.kind) {
    case "late_done": {
      const date = pmDayText(status.done_on);
      const days = status.days_after_window;
      return days === null
        ? t("web.pm-compliance.status.lateDone", { date })
        : many(
            days,
            t("web.pm-compliance.status.lateDoneAfterOne", { date }),
            t("web.pm-compliance.status.lateDoneAfterMany", {
              date,
              count: days,
            }),
          );
    }
    case "late_open":
      return status.window_closed_on === null
        ? t("web.pm-compliance.status.lateOpen")
        : t("web.pm-compliance.status.lateOpenClosed", {
            date: pmDayText(status.window_closed_on),
          });
    case "done":
      return t("web.pm-compliance.status.done", {
        outcome: outcomeText(status.outcome),
        date: pmDayText(status.done_on),
      });
    case "act":
      return [
        status.imported
          ? t("web.pm-compliance.off.imported")
          : outcomeText(status.outcome),
        status.by ? pmCompliancePersonText(status.by) : null,
        status.at ? pmComplianceAtText(status.at, timeZone) : null,
      ]
        .filter((part): part is string => part !== null)
        .join(" · ");
    case "plain":
      return outcomeText(status.outcome);
  }
}

export function pmComplianceFloatsText() {
  return t("web.pm-compliance.status.floats");
}

export function pmComplianceRouteText(asset: string) {
  return t("web.pm-compliance.status.route", { asset });
}

/** Who switched a PM off: a person, an import, or nobody named. */
function offWho(period: PmComplianceOffPeriod) {
  if (period.imported) return t("web.pm-compliance.off.imported");
  return period.by ? pmCompliancePersonText(period.by) : null;
}

/** `Sam Kim, Supervisor · 30 Nov 2026, 14:10` for one time it was switched off. */
export function pmComplianceOffPeriodText(
  period: PmComplianceOffPeriod,
  timeZone: string,
) {
  return [offWho(period), pmComplianceAtText(period.at, timeZone)]
    .filter((part): part is string => part !== null)
    .join(" · ");
}

/** The row's first meta line: the asset (none for a route) and its cycles. */
export function pmComplianceOffMeta(row: PmComplianceSwitchedOff) {
  return [row.asset?.name ?? null, pmComplianceCyclesText(row.cycles)]
    .filter((part): part is string => part !== null)
    .join(" · ");
}

export function pmComplianceOffNote(pms: number, cycles: number) {
  return t("web.pm-compliance.off.note", {
    pms: many(
      pms,
      t("web.pm-compliance.off.pmsOne"),
      t("web.pm-compliance.off.pmsMany", { count: pms }),
    ),
    cycles: pmComplianceCyclesText(cycles),
  });
}

export function pmComplianceBreakdownText(
  kind: PmComplianceBreakdownKind,
  shown: number,
  total: number,
  query = "",
) {
  switch (kind) {
    case "asset":
      return {
        title: t("web.pm-compliance.byAsset"),
        column: t("web.pm-compliance.col.asset"),
        find: t("web.pm-compliance.findAsset"),
        note: t("web.pm-compliance.assetNote"),
        noteNarrow: t("web.pm-compliance.assetNoteNarrow", { shown, total }),
        none: t("web.pm-compliance.noAssets", { query }),
        matches: t("web.pm-compliance.matches", { shown, total }),
        foot:
          shown < total
            ? t("web.pm-compliance.assetFootSome", { shown, total })
            : many(
                total,
                t("web.pm-compliance.assetFootAllOne"),
                t("web.pm-compliance.assetFootAllMany", { total }),
              ),
        showAll: t("web.pm-compliance.showAll", { total }),
      };
    case "location":
      return {
        title: t("web.pm-compliance.byLocation"),
        column: t("web.pm-compliance.col.location"),
        find: t("web.pm-compliance.findLocation"),
        note: t("web.pm-compliance.locationNote"),
        noteNarrow: t("web.pm-compliance.locationNoteNarrow", { shown, total }),
        none: t("web.pm-compliance.noLocations", { query }),
        matches: t("web.pm-compliance.locationMatches", { shown, total }),
        foot:
          shown < total
            ? t("web.pm-compliance.locationFootSome", { shown, total })
            : many(
                total,
                t("web.pm-compliance.locationFootAllOne"),
                t("web.pm-compliance.locationFootAllMany", { total }),
              ),
        showAll: t("web.pm-compliance.showAllLocations", { total }),
      };
    case "plan":
      return {
        title: t("web.pm-compliance.byPm"),
        column: t("web.pm-compliance.col.pm"),
        find: t("web.pm-compliance.findPm"),
        note: t("web.pm-compliance.pmNote"),
        noteNarrow: t("web.pm-compliance.pmNoteNarrow", { shown, total }),
        none: t("web.pm-compliance.noPms", { query }),
        matches: t("web.pm-compliance.pmMatches", { shown, total }),
        foot:
          shown < total
            ? t("web.pm-compliance.pmFootSome", { shown, total })
            : many(
                total,
                t("web.pm-compliance.pmFootAllOne"),
                t("web.pm-compliance.pmFootAllMany", { total }),
              ),
        showAll: t("web.pm-compliance.showAllPms", { total }),
      };
  }
}

/** A crew or asset as a phone row: `23 of 28 on time · 6 left out`. */
export function pmComplianceRowLine(onTime: number, due: number, left: number) {
  const lead = t("web.pm-compliance.rowOnTime", { onTime, due });
  return left === 0
    ? lead
    : `${lead} · ${t("web.pm-compliance.rowLeftOut", { count: left })}`;
}

/** A phone group row's line, also the sub of its counted list in the sheet. */
export function pmComplianceGroupLine(totals: {
  due: number;
  left_out: number;
  counts: { on_time: number };
}) {
  return totals.due === 0
    ? t("web.pm-compliance.noneDue")
    : pmComplianceRowLine(totals.counts.on_time, totals.due, totals.left_out);
}

export function pmComplianceOfflineText(at: string, timeZone: string) {
  return t("web.pm-compliance.offline", {
    at: pmComplianceAtText(at, timeZone),
  });
}

export function pmComplianceErrorBody(range: PmComplianceRange) {
  return t("web.pm-compliance.errorBody", {
    range: pmComplianceRangeText(range),
  });
}

/** Read out once when a new range's numbers arrive. */
export function pmComplianceAnnounce(
  range: PmComplianceRange,
  rate: number | null,
  part = false,
) {
  const said = part
    ? t("web.pm-compliance.part.range", { range: pmComplianceRangeText(range) })
    : pmComplianceRangeText(range);
  return rate === null
    ? t("web.pm-compliance.announceNothing", { range: said })
    : t("web.pm-compliance.announce", { range: said, rate });
}

export function pmComplianceDatesProblemText(
  problem: PmComplianceDatesProblem,
) {
  switch (problem) {
    case "missing":
      return t("web.pm-compliance.choose.missing");
    case "after_today":
      return t("web.pm-compliance.choose.afterToday");
    case "after_to":
      return t("web.pm-compliance.choose.afterTo");
  }
}
