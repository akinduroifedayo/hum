import { t as sessionText } from "@hum/i18n/session";
import { t } from "@hum/i18n/web";
import {
  type AssetRow,
  dayWithYear,
  filteredReadings,
  forecastAt,
  forecastWindow,
  type Meter,
  type MeterForecast,
  type MeterHistory,
  type MeterPmPlan,
  type MeterPoint,
  type MeterSummary,
  meterPmForecastOn,
  type MeterReading as Reading,
  type ReadingFilter,
  readingCounts,
  siteToday,
  usageBarHeight,
  usageChart,
  usageColumns,
  usageScale,
  useForReading,
} from "@hum/session";
import { type ReactNode, useEffect, useId, useState } from "react";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { RecordActivity, useRecordActivity } from "../audit/RecordActivity.tsx";
import { SideTabs } from "../locations/SideTabs.tsx";
import {
  deltaText,
  flagSentence,
  forecastText,
  kindText,
  lateText,
  meterDate,
  meterIcon,
  noForecastHelp,
  noneConfirmed,
  numberText,
  rateText,
  readingText,
  sourceIcon,
  sourceText,
  storedFlagText,
} from "../meters-copy.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { SectionLoadFailed, TryAgain } from "../shell/States.tsx";
import { statesCopy } from "../states-copy.ts";
import { useRecordWidth } from "../work-orders/RecordPage.tsx";
import {
  EditMeterDialog,
  ReadingDecisionDialog,
  RecordDialog,
  ResetDialog,
} from "./MeterDialogs.tsx";
import type { Meters } from "./useMeters.ts";

interface PageProps {
  asset: AssetRow;
  meters: Meters;
  timeZone: string;
}

export function meterTitle(meters: Meters) {
  return meters.detail.saved?.value.meter.name ?? meters.selected?.name ?? "";
}

function LoadingState({
  loaded,
  failed,
  online,
  retry,
  savedAt,
  timeZone,
}: {
  loaded: boolean;
  failed: boolean;
  online: boolean;
  retry: () => void;
  savedAt?: string;
  timeZone: string;
}) {
  // Nothing on this device: a section of the open asset, so offline it is
  // the inset note with no Try again and it reloads on reconnect; a first
  // load that failed online is the Error block in place of the table
  // (DESIGN.md Meters and readings › Error).
  if (!loaded && !savedAt && (!online || failed))
    return (
      <SectionLoadFailed
        title={t("web.meters.loadFailedTitle")}
        body={statesCopy.serverBody}
        offlineBody={t("web.meters.offlineBody")}
        offline={!online}
        onRetry={retry}
      />
    );
  if (!online)
    return (
      <div className="loc-offline meter-load-note" role="status">
        <Icon id="wifi-off" size={16} />
        <p>
          {t("web.meters.noConnection")}
          {savedAt
            ? ` · ${t("web.meters.offlineSaved", {
                when: meterDate(savedAt, timeZone),
              })}`
            : null}
        </p>
      </div>
    );
  if (failed)
    return (
      <div className="loc-failed meter-load-note" role="alert">
        <p>{t("web.meters.refreshFailed")}</p>
        <TryAgain onClick={retry} />
      </div>
    );
  if (loaded) return null;
  return (
    <div
      className="meter-skeleton"
      role="status"
      aria-busy="true"
      aria-label={t("web.meters.loading")}
    >
      {["a", "b", "c"].map((row) => (
        <div key={row} aria-hidden="true">
          {["icon", "name", "value", "rate"].map((part) => (
            <span key={part} className="hum-skeleton" />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Renders again each minute, so an open or cached meter loses its forecast as
 * its confirmed readings age out of the 30 days (#840). Read the time with
 * `Date.now()` on each render, so a reload never works from an older tick. */
function useMinuteTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
}

function Forecast({
  forecast: { average, none: reason },
  unit,
}: {
  forecast: MeterForecast;
  unit: string;
}) {
  return (
    <span
      className={average === null ? "meter-meta" : "meter-mono"}
      title={average === null ? noForecastHelp(reason) : undefined}
    >
      {forecastText(average, unit)}
    </span>
  );
}

function PlanForecasts({
  plans,
  forecast,
  last,
  today,
}: {
  plans: readonly MeterPmPlan[];
  forecast: MeterForecast;
  last: MeterPoint | null;
  today: string;
}) {
  const facts = {
    last_confirmed: last,
    average_per_day: forecast.average,
    no_forecast: forecast.none,
  };
  return plans.map((plan) => {
    const on = meterPmForecastOn(plan, facts, today);
    return (
      <div key={plan.id} className="meter-plan-forecast">
        {plan.title}
        {on
          ? ` · ${sessionText("session.pm-meter.preview.about", { date: dayWithYear(on) })}`
          : null}
      </div>
    );
  });
}

function AssetMeterForecast({
  meter,
  now,
  today,
}: {
  meter: MeterSummary;
  now: number;
  today: string;
}) {
  const forecast = forecastAt(meter.recent_confirmed, now);
  return (
    <>
      <PlanForecasts
        plans={meter.pm_plans ?? []}
        forecast={forecast}
        last={meter.last_confirmed}
        today={today}
      />
      <Forecast forecast={forecast} unit={meter.unit} />
    </>
  );
}

function MeterName({ meter }: { meter: Meter }) {
  return (
    <>
      <span className="meter-lane">
        <Icon id={meterIcon(meter.kind)} size={16} />
      </span>
      <span className="meter-name-text">
        <strong title={meter.name}>{meter.name}</strong>
        <small className="meter-meta">
          {kindText(meter.kind)} · {meter.unit}
        </small>
      </span>
    </>
  );
}

/** The section head's ghost button, or the standard secondary in the empty state. */
function AddMeter({ meters, empty }: { meters: Meters; empty?: boolean }) {
  return (
    <button
      type="button"
      className={
        empty
          ? "hum-btn hum-btn--secondary"
          : "hum-btn hum-btn--ghost meter-ghost"
      }
      onClick={() => meters.showTask({ kind: "add" })}
    >
      <Icon id="plus" size={14} />
      {t("web.meters.add")}
    </button>
  );
}

export function AssetMeters({ meters, timeZone }: PageProps) {
  const { list, online, actions } = meters;
  const rows = list.saved?.value;
  useMinuteTick();
  const now = Date.now();
  const today = siteToday(new Date(now), timeZone);
  return (
    <section className="asset-section meter-section">
      <div className="asset-section-title meter-section-head">
        <h2 className="hum-type-title-section">
          {t("web.meters.meters")}{" "}
          {rows ? <span className="at-count">{rows.length}</span> : null}
        </h2>
        <div className="meter-actions">
          {actions.edit && rows?.length ? <AddMeter meters={meters} /> : null}
          {actions.record && rows?.length ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary meter-record-many"
              onClick={() => meters.showTask({ kind: "record" })}
            >
              {t("web.meters.recordMany")}
            </button>
          ) : null}
        </div>
      </div>
      <LoadingState
        loaded={!!rows}
        failed={list.failed}
        online={online}
        retry={list.reload}
        savedAt={list.saved?.at}
        timeZone={timeZone}
      />
      {rows?.length ? (
        <table className="loc-table meter-table asset-meter-table">
          <thead>
            <tr>
              <th scope="col">{t("web.meters.meter")}</th>
              <th scope="col">{t("web.meters.lastConfirmed")}</th>
              <th scope="col">{t("web.meters.forecast")}</th>
              <th scope="col">
                <span className="sr-only">{t("web.meters.status")}</span>
              </th>
              <th scope="col">
                <span className="sr-only">{t("web.meters.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((meter) => (
              <tr key={meter.id}>
                <td className="meter-cell-name">
                  <button
                    type="button"
                    className="meter-name-button"
                    onClick={() => meters.openMeter(meter)}
                  >
                    <MeterName meter={meter} />
                  </button>
                </td>
                <td className="meter-cell-reading">
                  {meter.last_confirmed ? (
                    <>
                      <span className="meter-mono">
                        {readingText(meter.last_confirmed.value, meter.unit)}
                      </span>
                      <span className="meter-meta meter-row-date">
                        <span
                          className="meter-date-separator"
                          aria-hidden="true"
                        >
                          {" "}
                          ·{" "}
                        </span>
                        {meterDate(meter.last_confirmed.at, timeZone, false)}
                      </span>
                    </>
                  ) : (
                    <span className="meter-meta">
                      {noneConfirmed(meter.has_readings)}
                    </span>
                  )}
                </td>
                <td className="meter-cell-forecast">
                  <AssetMeterForecast meter={meter} now={now} today={today} />
                </td>
                <td className="meter-cell-status">
                  {meter.flagged ? (
                    <span className="meter-signal">
                      <Icon id="warning" size={13} />
                      <span>
                        {t("web.meters.needsCheck", { count: meter.flagged })}
                      </span>
                    </span>
                  ) : null}
                </td>
                <td className="meter-cell-chevron">
                  <Icon id="chevron-right" size={14} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : rows ? (
        <div className="meter-empty">
          <strong>{t("web.meters.noMeters")}</strong>
          <p>
            {t(
              actions.editCopy
                ? "web.meters.noMetersEditor"
                : "web.meters.noMetersReader",
            )}
          </p>
          {actions.edit ? <AddMeter meters={meters} empty /> : null}
        </div>
      ) : null}
    </section>
  );
}

export function MeterSummaryLine({ rows }: { rows: MeterSummary[] }) {
  const flagged = rows.reduce((total, meter) => total + meter.flagged, 0);
  return (
    <div className="meter-summary-line">
      <span>{t("web.meters.railCount", { count: rows.length })}</span>
      {flagged ? (
        <span className="meter-signal">
          · <Icon id="warning" size={13} />
          {t("web.meters.needsCheck", { count: flagged })}
        </span>
      ) : null}
    </div>
  );
}

/**
 * A meter `⋯` menu: the menu part places it under the trailing edge, keys
 * and dismisses it, and hands focus back to the `⋯` before a row runs.
 */
function Overflow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="meter-overflow">
      <MenuTrigger>
        <button
          type="button"
          className="hum-btn hum-btn--ghost meter-ghost meter-overflow-button"
          aria-label={label}
        >
          <Icon id="more" size={16} />
        </button>
        <Menu placement="bottom end" aria-label={label}>
          {children}
        </Menu>
      </MenuTrigger>
    </div>
  );
}

function MeterHeaderActions({ meters }: { meters: Meters }) {
  const { actions, detail } = meters;
  return (
    <div className="loc-actions meter-actions meter-header-actions">
      {actions.edit && detail.saved ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => meters.showTask({ kind: "edit" })}
        >
          {t("web.meters.edit")}
        </button>
      ) : null}
      {actions.manage && detail.saved ? (
        <Overflow label={t("web.meters.actions")}>
          <MenuItem
            id="reset"
            onAction={() => meters.showTask({ kind: "reset" })}
          >
            {t("web.meters.reset")}
          </MenuItem>
        </Overflow>
      ) : null}
      {actions.record && detail.saved ? (
        <button
          type="button"
          className="hum-btn hum-btn--primary"
          onClick={() => meters.showTask({ kind: "record" })}
        >
          {t("web.meters.record")}
        </button>
      ) : null}
    </div>
  );
}

function DailyUse({
  history,
  now,
  timeZone,
  findReading,
}: {
  history: MeterHistory;
  now: number;
  timeZone: string;
  findReading: (id: string) => void;
}) {
  const pattern = useId();
  const label = useId();
  const [inspected, setInspected] = useState<string>();
  const chart = usageChart(history, now, timeZone);
  if (!chart) return null;
  const { bars, average } = chart;
  const max = usageScale(bars, average);
  const plotTop = 4;
  const plot = 96;
  const baseline = plotTop + plot;
  const averageText = t("web.meters.chartAverage", {
    value: rateText(average),
  });
  const averageY = baseline - (Math.max(0, average) * plot) / max;
  const columns = usageColumns(bars);
  const point = columns.find((bar) => bar.id === inspected) ?? columns.at(-1);
  const reading =
    point && history.readings.find((entry) => entry.id === point.id);
  const current = point ? columns.indexOf(point) : -1;
  const move = (index: number) => {
    const next = columns[index];
    if (next) setInspected(next.id);
  };
  return (
    <section className="asset-section meter-chart">
      <div className="meter-chart-head">
        <h2 className="hum-type-title-section">{t("web.meters.useChart")}</h2>
        <span className="meter-average-label" aria-hidden="true">
          {averageText}
        </span>
      </div>
      <figure>
        <svg
          viewBox="0 0 467 104"
          preserveAspectRatio="none"
          role="img"
          aria-labelledby={label}
        >
          <title id={label}>
            {t("web.meters.useChart")} · {averageText}
          </title>
          <defs>
            <pattern
              id={pattern}
              width="5"
              height="5"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <path d="M0 0v5" className="meter-hatch" strokeWidth="2" />
            </pattern>
          </defs>
          <line
            x1="0"
            x2="465"
            y1={baseline}
            y2={baseline}
            className="meter-chart-baseline"
          />
          {columns.map((bar) => {
            const { height, capped } = usageBarHeight(bar, max, plot);
            const { x, width } = bar;
            return (
              <g
                key={bar.id}
                className={bar.id === point?.id ? "is-inspected" : undefined}
              >
                {bar.id === point?.id ? (
                  <rect
                    x={bar.left}
                    y={0}
                    height={baseline}
                    width={bar.slot}
                    className="meter-cursor"
                  />
                ) : null}
                <rect
                  x={x}
                  y={baseline - height}
                  width={width}
                  rx={Math.min(1.3, height / 2)}
                  height={height}
                  className={
                    bar.flagged ? "meter-bar-flagged" : "meter-bar-confirmed"
                  }
                  fill={bar.flagged ? `url(#${pattern})` : undefined}
                />
                {capped ? (
                  <path
                    d={`M${bar.left} ${plotTop + 9}l${bar.slot} -4v3l-${bar.slot} 4z`}
                    className="meter-bar-break"
                  />
                ) : null}
                <rect
                  x={bar.left}
                  width={bar.slot}
                  y={0}
                  height={baseline}
                  fill="transparent"
                  cursor="pointer"
                  onPointerEnter={(event) => {
                    if (event.pointerType === "mouse") setInspected(bar.id);
                  }}
                  onPointerUp={() => setInspected(bar.id)}
                />
              </g>
            );
          })}
          <line
            x1="0"
            x2="465"
            y1={averageY}
            y2={averageY}
            className="meter-average"
          />
        </svg>

        <div className="meter-axis" aria-hidden="true">
          {[forecastWindow, forecastWindow / 2, 0].map((ago) => (
            <span key={ago}>
              {meterDate(new Date(now - ago).toISOString(), timeZone, false)}
            </span>
          ))}
        </div>
        {point ? (
          <div className="meter-inspect">
            {columns.length > 1 ? (
              <div className="meter-scrub">
                {([-1, 1] as const).map((delta) => (
                  <button
                    type="button"
                    key={delta}
                    className="hum-btn hum-btn--secondary"
                    aria-label={t(
                      delta === -1 ? "web.meters.earlier" : "web.meters.later",
                    )}
                    aria-disabled={!columns[current + delta]}
                    onClick={() => move(current + delta)}
                    onKeyDown={(event) => {
                      switch (event.key) {
                        case "ArrowLeft":
                          move(current - 1);
                          break;
                        case "ArrowRight":
                          move(current + 1);
                          break;
                        case "Home":
                          move(0);
                          break;
                        case "End":
                          move(columns.length - 1);
                          break;
                        default:
                          return;
                      }
                      event.preventDefault();
                      event.stopPropagation();
                    }}
                  >
                    <Icon id="chevron-right" size={16} />
                  </button>
                ))}
              </div>
            ) : null}
            <output className="meter-sample" aria-atomic="true">
              <span>{meterDate(point.at, timeZone)}</span>
              <strong className="meter-mono">
                {t("web.meters.rate", {
                  reading: t("web.meters.numberUnit", {
                    value: rateText(point.rate),
                    unit: history.meter.unit,
                  }),
                })}
              </strong>
              {point.flagged ? (
                <span className="meter-signal">
                  <Icon id="warning" size={14} />
                  {t("web.meters.excluded")}
                </span>
              ) : null}
              {reading ? (
                <span className="meter-meta">
                  {readingText(reading.value, history.meter.unit)} ·{" "}
                  {reading.actor_name}
                </span>
              ) : null}
            </output>
            {reading ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => findReading(reading.id)}
              >
                {t("web.meters.findReading")}{" "}
                <Icon id="chevron-down" size={16} />
              </button>
            ) : null}
          </div>
        ) : null}
        {bars.some((bar) => bar.flagged) ? (
          <figcaption>{t("web.meters.chartFlagged")}</figcaption>
        ) : null}
      </figure>
    </section>
  );
}

function CheckNote({
  history,
  meters,
  timeZone,
}: {
  history: MeterHistory;
  meters: Meters;
  timeZone: string;
}) {
  const flags = history.readings.filter(
    (reading) => reading.status === "flagged",
  );
  if (!flags.length) return null;
  return (
    <section className="asset-section meter-check-note">
      <div className="asset-section-title">
        <h2 className="hum-type-title-section meter-signal">
          <Icon id="warning" size={16} />
          {t("web.meters.needsCheck", { count: flags.length })}
        </h2>
      </div>
      {flags.map((reading) => (
        <div key={reading.id}>
          <p>
            {/* A rollover or replacement only explains a lower reading. */}
            {t(
              reading.flag === "lower"
                ? "web.meters.needsCheckBody"
                : "web.meters.needsCheckBodyHigh",
              {
                reading: readingText(reading.value, history.meter.unit),
                when: meterDate(reading.recorded_at, timeZone),
                reason: flagSentence(reading, history.meter),
              },
            )}
          </p>
          {meters.actions.manage ? (
            <div className="meter-actions">
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => meters.showTask({ kind: "check", reading })}
              >
                {t("web.meters.confirm")}
              </button>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => meters.showTask({ kind: "reset", reading })}
              >
                {t("web.meters.reset")}
              </button>
            </div>
          ) : null}
        </div>
      ))}
      {!meters.online && meters.actions.mayCheck ? (
        <p>{t("web.meters.checkOffline")}</p>
      ) : !meters.actions.mayCheck ? (
        <p>{t("web.meters.checkRoles")}</p>
      ) : null}
    </section>
  );
}

function HistoryRow({
  history,
  reading,
  meters,
  timeZone,
  decision,
}: {
  history: MeterHistory;
  reading: Reading;
  meters: Meters;
  timeZone: string;
  decision: MeterHistory["decisions"][number] | undefined;
}) {
  const value = readingText(reading.value, history.meter.unit);
  const use = useForReading(history.confirmed, reading);
  return (
    <tr
      id={`meter-reading-${reading.id}`}
      tabIndex={-1}
      className={reading.status === "void" ? "meter-void-row" : undefined}
    >
      <td className="meter-log-date">
        {meterDate(reading.recorded_at, timeZone)}
      </td>
      <td className="meter-log-value meter-mono">
        {reading.status === "void" ? <s>{value}</s> : value}
      </td>
      <td className="meter-log-use meter-mono">
        {use === null
          ? t("web.meters.dash")
          : deltaText(use, history.meter.unit)}
      </td>
      <td className="meter-log-by">
        <span>{reading.actor_name}</span>
        <span className="meter-meta meter-source">
          <Icon id={sourceIcon(reading.source)} size={12} />
          {sourceText(reading.source)}
        </span>
      </td>
      <td className="meter-log-status">
        {reading.status === "void" && decision ? (
          <span className="meter-icon-line">
            <Icon id="ban" size={13} />
            <span>
              {t("web.meters.voidBy", {
                name: decision.actor_name,
                reason: decision.reason ?? "",
              })}
            </span>
          </span>
        ) : null}
        {reading.status === "held" ? (
          <span className="meter-icon-line">
            <Icon id="person" size={13} />
            <span>{t("web.meters.held")}</span>
          </span>
        ) : null}
        {reading.status === "flagged" && reading.flag ? (
          <span className="meter-signal">
            <Icon id="warning" size={13} />
            <span>{storedFlagText(reading, history.meter)}</span>
          </span>
        ) : null}
        {reading.status === "confirmed" && reading.flag && decision ? (
          <span className="meter-meta">
            {t("web.meters.confirmedBy", {
              name: decision.actor_name,
              when: meterDate(decision.created_at, timeZone),
            })}
          </span>
        ) : null}
        {reading.late_reason && reading.status !== "held" ? (
          <span className="meter-meta">{lateText(reading.late_reason)}</span>
        ) : null}
      </td>
      <td className="meter-log-menu">
        {reading.status !== "void" ? (
          <Overflow label={t("web.meters.readingActions", { reading: value })}>
            <MenuItem
              id="activity"
              onAction={() => {
                meters.showReadingActivity(reading.id);
                meters.setTab("activity");
              }}
            >
              {t("web.meters.showActivity")}
            </MenuItem>
            {meters.actions.manage && reading.status !== "held" ? (
              <MenuItem
                id="void"
                onAction={() => meters.showTask({ kind: "void", reading })}
              >
                {t("web.meters.voidReading")}
              </MenuItem>
            ) : null}
          </Overflow>
        ) : null}
      </td>
    </tr>
  );
}

function Readings({
  now,
  history,
  meters,
  timeZone,
}: {
  history: MeterHistory;
  meters: Meters;
  timeZone: string;
  now: number;
}) {
  const [filter, setFilter] = useState<ReadingFilter>("all");
  const [target, setTarget] = useState<string>();
  useEffect(() => {
    if (!target) return;
    const row = document.getElementById(`meter-reading-${target}`);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "center" });
    setTarget(undefined);
  }, [target]);
  const counts = readingCounts(history.readings);
  const entries = filteredReadings(history.readings, filter).map((reading) => ({
    kind: "reading" as const,
    reading,
    at: reading.recorded_at,
  }));
  const resets =
    filter === "all"
      ? history.decisions.flatMap((decision) =>
          decision.old_final === null || decision.new_start === null
            ? []
            : [
                {
                  kind: "reset" as const,
                  decision,
                  old: decision.old_final,
                  start: decision.new_start,
                  at: decision.effective_at,
                },
              ],
        )
      : [];
  const rows = [...entries, ...resets]
    .reverse()
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const decisions = new Map(history.decisions.map((d) => [d.reading_id, d]));
  return (
    <>
      <DailyUse
        history={history}
        now={now}
        timeZone={timeZone}
        findReading={(id) => {
          setFilter("all");
          setTarget(id);
        }}
      />
      <section className="asset-section meter-section">
        <div className="asset-section-title meter-section-head">
          <h2 className="hum-type-title-section">
            {t("web.meters.readingsTitle")}{" "}
            <span className="at-count">{counts.all}</span>
          </h2>
          <SegmentedControl
            className="meter-segments"
            aria-label={t("web.meters.filters")}
            selectedKeys={[filter]}
            onSelectionChange={onChoice<typeof filter>(setFilter)}
          >
            {(
              [
                ["all", t("web.meters.all")],
                ["flagged", t("web.meters.toCheck", { count: counts.flagged })],
                ["void", t("web.meters.voidCount", { count: counts.void })],
              ] as const
            ).map(([key, label]) => (
              <SegmentedControlItem key={key} id={key}>
                {label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>
        {rows.length ? (
          <table className="loc-table meter-table meter-history-table">
            <thead>
              <tr>
                <th scope="col">{t("web.meters.when")}</th>
                <th scope="col" className="meter-log-value">
                  {t("web.meters.reading")}
                </th>
                <th scope="col" className="meter-log-use">
                  {t("web.meters.use")}
                </th>
                <th scope="col">{t("web.meters.bySource")}</th>
                <th scope="col">
                  <span className="sr-only">{t("web.meters.status")}</span>
                </th>
                <th scope="col">
                  <span className="sr-only">{t("web.meters.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) =>
                row.kind === "reading" ? (
                  <HistoryRow
                    key={row.reading.id}
                    reading={row.reading}
                    history={history}
                    meters={meters}
                    timeZone={timeZone}
                    decision={decisions.get(row.reading.id)}
                  />
                ) : (
                  <tr key={row.decision.id}>
                    <td className="meter-log-date">
                      {meterDate(row.at, timeZone)}
                    </td>
                    <td className="meter-log-value meter-mono">
                      {t("web.meters.resetReadings", {
                        old: readingText(row.old, history.meter.unit),
                        start: readingText(row.start, history.meter.unit),
                      })}
                    </td>
                    <td className="meter-log-use meter-mono">
                      {t("web.meters.dash")}
                    </td>
                    <td className="meter-log-by">{row.decision.actor_name}</td>
                    <td className="meter-log-status">
                      {t(
                        row.decision.kind === "rollover"
                          ? "web.meters.rollover"
                          : "web.meters.replacement",
                      )}
                    </td>
                    <td className="meter-log-menu" />
                  </tr>
                ),
              )}
            </tbody>
          </table>
        ) : (
          <div className="meter-empty">
            <p>
              {t(
                filter === "all"
                  ? "web.meters.noReadings"
                  : filter === "flagged"
                    ? "web.meters.noFlagged"
                    : "web.meters.noVoids",
              )}
            </p>
            {filter !== "all" ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => setFilter("all")}
              >
                {t("web.meters.showAll")}
              </button>
            ) : null}
          </div>
        )}
      </section>
    </>
  );
}

/** One figure in the meter's panel: its name, the value, then plain words. */
function Figure({
  name,
  value,
  children,
}: {
  name: string;
  value: string | { number: string; unit?: string };
  children?: ReactNode;
}) {
  return (
    <div>
      <dt>{name}</dt>
      <dd className="record-figure">
        {typeof value === "string" ? (
          value
        ) : (
          <>
            {value.number}
            {value.unit ? <small> {value.unit}</small> : null}
          </>
        )}
      </dd>
      {children}
    </div>
  );
}

function MeterFigures({
  history,
  selected,
  now,
  timeZone,
}: {
  history: MeterHistory | undefined;
  selected: MeterSummary;
  now: number;
  timeZone: string;
}) {
  const meter = history?.meter ?? selected;
  // #840: live, cached or list row, the forecast comes from the confirmed
  // readings held and now, never from a rate decided at fetch.
  const forecast = forecastAt(
    history ? history.confirmed : selected.recent_confirmed,
    now,
  );
  const last = history ? history.last_confirmed : selected.last_confirmed;
  const plans = history?.pm_plans ?? selected.pm_plans;
  // One size for the row: a value in words sets every value as words.
  const words = !last || forecast.average === null;
  return (
    <dl className={`record-figures${words ? " is-words" : ""}`}>
      <Figure
        name={t("web.meters.lastConfirmed")}
        value={
          last
            ? { number: numberText(last.value), unit: meter.unit }
            : noneConfirmed(
                history ? history.readings.length > 0 : selected.has_readings,
              )
        }
      >
        {last ? <dd>{meterDate(last.at, timeZone)}</dd> : null}
      </Figure>
      <Figure
        name={t("web.meters.forecast")}
        value={
          forecast.average === null
            ? forecastText(null, meter.unit)
            : {
                number: rateText(forecast.average),
                unit: t("web.meters.rate", { reading: meter.unit }),
              }
        }
      >
        <dd>
          {forecast.average === null
            ? noForecastHelp(forecast.none)
            : t("web.meters.averageLabel")}
        </dd>
        {plans?.length ? (
          <dd className="meter-plans">
            <PlanForecasts
              plans={plans}
              forecast={forecast}
              last={last}
              today={siteToday(new Date(now), timeZone)}
            />
          </dd>
        ) : null}
        {plans?.length === 0 ? <dd>{t("web.meters.noPM")}</dd> : null}
      </Figure>
      <Figure
        name={t("web.meters.flagAt")}
        value={{
          number: t("web.meters.multiple", {
            multiple: numberText(meter.flag_multiple),
          }),
        }}
      >
        <dd>{t("web.meters.flagAtHelp")}</dd>
      </Figure>
    </dl>
  );
}

// i18n-ignore: an element id
const OVERVIEW_PANEL = "meter-overview";

export function MeterPage({
  asset,
  meters,
  timeZone,
  rail,
}: PageProps & { rail?: ReactNode }) {
  const { selected, detail, online } = meters;
  const wide = useRecordWidth() === "wide";
  useMinuteTick();
  const now = Date.now();
  if (!selected) return null;
  const history = detail.saved?.value;
  const meter = history?.meter ?? selected;
  const beside = wide && !!rail;
  // Narrow, the readings are what the rail's Overview tab opens.
  const tabbed = !wide && !!rail;
  return (
    <article className={`asset-page meter-page${beside ? " is-two" : ""}`}>
      <div className="asset-record-head">
        <div className="asset-record-title">
          <h1 className="hum-type-title-page">{meter.name}</h1>
          <ul className="asset-record-line">
            <li>{kindText(meter.kind)}</li>
            <li>{meter.unit}</li>
            <li>{asset.name}</li>
          </ul>
        </div>
        <div className="asset-record-actions">
          <MeterHeaderActions meters={meters} />
        </div>
      </div>
      <div className="wo-record-body">
        {beside ? null : rail}
        <div
          className="wo-record-left"
          {...(tabbed
            ? {
                id: OVERVIEW_PANEL,
                role: "tabpanel",
                "aria-label": t("web.meters.overview"),
                hidden: meters.tab !== "overview",
              }
            : {})}
        >
          <MeterFigures
            history={history}
            selected={selected}
            now={now}
            timeZone={timeZone}
          />
          <LoadingState
            loaded={!!history}
            failed={detail.failed}
            online={online}
            retry={detail.reload}
            savedAt={detail.saved?.at}
            timeZone={timeZone}
          />
          {history ? (
            <>
              <CheckNote
                history={history}
                meters={meters}
                timeZone={timeZone}
              />
              <Readings
                key={meter.id}
                now={now}
                history={history}
                meters={meters}
                timeZone={timeZone}
              />
            </>
          ) : null}
        </div>
        {beside ? <div className="wo-record-right">{rail}</div> : null}
      </div>
    </article>
  );
}

/**
 * The meter's Details and Activity: beside its readings from 1280, else one
 * row of tabs under the head with Overview, the readings themselves, first.
 */
export function MeterRail({ asset, meters, timeZone }: PageProps) {
  const beside = useRecordWidth() === "wide";
  // The shared trail files reading decisions under their parent asset.
  const activity = useRecordActivity(
    "asset",
    asset.id,
    asset.name,
    true,
    // i18n-ignore: the audit API's activity kind code
    "Readings",
  );
  const meter = meters.detail.saved?.value.meter ?? meters.selected;
  if (!meter) return null;
  const count =
    activity?.state.status === "loaded"
      ? (activity.state.activityCounts.Readings ?? activity.state.total)
      : null;
  const tab = beside && meters.tab === "overview" ? "details" : meters.tab;
  return (
    <section className="asset-side" aria-label={t("web.meters.details")}>
      <SideTabs<Meters["tab"]>
        label={t("web.meters.views")}
        tabs={[
          ...(beside
            ? []
            : [
                {
                  id: "overview" as const,
                  label: t("web.meters.overview"),
                  panelId: OVERVIEW_PANEL,
                },
              ]),
          { id: "details", label: t("web.meters.details") },
          {
            id: "activity",
            label:
              count === null
                ? t("web.meters.activity")
                : t("web.meters.activityCount", { count }),
          },
        ]}
        selected={tab}
        onSelect={meters.setTab}
      >
        {tab === "overview" ? null : tab === "activity" && activity ? (
          meters.activityReading ? (
            <ReadingActivity
              key={meters.activityReading}
              id={meters.activityReading}
              meters={meters}
            />
          ) : (
            <RecordActivity activity={activity} />
          )
        ) : (
          <dl className="asset-facts">
            <div>
              <dt>{t("web.meters.kind")}</dt>
              <dd>{kindText(meter.kind)}</dd>
            </div>
            <div>
              <dt>{t("web.meters.unit")}</dt>
              <dd>{meter.unit}</dd>
            </div>
            <div>
              <dt>{t("web.meters.asset")}</dt>
              <dd>
                <div className="asset-fact-value">
                  <button
                    type="button"
                    className="asset-inline-action"
                    onClick={meters.closeMeter}
                  >
                    {asset.name}
                  </button>
                  <small className="hum-code">{asset.code}</small>
                </div>
              </dd>
            </div>
            <div>
              <dt>{t("web.meters.flagAt")}</dt>
              <dd>
                {t("web.meters.flagAtRail", {
                  multiple: numberText(meter.flag_multiple),
                })}
              </dd>
            </div>
            <div>
              <dt>{t("web.meters.added")}</dt>
              <dd>
                {meter.created_at
                  ? meterDate(meter.created_at, timeZone, false)
                  : t("web.meters.dash")}
              </dd>
            </div>
            <div>
              <dt>{t("web.meters.counts")}</dt>
              <dd>{t("web.meters.countsRule")}</dd>
            </div>
          </dl>
        )}
      </SideTabs>
    </section>
  );
}

function ReadingActivity({ id, meters }: { id: string; meters: Meters }) {
  const history = meters.detail.saved?.value;
  const reading = history?.readings.find((row) => row.id === id);
  const label =
    reading && history
      ? readingText(reading.value, history.meter.unit)
      : meterTitle(meters);
  const activity = useRecordActivity("meter_reading", id, label);
  return (
    <>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        onClick={() => meters.showReadingActivity(null)}
      >
        {t("web.meters.allReadingsActivity")}
      </button>
      {activity ? <RecordActivity activity={activity} /> : null}
    </>
  );
}

export function MeterTasks(props: PageProps) {
  const { meters } = props;
  const { task, detail, selected, list } = meters;
  if (!task) return null;
  if (task.kind === "add") return <EditMeterDialog key="add" {...props} />;
  const history = selected ? detail.saved?.value : undefined;
  if (task.kind === "record") {
    const rows = history
      ? [
          {
            ...history.meter,
            last_confirmed: history.last_confirmed,
            recent_confirmed: history.confirmed,
            flagged: readingCounts(history.readings).flagged,
            has_readings: history.readings.length > 0,
          },
        ]
      : list.saved?.value;
    return rows?.length ? (
      <RecordDialog
        key={selected?.id ?? "asset"}
        {...props}
        rows={rows}
        single={!!selected}
      />
    ) : null;
  }
  if (!history) return null;
  if (task.kind === "edit")
    return (
      <EditMeterDialog key={history.meter.id} {...props} history={history} />
    );
  if (task.kind === "reset")
    return (
      <ResetDialog
        key={task.reading?.id ?? "rollover"}
        {...props}
        history={history}
        reading={task.reading}
      />
    );
  if (task.kind === "check" || task.kind === "void")
    return (
      <ReadingDecisionDialog
        key={task.reading.id + task.kind}
        {...props}
        history={history}
        reading={task.reading}
        kind={task.kind}
      />
    );
  return null;
}
