import { t } from "@hum/i18n/web";
import { dayLabel, type ReportHeatmap } from "@hum/session";
import { lazy, Suspense, useMemo, useState } from "react";
import { ChartFigures } from "../../charts/chart-figures.tsx";
import { SHADES, shadeOf, shadeStep } from "../../charts/parts.ts";
import { PlotKey } from "./AuthorKeys.tsx";
import {
  type AuthorDrawing,
  hueOf,
  partName,
  placeName,
  shortAmount,
  withDetail,
} from "./author-words.ts";
import { amountText } from "./builder-words.ts";
import { inOrder } from "./fields.tsx";
import type { Plot, PlotSeries } from "./plot-model.ts";

const AuthorPlot = lazy(() => import("./AuthorPlot.tsx"));

/** More columns than this need a wide table. */
const FEW_COLUMNS = 4;

const ARC = "M5 90 A85 85 0 0 1 175 90";
const ARC_LENGTH = Math.PI * 85;

function AuthorGauge({
  plot,
  series,
  caption,
}: {
  plot: AuthorDrawing;
  series: PlotSeries;
  caption: string;
}) {
  const end = plot.axes.max ?? 100;
  const value = series.values[0] ?? 0;
  const turn = Math.min(1, Math.max(0, value / end));
  return (
    <section className="author-gauge" aria-label={caption}>
      <div>
        <svg viewBox="0 0 180 90" aria-hidden="true">
          <path d={ARC} stroke="var(--border-hairline)" />
          {turn > 0 ? (
            <path
              d={ARC}
              stroke={hueOf(series)}
              strokeDasharray={`${turn * ARC_LENGTH} ${ARC_LENGTH}`}
            />
          ) : null}
        </svg>
        <strong>{plot.detail.figure(series, 0)}</strong>
        <p>
          <span>{shortAmount(0, series.unit)}</span>
          <span>{shortAmount(end, series.unit)}</span>
        </p>
      </div>
      {plot.references.map(({ name, value: at, figure }) => (
        <p key={`${name}:${at}`}>
          {name} {figure}
        </p>
      ))}
    </section>
  );
}

function PartRows({ plot, caption, numbered }: FiguresProps) {
  const { head, amount, figure, share } = plot.detail;
  return (
    <ChartFigures
      caption={caption}
      head={
        <>
          <th scope="col">{head}</th>
          <th scope="col" className="is-number">
            {amount}
          </th>
          <th scope="col" className="is-number">
            {t("web.charts.share")}
          </th>
        </>
      }
      rows={inOrder(plot.series).map(({ item: series, at, key }) => (
        <tr key={key}>
          <th scope="row">{partName(series, at, numbered)}</th>
          <td className="is-number">{figure(series, 0)}</td>
          <td className="is-number">{share?.(series, 0)}</td>
        </tr>
      ))}
    />
  );
}

interface FiguresProps {
  plot: AuthorDrawing;
  caption: string;
  numbered: boolean;
}

function PlaceRows({ plot, caption, numbered }: FiguresProps) {
  const { head, dated, figure, share } = plot.detail;
  const columns = plot.series
    .toSorted((a, b) => Number(a.color === null) - Number(b.color === null))
    .map((series) => ({
      series,
      name: partName(series, plot.series.indexOf(series), numbered),
    }));
  const rows = plot.places.map((_, place) => (
    <tr key={place}>
      <th scope="row">{placeName(plot, place)}</th>
      {columns.map(({ series, name }) => {
        const part = share?.(series, place);
        return (
          <td key={series.key} className="is-number" data-name={name}>
            {part ? <small>{part}</small> : null}
            {figure(series, place)}
          </td>
        );
      })}
    </tr>
  ));
  return (
    <div className={columns.length < FEW_COLUMNS ? "" : "is-wide"}>
      <ChartFigures
        caption={caption}
        head={
          <>
            <th scope="col">{head}</th>
            {columns.map(({ series, name }) => (
              <th scope="col" key={series.key} className="is-number">
                {name}
              </th>
            ))}
          </>
        }
        rows={dated ? rows.toReversed() : rows}
      />
    </div>
  );
}

/** A chart whose type the report's author chose, with its exact figures. */
export function AuthorChart({
  plot: saved,
  caption,
}: {
  plot: Plot;
  caption: string;
}) {
  const [numbered, setNumbered] = useState(false);
  const plot = useMemo(() => withDetail(saved), [saved]);
  const { series, axes } = plot;
  const [first] = series;
  if (!first)
    return <p className="rb-note">{t("web.report-builder.preview.empty")}</p>;
  if (first.mark === "gauge")
    return <AuthorGauge plot={plot} series={first} caption={caption} />;

  const slices = first.mark === "slice";
  const legend =
    !slices &&
    (series.length > 1 ||
      plot.legend !== "none" ||
      series.some(({ trend }) => trend !== null));
  const bars = series.find(({ mark }) => mark === "bar");
  const line = series.find(({ mark }) => mark !== "bar");
  const twoScales = bars && line && bars.unit !== line.unit;
  const scales = [
    axes.y ?? (twoScales ? line.label : null),
    axes.bars ?? (twoScales ? bars.label : null),
  ];
  const Figures = slices ? PartRows : PlaceRows;
  const colors = new Set(series.flatMap(({ color }) => color ?? []));
  return (
    <div
      className="author-chart"
      // A Home card's colour is only for a chart that draws one.
      data-own-colors={colors.size > 1 || undefined}
    >
      <div
        className={`rb-plot is-legend-${plot.legend === "none" ? "top" : plot.legend}`}
      >
        {legend ? (
          <ul className="author-legend">
            {inOrder(series).flatMap(({ item, at, key }) => [
              <li key={key}>
                <PlotKey series={item} />
                {partName(item, at, numbered)}
              </li>,
              item.trend ? (
                <li key={`${key}-trend`}>
                  <PlotKey series={item} trend />
                  {t("web.report-builder.option.trendline")}
                </li>
              ) : null,
            ])}
          </ul>
        ) : null}
        <div className="rb-plot-area">
          {scales.some(Boolean) ? (
            <p className="rb-axis-title">
              <span>{scales[0]}</span>
              <span>{scales[1]}</span>
            </p>
          ) : null}
          <Suspense
            fallback={<div className="rb-chart rb-chart-wait" aria-hidden />}
          >
            <AuthorPlot plot={plot} onNumbered={setNumbered} />
          </Suspense>
          {axes.x ? <p className="rb-axis-title is-below">{axes.x}</p> : null}
        </div>
      </div>
      {plot.references.length > 0 ? (
        <ul className="author-legend">
          {inOrder(plot.references).map(({ item: { label, figure }, key }) => (
            <li key={key}>
              <span className="author-key is-own" aria-hidden="true" />
              {label} <b>{figure}</b>
            </li>
          ))}
        </ul>
      ) : null}
      <Figures plot={plot} caption={caption} numbered={numbered} />
    </div>
  );
}

const hours = (value: number) => amountText(value, "hours", { currency: null });
const mix = (shade: number) =>
  // i18n-ignore: a CSS colour, not words
  `color-mix(in oklab, var(--data-series-1) ${SHADES[shade]}%, var(--bg-sheet))`;

export function AuthorHeatmap({
  heatmap: { days, shifts, cells },
  caption,
}: {
  heatmap: ReportHeatmap;
  caption: string;
}) {
  const most = Math.max(0, ...cells.map(({ figure }) => figure?.shown ?? 0));
  const step = most > 0 ? shadeStep(most) : null;
  return (
    <div className="author-chart">
      <table className="author-heat rb-heatmap">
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
                const shade =
                  shown === null || step === null ? null : shadeOf(shown, step);
                return (
                  <td
                    key={key ?? "none"}
                    className={shown === null ? "is-words" : ""}
                    style={
                      shade === null ? undefined : { background: mix(shade) }
                    }
                  >
                    {cell && cell.state !== "measured"
                      ? t(`web.report-builder.heatmap.${cell.state}`)
                      : shown === null
                        ? t("web.charts.noData")
                        : hours(shown)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {step === null ? null : (
        <ul className="author-legend">
          {SHADES.map((shade, at) => {
            const to = hours(Number((step * (at + 1)).toPrecision(6)));
            return (
              <li key={shade}>
                <span
                  className="author-key is-column"
                  style={{ color: mix(at) }}
                  aria-hidden="true"
                />
                {at === 0
                  ? t("web.charts.shadeUpTo", { to })
                  : t("web.charts.shadeOver", {
                      from: hours(Number((step * at).toPrecision(6))),
                      to,
                    })}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
