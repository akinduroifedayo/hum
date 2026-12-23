import { t } from "@hum/i18n/web";
import {
  judgePmCompliance,
  type PmComplianceAnswer,
  type PmComplianceComparison,
  type PmCompliancePeriod,
  type PmComplianceTrendPoint,
  type PmComplianceTrendRow,
  pmComplianceChange,
  pmCompliancePeriodPair,
  pmComplianceTrend,
  pmComplianceTrendDraws,
} from "@hum/session";
import { type ComponentType, lazy, Suspense, useMemo } from "react";
import { ChartFigures } from "../charts/chart-figures.tsx";
import { lookIsNext } from "../look.ts";
import {
  pmComparisonChangeText,
  pmComparisonCountsText,
  pmComparisonPointText,
} from "../pm-comparison-copy.ts";
import {
  pmComplianceDatesText,
  pmComplianceRateText,
} from "../pm-compliance-copy.ts";
import "../pm-comparison.css";

export type TrendPlotProps = {
  rows: PmComplianceTrendRow[];
  /** The last current step ends today, so more can still fall due in it. */
  unfinished: boolean;
  /** The site's target. Null when it has none, or for part of the site. */
  target: number | null;
};

const TrendPlot = lazy<ComponentType<TrendPlotProps>>(() =>
  import("./TrendPlot.tsx").catch(() => ({ default: () => null })),
);

type Open = (period: PmCompliancePeriod) => void;

export function PmComparison({
  value,
  comparison,
  open,
}: {
  value: Pick<PmComplianceAnswer, "range" | "scope" | "site">;
  comparison: PmComplianceComparison;
  open: Open;
}) {
  const rows = useMemo(() => pmComplianceTrend(comparison), [comparison]);
  const next = lookIsNext();
  const unfinished = rows.at(-1)?.current.period.to === value.range.today;
  const change = pmComplianceChange(value.site, comparison);
  const changed = change.kind === "points";
  const { current, previous } = pmCompliancePeriodPair(value, comparison);
  return (
    <section className="pmc-plate wash-card pmcmp">
      <header className="pmc-plate-head">
        <h2 className="hum-type-title-section">{t("web.pmCompare.title")}</h2>
      </header>
      <div className="pmcmp-summary">
        <WholePeriod
          name={t("web.pmCompare.current")}
          point={current}
          leftOut={current.left_out}
          open={open}
        />
        <WholePeriod
          name={t("web.pmCompare.previous")}
          point={previous}
          leftOut={previous.left_out}
          open={open}
        />
        <p className={changed ? "pmcmp-change" : "pmcmp-change is-why"}>
          {pmComparisonChangeText(change)}
        </p>
      </div>
      {rows.length > 1 ? (
        <>
          {pmComplianceTrendDraws(rows) ? (
            <Suspense
              fallback={<div className={next ? "pmcmp-trend" : "pmcmp-plot"} />}
            >
              <TrendPlot
                rows={rows}
                unfinished={unfinished}
                target={judgePmCompliance(value)?.target ?? null}
              />
            </Suspense>
          ) : null}
          {next ? (
            <StepFigures rows={rows} unfinished={unfinished} open={open} />
          ) : (
            <table className="pmc-table pmcmp-steps">
              <caption className="sr-only">{t("web.pmCompare.trend")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("web.pmCompare.current")}</th>
                  <th scope="col">{t("web.pmCompare.previous")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.current.period.from}>
                    <Step point={row.current} open={open} />
                    <Step point={row.previous} open={open} />
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      ) : null}
      <footer className="pmc-plate-foot">
        <p>{t("web.pmCompare.basis")}</p>
      </footer>
    </section>
  );
}

const datesOf = ({ period }: PmComplianceTrendPoint) =>
  pmComplianceDatesText(period.from, period.to);

const openName = (point: PmComplianceTrendPoint, date = datesOf(point)) =>
  t("web.pmHistory.open", { date, summary: pmComparisonPointText(point) });

/** The chart's exact figures, newest first. */
function StepFigures({
  rows,
  unfinished,
  open,
}: Pick<TrendPlotProps, "rows" | "unfinished"> & { open: Open }) {
  const figure = (point: PmComplianceTrendPoint, dates: string) =>
    point.rate === null ? (
      pmComparisonPointText(point)
    ) : (
      <button
        type="button"
        aria-label={openName(point, dates)}
        onClick={() => open(point.period)}
      >
        {pmComparisonPointText(point)}
      </button>
    );
  const kind = ({ rate }: PmComplianceTrendPoint) =>
    rate === null ? "is-number is-words" : "is-number";
  return (
    <ChartFigures
      caption={t("web.pmCompare.trend")}
      head={
        <>
          <th scope="col">{t("web.reports-overview.period")}</th>
          <th scope="col" className="is-number">
            {t("web.pmCompare.current")}
          </th>
          <th scope="col" className="is-number">
            {t("web.pmCompare.previous")}
          </th>
        </>
      }
      rows={rows.toReversed().map(({ current, previous }, at) => {
        const dates =
          unfinished && at === 0
            ? t("web.charts.valueSoFar", { value: datesOf(current) })
            : datesOf(current);
        return (
          <tr key={current.period.from}>
            <th scope="row">{dates}</th>
            <td className={kind(current)}>{figure(current, dates)}</td>
            <td className={kind(previous)}>
              <small>{datesOf(previous)}</small>{" "}
              {figure(previous, datesOf(previous))}
            </td>
          </tr>
        );
      })}
    />
  );
}

function WholePeriod({
  name,
  point,
  leftOut,
  open,
}: {
  name: string;
  point: PmComplianceTrendPoint;
  leftOut: number;
  open: Open;
}) {
  const { period, rate } = point;
  const counts = pmComparisonCountsText(point);
  return (
    <div className="pmcmp-period">
      <h3 className="hum-type-row-title">{name}</h3>
      <p className="pmc-meta">
        {pmComplianceDatesText(period.from, period.to)}
      </p>
      {rate === null ? null : (
        <p className="pmcmp-rate">{pmComplianceRateText(rate)}</p>
      )}
      {rate === null ? (
        <p className="pmc-muted-text">{counts}</p>
      ) : (
        <button
          type="button"
          className="pmc-cell-link"
          aria-label={openName(point)}
          onClick={() => open(period)}
        >
          {counts}
        </button>
      )}
      {leftOut > 0 ? (
        <p className="pmc-meta">
          {t("web.pm-compliance.rowLeftOut", { count: leftOut })}
        </p>
      ) : null}
    </div>
  );
}

function Step({ point, open }: { point: PmComplianceTrendPoint; open: Open }) {
  const { period, rate } = point;
  const summary = pmComparisonPointText(point);
  return (
    <td>
      <span className="pmc-meta">
        {pmComplianceDatesText(period.from, period.to)}
      </span>
      {rate === null ? (
        <span className="pmcmp-none">{summary}</span>
      ) : (
        <button
          type="button"
          className="pmc-cell-link"
          aria-label={openName(point)}
          onClick={() => open(period)}
        >
          {summary}
        </button>
      )}
    </td>
  );
}
