import { t } from "@hum/i18n/web";
import {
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
  value: Pick<PmComplianceAnswer, "range" | "site">;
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
              <TrendPlot rows={rows} unfinished={unfinished} />
            </Suspense>
          ) : null}
          <table className="pmc-table pmcmp-steps">
            <caption className="sr-only">{t("web.pmCompare.trend")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("web.pmCompare.current")}</th>
                <th scope="col">{t("web.pmCompare.previous")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, at) => (
                <tr key={row.current.period.from}>
                  <Step
                    point={row.current}
                    open={open}
                    unfinished={next && unfinished && at === rows.length - 1}
                  />
                  <Step point={row.previous} open={open} />
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
      <footer className="pmc-plate-foot">
        <p>{t("web.pmCompare.basis")}</p>
      </footer>
    </section>
  );
}

function openName(
  point: PmComplianceTrendPoint,
  summary = pmComparisonPointText(point),
) {
  return t("web.pmHistory.open", {
    date: pmComplianceDatesText(point.period.from, point.period.to),
    summary,
  });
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

function Step({
  point,
  open,
  unfinished = false,
}: {
  point: PmComplianceTrendPoint;
  open: Open;
  unfinished?: boolean;
}) {
  const { period, rate } = point;
  const summary = pmComparisonPointText(point);
  const words = unfinished
    ? t("web.charts.valueSoFar", { value: summary })
    : summary;
  return (
    <td>
      <span className="pmc-meta">
        {pmComplianceDatesText(period.from, period.to)}
      </span>
      {rate === null ? (
        <span className="pmcmp-none">{words}</span>
      ) : (
        <button
          type="button"
          className="pmc-cell-link"
          aria-label={openName(point, words)}
          onClick={() => open(period)}
        >
          {words}
        </button>
      )}
    </td>
  );
}
