import { t } from "@hum/i18n/web";
import {
  judgePmCompliance,
  PM_COUNTED_OUTCOMES,
  type PmComplianceAnswer,
  type PmComplianceBreakdownKind,
  type PmCompliancePeriod,
  type PmCompliancePresentation,
  type PmComplianceTotals,
  type PmCycleOutcome,
  pmComplianceBreakdown,
  pmComplianceGroupCode,
  siteToday,
} from "@hum/session";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import { createChartInsightsApi } from "../chart-insights-api.ts";
import {
  pmComplianceBreakdownText,
  pmComplianceDatesText,
  pmComplianceDoneText,
  pmComplianceErrorBody,
  pmComplianceEyebrow,
  pmComplianceGroupLine,
  pmComplianceGroupText,
  pmComplianceInRangeNote,
  pmComplianceJudgement,
  pmComplianceMoreText,
  pmComplianceNothingDueText,
  pmComplianceNumberName,
  pmComplianceOfflineText,
  pmComplianceOffMeta,
  pmComplianceOffNote,
  pmComplianceOffPeriodText,
  pmComplianceQuote,
  pmComplianceRangeText,
  pmComplianceRateName,
  pmComplianceRateText,
  pmComplianceSpokenCard,
} from "../pm-compliance-copy.ts";
import {
  pmComplianceFiltered,
  pmComplianceLead,
} from "../pm-compliance-filters.ts";
import {
  PM_COMPLIANCE_ASSETS_SHOWN,
  PM_COMPLIANCE_LEFT_OUT,
  PM_COMPLIANCE_MENU,
  type PmComplianceGroup,
  type PmComplianceRange,
  pmComplianceAssetMatches,
  pmComplianceBreakdownRows,
  pmComplianceGroupOpens,
  pmComplianceListKey,
  pmComplianceLook,
  pmComplianceOffPlace,
  pmComplianceOpens,
  pmComplianceRateOpens,
  pmComplianceScopeKey,
  pmComplianceShown,
} from "../pm-compliance-model.ts";
import { outcomeText } from "../pms-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { QuickView } from "../shell/QuickView.tsx";
import { RecordSearch } from "../shell/RecordSearch.tsx";
import { SectionMenu } from "../shell/SectionMenu.tsx";
import {
  EmptyView,
  LoadFailed,
  LoadFailedPill,
  TryAgain,
} from "../shell/States.tsx";
import type { Layout } from "../shell-model.ts";
import { ChartInsight } from "./ChartInsight.tsx";
import { ChooseDates } from "./ChooseDates.tsx";
import { CountedRows } from "./CountedRows.tsx";
import { CyclesSheet } from "./CyclesSheet.tsx";
import { CycleTimeline } from "./CycleTimeline.tsx";
import { pmInsight } from "./chart-insight.ts";
import { PmComparison } from "./PmComparison.tsx";
import { PmComplianceControls } from "./PmComplianceControls.tsx";
import { PmComplianceLoading } from "./PmComplianceLoading.tsx";
import type { RecoveryPlanning } from "./RecoveryPlan.tsx";
import { RecoveryPlate } from "./RecoveryPlate.tsx";
import { pageTop, returnToOpener, toPageTop } from "./record-place.ts";
import {
  type PmCompliance,
  type PmTable,
  type PmTableSort,
  type PmTables,
  placeAsk,
  placeFor,
} from "./usePmCompliance.ts";
import "../pm-compliance.css";

const insights = createChartInsightsApi();
const COLUMNS = [...PM_COUNTED_OUTCOMES, ...PM_COMPLIANCE_LEFT_OUT];
const SITE: PmComplianceGroup = { kind: "site" };
const PART: PmComplianceGroup = { kind: "site", part: true };
/** Everything the shown report counts: the whole site, or the part filters keep. */
const allOf = ({ scope }: Pick<PmComplianceAnswer, "scope">) =>
  scope === "subset" ? PART : SITE;

type Open = (
  number: PmCycleOutcome | "due",
  group: PmComplianceGroup,
  count: number,
  period?: PmCompliancePeriod,
) => void;

export function PmComplianceReport({
  pmc,
  siteName,
  timeZone,
  layout,
  narrow,
  views,
  exportAction,
  planning,
  recoveryPlan,
  onOpenOrder,
  onOpenPm,
}: {
  pmc: PmCompliance;
  /** Given to a Planner, who may change the work in the recovery list. */
  planning?: RecoveryPlanning | undefined;
  siteName: string;
  timeZone: string;
  layout: Layout;
  /** Under 768px: the phone's order and rows. */
  narrow: boolean;
  views: ReactNode;
  exportAction?: ReactNode;
  /** The suggested plan, under the work needing attention (#1265), given how many changes were made there by hand. */
  recoveryPlan: (changes: number) => ReactNode;
  onOpenOrder?: ((id: string) => void) | undefined;
  onOpenPm: (id: string) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const page = useRef<HTMLElement>(null);
  const { place } = pmc;
  const ask = placeAsk(pmc.report);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    const left = place.current;
    if (left.top !== null && left.ask === ask)
      toPageTop(page.current, left.top);
    left.top = null;
    if (pmc.sheet && left.sheet)
      returnToOpener(page.current, left.sheet.opener);
    else left.sheet = null;
    // Only the page's first showing is a return.
  }, []);
  const leaving = (open: (id: string) => void) => (id: string) => {
    place.current = {
      ...placeFor(place.current, ask),
      top: pageTop(page.current),
    };
    pmc.closeSheet();
    open(id);
  };
  const openOrder = onOpenOrder && leaving(onOpenOrder);
  const openPm = leaving(onOpenPm);
  const [choosing, setChoosing] = useState(false);
  const [changes, setChanges] = useState(0);
  const shown = pmc.report;
  const today = shown?.value.range.today ?? siteToday(new Date(), timeZone);
  const facts = [
    siteName,
    pmComplianceGroupText(
      shown ? allOf(shown.value) : pmc.filtered ? PART : SITE,
    ),
    ...(shown && !narrow
      ? [pmComplianceDatesText(shown.value.range.from, shown.value.range.to)]
      : []),
  ].join(" · ");
  const open: Open = (number, group, count, period) =>
    pmc.openSheet({ number, group, period }, count);
  const state = pmComplianceShown({
    online: pmc.online,
    rangeFailed: pmc.askFailed !== null,
    refreshFailed: pmc.refreshFailed !== null,
  });
  const chooseRange = {
    onDays: (days: MenuDays) => pmc.choose({ kind: "days", days }),
    onDates: () => setChoosing(true),
  };

  if (!pmc.may)
    return (
      <main className="shell-sheet pmc-sheet is-washed">
        <EmptyView
          className="pm-empty"
          title={t("web.pm-compliance.accessTitle")}
          body={t("web.pm-compliance.accessBody")}
        />
      </main>
    );

  return (
    <main
      className="shell-sheet pmc-sheet is-washed"
      aria-busy={pmc.loading}
      ref={page}
    >
      <header className="pmc-head">
        <div className="pmc-head-titles">
          <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
            {t("web.pm-compliance.title")}
          </h1>
          <p className="pmc-facts">{facts}</p>
          {views}
        </div>
        {exportAction}
        <SectionMenu scope=".pmc-sheet" headings=".pmc-body h2" />
        {pmc.online ? (
          <RangeMenu
            {...chooseRange}
            className="pmc-range"
            label={t("web.pm-compliance.rangeLabel", {
              range: pmComplianceRangeText(pmc.range),
            })}
          >
            <RangeFace
              range={pmc.range}
              dates={shown?.value.range ?? null}
              narrow={narrow}
            />
          </RangeMenu>
        ) : null}
      </header>
      <p className="sr-only" role="status">
        {pmc.announced}
      </p>
      <div className="pmc-body">
        {shown || pmc.filtered || (pmc.online && !pmc.failed) ? (
          <PmComplianceControls pmc={pmc} />
        ) : null}
        {state.failure && shown ? (
          <div className="pmc-range-failed wash-card" role="alert">
            <LoadFailedPill />
            <p className="hum-type-row-title">
              {t("web.pm-compliance.loadFailed")}
            </p>
            <p className="hum-type-body">
              {pmComplianceFiltered(shown.filters) ||
              (pmc.askFailed && pmComplianceFiltered(pmc.askFailed.filters))
                ? t("web.pm-compliance.filter.failed")
                : pmComplianceErrorBody(shown.range)}
            </p>
            <TryAgain onClick={pmc.retry} busy={pmc.loading} />
          </div>
        ) : null}
        {shown ? (
          <Report
            key={ask}
            ask={ask}
            place={place}
            value={shown.value}
            presentation={pmc.settings.presentation}
            range={shown.range}
            loadedAt={pmc.online ? null : shown.at}
            fresh={state.fresh}
            timeZone={timeZone}
            layout={layout}
            narrow={narrow}
            open={open}
            openList={pmc.openList}
            changeRange={
              pmc.online ? (
                <RangeMenu {...chooseRange}>
                  {t("web.pm-compliance.changeRange")}
                </RangeMenu>
              ) : null
            }
            insight={
              <ChartInsight
                auto
                name={t("web.pm-compliance.title")}
                timeZone={timeZone}
                online={pmc.online}
                reading={shown.at}
                source={() => pmInsight(insights, shown.site, shown)}
                onRefused={pmc.retry}
              />
            }
          />
        ) : pmc.failed ? (
          <LoadFailed
            className="wash-card pmc-failed"
            title={t("web.pm-compliance.loadFailed")}
            body={
              pmc.online
                ? pmComplianceErrorBody(pmc.range)
                : t("web.pm-compliance.offlineNothing")
            }
            offline={!pmc.online}
            onRetry={pmc.retry}
            busy={pmc.loading}
          />
        ) : !pmc.online ? (
          <LoadFailed
            className="wash-card pmc-failed"
            title={t("web.pm-compliance.loadFailed")}
            body={t("web.pm-compliance.offlineNothing")}
            offline
            onRetry={pmc.retry}
          />
        ) : (
          <PmComplianceLoading
            wide={layout === "wide" && !narrow}
            narrow={narrow}
          />
        )}
        <RecoveryPlate
          key={planning?.siteId}
          planning={planning}
          recovery={pmc.recovery}
          online={pmc.online}
          timeZone={timeZone}
          onChanged={() => setChanges((n) => n + 1)}
          onOpenOrder={openOrder}
          onOpenPm={openPm}
        />
        {recoveryPlan(changes)}
      </div>
      {shown ? (
        <CyclesSheet
          sheet={pmc.sheet}
          value={shown.value}
          online={pmc.online}
          timeZone={timeZone}
          onCycles={(scope, count) => pmc.openSheet(scope, count)}
          onBack={pmc.sheetBack}
          onClose={pmc.closeSheet}
          onOpenOrder={openOrder}
          onOpenPm={openPm}
          place={place}
        />
      ) : null}
      {choosing ? (
        <ChooseDates
          today={today}
          from={shown?.value.range.from ?? today}
          to={shown?.value.range.to ?? today}
          onChoose={(from, to) => {
            setChoosing(false);
            pmc.choose({ kind: "dates", from, to });
          }}
          onClose={() => setChoosing(false)}
        />
      ) : null}
    </main>
  );
}

function RangeFace({
  range,
  dates,
  narrow,
}: {
  range: PmComplianceRange;
  dates: { from: string; to: string } | null;
  narrow: boolean;
}) {
  const second =
    narrow && range.kind === "days" && dates
      ? pmComplianceDatesText(dates.from, dates.to)
      : null;
  return (
    <>
      {narrow ? null : <Icon id="calendar" size={14} />}
      <span className="pmc-range-text">
        <span>{pmComplianceRangeText(range)}</span>
        {second ? <span className="pmc-range-dates">{second}</span> : null}
      </span>
      <Icon id="chevron-down" size={14} />
    </>
  );
}

type MenuDays = (typeof PM_COMPLIANCE_MENU)[number];

/** Draws its own button: MenuTrigger wires a plain `<button>`, not a component around one. */
function RangeMenu({
  className = "",
  label,
  children,
  onDays,
  onDates,
}: {
  className?: string;
  label?: string;
  children: ReactNode;
  onDays: (days: MenuDays) => void;
  onDates: () => void;
}) {
  return (
    <MenuTrigger>
      <button
        type="button"
        className={`hum-btn hum-btn--secondary ${className}`}
        aria-description={label}
      >
        {children}
      </button>
      <Menu placement="bottom end" aria-label={t("web.pm-compliance.title")}>
        {PM_COMPLIANCE_MENU.map((days) => (
          <MenuItem key={days} id={`d${days}`} onAction={() => onDays(days)}>
            {pmComplianceRangeText({ kind: "days", days })}
          </MenuItem>
        ))}
        <MenuItem id="dates" onAction={onDates}>
          {t("web.pm-compliance.chooseDates")}
        </MenuItem>
      </Menu>
    </MenuTrigger>
  );
}

const plainTable: PmTable = { sort: null, all: false, query: "" };

/** A table's settings and how to change them. */
interface TableState {
  table: PmTable;
  setTable: (next: Partial<PmTable>) => void;
}

function Report({
  ask,
  place,
  value,
  presentation,
  range,
  loadedAt,
  fresh,
  timeZone,
  layout,
  narrow,
  open,
  openList,
  changeRange,
  insight,
}: {
  /** The site, range and filters this report answers. */
  ask: string;
  place: PmCompliance["place"];
  value: PmComplianceAnswer;
  /** Explain and the observation, at the end of the headline's card. */
  insight: ReactNode;
  presentation: PmCompliancePresentation;
  range: PmComplianceRange;
  /** Set when offline. */
  loadedAt: string | null;
  /** False offline and after a failed refresh: no count of cycles still needed. */
  fresh: boolean;
  timeZone: string;
  layout: Layout;
  narrow: boolean;
  open: Open;
  openList: (group: PmComplianceGroup) => void;
  changeRange: ReactNode;
}) {
  const [tables, setTables] = useState<PmTables>(
    () => placeFor(place.current, ask).tables,
  );
  // Once this report shows, what was kept for another one is gone.
  useEffect(() => {
    place.current = placeFor(place.current, ask);
  }, [place, ask]);
  const keepDay = (day: string | null) => {
    place.current = { ...placeFor(place.current, ask), day };
  };
  const tableOf = (name: keyof PmTables): TableState => {
    const table = tables[name] ?? plainTable;
    return {
      table,
      setTable: (next) => {
        const now = { ...tables, [name]: { ...table, ...next } };
        place.current = { ...placeFor(place.current, ask), tables: now };
        setTables(now);
      },
    };
  };
  const figuresOf = (name: "timeline" | "comparison") => {
    const { table, setTable } = tableOf(name);
    return [table.all, (all: boolean) => setTable({ all })] as const;
  };
  const wide = layout === "wide" && !narrow;
  const listed = value.switched_off.list.length > 0;
  const offPlace = pmComplianceOffPlace(wide ? "wide" : "compact", listed);
  const card = (
    <Card
      open={open}
      value={value}
      range={range}
      loadedAt={loadedAt}
      fresh={fresh}
      narrow={narrow}
      timeZone={timeZone}
      changeRange={changeRange}
      insight={insight}
    />
  );
  const all = allOf(value);
  const lead = pmComplianceLead(presentation, value);
  const timeline =
    value.periods?.length && value.site.due > 0 ? (
      <CycleTimeline
        periods={value.periods}
        today={value.range.today}
        open={(period) => open("due", all, period.due, period)}
        day={placeFor(place.current, ask).day}
        onDay={keepDay}
        figures={figuresOf("timeline")}
      />
    ) : null;
  const brief =
    timeline && lead === "timeline" ? (
      <div className="pmc-brief is-timeline wash-card">
        {timeline}
        {card}
      </div>
    ) : timeline ? (
      <div className="pmc-brief wash-card">
        {card}
        {timeline}
      </div>
    ) : (
      card
    );
  const compared = value.comparison ? (
    <PmComparison
      value={value}
      comparison={value.comparison}
      open={(period) => open("due", all, period.due, period)}
      figures={figuresOf("comparison")}
    />
  ) : null;
  const comparedFirst = lead === "comparison" ? compared : null;
  const comparedAfter = lead === "comparison" ? null : compared;
  const how = <HowCounted value={value} narrow={narrow} />;
  const list = (
    <CountedList
      value={value}
      narrow={narrow}
      offPlace={offPlace}
      open={open}
    />
  );
  const off = listed ? (
    <SwitchedOff value={value} narrow={narrow} timeZone={timeZone} />
  ) : null;
  const crews = narrow ? (
    <CrewRows value={value} openList={openList} />
  ) : (
    <CrewTable value={value} open={open} {...tableOf("crew")} />
  );
  const breakdown = (kind: PmComplianceBreakdownKind) => (
    <Breakdown
      {...tableOf(kind)}
      kind={kind}
      value={value}
      narrow={narrow}
      open={open}
      openList={openList}
    />
  );
  const breakdowns = (
    <>
      {breakdown("asset")}
      {value.locations?.length ? breakdown("location") : null}
      {value.plans?.length ? breakdown("plan") : null}
    </>
  );
  if (wide)
    return (
      <div className="pmc-grid is-wide">
        {comparedFirst}
        <div className="pmc-overview">{brief}</div>
        {list}
        <div className="pmc-off-slot">
          {how}
          {off}
        </div>
        {comparedAfter}
        {crews}
        {breakdowns}
      </div>
    );
  return (
    <div className="pmc-grid">
      {comparedFirst}
      {brief}
      {list}
      {how}
      {comparedAfter}
      {crews}
      {breakdowns}
      {off}
    </div>
  );
}

function Card({
  open,
  value,
  range,
  loadedAt,
  fresh,
  narrow,
  timeZone,
  changeRange,
  insight,
}: {
  value: PmComplianceAnswer;
  insight: ReactNode;
  range: PmComplianceRange;
  loadedAt: string | null;
  fresh: boolean;
  open: Open;
  /** Under 768px the range selector alone shows the period: no eyebrow. */
  narrow: boolean;
  timeZone: string;
  changeRange: ReactNode;
}) {
  const [highlight, setHighlight] = useState<PmCycleOutcome | null>(null);
  const site = value.site;
  const look = pmComplianceLook(site.state, fresh);
  const all = allOf(value);
  const judged = judgePmCompliance(value);
  const judgement = judged
    ? pmComplianceJudgement(judged.target, judged.state)
    : { target: t("web.pm-compliance.part.target"), state: null };
  const offline = loadedAt ? (
    <p className="pmc-offline" role="status">
      <Icon id="wifi-off" size={14} />
      <span>{pmComplianceOfflineText(loadedAt, timeZone)}</span>
    </p>
  ) : null;
  const eyebrow = narrow ? null : (
    <p className="pmc-eyebrow">
      {range.kind === "days"
        ? pmComplianceEyebrow(range, !judged)
        : pmComplianceEyebrow(
            {
              kind: "dates",
              from: value.range.from,
              to: value.range.to,
            },
            !judged,
          )}
    </p>
  );
  if (site.rate === null)
    return (
      <section className="pmc-card wash-card is-nothing">
        {offline}
        {eyebrow}
        <h2 className="hum-type-title-section pmc-nothing-title">
          {t("web.pm-compliance.nothingDueTitle")}
        </h2>
        <p className="hum-type-body pmc-muted-text">
          {pmComplianceNothingDueText(
            site.counts.paused,
            site.counts.switched_off,
          )}
        </p>
        {judgement.target ? (
          <p className="pmc-target">{judgement.target}</p>
        ) : null}
        {judgement.state ? (
          <p className="pmc-state">{judgement.state}</p>
        ) : null}
        {changeRange ? (
          <div className="pmc-card-actions">{changeRange}</div>
        ) : null}
        {insight}
      </section>
    );
  const state = judgement.state;
  return (
    <section className={`pmc-card${value.periods?.length ? "" : " wash-card"}`}>
      {offline}
      {value.periods?.length ? (
        <p className="pmc-eyebrow">{t("web.pmHistory.onTime")}</p>
      ) : (
        eyebrow
      )}
      <p className="sr-only">
        {judged
          ? pmComplianceSpokenCard(site.rate, judged.target, judged.state)
          : t("web.pm-compliance.part.spoken", { rate: site.rate })}
      </p>
      <div className="pmc-card-main" aria-hidden="true">
        <span className="pmc-number">{pmComplianceRateText(site.rate)}</span>
        <span className="pmc-judgement">
          {judgement.target ? (
            <span className="pmc-target">{judgement.target}</span>
          ) : null}
          {state ? (
            <span className={`pmc-state${look.tone ? ` is-${look.tone}` : ""}`}>
              {look.tone === "amber" ? <Icon id="warning" size={14} /> : null}
              {look.tone === "clear" ? (
                <Icon id="check-circle" size={14} />
              ) : null}
              {state}
            </span>
          ) : null}
        </span>
      </div>
      {!value.periods?.length && (
        <>
          <div className="pmc-outcomes" aria-hidden="true">
            {PM_COUNTED_OUTCOMES.map(
              (o) =>
                site.counts[o] > 0 && (
                  <span
                    key={o}
                    data-outcome={o}
                    className={
                      highlight && highlight !== o ? "is-dim" : undefined
                    }
                    style={{ flexGrow: site.counts[o] }}
                  />
                ),
            )}
          </div>
          <div className="pmc-outcome-labels">
            {PM_COUNTED_OUTCOMES.map(
              (o) =>
                site.counts[o] > 0 && (
                  <button
                    type="button"
                    key={o}
                    aria-label={pmComplianceNumberName(o, site.counts[o], all)}
                    data-opens={pmComplianceScopeKey({ number: o, group: all })}
                    onPointerEnter={(e) => {
                      if (e.pointerType === "mouse") setHighlight(o);
                    }}
                    onPointerLeave={() => setHighlight(null)}
                    onFocus={() => setHighlight(o)}
                    onBlur={() => setHighlight(null)}
                    onClick={() => open(o, all, site.counts[o])}
                  >
                    <span data-outcome={o} aria-hidden="true" />
                    {outcomeText(o)} <strong>{site.counts[o]}</strong>
                    <Icon id="chevron-right" size={14} />
                  </button>
                ),
            )}
          </div>
        </>
      )}
      <div className="pmc-card-foot">
        <p>{pmComplianceDoneText(site.counts.on_time, site.due)}</p>
        {look.showMore && site.more_on_time_needed !== null ? (
          <p>{pmComplianceMoreText(site.more_on_time_needed)}</p>
        ) : null}
      </div>
      {insight}
    </section>
  );
}

function HowCounted({
  value,
  narrow,
}: {
  value: PmComplianceAnswer;
  narrow: boolean;
}) {
  const d = value.definition;
  const rest = [d.target, d.route].filter((s): s is string => s !== null);
  return (
    <details className={`pmc-how${narrow ? "" : " wash-card"}`}>
      <summary className={narrow ? "pmc-how-label" : "hum-type-title-section"}>
        {t("web.pm-compliance.howCounted")}
      </summary>
      <p>{d.metric}</p>
      <p className={narrow ? undefined : "pmc-muted-text"}>{rest.join(" ")}</p>
    </details>
  );
}

function PlateHead({ title, note }: { title: string; note?: string }) {
  return (
    <header className="pmc-plate-head">
      <h2 className="hum-type-title-section">{title}</h2>
      {note ? <p className="pmc-note">{note}</p> : null}
    </header>
  );
}

function CountedList({
  value,
  narrow,
  offPlace,
  open,
}: {
  value: PmComplianceAnswer;
  narrow: boolean;
  offPlace: "right" | "below" | null;
  open: Open;
}) {
  const site = value.site;
  const total = site.due + site.left_out;
  return (
    <section className="pmc-plate wash-card pmc-list">
      {narrow ? null : (
        <PlateHead
          title={t("web.pm-compliance.inRange")}
          note={pmComplianceInRangeNote(total)}
        />
      )}
      <CountedRows
        totals={site}
        group={allOf(value)}
        narrow={narrow}
        offPlace={offPlace}
        onOpen={(outcome, count) => open(outcome, allOf(value), count)}
      />
    </section>
  );
}

function SwitchedOff({
  value,
  narrow,
  timeZone,
}: {
  value: PmComplianceAnswer;
  narrow: boolean;
  timeZone: string;
}) {
  const off = value.switched_off;
  return (
    <section className="pmc-plate wash-card pmc-off">
      <PlateHead
        title={
          narrow
            ? t("web.pm-compliance.off.titleNarrow")
            : t("web.pm-compliance.off.title")
        }
        note={pmComplianceOffNote(off.pms, off.cycles)}
      />
      <ul className="pmc-off-rows">
        {off.list.map((row) => {
          const periods = [...row.periods].reverse();
          return (
            <li key={row.pm.id} className="pmc-off-row">
              <div className="pmc-off-title">
                <span className="hum-type-row-title">{row.pm.name}</span>
                <span className="pmc-code">{row.pm.number}</span>
              </div>
              {periods.map((period, i) => (
                <div key={period.at} className="pmc-off-period">
                  <p className="pmc-meta">
                    {[
                      i === 0 ? pmComplianceOffMeta(row) : null,
                      pmComplianceOffPeriodText(period, timeZone),
                    ]
                      .filter((part): part is string => part !== null)
                      .join(" · ")}
                  </p>
                  {period.reason && !period.imported ? (
                    <p className="pmc-quote">
                      {pmComplianceQuote(period.reason)}
                    </p>
                  ) : null}
                </div>
              ))}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function NumberCell({
  number,
  count,
  group,
  open,
}: {
  number: PmCycleOutcome | "due";
  count: number;
  group: PmComplianceGroup;
  open: Open;
}) {
  return (
    <td className="pmc-num">
      {pmComplianceOpens(count) ? (
        <button
          type="button"
          className="pmc-cell-link"
          aria-label={pmComplianceNumberName(number, count, group)}
          data-opens={pmComplianceScopeKey({ number, group })}
          onClick={() => open(number, group, count)}
        >
          {count}
        </button>
      ) : (
        <span className="pmc-zero">{count}</span>
      )}
    </td>
  );
}

function RateCell({
  totals,
  group,
  open,
}: {
  totals: PmComplianceTotals;
  group: PmComplianceGroup;
  open: Open;
}) {
  if (totals.rate === null)
    return (
      <td className="pmc-num pmc-rate is-none">
        {t("web.pm-compliance.noneDue")}
      </td>
    );
  return (
    <td className="pmc-num pmc-rate">
      <span aria-hidden="true" className="pmc-rate-track">
        <span style={{ width: `${totals.rate}%` }} />
      </span>
      {pmComplianceRateOpens(totals) ? (
        <button
          type="button"
          className="pmc-cell-link"
          aria-label={pmComplianceRateName(totals.rate, group)}
          data-opens={pmComplianceScopeKey({ number: "due", group })}
          onClick={() => open("due", group, totals.due)}
        >
          {pmComplianceRateText(totals.rate)}
        </button>
      ) : (
        <span className="pmc-zero">{pmComplianceRateText(totals.rate)}</span>
      )}
    </td>
  );
}

function GroupBreakdown({
  totals,
  group,
  open,
  children,
}: {
  totals: PmComplianceTotals;
  group: PmComplianceGroup;
  open: Open;
  children: ReactNode;
}) {
  return (
    <QuickView
      label={pmComplianceGroupText(group)}
      trigger={
        <>
          <span>{children}</span>
          <Icon id="chevron-down" size={14} />
        </>
      }
    >
      {(close) => (
        <div className="quick-list">
          {(["due", ...COLUMNS] as const).map((outcome) => {
            const count =
              outcome === "due" ? totals.due : totals.counts[outcome];
            return (
              <button
                key={outcome}
                type="button"
                disabled={!pmComplianceOpens(count)}
                className="quick-line"
                onClick={() => {
                  close();
                  open(outcome, group, count);
                }}
              >
                <span>
                  {outcome === "due"
                    ? t("web.pm-compliance.col.due")
                    : outcomeText(outcome)}
                </span>
                <strong>{count}</strong>
              </button>
            );
          })}
        </div>
      )}
    </QuickView>
  );
}
function TotalsCells({
  totals,
  group,
  open,
}: {
  totals: PmComplianceTotals;
  group: PmComplianceGroup;
  open: Open;
}) {
  return (
    <>
      <NumberCell number="due" count={totals.due} group={group} open={open} />
      {COLUMNS.map((o) => (
        <NumberCell
          key={o}
          number={o}
          count={totals.counts[o]}
          group={group}
          open={open}
        />
      ))}
      <RateCell totals={totals} group={group} open={open} />
    </>
  );
}

function sortTotals<T extends PmComplianceTotals>(
  rows: readonly T[],
  sort: PmTableSort | null,
) {
  if (!sort) return rows;
  const { metric, descending } = sort;
  const get = (row: T) =>
    metric === "rate" || metric === "due" ? row[metric] : row.counts[metric];
  return [...rows].sort((a, b) => {
    const x = get(a),
      y = get(b);
    if (x === null || y === null)
      return Number(x === null) - Number(y === null);
    return descending ? y - x : x - y;
  });
}
function TableHead({
  first,
  sort,
  setSort,
}: {
  first: string;
  sort: PmTableSort | null;
  setSort: (sort: PmTableSort | null) => void;
}) {
  const heading = (metric: PmTableSort["metric"], label: string) => {
    const active = sort?.metric === metric;
    return (
      <th
        scope="col"
        key={metric}
        className="pmc-num"
        aria-sort={
          active ? (sort.descending ? "descending" : "ascending") : undefined
        }
      >
        <button
          type="button"
          onClick={() =>
            setSort(
              active && !sort.descending
                ? null
                : { metric, descending: !active },
            )
          }
        >
          {label}
          {active && (
            <Icon id={sort.descending ? "arrow-down" : "arrow-up"} size={13} />
          )}
        </button>
      </th>
    );
  };
  return (
    <thead>
      <tr>
        <th scope="col" className="pmc-name">
          {first}
        </th>
        {heading("due", t("web.pm-compliance.col.due"))}
        {COLUMNS.map((o) => heading(o, outcomeText(o)))}
        {heading("rate", t("web.pm-compliance.title"))}
      </tr>
    </thead>
  );
}

function CrewTable({
  value,
  open,
  table: { sort },
  setTable,
}: { value: PmComplianceAnswer; open: Open } & TableState) {
  const target = value.site.target;
  return (
    <section className="pmc-plate wash-card pmc-crews">
      <PlateHead
        title={t("web.pm-compliance.byCrew")}
        note={t("web.pm-compliance.crewNote")}
      />
      <div className="pmc-table-wrap">
        <table className="pmc-table">
          <TableHead
            sort={sort}
            setSort={(sort) => setTable({ sort })}
            first={t("web.pm-compliance.col.crew")}
          />
          <tbody>
            {sortTotals(value.crews, sort).map((row) => {
              const group: PmComplianceGroup = { kind: "crew", crew: row.crew };
              return (
                <tr key={row.crew?.id ?? "none"}>
                  <th scope="row" className="pmc-name">
                    <GroupBreakdown totals={row} group={group} open={open}>
                      {pmComplianceGroupText(group)}
                    </GroupBreakdown>
                  </th>
                  <TotalsCells totals={row} group={group} open={open} />
                </tr>
              );
            })}
            <tr className="is-total">
              <th scope="row" className="pmc-name">
                {value.scope === "subset"
                  ? t("web.pm-compliance.part.total")
                  : t("web.pm-compliance.siteTotal")}
              </th>
              <TotalsCells
                totals={value.site}
                group={allOf(value)}
                open={open}
              />
            </tr>
          </tbody>
        </table>
      </div>
      <footer className="pmc-plate-foot">
        <p>{t("web.pm-compliance.crewFoot")}</p>
        {target !== null ? (
          <p>{t("web.pm-compliance.siteTotalTarget", { target })}</p>
        ) : null}
      </footer>
    </section>
  );
}

function GroupRow({
  group,
  totals,
  openList,
}: {
  group: PmComplianceGroup;
  totals: PmComplianceTotals;
  openList: (group: PmComplianceGroup) => void;
}) {
  const opens = pmComplianceGroupOpens(totals);
  const meta = [pmComplianceGroupCode(group), pmComplianceGroupLine(totals)]
    .filter((part): part is string => part !== null)
    .join(" · ");
  const body = (
    <>
      <span className="pmc-group-text">
        <span className="pmc-group-name">{pmComplianceGroupText(group)}</span>
        <span className="pmc-meta">{meta}</span>
      </span>
      <span className="pmc-group-rate">
        {totals.rate === null ? null : pmComplianceRateText(totals.rate)}
      </span>
      <span className="pmc-row-go">
        {opens ? <Icon id="chevron-right" size={14} /> : null}
      </span>
    </>
  );
  return (
    <li>
      {opens ? (
        <button
          type="button"
          className="pmc-group-row"
          data-opens={pmComplianceListKey(group)}
          onClick={() => openList(group)}
        >
          {body}
        </button>
      ) : (
        <div className="pmc-group-row is-zero">{body}</div>
      )}
    </li>
  );
}

function CrewRows({
  value,
  openList,
}: {
  value: PmComplianceAnswer;
  openList: (group: PmComplianceGroup) => void;
}) {
  return (
    <section className="pmc-plate wash-card pmc-crews">
      <header className="pmc-plate-head is-stacked">
        <h2 className="hum-type-title-section">
          {t("web.pm-compliance.byCrew")}
        </h2>
        <p className="pmc-note">{t("web.pm-compliance.crewNoteNarrow")}</p>
      </header>
      <ul className="pmc-rows">
        {value.crews.map((row) => (
          <GroupRow
            key={row.crew?.id ?? "none"}
            group={{ kind: "crew", crew: row.crew }}
            totals={row}
            openList={openList}
          />
        ))}
      </ul>
    </section>
  );
}

function Breakdown({
  kind,
  value,
  narrow,
  open,
  openList,
  table: { sort, all, query },
  setTable,
}: {
  kind: PmComplianceBreakdownKind;
  value: PmComplianceAnswer;
  narrow: boolean;
  open: Open;
  openList: (group: PmComplianceGroup) => void;
} & TableState) {
  const every = pmComplianceBreakdown(value, kind);
  const rows = query.trim()
    ? every.filter((row) =>
        pmComplianceAssetMatches(
          { name: pmComplianceGroupText(row.group), code: row.code },
          query,
        ),
      )
    : pmComplianceBreakdownRows(every, all || (!!sort && !narrow));
  const total = every.length;
  const words = pmComplianceBreakdownText(
    kind,
    rows.length,
    total,
    query.trim(),
  );
  const more =
    !all &&
    (!sort || narrow) &&
    !query.trim() &&
    total > PM_COMPLIANCE_ASSETS_SHOWN;
  const showAll = more ? (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      onClick={() => setTable({ all: true })}
    >
      {words.showAll}
    </button>
  ) : null;
  const head = (
    <header className="pmc-plate-head pmc-asset-head">
      <div>
        <h2 className="hum-type-title-section">{words.title}</h2>
        <p className="pmc-note">{narrow ? words.noteNarrow : words.note}</p>
      </div>
      {total > 0 || query ? (
        <RecordSearch
          label={words.find}
          query={query}
          onChange={(query) => setTable({ query })}
        />
      ) : null}
    </header>
  );
  const foot = (
    <footer className="pmc-plate-foot">
      <p role="status">
        {query.trim()
          ? rows.length === 0
            ? words.none
            : words.matches
          : words.foot}
      </p>
      {showAll}
    </footer>
  );
  if (narrow)
    return (
      <section className="pmc-plate wash-card pmc-assets">
        {head}
        <ul className="pmc-rows">
          {rows.map((row) => (
            <GroupRow
              key={row.id}
              group={row.group}
              totals={row}
              openList={openList}
            />
          ))}
        </ul>
        {showAll || query.trim() ? foot : null}
      </section>
    );
  return (
    <section className="pmc-plate wash-card pmc-assets">
      {head}
      <div className="pmc-table-wrap">
        <table className="pmc-table">
          <TableHead
            sort={sort}
            setSort={(sort) => setTable({ sort })}
            first={words.column}
          />
          <tbody>
            {sortTotals(rows, sort).map((row) => (
              <tr key={row.id}>
                <th scope="row" className="pmc-name">
                  <GroupBreakdown totals={row} group={row.group} open={open}>
                    {pmComplianceGroupText(row.group)}
                    {row.code ? (
                      <span className="pmc-asset-code">{row.code}</span>
                    ) : null}
                  </GroupBreakdown>
                </th>
                <TotalsCells totals={row} group={row.group} open={open} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {foot}
    </section>
  );
}
