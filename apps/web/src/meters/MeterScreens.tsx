import { t } from "@hum/i18n/web";
import type { AssetRow } from "@hum/session";
import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ActivityEntry } from "../audit/AuditEntry.tsx";
import {
  AuditContext,
  RecordActivity,
  useRecordActivity,
} from "../audit/RecordActivity.tsx";
import type { AuditEntryView } from "../audit-api.ts";
import {
  deltaText,
  flagSentence,
  flagText,
  forecastText,
  kindText,
  lateText,
  meterDate,
  meterIcon,
  numberText,
  rateText,
  readingText,
  sourceIcon,
  sourceText,
} from "../meters-copy.ts";
import {
  filteredReadings,
  type Meter,
  type MeterHistory,
  type MeterSummary,
  previousPoint,
  type Reading,
  type ReadingFilter,
  readingCounts,
  usageBars,
  useForReading,
} from "../meters-model.ts";
import { Icon } from "../shell/Icon.tsx";
import {
  EditMeterDialog,
  PointReadout,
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
  if (!online)
    return (
      <div className="loc-offline meter-load-note" role="status">
        <Icon id="wifi-off" size={16} />
        <p>
          {t("web.meters.noConnection")} ·{" "}
          {savedAt
            ? t("web.meters.offlineSaved", {
                when: meterDate(savedAt, timeZone),
              })
            : t("web.meters.offlineNoCache")}
        </p>
      </div>
    );
  if (failed)
    return (
      <div className="loc-failed meter-load-note" role="alert">
        <p>
          {t(loaded ? "web.meters.refreshFailed" : "web.meters.loadFailed")}
        </p>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={retry}
        >
          {t("web.meters.tryAgain")}
        </button>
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
            <span key={part} className="skeleton" />
          ))}
        </div>
      ))}
    </div>
  );
}

function Forecast({ average, unit }: { average: number | null; unit: string }) {
  return (
    <span
      className={average === null ? "meter-meta" : "meter-mono"}
      title={average === null ? t("web.meters.noForecastHelp") : undefined}
    >
      {forecastText(average, unit)}
    </span>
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

function AddMeter({ meters }: { meters: Meters }) {
  return (
    <button
      type="button"
      className="hum-btn hum-btn--ghost meter-ghost"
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
  return (
    <section className="asset-section meter-section">
      <div className="asset-section-title meter-section-head">
        <h2 className="hum-type-title-section">
          {rows
            ? t("web.meters.metersCount", { count: rows.length })
            : t("web.meters.meters")}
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
                      {t("web.meters.noReadings")}
                    </span>
                  )}
                </td>
                <td className="meter-cell-forecast">
                  <Forecast average={meter.average_per_day} unit={meter.unit} />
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
          {actions.edit ? <AddMeter meters={meters} /> : null}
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

function Overflow({
  label,
  children,
}: {
  label: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const panel = useId();
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  useLayoutEffect(() => {
    if (!open || !trigger.current || !popover.current) return;
    const anchor = trigger.current.getBoundingClientRect();
    const menu = popover.current;
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, anchor.right - width)}px`;
    menu.style.top = `${Math.min(anchor.bottom, window.innerHeight - height - 8)}px`;
    menu.querySelector("button")?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !popover.current?.contains(target) &&
        !trigger.current?.contains(target)
      )
        setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = [...(popover.current?.querySelectorAll("button") ?? [])];
    const position = items.indexOf(document.activeElement as HTMLButtonElement);
    const offset = event.key === "ArrowDown" ? 1 : -1;
    event.preventDefault();
    items[(position + offset + items.length) % items.length]?.focus();
  }
  function dismissOnBlur(event: FocusEvent) {
    if (
      !trigger.current?.contains(event.relatedTarget) &&
      !popover.current?.contains(event.relatedTarget)
    )
      setOpen(false);
  }
  return (
    <div className="meter-overflow">
      <button
        ref={trigger}
        type="button"
        className="hum-btn hum-btn--ghost meter-ghost meter-overflow-button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? panel : undefined}
        onBlur={dismissOnBlur}
        onClick={() => setOpen((now) => !now)}
      >
        <Icon id="more" size={16} />
      </button>
      {open ? (
        <div
          ref={popover}
          id={panel}
          className="meter-popover"
          role="menu"
          aria-label={label}
          onBlur={dismissOnBlur}
          onKeyDown={onMenuKey}
        >
          {children(close)}
        </div>
      ) : null}
    </div>
  );
}

export function MeterHeaderActions({ meters }: { meters: Meters }) {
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
          {(close) => (
            <button
              type="button"
              className="loc-menu-item"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                close();
                meters.showTask({ kind: "reset" });
              }}
            >
              {t("web.meters.reset")}
            </button>
          )}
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
  timeZone,
}: {
  history: MeterHistory;
  timeZone: string;
}) {
  const pattern = useId();
  const label = useId();
  const bars = usageBars(history, Date.now(), timeZone);
  const average = history.average_per_day;
  if (bars.length === 0 || average === null) return null;
  const max = Math.max(
    1,
    Math.abs(average),
    ...bars.map((bar) => Math.abs(bar.rate)),
  );
  const negative = bars.some((bar) => bar.rate < 0);
  const baseline = negative ? 76 : 100;
  const scale = (rate: number) => (rate * (negative ? 72 : 96)) / max;
  const averageText = t("web.meters.chartAverage", {
    value: rateText(average),
  });
  const averageY = baseline - scale(average);
  return (
    <section className="asset-section meter-chart">
      <h2 className="hum-type-title-section">{t("web.meters.useChart")}</h2>
      <figure>
        <svg viewBox="0 0 467 160" role="img" aria-labelledby={label}>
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
          {bars.map((bar) => {
            const height = scale(bar.rate);
            return (
              <rect
                key={bar.id}
                x={bar.day * 15 + 2}
                y={baseline - Math.max(0, height)}
                width="11"
                height={Math.max(1, Math.abs(height))}
                className={
                  bar.flagged ? "meter-bar-flagged" : "meter-bar-confirmed"
                }
                fill={bar.flagged ? `url(#${pattern})` : undefined}
              >
                <title>
                  {meterDate(bar.at, timeZone, false)} ·{" "}
                  {t("web.meters.rate", {
                    reading: readingText(bar.rate, history.meter.unit),
                  })}
                </title>
              </rect>
            );
          })}
          <line
            x1="0"
            x2="465"
            y1={averageY}
            y2={averageY}
            className="meter-average"
          />
          <text
            x="465"
            y={Math.max(12, averageY - 4)}
            textAnchor="end"
            className="meter-average-label"
          >
            {averageText}
          </text>
        </svg>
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
    <section className="meter-check-note">
      <h2 className="hum-type-title-section meter-signal">
        <Icon id="warning" size={16} />
        {t("web.meters.needsCheck", { count: flags.length })}
      </h2>
      {flags.map((reading) => (
        <div key={reading.id}>
          <p>
            {t("web.meters.needsCheckBody", {
              reading: readingText(reading.value, history.meter.unit),
              when: meterDate(reading.recorded_at, timeZone),
              reason: flagSentence(
                reading,
                history.meter,
                previousPoint(history.confirmed, reading),
              ),
            })}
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
      {!meters.online && meters.actions.readingMenu ? (
        <p>{t("web.meters.checkOffline")}</p>
      ) : !meters.actions.readingMenu ? (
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
    <tr className={reading.status === "void" ? "meter-void-row" : undefined}>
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
            <span>
              {flagText(
                reading.flag,
                history.meter,
                previousPoint(history.confirmed, reading),
                history.average_per_day,
                reading.value,
                reading.recorded_at,
              )}
            </span>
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
        {meters.actions.readingMenu && reading.status !== "void" ? (
          <Overflow label={t("web.meters.readingActions", { reading: value })}>
            {(close) => (
              <>
                <button
                  type="button"
                  className="loc-menu-item"
                  role="menuitem"
                  tabIndex={-1}
                  onClick={() => {
                    close();
                    meters.showReadingActivity(reading.id);
                    meters.setTab("activity");
                  }}
                >
                  {t("web.meters.showActivity")}
                </button>
                {meters.actions.manage && reading.status !== "held" ? (
                  <button
                    type="button"
                    className="loc-menu-item"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => {
                      close();
                      meters.showTask({ kind: "void", reading });
                    }}
                  >
                    {t("web.meters.voidReading")}
                  </button>
                ) : null}
              </>
            )}
          </Overflow>
        ) : null}
      </td>
    </tr>
  );
}

function Readings({
  history,
  meters,
  timeZone,
}: {
  history: MeterHistory;
  meters: Meters;
  timeZone: string;
}) {
  const [filter, setFilter] = useState<ReadingFilter>("all");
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
    <section className="asset-section meter-section">
      <div className="asset-section-title meter-section-head">
        <h2 className="hum-type-title-section">
          {t("web.meters.readings", { count: counts.all })}
        </h2>
        <fieldset className="hum-segmented">
          <legend className="sr-only">{t("web.meters.filters")}</legend>
          {(
            [
              ["all", t("web.meters.all")],
              ["flagged", t("web.meters.toCheck", { count: counts.flagged })],
              ["void", t("web.meters.voidCount", { count: counts.void })],
            ] as const
          ).map(([key, label]) => (
            <button
              type="button"
              key={key}
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </fieldset>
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
  );
}

export function MeterPage({ asset, meters, timeZone }: PageProps) {
  const { selected, detail, online } = meters;
  if (!selected) return null;
  const history = detail.saved?.value;
  const meter = history?.meter ?? selected;
  const average = history ? history.average_per_day : selected.average_per_day;
  const last = history ? history.last_confirmed : selected.last_confirmed;
  return (
    <div className="asset-page meter-page">
      <div className="meter-title-row">
        <span className="meter-lane">
          <Icon id={meterIcon(meter.kind)} size={24} />
        </span>
        <div>
          <h1 className="hum-type-title-page">{meter.name}</h1>
          <p className="meter-meta">
            {kindText(meter.kind)} · {meter.unit} · {asset.name}
          </p>
        </div>
      </div>
      <dl className="meter-pairs">
        <PointReadout
          title={t("web.meters.lastConfirmed")}
          point={last}
          unit={meter.unit}
          timeZone={timeZone}
        />
        <div>
          <dt>{t("web.meters.forecast")}</dt>
          <dd>
            <Forecast average={average} unit={meter.unit} />
          </dd>
          <dd className="meter-meta">
            {t(
              average === null
                ? "web.meters.noForecastHint"
                : "web.meters.averageLabel",
            )}
          </dd>
          <dd className="meter-meta">{t("web.meters.noPM")}</dd>
        </div>
        <div>
          <dt>{t("web.meters.flagAt")}</dt>
          <dd className="meter-mono">
            {t("web.meters.multiple", {
              multiple: numberText(meter.flag_multiple),
            })}
          </dd>
          <dd className="meter-meta">{t("web.meters.flagAtHelp")}</dd>
        </div>
      </dl>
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
          <CheckNote history={history} meters={meters} timeZone={timeZone} />
          <DailyUse history={history} timeZone={timeZone} />
          <Readings history={history} meters={meters} timeZone={timeZone} />
        </>
      ) : null}
    </div>
  );
}

export function MeterTabs({
  tab,
  setTab,
  count,
  compact,
}: {
  tab: Meters["tab"];
  setTab: Meters["setTab"];
  count: number | null;
  compact: boolean;
}) {
  return (
    <fieldset className="hum-segmented rail-tabs meter-tabs">
      <legend className="sr-only">{t("web.meters.views")}</legend>
      {compact ? (
        <button
          type="button"
          aria-pressed={tab === "overview"}
          onClick={() => setTab("overview")}
        >
          {t("web.meters.overview")}
        </button>
      ) : null}
      <button
        type="button"
        aria-pressed={tab === "details" || (!compact && tab === "overview")}
        onClick={() => setTab("details")}
      >
        {t("web.meters.details")}
      </button>
      <button
        type="button"
        aria-pressed={tab === "activity"}
        onClick={() => setTab("activity")}
      >
        {count === null
          ? t("web.meters.activity")
          : t("web.meters.activityCount", { count })}
      </button>
    </fieldset>
  );
}

export function MeterRail({
  asset,
  meters,
  timeZone,
  compact,
}: PageProps & { compact: boolean }) {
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
  return (
    <aside
      className="shell-rail asset-rail"
      aria-label={t("web.meters.details")}
    >
      <div className="rail-head">
        <MeterTabs
          tab={meters.tab}
          setTab={meters.setTab}
          count={count}
          compact={compact}
        />
      </div>
      {compact && meters.tab === "overview" ? null : (
        <div className="rail-body">
          {meters.tab === "activity" && activity ? (
            meters.activityReading ? (
              <ReadingActivity
                key={meters.activityReading}
                id={meters.activityReading}
                meters={meters}
                timeZone={timeZone}
              />
            ) : (
              <RecordActivity activity={activity} />
            )
          ) : (
            <dl className="asset-rail-items meter-facts">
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
                  <button
                    type="button"
                    className="loc-crumb"
                    onClick={meters.closeMeter}
                  >
                    {asset.name}
                  </button>
                  <span className="hum-code">{asset.code}</span>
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
        </div>
      )}
    </aside>
  );
}

function ReadingActivity({
  id,
  meters,
  timeZone,
}: {
  id: string;
  meters: Meters;
  timeZone: string;
}) {
  const context = useContext(AuditContext);
  const [entries, setEntries] = useState<AuditEntryView[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const history = meters.detail.saved?.value;
  useEffect(() => {
    void attempt;
    if (!context?.online) return;
    let live = true;
    const records = [
      id,
      ...(history?.decisions ?? [])
        .filter((d) => d.reading_id === id)
        .map((d) => d.id),
    ];
    // The audit API's untyped record filter also matches a fact's original ID.
    void Promise.all(
      records.map((record) =>
        context.api.page(context.siteId, { record, kind: "Readings" }),
      ),
    ).then((results) => {
      if (!live) return;
      if (results.some((result) => !result.ok)) {
        setFailed(true);
        return;
      }
      setEntries(
        results
          .flatMap((result) => (result.ok ? result.value.entries : []))
          .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)),
      );
      setFailed(false);
    });
    return () => {
      live = false;
    };
  }, [attempt, context, history, id]);
  return (
    <>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        onClick={() => meters.showReadingActivity(null)}
      >
        {t("web.meters.allReadingsActivity")}
      </button>
      <LoadingState
        loaded={!!entries}
        failed={failed}
        online={meters.online}
        retry={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
        timeZone={timeZone}
      />
      {entries?.length ? (
        <ol className="audit-activity">
          {entries.map((entry) => (
            <ActivityEntry
              key={entry.id}
              entry={entry}
              timeZone={timeZone}
              now={new Date()}
            />
          ))}
        </ol>
      ) : entries ? (
        <p>{t("web.meters.noReadingActivity")}</p>
      ) : null}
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
            average_per_day: history.average_per_day,
            flagged: readingCounts(history.readings).flagged,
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
