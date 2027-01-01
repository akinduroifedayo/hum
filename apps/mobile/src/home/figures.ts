import { t } from "@hum/i18n/mobile";
import {
  type BacklogView,
  daysBetween,
  formatHours,
  homeReportPinFilters,
  incompleteChangeText,
  type MonitorPin,
  type MonitorPinCard,
  type MonitorReportPin,
  type MonitorSlot,
  monitorPinCard,
  movementMoney,
  type PmComplianceViewSettings,
  type ReportFigure,
  type ReportGap,
  type ReportProjection,
  type ReportResult,
} from "@hum/session";
import { noFigureText, otherCurrenciesText } from "@hum/session/report-cost";
import { type SiteHomeView, sharedSiteNotes } from "@hum/session/site-home";
import {
  SITE_FIGURES,
  type SiteBreakdown,
  type SiteChange,
  type SiteFigure,
  type SiteFigureId,
  type SiteMeasure,
  siteCurrencyNotes,
  siteFigureLeftOut,
} from "@hum/session/site-performance";
import { figureWidth } from "../charts/plot.ts";
import {
  complianceCopy,
  homeDetail,
  rateText,
  stateText,
  targetText,
} from "../pm-compliance/copy.ts";
import type { PinnedChart } from "../reports/custom-report-store.ts";
import { largeTextScale } from "../shell/layout.ts";

export type Tone = "amber" | "clear" | null;

/** `neutral`: a miss's icon and words without its amber. */
export type LineTone = Tone | "neutral";

export interface FigureRow {
  id: SiteFigureId;
  label: string;
  value: string;
  /** False where `value` is words, because there is no figure. */
  read: boolean;
  target: string | null;
  state: string | null;
  tone: Tone;
  change: string | null;
  notes: string[];
}

export interface MeasureRow {
  measure: SiteMeasure;
  figures: FigureRow[];
}

export const GROUPS_SHOWN = 6;

const figureNames: Record<SiteFigureId, () => string> = {
  pm_compliance: () => t("mobile.home.m5.site.pmCompliance"),
  time_to_repair: () => t("mobile.home.m5.site.timeToRepair"),
  time_between_stops: () => t("mobile.home.m5.site.timeBetweenStops"),
  backlog_count: () => t("mobile.home.m5.site.backlogCount"),
  backlog_hours: () => t("mobile.home.m5.site.backlogHours"),
  downtime: () => t("mobile.home.m5.site.downtime"),
  cost: () => t("mobile.home.m5.site.cost"),
};

const hoursText = (hours: number) =>
  t("mobile.home.m5.hours", { hours: formatHours(hours) });

function siteValue(
  id: SiteFigureId,
  value: number | null,
  currency: string | null,
): string {
  if (value === null) return t("mobile.home.m5.noReading");
  switch (SITE_FIGURES[id].unit) {
    case "percent":
      return rateText(value);
    case "count":
      return String(value);
    case "hours":
      return hoursText(value);
    case "money":
      return currency ? movementMoney(currency, value) : String(value);
  }
}

function changeText(
  change: SiteChange,
  show: (value: number) => string,
): string {
  switch (change.state) {
    case "missing_history":
      return t("mobile.home.m5.change.noHistory");
    case "no_data":
      return change.before_other_currencies
        ? incompleteChangeText()
        : t("mobile.home.m5.change.none");
    case "changed": {
      const before = show(change.before);
      if (change.amount === 0)
        return t("mobile.home.m5.change.same", { before });
      return change.amount > 0
        ? t("mobile.home.m5.change.up", { before })
        : t("mobile.home.m5.change.down", { before });
    }
  }
}

const limitText = (
  direction: "at_least" | "at_most",
  value: string,
  days: number | null = null,
) =>
  direction === "at_least"
    ? t("mobile.home.m5.target.atLeast", { value })
    : days === null
      ? t("mobile.home.m5.target.atMost", { value })
      : t("mobile.home.m5.target.atMostDays", { value, count: days });

const judged = (state: "on_target" | "off_target", fresh: boolean) => ({
  state:
    state === "on_target"
      ? t("mobile.home.m5.target.on")
      : t("mobile.home.m5.target.off"),
  tone: (!fresh ? null : state === "on_target" ? "clear" : "amber") as Tone,
});

const present = (parts: (string | null)[]) =>
  parts.filter((part): part is string => part !== null);

/** `fresh`: a target's color needs a current read; its words stay either way. */
export function figureRow(figure: SiteFigure, fresh: boolean): FigureRow {
  const { id } = figure;
  const label = figureNames[id]();
  if (figure.state === "failed")
    return {
      id,
      label,
      value: t("mobile.home.m5.site.figureFailed"),
      read: false,
      target: null,
      state: null,
      tone: null,
      change: null,
      notes: [],
    };
  const { target, money } = figure;
  const show = (value: number) => siteValue(id, value, money?.currency ?? null);
  const limit = target && target.state !== "no_target_set" ? target : null;
  const verdict =
    limit && limit.state !== "no_data" ? judged(limit.state, fresh) : null;
  return {
    id,
    label,
    value:
      figure.value === null && money?.other_currencies
        ? noFigureText(money.currency)
        : siteValue(id, figure.value, money?.currency ?? null),
    read: figure.value !== null,
    target: limit
      ? limitText(SITE_FIGURES[id].direction, show(limit.applied))
      : null,
    state:
      verdict?.state ??
      (target?.state === "no_target_set"
        ? t("mobile.home.m5.target.none")
        : null),
    tone: verdict?.tone ?? null,
    change: changeText(figure.change, show),
    notes: present([
      siteFigureLeftOut(figure) > 0
        ? t("mobile.home.m5.gap.leftOut", { count: siteFigureLeftOut(figure) })
        : null,
      ...siteCurrencyNotes(figure),
      money?.excludes_labour ? t("mobile.home.m5.gap.noLabour") : null,
    ]),
  };
}

/** The largest miss first, without the measures Home already shows above. */
const measuresBelow = (
  { lead, measures }: Pick<SiteHomeView, "lead" | "measures">,
  shown: readonly SiteMeasure[],
) =>
  [...(lead ? [lead] : []), ...measures].filter(
    ({ measure }) => !shown.includes(measure),
  );

export const measureRows = (
  view: Pick<SiteHomeView, "lead" | "measures" | "status">,
  shown: readonly SiteMeasure[],
): MeasureRow[] =>
  measuresBelow(view, shown).map(({ measure, figures }) => ({
    measure,
    figures: figures.map((each) => figureRow(each, view.status === "ready")),
  }));

/** The leading measure on its own. */
export const leadRow = (
  view: Pick<SiteHomeView, "lead" | "status">,
): MeasureRow | null => measureRows({ ...view, measures: [] }, [])[0] ?? null;

/** What none of those figures has, said once under their title. */
export function sharedNotes(
  view: Pick<SiteHomeView, "lead" | "measures">,
  shown: readonly SiteMeasure[],
): { state: string | null; change: string | null } {
  const { noTargets, noEarlier } = sharedSiteNotes(
    measuresBelow(view, shown).flatMap(({ figures }) => figures),
  );
  return {
    state: noTargets ? t("mobile.home.m5.site.noTargets") : null,
    change: noEarlier ? t("mobile.home.m5.change.noHistory") : null,
  };
}

/** The least room a figure has beside another. */
const FIGURE_ROOM = 150;
export const figureSize = 24;
export const figurePadding = 16;

/** The figures two across, or one across where one has too little room. */
export function figureLines(
  rows: readonly MeasureRow[],
  width: number,
  scale: number,
): MeasureRow[][] {
  const words = rows.flatMap(({ figures }) =>
    figures.flatMap(({ value }) => value.split(/\s+/)),
  );
  const room = Math.max(
    FIGURE_ROOM,
    ...words.map(
      (word) => figureWidth(word, figureSize) * scale + 2 * figurePadding,
    ),
  );
  if (scale >= largeTextScale || width / 2 < room)
    return rows.map((row) => [row]);
  return rows.flatMap((_, at) =>
    at % 2 === 0 ? [rows.slice(at, at + 2)] : [],
  );
}

/** How a measure is worked out, each sentence once. */
export const definitionText = ({
  figures,
}: Pick<SiteBreakdown, "figures">): string =>
  [...new Set(figures.flatMap(({ definition }) => definition))].join(" ");

export interface BreakdownRow {
  key: string;
  label: string;
  values: string;
}

export function breakdownRows({
  figures,
  groups,
}: Pick<SiteBreakdown, "figures" | "groups">): BreakdownRow[] {
  const currency = figures.find(({ money }) => money)?.money?.currency ?? null;
  return groups.map(({ key, label, values, other_currencies }) => ({
    key: key ?? "none",
    label: label ?? t("mobile.home.m5.notSet"),
    values: [
      ...figures.flatMap(({ id }) => {
        const value = values[id];
        if (value === undefined) return [];
        return value === null && other_currencies && currency
          ? [noFigureText(currency)]
          : [siteValue(id, value, currency)];
      }),
      ...(other_currencies ? [otherCurrenciesText(other_currencies)] : []),
    ].join(" · "),
  }));
}

export interface WidgetBar {
  key: string;
  label: string;
  value: string;
  share: number;
}

/**
 * The report behind a pin: a standard one with the settings its figures were
 * read with, or the published custom report a chart comes from, with that chart
 * and the filters its pin sets.
 */
export type PinOpening =
  | { kind: "backlog"; view: BacklogView }
  | { kind: "pm_compliance"; view: PmComplianceViewSettings }
  | { kind: "custom"; report: string; pinned: PinnedChart };

export interface WidgetFace {
  id: string;
  name: string;
  state:
    | "shown"
    | "loading"
    | "failed"
    | "expired"
    | "source_removed"
    | "unavailable";
  /** Null while stale: the pin or the access behind it may have changed. */
  opens: PinOpening | null;
  value: string | null;
  detail: string | null;
  lines: { key: string; text: string; tone: LineTone }[];
  bars: WidgetBar[];
  /** Groups the bars leave out. */
  more: { shown: number; total: number } | null;
  notes: string[];
  /** Said on Home even when the widget is out of sight. */
  warning: string | null;
  as_of: string | null;
  stale: boolean;
}

function reportValue(
  { value, stock_unit, other_currencies }: ReportFigure,
  unit: ReportProjection["unit"],
  currency: string | null,
): string {
  if (value === null && currency && other_currencies)
    return noFigureText(currency);
  if (value === null) return t("mobile.home.m5.noData");
  switch (unit) {
    case "percent":
      return rateText(value);
    case "hours":
      return hoursText(value);
    case "money":
      return currency ? movementMoney(currency, value) : String(value);
    case "stock_units":
      return stock_unit ? `${value} ${stock_unit}` : String(value);
    default:
      return String(value);
  }
}

function gapText(gap: ReportGap): string {
  switch (gap.kind) {
    case "missing_estimates":
      return t("mobile.home.m5.gap.estimates", { count: gap.count });
    case "left_out":
      return t("mobile.home.m5.gap.leftOut", { count: gap.count });
    case "ongoing":
      return t("mobile.home.m5.gap.ongoing", { count: gap.count });
    case "no_cost":
      return t("mobile.home.m5.gap.noCost", { count: gap.count });
    case "nothing_due":
      return t("mobile.home.m5.gap.nothingDue");
    case "no_events":
      return t("mobile.home.m5.gap.noEvents");
    case "excludes_labour":
      return t("mobile.home.m5.gap.noLabour");
    case "mixed_units":
      return t("mobile.home.m5.gap.mixedUnits");
    case "history_starts":
      return t("mobile.home.m5.gap.history");
    case "unavailable":
      return gap.reason === "dates_not_reached"
        ? t("mobile.home.m5.gap.future")
        : gap.reason === "empty_period"
          ? t("mobile.home.m5.gap.empty")
          : t("mobile.home.m5.gap.history");
  }
}

/** Several pinned charts can miss at once, so none of them turns amber. */
function reportTarget(
  target: ReportProjection["target"],
  result: ReportResult,
  show: (value: number) => string,
  fresh: boolean,
): { text: string; tone: LineTone } | null {
  if (!target) return null;
  switch (target.state) {
    case "whole_site_only":
      return { text: t("mobile.home.m5.target.wholeSite"), tone: null };
    case "no_target_set":
      return { text: t("mobile.home.m5.target.none"), tone: null };
    default: {
      const costDays =
        result.source === "maintenance_cost"
          ? daysBetween(result.cost.range.from, result.cost.range.to) + 1
          : null;
      const limit =
        "applied" in target
          ? limitText(target.direction, show(target.applied), target.days)
          : limitText("at_most", show(target.scaled), costDays);
      if (target.state === "no_data") return { text: limit, tone: null };
      const { state, tone } = judged(target.state, fresh);
      return {
        text: `${limit} · ${state}`,
        tone: tone === "amber" ? "neutral" : tone,
      };
    }
  }
}

type Shown = Extract<MonitorPinCard, { state: "shown" }>;
type FaceBody = Pick<
  WidgetFace,
  "opens" | "value" | "detail" | "lines" | "bars" | "more" | "notes"
> & { missed: boolean };

function faceBody(card: Shown, fresh: boolean): FaceBody {
  const toned = (tone: Tone) => (fresh ? tone : null);
  if ("report" in card)
    return {
      opens: { kind: "backlog", view: card.view },
      value: card.measures[0],
      detail: card.measures[1],
      lines: card.targets.map((line) => ({
        key: line.measure,
        text: present([line.label, line.target, line.state]).join(" · "),
        tone: toned(line.tone),
      })),
      bars: [],
      more: null,
      notes: present([card.targetNote]),
      missed: card.targets.some(({ tone }) => tone === "amber"),
    };
  if ("answer" in card) {
    const { site } = card.answer;
    const { judgement } = card;
    const state = judgement && stateText(judgement.state);
    const target =
      judgement && judgement.target !== null
        ? targetText(judgement.target)
        : null;
    const text = present([target, state]).join(" · ");
    const missed = judgement?.state === "below_target";
    return {
      opens: { kind: "pm_compliance", view: card.view },
      value:
        site.rate === null ? t("mobile.home.m5.noData") : rateText(site.rate),
      detail: site.rate === null ? complianceCopy.nothingDue : homeDetail(site),
      lines: text
        ? [
            {
              key: "target",
              text,
              tone: toned(
                missed
                  ? "amber"
                  : judgement?.state === "on_target"
                    ? "clear"
                    : null,
              ),
            },
          ]
        : [],
      bars: [],
      more: null,
      notes: present([card.targetNote]),
      missed,
    };
  }
  const { figures, result } = card;
  const currency =
    result.source === "maintenance_cost" ? result.cost.currency : null;
  const show = (figure: ReportFigure) =>
    reportValue(figure, figures.unit, currency);
  const largest = Math.max(
    0,
    ...figures.groups.map(({ value }) => Math.abs(value ?? 0)),
  );
  const target = reportTarget(
    figures.target,
    result,
    (value) => show({ ...figures.total, value }),
    fresh,
  );
  const shown = figures.groups.slice(0, GROUPS_SHOWN);
  return {
    opens: null,
    value: show(figures.total),
    detail: null,
    lines: target ? [{ key: "target", ...target }] : [],
    bars: shown.map((group) => ({
      key: group.key ?? "none",
      label: group.label ?? t("mobile.home.m5.notSet"),
      value: show(group),
      share: largest === 0 ? 0 : Math.abs(group.value ?? 0) / largest,
    })),
    more:
      figures.groups.length > shown.length
        ? { shown: shown.length, total: figures.groups.length }
        : null,
    notes: [
      ...figures.gaps.map(gapText),
      ...(figures.total.other_currencies
        ? [otherCurrenciesText(figures.total.other_currencies)]
        : []),
    ],
    missed: figures.target?.state === "off_target",
  };
}

function customOpening({
  report_pin: pin,
  home,
}: MonitorReportPin): PinOpening | null {
  if (pin.state !== "available") return null;
  const changed = homeReportPinFilters(pin, home).filter(
    ({ from }) => from !== "source",
  );
  return {
    kind: "custom",
    report: pin.report_id,
    pinned: {
      chart: pin.chart_id,
      filters: Object.fromEntries(
        changed.map(({ field, value }) => [field, value]),
      ),
    },
  };
}

export interface AskableChart {
  name: string;
  /** The report it is published in; null for a widget made on Home. */
  report: string | null;
  /** The published chart the pin shows; null for a widget made on Home. */
  source: { report: string; chart: string } | null;
  result: ReportResult;
}

/** A pinned chart to ask about, with its effective filters. Null while stale. */
export function askableChart(
  id: string,
  slot: MonitorSlot<MonitorPin>,
  title: string | null = null,
): AskableChart | null {
  const data = slot.value?.data;
  if (!data || slot.stale || "pin" in data || !data.result) return null;
  const { name, state } = widgetFace(id, slot, title);
  if (state !== "shown") return null;
  const pin =
    "report_pin" in data && data.report_pin.state === "available"
      ? data.report_pin
      : null;
  return {
    name,
    report: pin ? pin.report_name : null,
    source: pin ? { report: pin.report_id, chart: pin.chart_id } : null,
    result: data.result,
  };
}

/** One pinned widget as Home draws it, whichever kind it is. */
export function widgetFace(
  id: string,
  { value, failure, stale, expired }: MonitorSlot<MonitorPin>,
  title: string | null = null,
): WidgetFace {
  const bare = (
    state: WidgetFace["state"],
    name = title ?? t("mobile.home.m5.widgets.unnamed"),
  ): WidgetFace => ({
    id,
    name,
    state,
    opens: null,
    value: null,
    detail: null,
    lines: [],
    bars: [],
    more: null,
    notes: [],
    warning: null,
    as_of: null,
    stale: false,
  });
  if (expired) return bare("expired");
  if (!value) return bare(failure ? "failed" : "loading");
  const card = monitorPinCard(value.data);
  if (card.state === "source_removed" || card.state === "unavailable")
    return bare(card.state);
  const name = title ?? card.name;
  if (card.state === "unread") return bare("failed", name);
  const { missed, ...body } = faceBody(card, !stale);
  const opens =
    "report_pin" in value.data ? customOpening(value.data) : body.opens;
  return {
    ...bare("shown", name),
    ...body,
    opens: stale ? null : opens,
    warning: missed
      ? ((body.lines.find(({ tone }) => tone === "amber") ?? body.lines[0])
          ?.text ?? null)
      : null,
    as_of: value.as_of,
    stale,
  };
}
