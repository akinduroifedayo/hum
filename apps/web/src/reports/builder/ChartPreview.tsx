import { t } from "@hum/i18n/web";
import {
  chartExplanationFacts,
  dayLabel,
  explainFormula,
  explainReportChart,
  formulaOutcomeText,
  pivotPathId,
  REPORT_MEASURES,
  type ReportHeatmap,
  type ReportPivot,
  type ReportResult,
  reportChartDetails,
  reportFormulaInputs,
  visiblePivotHeaders,
} from "@hum/session";
import { lazy, Suspense, useId, useMemo, useState } from "react";
import { ChartLegendContent } from "@/chart.tsx";
import { lookIsNext } from "../../look.ts";
import { Icon } from "../../shell/Icon.tsx";
import { AuthorChart, AuthorHeatmap } from "./AuthorChart.tsx";
import { amountText } from "./builder-words.ts";
import { inOrder } from "./fields.tsx";
import {
  type ChartPicture,
  colorOf,
  headlineOf,
  type Plot,
  pictureOf,
} from "./plot-model.ts";

const TONE_ICONS = {
  good: "check-circle",
  attention: "warning",
  critical: "alert",
} as const;

const ChartPlot = lazy(() => import("./ChartPlot.tsx"));

function FigureTable({ plot, caption }: { plot: Plot; caption: string }) {
  return (
    <div className="rb-table-scroll">
      <table className="hum-data-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{t("web.report-builder.table.place")}</th>
            {plot.series.map(({ key, label }) => (
              <th scope="col" key={key}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {inOrder(plot.places).map(({ item: place, at, key }) => (
            <tr key={key}>
              <th scope="row">{place}</th>
              {plot.series.map((series) => (
                <td key={series.key}>{plot.text(series, at)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface PlotViewProps {
  plot: Plot;
  caption: string;
}

export function PlotView(props: PlotViewProps) {
  return lookIsNext() ? (
    <AuthorChart {...props} />
  ) : (
    <TodaysPlotView {...props} />
  );
}

function TodaysPlotView({ plot, caption }: PlotViewProps) {
  const id = useId();
  const slices = plot.series[0]?.mark === "slice";
  const legend = !slices && (plot.series.length > 1 || plot.legend !== "none");
  const side = plot.legend === "none" ? "top" : plot.legend;
  return (
    <>
      <div className={`rb-plot is-legend-${side}`}>
        {legend ? (
          <ChartLegendContent
            config={Object.fromEntries(
              plot.series.map(({ key, label, color }) => [
                key,
                { label, color: colorOf(color) },
              ]),
            )}
          />
        ) : null}
        <div className="rb-plot-area">
          {plot.axes.y || plot.axes.bars ? (
            <p className="rb-axis-title">
              <span>{plot.axes.y}</span>
              <span>{plot.axes.bars}</span>
            </p>
          ) : null}
          <Suspense
            fallback={<div className="rb-chart rb-chart-wait" aria-hidden />}
          >
            <ChartPlot plot={plot} gradientId={`rb-area-${id}`} />
          </Suspense>
          {plot.axes.x ? (
            <p className="rb-axis-title is-below">{plot.axes.x}</p>
          ) : null}
        </div>
      </div>
      <details className="rb-more">
        <summary>{t("web.report-builder.table.show")}</summary>
        <FigureTable plot={plot} caption={caption} />
      </details>
    </>
  );
}

function Heatmap({
  heatmap: { days, shifts, cells },
  caption,
}: {
  heatmap: ReportHeatmap;
  caption: string;
}) {
  const most = Math.max(0, ...cells.map(({ figure }) => figure?.shown ?? 0));
  return (
    <div className="rb-table-scroll">
      <table className="hum-data-table rb-heatmap">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{t("web.report-builder.field.day")}</th>
            {shifts.map(({ key, label }) => (
              <th scope="col" key={key ?? "none"}>
                {label ?? t("web.report-builder.heatmap.offShift")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {days.map((day) => (
            <tr key={day}>
              <th scope="row">{dayLabel(day)}</th>
              {shifts.map(({ key }) => {
                const cell = cells.find(
                  (each) => each.day === day && each.shift === key,
                );
                const shown = cell?.figure?.shown ?? null;
                const heat =
                  shown === null || most === 0
                    ? 0
                    : Math.round((shown / most) * 60);
                return (
                  <td
                    key={key ?? "none"}
                    style={{
                      // i18n-ignore: a CSS colour, not words
                      background: `color-mix(in oklab, var(--signal-focus) ${heat}%, var(--bg-sheet))`,
                    }}
                  >
                    {cell && cell.state !== "measured"
                      ? t(`web.report-builder.heatmap.${cell.state}`)
                      : amountText(shown, "hours", { currency: null })}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PivotView({
  pivot,
  result,
  caption,
}: {
  pivot: ReportPivot;
  result: ReportResult;
  caption: string;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  if (pivot.state === "too_large")
    return <p className="rb-note">{t("web.report-builder.pivot.tooLarge")}</p>;
  const measures = result.chart.pivot?.measures ?? [];
  const name = (label: string | null, path: readonly unknown[]) =>
    path.length === 0
      ? t("web.report-builder.pivot.total")
      : (label ?? t("web.report-builder.noGroup"));
  return (
    <div className="rb-table-scroll">
      <table className="hum-data-table rb-pivot">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <td />
            {pivot.columns.map(({ path, label }) => (
              <th scope="col" key={pivotPathId(path)}>
                {name(label, path)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visiblePivotHeaders(pivot.rows, open).map((row) => {
            const id = pivotPathId(row.path);
            const text = name(row.label, row.path);
            return (
              <tr key={id}>
                <th
                  scope="row"
                  style={{ paddingInlineStart: `${row.path.length * 12}px` }}
                >
                  {row.expandable && row.path.length > 0 ? (
                    <button
                      type="button"
                      className="rb-text-btn"
                      aria-expanded={open.has(id)}
                      onClick={() => {
                        const next = new Set(open);
                        if (!next.delete(id)) next.add(id);
                        setOpen(next);
                      }}
                    >
                      <span aria-hidden="true">{open.has(id) ? "−" : "+"}</span>
                      {text}
                    </button>
                  ) : (
                    text
                  )}
                </th>
                {row.cells.map((figures, column) => (
                  <td key={pivotPathId(pivot.columns[column]?.path ?? [])}>
                    {figures.map(({ value }, at) => {
                      const measure = measures[at];
                      return measure ? (
                        <span key={measure}>
                          {amountText(value, REPORT_MEASURES[measure].unit, {
                            currency: null,
                          })}
                        </span>
                      ) : null;
                    })}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {pivot.omitted ? (
        <p className="rb-note">
          {t("web.report-builder.pivot.omitted", {
            count: pivot.omitted.groups,
          })}
        </p>
      ) : null}
    </div>
  );
}

function Picture({
  picture,
  result,
  caption,
}: {
  picture: ChartPicture;
  result: ReportResult;
  caption: string;
}) {
  switch (picture.kind) {
    case "number":
      return null;
    case "plot":
      return picture.places.length === 0 ? (
        <p className="rb-note">{t("web.report-builder.preview.empty")}</p>
      ) : (
        <PlotView plot={picture} caption={caption} />
      );
    case "heatmap":
      return lookIsNext() ? (
        <AuthorHeatmap heatmap={picture.heatmap} caption={caption} />
      ) : (
        <Heatmap heatmap={picture.heatmap} caption={caption} />
      );
    case "pivot":
      return (
        <PivotView pivot={picture.pivot} result={result} caption={caption} />
      );
    case "none":
      return picture.why ? <p className="rb-note">{picture.why}</p> : null;
    case "table":
      return picture.rows.length === 0 ? (
        <p className="rb-note">{t("web.report-builder.preview.empty")}</p>
      ) : (
        <div className="rb-table-scroll">
          <table className="hum-data-table">
            <caption className="sr-only">{caption}</caption>
            <thead>
              <tr>
                {picture.columns.map((column) => (
                  <th scope="col" key={column}>
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {inOrder(picture.rows).map((row) => (
                <tr key={row.key}>
                  {inOrder(row.item).map((cell) => (
                    <td key={cell.key}>{cell.item}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {picture.more > 0 ? (
            <p className="rb-note">
              {t("web.report-builder.table.more", { count: picture.more })}
            </p>
          ) : null}
        </div>
      );
  }
}

/** One chart's latest figures: the picture, the same as a table, and what they count. */
export function ChartPreview({
  result,
  name,
  timeZone,
}: {
  result: ReportResult;
  name: string;
  timeZone: string;
}) {
  const picture = useMemo(
    () => pictureOf(result, timeZone),
    [result, timeZone],
  );
  const facts = useMemo(
    () => chartExplanationFacts(explainReportChart(result), timeZone),
    [result, timeZone],
  );
  const { calculation } = reportChartDetails(result);
  const inputs = reportFormulaInputs(result.chart.measure);
  const { now, before } = headlineOf(result);
  const unavailable = result.source === "unavailable";
  return (
    <div className="rb-preview">
      {unavailable ? (
        <ul className="rb-facts">
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      ) : (
        <>
          <p className="rb-figure">
            <strong>
              {calculation ? formulaOutcomeText(calculation.total) : now}
            </strong>
            {calculation && result.chart.calculation ? (
              <span>{result.chart.calculation.name}</span>
            ) : before ? (
              <span>{before}</span>
            ) : null}
          </p>
          {calculation?.total.state === "known" && calculation.total.format ? (
            <p className={`rb-tone is-${calculation.total.format.tone}`}>
              {lookIsNext() ? (
                <Icon
                  id={TONE_ICONS[calculation.total.format.tone]}
                  size={14}
                />
              ) : null}
              {calculation.total.format.label}
            </p>
          ) : null}
          <Picture picture={picture} result={result} caption={name} />
          <details className="rb-more">
            <summary>{t("web.report-builder.preview.how")}</summary>
            <ul className="rb-facts">
              {calculation && inputs
                ? explainFormula(calculation.total, inputs).map((line) => (
                    <li key={line}>{line}</li>
                  ))
                : null}
              {facts.map((fact) => (
                <li key={fact}>{fact}</li>
              ))}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}
