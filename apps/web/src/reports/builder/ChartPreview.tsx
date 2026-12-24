import { t } from "@hum/i18n/web";
import {
  chartExplanationFacts,
  explainFormula,
  explainReportChart,
  formulaOutcomeText,
  pivotPathId,
  REPORT_MEASURES,
  type ReportPivot,
  type ReportResult,
  reportChartDetails,
  reportFormulaInputs,
  visiblePivotHeaders,
} from "@hum/session";
import { useMemo, useState } from "react";
import { Icon } from "../../shell/Icon.tsx";
import { AuthorChart, AuthorHeatmap } from "./AuthorChart.tsx";
import { amountText } from "./builder-words.ts";
import { inOrder } from "./fields.tsx";
import { type ChartPicture, headlineOf, pictureOf } from "./plot-model.ts";

const TONE_ICONS = {
  good: "check-circle",
  attention: "warning",
  critical: "alert",
} as const;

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
        <AuthorChart plot={picture} caption={caption} />
      );
    case "heatmap":
      return <AuthorHeatmap heatmap={picture.heatmap} caption={caption} />;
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
              <Icon id={TONE_ICONS[calculation.total.format.tone]} size={14} />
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
