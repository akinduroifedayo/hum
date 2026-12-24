import { t } from "@hum/i18n/web";
import { type PmCompliancePeriod, pmComplianceShare } from "@hum/session";
import {
  type ComponentProps,
  type CSSProperties,
  lazy,
  memo,
  Suspense,
  useMemo,
  useState,
} from "react";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemTitle,
} from "@/item.tsx";
import { ChartFigures } from "../charts/chart-figures.tsx";
import { pmComplianceRateText } from "../pm-compliance-copy.ts";
import { pmCompliancePeriodKey } from "../pm-compliance-model.ts";
import { pmDayText, pmRangeText } from "../pms-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { overviewTicks } from "./overview/overview-model.ts";

const Plot = memo(
  lazy(() => import("./CyclePlot.tsx").catch(() => ({ default: PlainPlot }))),
);

export type PlotProps = {
  rows: (PmCompliancePeriod & { missed: number })[];
  /** The scale's figures, from zero to the top of the plot. */
  ticks: number[];
  /** The last period ends today, so more can still fall due in it. */
  unfinished: boolean;
};

type KeptFigures = ComponentProps<typeof ChartFigures>["kept"];

function dates(p: PmCompliancePeriod) {
  return p.from === p.to
    ? pmDayText(p.from)
    : pmRangeText(p.from, p.to, p.from.slice(0, 4) !== p.to.slice(0, 4));
}
function result(p: PmCompliancePeriod) {
  return t("web.pmHistory.compare", { onTime: p.on_time, due: p.due });
}
function label(p: PmCompliancePeriod, date: string) {
  return t("web.pmHistory.open", { date, summary: result(p) });
}

function PlainPlot({ rows, ticks, unfinished }: PlotProps) {
  const ceiling = ticks.at(-1) ?? 1;
  return (
    <>
      <ul className="hum-chart-legend">
        <li>
          <span className="pmc-met" />
          {t("web.pmHistory.onTime")}
        </li>
        <li>
          <span className="pmc-missed" />
          {t("web.pmHistory.missed")}
        </li>
      </ul>
      <div
        className="pmc-basic-plot"
        style={{ "--steps": ticks.length - 1 } as CSSProperties}
        aria-hidden="true"
      >
        {rows.map((p, at) => {
          // An outline would still show around a part with nothing in it.
          const open = unfinished && at === rows.length - 1;
          return (
            <div key={p.from} className={open ? "is-unfinished" : undefined}>
              <span
                className="pmc-missed"
                hidden={open && p.missed === 0}
                style={{ height: `${(100 * p.missed) / ceiling}%` }}
              />
              <span
                className="pmc-met"
                hidden={open && p.on_time === 0}
                style={{ height: `${(100 * p.on_time) / ceiling}%` }}
              />
            </div>
          );
        })}
      </div>
    </>
  );
}

export function CycleTimeline({
  periods,
  today,
  open,
  day: startDay = null,
  onDay,
  figures,
}: {
  periods: PmCompliancePeriod[];
  today: string;
  open: (period: PmCompliancePeriod) => void;
  /** The period to start on: the newest with work when left out. */
  day?: string | null;
  onDay?: (day: string | null) => void;
  figures?: KeptFigures;
}) {
  const populated = periods.filter((row) => row.due > 0);
  const [day, setDay] = useState(startDay);
  const pick = (day: string | null) => {
    setDay(day);
    onDay?.(day);
  };
  const rows = useMemo(
    () => periods.map((p) => ({ ...p, missed: p.due - p.on_time })),
    [periods],
  );
  const current = populated.at(-1);
  if (!current) return null;
  const selected = periods.find((p) => p.from === day) ?? current;
  const index = periods.indexOf(selected);
  const rate = pmComplianceShare(selected.on_time, selected.due);

  const peak = Math.max(...rows.map((p) => p.due));
  const start = rows[0];
  const end = rows.at(-1);
  if (!start || !end) return null;
  const unfinished = end.to === today;
  const when = (p: PmCompliancePeriod) =>
    unfinished && p.from === end.from
      ? t("web.charts.valueSoFar", { value: dates(p) })
      : dates(p);
  const ticks = overviewTicks(peak);
  const plot = { rows, ticks, unfinished };
  if (populated.length <= 4)
    return (
      <section className="pmc-history is-sparse">
        <h2 className="hum-type-title-section">
          {t("web.pmHistory.controls")}
        </h2>
        <ItemGroup>
          {populated.map((row) => (
            <Item key={row.from} size="sm">
              <button
                type="button"
                aria-label={label(row, when(row))}
                data-opens={pmCompliancePeriodKey(row)}
                onClick={() => open(row)}
              >
                <ItemContent>
                  <ItemTitle>{when(row)}</ItemTitle>
                </ItemContent>
                <ItemActions>
                  {result(row)} <Icon id="chevron-right" size={16} />
                </ItemActions>
              </button>
            </Item>
          ))}
        </ItemGroup>
      </section>
    );
  return (
    <section className="pmc-history">
      <div className="pmc-history-top">
        <h2 className="hum-type-title-section">{t("web.pmHistory.chart")}</h2>
        <button
          type="button"
          className="pmc-history-readout"
          data-opens={pmCompliancePeriodKey(selected)}
          disabled={!selected.due}
          onClick={() => open(selected)}
          aria-description={
            selected.due ? label(selected, when(selected)) : undefined
          }
        >
          <strong>{when(selected)}</strong>
          {rate !== null ? (
            <>
              <span>{result(selected)}</span>
              <strong>{pmComplianceRateText(rate)}</strong>
              <Icon id="chevron-right" size={15} />
            </>
          ) : (
            <span>{t("web.pmHistory.noDue")}</span>
          )}
        </button>
      </div>
      <div className="pmc-plot">
        <Suspense fallback={<PlainPlot {...plot} />}>
          <Plot {...plot} />
        </Suspense>
        <div className="pmc-axis" aria-hidden="true">
          {ticks.toReversed().map((at) => (
            <span key={at}>{at}</span>
          ))}
        </div>
        <div
          className="pmc-plot-actions"
          style={{ "--interval": `${100 / periods.length}%` } as CSSProperties}
        >
          <span
            className="pmc-cursor"
            aria-hidden="true"
            style={{ insetInlineStart: `${(index * 100) / periods.length}%` }}
          />
          <input
            type="range"
            min={0}
            max={periods.length - 1}
            value={index}
            data-opens={pmCompliancePeriodKey(selected)}
            aria-label={t("web.pmHistory.controls")}
            aria-valuetext={`${when(selected)}, ${selected.due ? result(selected) : t("web.pmHistory.noDue")}`}
            onChange={(e) =>
              pick(periods[e.currentTarget.valueAsNumber]?.from ?? null)
            }
            onPointerMove={(e) => {
              if (
                e.pointerType !== "mouse" ||
                e.buttons ||
                document.activeElement === e.currentTarget
              )
                return;
              const rect = e.currentTarget.getBoundingClientRect();
              const at = Math.floor(
                ((e.clientX - rect.left) / rect.width) * periods.length,
              );
              if (periods[at]) pick(periods[at].from);
            }}
            onKeyDown={(e) => {
              if (selected.due && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                open(selected);
              }
            }}
          />
        </div>
        <div className="pmc-dates" aria-hidden="true">
          <span>{pmDayText(start.from)}</span>
          <span>
            {pmDayText(
              rows[Math.floor(rows.length / 2)]?.from ?? selected.from,
            )}
          </span>
          <span>
            {unfinished
              ? t("web.charts.valueSoFar", { value: pmDayText(end.to) })
              : pmDayText(end.to)}
          </span>
        </div>
      </div>
      <PeriodTable rows={rows} when={when} open={open} kept={figures} />
    </section>
  );
}

/** The chart's exact figures, newest first. */
function PeriodTable({
  rows,
  when,
  open,
  kept,
}: {
  rows: PlotProps["rows"];
  when: (period: PmCompliancePeriod) => string;
  open: (period: PmCompliancePeriod) => void;
  kept: KeptFigures;
}) {
  const figures = [
    t("web.pmHistory.onTime"),
    t("web.pmHistory.missed"),
    t("web.reports-overview.due"),
    t("web.charts.rate"),
  ];
  return (
    <ChartFigures
      kept={kept}
      caption={t("web.pmHistory.controls")}
      head={
        <>
          <th scope="col">{t("web.reports-overview.period")}</th>
          {figures.map((name) => (
            <th key={name} scope="col" className="is-number">
              {name}
            </th>
          ))}
        </>
      }
      rows={rows.toReversed().map((row) => {
        const rate = pmComplianceShare(row.on_time, row.due);
        if (rate === null)
          return (
            <tr key={row.from}>
              <th scope="row">{when(row)}</th>
              <td colSpan={figures.length} className="is-number is-words">
                {t("web.pmHistory.noDue")}
              </td>
            </tr>
          );
        return (
          <tr key={row.from}>
            <th scope="row">
              <button
                type="button"
                aria-label={label(row, when(row))}
                data-opens={pmCompliancePeriodKey(row)}
                onClick={() => open(row)}
              >
                {when(row)}
              </button>
            </th>
            <td className="is-number">{row.on_time}</td>
            <td className="is-number">{row.missed}</td>
            <td className="is-number">{row.due}</td>
            <td className="is-number">{pmComplianceRateText(rate)}</td>
          </tr>
        );
      })}
    />
  );
}
